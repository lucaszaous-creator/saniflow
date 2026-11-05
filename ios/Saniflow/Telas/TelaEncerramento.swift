import PencilKit
import SwiftData
import SwiftUI
import SaniflowKit

/// Encerramento — assinatura na tela e PDF enviado ao cliente.
///
/// O botão de encerrar só liga quando não há pendência. É a última barreira antes
/// de o documento sair assinado: item sem resposta, não conformidade sem foto ou
/// assinatura faltando bloqueiam aqui, e não depois, na inspeção.
struct TelaEncerramento: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(\.dismiss) private var fechar

    let visitaId: Id

    @State private var nomeDaUnidade = ""
    @State private var score: ScoreDeConformidade?
    @State private var scoreAnterior: Int?
    @State private var naoConformidadesAbertas = 0
    @State private var pendencias: [EncerramentoDaVisita.Pendencia] = []
    @State private var nomeDeQuemRecebeu = ""
    @State private var cargo = ""
    @State private var desenho = PKDrawing()
    @State private var gerando = false
    @State private var pdf: URL?
    @State private var erro: String?
    @State private var compartilhando = false

    /// A pendência da assinatura é a única que a própria tela resolve — ela some no
    /// instante em que o encerramento acontece. As demais precisam ser resolvidas
    /// no roteiro antes de o botão ligar.
    private var pendenciasDoRoteiro: [EncerramentoDaVisita.Pendencia] {
        pendencias.filter { !$0.descricao.hasPrefix("Assinatura") }
    }

    private var podeEncerrar: Bool {
        pendenciasDoRoteiro.isEmpty && !nomeDeQuemRecebeu.isEmpty && !gerando
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Encerrar visita", subtitulo: nomeDaUnidade) {
                if let score { Selo(texto: "\(score.percentual)%", tom: .info) }
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    secaoDeScore
                    Regua(forte: true)
                    if !pendenciasDoRoteiro.isEmpty {
                        secaoDePendencias
                        Regua()
                    }
                    secaoDeAssinatura
                    secaoDeAcoes
                }
                .larguraDeLeitura()
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .sheet(isPresented: $compartilhando) {
            if let pdf { FolhaDeCompartilhamento(itens: [pdf]) }
        }
        .task { carregar() }
    }

    private var secaoDeScore: some View {
        VStack(alignment: .leading, spacing: 2) {
            Destaque(
                rotulo: "Score de conformidade",
                valor: "\(score?.percentual ?? 0)",
                complemento: "%",
                apoio: naoConformidadesAbertas > 0
                    ? "\(naoConformidadesAbertas) não conformidades abertas"
                    : nil,
                corDoValor: (score?.percentual ?? 0) >= 85 ? cores.ok : cores.critico
            )

            if let anterior = scoreAnterior, let atual = score?.percentual {
                let delta = atual - anterior
                Text(
                    delta > 0 ? "+\(delta) pontos contra a visita anterior"
                        : delta < 0 ? "−\(-delta) pontos contra a visita anterior"
                        : "estável contra a visita anterior"
                )
                .font(Tipografia.miudo)
                .foregroundStyle(delta >= 0 ? cores.acento : cores.critico)
            }

            Text("\(naoConformidadesAbertas) não conformidades abertas")
                .font(Tipografia.miudo)
                .foregroundStyle(cores.tinta3)
        }
        .padding(Medidas.margem)
    }

    private var secaoDePendencias: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Pendências", cor: cores.critico)
            ForEach(pendenciasDoRoteiro.prefix(6)) { pendencia in
                Text("· \(pendencia.descricao)")
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.tinta2)
            }
            if pendenciasDoRoteiro.count > 6 {
                Text("e mais \(pendenciasDoRoteiro.count - 6)")
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.tinta3)
            }
        }
        .padding(Medidas.margem)
    }

    private var secaoDeAssinatura: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Assinatura do responsável")

            AreaDeAssinatura(desenho: $desenho)
                .frame(height: 160)
                .background(cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2))
                .overlay(
                    RoundedRectangle(cornerRadius: Medidas.raio2).stroke(cores.linha, lineWidth: 1)
                )

            BotaoSecundario(texto: "Limpar") { desenho = PKDrawing() }

            RotuloMono("Recebido por")
            CampoDeTextoSimples(valor: $nomeDeQuemRecebeu, dica: "Nome de quem recebe o relatório")
            CampoDeTextoSimples(valor: $cargo, dica: "Cargo, opcional")

            // Confirmação do que vai para o documento. O relatório sai assinado
            // com este nome e não volta atrás — ler uma vez antes custa menos
            // que reemitir depois.
            if !nomeDeQuemRecebeu.isEmpty {
                LinhaDeValor(rotulo: "Recebido por", valor: nomeDeQuemRecebeu)
                if !cargo.isEmpty {
                    LinhaDeValor(rotulo: "Cargo", valor: cargo)
                }
            }
        }
        .padding(Medidas.margem)
    }

    private var secaoDeAcoes: some View {
        VStack(spacing: Medidas.espacoCurto) {
            if let erro {
                Text(erro).font(Tipografia.miudo).foregroundStyle(cores.critico)
            }

            if pdf == nil {
                BotaoPrimario(
                    texto: gerando ? "Gerando relatório" : "Gerar e enviar PDF",
                    habilitado: podeEncerrar
                ) { encerrar() }
            } else {
                Text(
                    "Relatório gerado no aparelho. Envie agora ou compartilhe depois — ele também "
                        + "sobe na próxima sincronização."
                )
                .font(Tipografia.miudo)
                .foregroundStyle(cores.tinta2)
                .frame(maxWidth: .infinity, alignment: .leading)

                BotaoPrimario(texto: "Enviar ao cliente") { compartilhando = true }
                BotaoSecundario(texto: "Concluir") { fechar() }
            }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.bottom, Medidas.espacoLongo)
    }

    private func carregar() {
        let repositorio = Repositorio(contexto: contexto)
        guard let local = repositorio.visita(visitaId),
              let roteiro = repositorio.roteiro(Id(local.roteiroId))
        else { return }

        nomeDaUnidade = local.nomeDaUnidade
        score = ScoreDeConformidade.de(visita: local.dominio, roteiro: roteiro)
        scoreAnterior = local.scoreAnterior
        naoConformidadesAbertas = local.naoConformidades.filter { $0.fechadaEm == nil }.count
        pendencias = repositorio.pendenciasDeEncerramento(visitaId: visitaId)
    }

    /// Encerra, gera o PDF e devolve o arquivo pronto para envio.
    ///
    /// O PDF é gerado no aparelho: é o que permite entregar o relatório ao cliente
    /// ainda no estabelecimento, sem depender de sinal.
    private func encerrar() {
        gerando = true
        erro = nil

        let repositorio = Repositorio(contexto: contexto)
        let tracado = tracadoEmPng()

        let assinatura = Assinatura(
            nomeDeQuemRecebeu: nomeDeQuemRecebeu,
            cargo: cargo.isEmpty ? nil : cargo,
            tracadoPng: tracado,
            coletadaEm: .now
        )

        guard let relatorio = repositorio.encerrarVisita(
            visitaId: visitaId,
            assinatura: assinatura,
            arquivoDaAssinatura: nil,
            autoria: sessao.autoria(),
            profissional: sessao.nome,
            registroProfissional: sessao.registroProfissional
        ) else {
            gerando = false
            carregar()
            erro = "Ainda há pendência no roteiro. Confira a lista acima."
            return
        }

        pdf = RelatorioEmPdf.gerar(relatorio)
        gerando = false

        Task {
            await GerenteDeAtividades.compartilhado.encerrarVisita(
                visitaId, score: relatorio.score.percentual, relatorioEnviado: false
            )
        }
    }

    /// Converte o traço em PNG para o relatório.
    ///
    /// Sem traço, devolve `nil` — e o encerramento continua possível, porque o nome
    /// de quem recebeu e a trilha já identificam o recebimento. Exigir desenho de
    /// quem está com a mão ocupada travaria a entrega do documento.
    private func tracadoEmPng() -> Data? {
        guard !desenho.bounds.isEmpty else { return nil }
        let area = desenho.bounds.insetBy(dx: -10, dy: -10)
        return desenho.image(from: area, scale: 2).pngData()
    }
}

