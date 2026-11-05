import Foundation
import Observation
import SaniflowKit

/// Fila de impressão.
///
/// O lote de produção é a unidade de trabalho: "quarenta etiquetas da manhã", não
/// quarenta pedidos avulsos. Isso importa porque a impressora falha no meio, e
/// retomar do décimo terceiro item só é possível se o décimo terceiro item existir
/// como registro.
@Observable
@MainActor
final class FilaDeImpressao {

    struct Pedido {
        let loteId: Id
        let etiqueta: EtiquetaDeManipulado
        let copias: Int
        /// Obrigatório quando o lote já tem etiqueta, como no Android.
        var motivo: MotivoDeReimpressao? = nil
    }

    private let repositorio: Repositorio

    private(set) var trabalhoAtual: TrabalhoDeImpressao?
    private(set) var erro: String?
    private(set) var enviando = false

    // Sem Live Activity: no iPhone a impressão acontece com a tela da fila
    // aberta, ao lado da impressora, e o progresso aparece nela.
    init(repositorio: Repositorio) {
        self.repositorio = repositorio
    }

    /// Enfileira um lote de produção.
    ///
    /// A conferência dos campos obrigatórios acontece aqui, antes de a fila
    /// existir. Deixar a validação para o momento do envio produziria uma fila com
    /// itens que nunca vão imprimir, e a tela mostrando progresso que não anda.
    func enfileirar(
        unidadeId: Id,
        nome: String,
        impressora: ImpressoraLocal,
        pedidos: [Pedido],
        em: Date = .now
    ) -> Result<TrabalhoDeImpressao, Error> {
        guard !pedidos.isEmpty else {
            return .failure(ErroDeFila.nadaAImprimir)
        }

        if let semMotivo = pedidos.first(where: { $0.motivo == nil && (repositorio.lote($0.loteId)?.etiquetasImpressas ?? 0) > 0 }) {
            return .failure(ErroDeFila.semMotivo(semMotivo.etiqueta.codigoDoLote))
        }

        let invalidos = pedidos.filter { !ConferenciaDeEtiqueta.podeImprimir($0.etiqueta) }
        if !invalidos.isEmpty {
            let motivos = Set(invalidos.flatMap { ConferenciaDeEtiqueta.faltas($0.etiqueta) }.map(\.motivo))
            return .failure(ErroDeFila.etiquetaIncompleta(motivos.sorted().joined(separator: "; ")))
        }

        let itens = pedidos.map {
            ItemDeImpressao(
                loteId: $0.loteId,
                descricao: "\($0.etiqueta.nomeDoProduto) · \($0.copias == 1 ? "1 etiqueta" : "\($0.copias) etiquetas")",
                quantidade: $0.copias,
                motivo: $0.motivo?.rawValue
            )
        }

        let trabalho = TrabalhoDeImpressao(
            unidadeId: unidadeId, nome: nome, impressora: impressora.nome,
            itens: itens, criadoEm: em
        )

        let linha = TrabalhoDeImpressaoLocal(
            identificador: trabalho.id.valor,
            unidadeId: unidadeId.valor,
            nome: nome,
            impressora: impressora.nome,
            criadoEm: em,
            itensJson: Serializacao.texto(itens)
        )
        repositorio.contexto.insert(linha)
        repositorio.salvar()

        trabalhoAtual = trabalho
        return .success(trabalho)
    }

