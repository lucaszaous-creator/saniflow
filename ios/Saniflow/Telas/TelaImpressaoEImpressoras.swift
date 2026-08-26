import SwiftData
import SwiftUI
import SaniflowKit

/// Fila de impressão — o lote de produção acompanhado ao vivo.
///
/// A mesma informação aparece na Live Activity, para quando o iPhone estiver no
/// bolso e a impressora do outro lado da bancada. As duas leem o mesmo registro,
/// então não há como uma dizer 13 de 40 e a outra dizer 20 de 40.
struct TelaFilaDeImpressao: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(\.dismiss) private var fechar

    let trabalhoId: Id

    @State private var trabalho: TrabalhoDeImpressao?
    private let relogio = Timer.publish(every: 2, on: .main, in: .common).autoconnect()

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Fila de impressão", subtitulo: trabalho?.impressora) {
                if let trabalho {
                    Selo(
                        texto: "\(trabalho.percentual)%",
                        tom: trabalho.concluido ? .ok : .info
                    )
                }
            }

            if let trabalho {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        VStack(alignment: .leading, spacing: Medidas.espaco) {
                            RotuloMono(trabalho.nome)

                            HStack(alignment: .lastTextBaseline, spacing: 0) {
                                Text("\(trabalho.emitidas)")
                                    .font(Tipografia.monoGrande)
                                    .foregroundStyle(cores.tinta)
                                Text(" / \(trabalho.totalDeEtiquetas)")
                                    .font(Tipografia.monoMedio)
                                    .foregroundStyle(cores.tinta3)
                            }
                            Text("etiquetas emitidas")
                                .font(Tipografia.miudo)
                                .foregroundStyle(cores.tinta3)

                            BarraDeProgresso(
                                progresso: trabalho.progresso,
                                cor: trabalho.concluido ? cores.ok : cores.acento
                            )
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(Medidas.margem)

                        Regua(forte: true)

                        ForEach(trabalho.itens) { item in
                            LinhaDeLista(
                                titulo: item.descricao,
                                detalhe: item.erro
                                    ?? "\(item.emitidas) de \(item.quantidade) · \(item.situacao.rotulo)",
                                marcador: cor(de: item.situacao)
                            ) {
                                Text("\(item.emitidas)/\(item.quantidade)")
                                    .font(Tipografia.monoMiudo)
                                    .foregroundStyle(cores.tinta3)
                            }
                            Regua()
                        }

                        acoes(trabalho)
                    }
                }
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .onReceive(relogio) { _ in carregar() }
        .task { carregar() }
    }

    @ViewBuilder
    private func acoes(_ trabalho: TrabalhoDeImpressao) -> some View {
        VStack(spacing: Medidas.espacoCurto) {
            if trabalho.concluido {
                Text("Lote concluído. As etiquetas emitidas já estão no controle de validade.")
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                BotaoPrimario(texto: "Voltar") { fechar() }
            } else if trabalho.pausado {
                BotaoPrimario(texto: "Retomar impressão") { pausar(false) }
                BotaoSecundario(texto: "Voltar") { fechar() }
            } else {
                BotaoSecundario(texto: "Pausar") { pausar(true) }
                BotaoSecundario(texto: "Voltar") { fechar() }
            }

            let comErro = trabalho.itens.filter { $0.erro != nil }
            if !comErro.isEmpty {
                Text(
                    "Falha em \(comErro.count) item(ns). O que já saiu está registrado; retomar "
                        + "continua de onde parou, sem reimprimir o que foi emitido."
                )
                .font(Tipografia.miudo)
                .foregroundStyle(cores.critico)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(Medidas.margem)
    }

    private func cor(de situacao: SituacaoDeItemDeImpressao) -> Color {
        switch situacao {
        case .concluido: cores.ok
        case .imprimindo: cores.acento
        case .erro: cores.critico
        case .naFila: cores.linha
        }
    }

    private func carregar() {
        trabalho = Repositorio(contexto: contexto).trabalho(trabalhoId)?.dominio
    }

    private func pausar(_ pausado: Bool) {
        let repositorio = Repositorio(contexto: contexto)
        FilaDeImpressao(repositorio: repositorio).pausar(trabalhoId: trabalhoId, pausado: pausado)
        carregar()
    }
}

/// Impressoras.
///
/// A varredura lista o que está anunciando por Bluetooth LE agora, e o aplicativo
/// reconhece o modelo pelo nome para escolher o dialeto — ZPL, ESC/POS, CPCL ou
/// EPL. Modelo desconhecido não é recusado: cai em ESC/POS e fica marcado como
/// não homologado, porque travar a cozinha por causa de um nome inesperado é pior
/// que imprimir com o dialeto mais comum do mercado.
struct TelaImpressoras: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var busca = ImpressoraBluetooth(identificador: nil, descricao: "busca")
    @State private var guardadas: [ImpressoraLocal] = []

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Impressoras", subtitulo: "Bluetooth LE ou Wi-Fi")

            ScrollView {
                LazyVStack(spacing: 0) {
                    if !guardadas.isEmpty {
                        HStack { RotuloMono("Configuradas"); Spacer() }
                            .padding(.horizontal, Medidas.margem)
                            .padding(.vertical, Medidas.espaco)

                        ForEach(guardadas, id: \.identificador) { impressora in
                            LinhaDeLista(
                                titulo: "\(impressora.fabricante) \(impressora.modelo)",
                                detalhe: "\(impressora.dialeto) · \(impressora.larguraMaximaEmMm) mm",
                                marcador: impressora.padrao ? cores.acento : nil
                            ) {
                                if impressora.padrao { Selo(texto: "padrão", tom: .ok) }
                            }
                            Regua()
                        }
                    }

                    VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                        RotuloMono("Ao alcance")
                        BotaoSecundario(
                            texto: busca.procurando ? "Procurando…" : "Procurar impressoras"
                        ) { busca.procurar() }
                    }
                    .padding(Medidas.margem)

                    Regua()

                    if busca.encontradas.isEmpty {
                        EstadoVazio(
                            titulo: busca.procurando ? "Procurando" : "Nada encontrado ainda",
                            detalhe: busca.procurando
                                ? "Deixe a impressora ligada e por perto."
                                : "Toque em procurar para listar as impressoras ao alcance."
                        )
                    } else {
                        ForEach(busca.encontradas) { encontrada in
                            Button { usar(encontrada) } label: {
                                LinhaDeLista(
                                    titulo: encontrada.nome,
                                    detalhe: encontrada.modelo?.dialeto.rotulo ?? "dialeto desconhecido"
                                ) {
                                    Selo(
                                        texto: encontrada.homologada ? "homologada" : "não homologada",
                                        tom: encontrada.homologada ? .ok : .atencao
                                    )
                                }
                            }
                            .buttonStyle(.plain)
                            Regua()
                        }
                    }

                    VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                        RotuloMono("Modelos homologados")
                        ForEach(ModeloDeImpressora.homologados, id: \.nome) { modelo in
                            Text("· \(modelo.nome) — \(modelo.dialeto.rotulo), \(modelo.larguraMaximaEmMm) mm")
                                .font(Tipografia.miudo)
                                .foregroundStyle(cores.tinta2)
                        }
                        Text(
                            "Outros modelos costumam funcionar em ESC/POS. Homologar um modelo exige "
                                + "a impressora física em mãos, então a lista cresce com demanda real."
                        )
                        .font(Tipografia.monoMiudo)
                        .foregroundStyle(cores.tinta3)
                    }
                    .padding(Medidas.margem)
                }
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
    }

    private func carregar() {
        guardadas = Repositorio(contexto: contexto).impressoras()
    }

    private func usar(_ encontrada: ImpressoraBluetooth.ImpressoraEncontrada) {
        let modelo = encontrada.modelo ?? ModeloDeImpressora.elginL42Pro
        let repositorio = Repositorio(contexto: contexto)

        for existente in repositorio.impressoras() { existente.padrao = false }

        repositorio.contexto.insert(
            ImpressoraLocal(
                identificador: encontrada.id.uuidString,
                nome: encontrada.nome,
                fabricante: modelo.fabricante,
                modelo: modelo.modelo,
                dialeto: modelo.dialeto.rawValue,
                pontosPorMilimetro: modelo.pontosPorMilimetro,
                larguraMaximaEmMm: modelo.larguraMaximaEmMm,
                transporte: Transporte.bluetoothLE.rawValue,
                padrao: true
            )
        )
        repositorio.salvar()
        sessao.definirImpressoraPadrao(encontrada.id.uuidString)
        carregar()
    }
}
