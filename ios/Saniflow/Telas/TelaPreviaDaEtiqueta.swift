import SwiftUI
import SaniflowKit

/// Pré-visualização da etiqueta, antes de imprimir.
///
/// `ConferenciaDeEtiqueta` já barrava etiqueta incompleta, mas barrava sem
/// mostrar o que seria impresso: a pessoa via um botão desligado e não sabia
/// qual campo faltava. Esta tela põe a etiqueta na frente de quem vai colá-la no
/// pote, com a lista de campos embaixo.
///
/// Ela não decide nada: quem diz se pode confirmar continua sendo o núcleo.
///
/// O lote ainda não existe aqui — é o botão desta tela que chama
/// `etiquetarEImprimir`, e é `GeradorDeLote` quem atribui o código lá dentro. Por
/// isso a linha do lote aparece como «ao confirmar» e o desenho mostra travessão,
/// em vez de acusar uma falta que ninguém consegue corrigir.
struct TelaPreviaDaEtiqueta: View {
    @Environment(\.cores) private var cores
    @Environment(\.dismiss) private var fechar

    let etiqueta: EtiquetaDeManipulado
    let quantidade: Int
    let impressora: ImpressoraLocal?
    let aoImprimir: () -> Void

    private var faltas: [ConferenciaDeEtiqueta.Falta] {
        ConferenciaDeEtiqueta.faltasAntesDoLote(etiqueta)
    }
    private var camposComFalta: Set<String> { Set(faltas.map(\.campo)) }
    private var podeConfirmar: Bool { faltas.isEmpty }
    private var loteAindaNaoGerado: Bool { etiqueta.codigoDoLote.isEmpty }

    /// Ordem de leitura da lista, e não ordem do enum: é a mesma sequência da
    /// etiqueta desenhada acima dela.
    private static let campos: [(chave: String, rotulo: String)] = [
        ("produto", "Produto"),
        ("lote", "Lote"),
        ("validade", "Validade"),
        ("responsável", "Responsável técnico"),
        ("unidade", "Unidade"),
        ("qr", "QR de rastreio")
    ]

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: TextosDaEtiqueta.titulo,
                subtitulo: TextosDaEtiqueta.subtitulo
            ) {
                Selo(
                    texto: podeConfirmar
                        ? TextosDaEtiqueta.seloPronta
                        : TextosDaEtiqueta.seloIncompleta,
                    tom: podeConfirmar ? .ok : .critico
                )
            }

            ScrollView {
                LazyVStack(spacing: 0) {
                    HStack { RotuloMono(TextosDaEtiqueta.rotuloPrevia); Spacer() }
                        .padding(.horizontal, Medidas.margem)
                        .padding(.vertical, Medidas.espaco)

                    // Papel2 atrás da etiqueta: papel branco sobre papel branco
                    // faz a etiqueta parecer parte da tela.
                    VStack(alignment: .leading, spacing: 10) {
                        EtiquetaDesenhada(etiqueta: etiqueta, faltas: camposComFalta)
                        if let impressora {
                            Text(rodape(de: impressora))
                                .font(Tipografia.monoMiudo)
                                .foregroundStyle(cores.tinta3)
                        }
                    }
                    .padding(Medidas.margem)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(cores.papel2)

                    Regua(forte: true)

                    if let primeira = faltas.first {
                        Text(primeira.motivo + ". " + TextosDaEtiqueta.bloqueio)
                            .font(Tipografia.miudo)
                            .foregroundStyle(cores.critico)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(
                                cores.criticoFundo,
                                in: RoundedRectangle(cornerRadius: Medidas.raio2)
                            )
                            .padding(.horizontal, Medidas.margem)
                            .padding(.top, Medidas.espacoLongo)
                    }

                    HStack { RotuloMono(TextosDaEtiqueta.rotuloCampos); Spacer() }
                        .padding(.horizontal, Medidas.margem)
                        .padding(.vertical, Medidas.espaco)

                    VStack(spacing: 0) {
                        ForEach(Self.campos, id: \.chave) { campo in
                            LinhaDeValor(
                                rotulo: campo.rotulo,
                                valor: situacao(de: campo.chave),
                                corDoValor: cor(de: campo.chave)
                            )
                        }
                    }
                    .padding(.horizontal, Medidas.margem)

                    VStack(spacing: Medidas.espacoCurto) {
                        BotaoPrimario(
                            texto: TextosDaEtiqueta.botaoImprimir(quantidade: quantidade),
                            habilitado: podeConfirmar
                        ) { aoImprimir() }
                        BotaoSecundario(texto: TextosDaEtiqueta.botaoEditar) { fechar() }
                    }
                    .padding(Medidas.margem)
                }
                .larguraDeLeitura()
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        // Sem a barra de abas, como todo passo empilhado no mockup: quem está
        // conferindo a etiqueta decide entre imprimir e voltar, e trocar de aba
        // no meio disso perde o rascunho.
        .toolbar(.hidden, for: .tabBar)
    }

    // MARK: Estado de cada campo

    private func nasceComOLote(_ campo: String) -> Bool {
        loteAindaNaoGerado && ConferenciaDeEtiqueta.camposDoLote.contains(campo)
    }

    private func situacao(de campo: String) -> String {
        if nasceComOLote(campo) { return TextosDaEtiqueta.campoAoConfirmar }
        return camposComFalta.contains(campo)
            ? TextosDaEtiqueta.campoFalta
            : TextosDaEtiqueta.campoOk
    }

    private func cor(de campo: String) -> Color {
        if nasceComOLote(campo) { return cores.tinta3 }
        return camposComFalta.contains(campo) ? cores.critico : cores.ok
    }

    /// `50 mm · Elgin L42 Pro · ZPL · 203 dpi`
    private func rodape(de impressora: ImpressoraLocal) -> String {
        let dpi = Int((Double(impressora.pontosPorMilimetro) * 25.4).rounded())
        return "\(impressora.larguraMaximaEmMm) mm · \(impressora.fabricante) "
            + "\(impressora.modelo) · \(impressora.dialeto.uppercased()) · \(dpi) dpi"
    }
}