    /// Executa a fila.
    ///
    /// Cada item é impresso e contabilizado antes do próximo. Se o canal cair no
    /// meio, o que já saiu está registrado e a retomada continua de onde parou, em
    /// vez de reimprimir tudo — reimpressão silenciosa é como aparecem três
    /// etiquetas do mesmo lote em câmaras diferentes.
    func executar(
        trabalhoId: Id,
        canal: CanalDeImpressora,
        modelo: ModeloDeImpressora,
        nomeDaUnidade: String,
        autoria: Autoria
    ) async {
        guard let linha = repositorio.trabalho(trabalhoId) else { return }

        enviando = true
        erro = nil
        defer { enviando = false }

        do {
            if !canal.conectado { try await canal.conectar() }
        } catch {
            self.erro = error.localizedDescription
            return
        }

        let renderizador = Renderizadores.para(modelo)
        var itens = Serializacao.itensDeImpressao(de: linha.itensJson)

        for indice in itens.indices {
            if repositorio.trabalho(trabalhoId)?.pausado == true { break }
            guard itens[indice].emitidas < itens[indice].quantidade else { continue }

            guard let lote = repositorio.lote(itens[indice].loteId) else {
                itens[indice].erro = "Lote não encontrado no aparelho"
                continue
            }

            // A norma estadual vem da unidade do lote: é esta etiqueta que chega
            // à impressora, e ela precisa dizer o mesmo que a prévia conferida.
            let etiqueta = EtiquetaDeManipulado(
                lote: lote,
                nomeDaUnidade: nomeDaUnidade,
                normas: NormasDaEtiqueta.para(uf: repositorio.unidade(lote.unidadeId)?.uf),
                timeZone: repositorio.fusoDoLoteImpresso(lote.id, unidade: lote.unidadeId)
            )
            let faltando = itens[indice].quantidade - itens[indice].emitidas

            guard let bytes = renderizador.renderizar(
                LayoutPadrao.manipulado(etiqueta), impressora: modelo, copias: faltando
            ) else {
                itens[indice].erro = "Falha ao montar a etiqueta"
                continue
            }

            do {
                try await canal.enviar(bytes)
                itens[indice].emitidas = itens[indice].quantidade
                itens[indice].erro = nil
                // A reimpressão entra no histórico do lote com o motivo só depois
                // que a etiqueta saiu, como o registrarEtiquetaImpressa do Android.
                if let motivo = itens[indice].motivo.flatMap(MotivoDeReimpressao.init(rawValue:)) {
                    repositorio.registrarReimpressao(
                        loteId: itens[indice].loteId, copias: faltando,
                        meio: "Impressora \(linha.impressora)", motivo: motivo, autoria: autoria
                    )
                }
                repositorio.contarEtiquetasImpressas(
                    loteId: itens[indice].loteId, quantidade: faltando, autoria: autoria
                )
            } catch {
                itens[indice].erro = error.localizedDescription
                self.erro = error.localizedDescription
                break
            }

            linha.itensJson = Serializacao.texto(itens)
            repositorio.salvar()
            trabalhoAtual = linha.dominio
        }

        linha.itensJson = Serializacao.texto(itens)
        if linha.dominio.concluido { linha.concluidoEm = .now }
        repositorio.salvar()

        trabalhoAtual = linha.dominio
        canal.desconectar()
    }

    func pausar(trabalhoId: Id, pausado: Bool) {
        guard let linha = repositorio.trabalho(trabalhoId) else { return }
        linha.pausado = pausado
        repositorio.salvar()
        trabalhoAtual = linha.dominio
    }

    /// Abre o canal correto para a impressora guardada.
    func canal(para impressora: ImpressoraLocal) -> CanalDeImpressora? {
        switch Transporte(rawValue: impressora.transporte) {
        case .wifi:
            return ImpressoraDeRede(host: impressora.identificador, descricao: impressora.nome)
        default:
            return ImpressoraBluetooth(
                identificador: UUID(uuidString: impressora.identificador),
                descricao: impressora.nome
            )
        }
    }

    /// Pré-visualização em texto do que será enviado, para a tela de diagnóstico.
    func previsualizar(_ etiqueta: EtiquetaDeManipulado, modelo: ModeloDeImpressora) -> String {
        guard let bytes = Renderizadores.para(modelo)
            .renderizar(LayoutPadrao.manipulado(etiqueta), impressora: modelo, copias: 1)
        else { return "" }
        return String(decoding: bytes, as: UTF8.self)
    }

    enum ErroDeFila: LocalizedError {
        case nadaAImprimir
        case etiquetaIncompleta(String)
        case semMotivo(String)

        var errorDescription: String? {
            switch self {
            case .nadaAImprimir: "Nada a imprimir."
            case let .etiquetaIncompleta(motivos): motivos
            case let .semMotivo(codigo): "Escolha o motivo da reimpressão do lote \(codigo)."
            }
        }
    }
}

/// Como as etiquetas saem: direto na térmica padrão do aparelho ou num PDF
/// (AirPrint, ou compartilhado com o aplicativo da impressora).
enum MeioDeImpressao: String, CaseIterable, Hashable {
    case termica, pdf

    var rotulo: String { self == .termica ? "Impressora térmica" : "PDF (AirPrint)" }
}