/// Área de assinatura.
///
/// `PencilKit` em vez de um `Canvas` desenhado à mão: resolve pressão, suavização
/// e Apple Pencil de graça, e a assinatura sai legível também quando é feita com
/// o dedo em cima de uma bancada.
struct AreaDeAssinatura: UIViewRepresentable {
    @Binding var desenho: PKDrawing

    func makeUIView(context: Context) -> PKCanvasView {
        let tela = PKCanvasView()
        tela.drawingPolicy = .anyInput
        tela.tool = PKInkingTool(.pen, color: .label, width: 3)
        tela.backgroundColor = .clear
        tela.isOpaque = false
        tela.delegate = context.coordinator
        return tela
    }

    func updateUIView(_ uiView: PKCanvasView, context: Context) {
        if uiView.drawing != desenho { uiView.drawing = desenho }
    }

    func makeCoordinator() -> Coordenador { Coordenador(self) }

    final class Coordenador: NSObject, PKCanvasViewDelegate {
        private let pai: AreaDeAssinatura

        init(_ pai: AreaDeAssinatura) { self.pai = pai }

        func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
            pai.desenho = canvasView.drawing
        }
    }
}

/// Folha de compartilhamento do sistema.
struct FolhaDeCompartilhamento: UIViewControllerRepresentable {
    let itens: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: itens, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}
