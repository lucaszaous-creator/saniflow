import Foundation
import SwiftData
import SaniflowKit

/// Ocorrência e reclamação (G8) no banco local. Espelha `OcorrenciaEntidade` do
/// Android: o que a tela lista e filtra fica em coluna; lotes e linha do tempo,
/// que sempre se leem inteiros, ficam em JSON.
@Model
final class OcorrenciaLocal {
    @Attribute(.unique) var identificador: String
    var unidadeId: String
    var categoria: String
    var descricao: String
    var ocorridoEm: Date
    var registradoEm: Date
    var autorId: String
    var autorNome: String
    var situacao: String
    var lotesJson: String
    var notasJson: String
    var conclusao: String?
    var encerradaPorNome: String?
    var encerradaEm: Date?
    /// Gravada ou alterada no aparelho e ainda não confirmada pelo snapshot.
    var pendente: Bool

    init(
        identificador: String, unidadeId: String, categoria: String, descricao: String,
        ocorridoEm: Date, registradoEm: Date, autorId: String, autorNome: String,
        situacao: String, lotesJson: String = "[]", notasJson: String = "[]",
        conclusao: String? = nil, encerradaPorNome: String? = nil, encerradaEm: Date? = nil,
        pendente: Bool
    ) {
        self.identificador = identificador; self.unidadeId = unidadeId; self.categoria = categoria
        self.descricao = descricao; self.ocorridoEm = ocorridoEm; self.registradoEm = registradoEm
        self.autorId = autorId; self.autorNome = autorNome; self.situacao = situacao
        self.lotesJson = lotesJson; self.notasJson = notasJson; self.conclusao = conclusao
        self.encerradaPorNome = encerradaPorNome; self.encerradaEm = encerradaEm; self.pendente = pendente
    }

    var lotes: [String] {
        (try? JSONSerialization.jsonObject(with: Data(lotesJson.utf8)) as? [String]) ?? []
    }

    var notas: [NotaDeOcorrencia] {
        let bruto = (try? JSONSerialization.jsonObject(with: Data(notasJson.utf8)) as? [[String: Any]]) ?? []
        return NotaDeOcorrencia.lista(de: bruto)
    }
}

/// Recusa feita no aparelho, antes de enfileirar: a frase vai direto para a tela.
struct RecusaNoAparelho: LocalizedError, Equatable {
    let mensagem: String
    var errorDescription: String? { mensagem }
}

/// Uma ocorrência pronta para a tela, com os lotes já resolvidos.
struct OcorrenciaNaTela: Identifiable, Hashable {
    struct Lote: Hashable { let id: String; let codigo: String; let produto: String }

    let id: String
    let categoria: CategoriaDeOcorrencia
    let situacao: SituacaoDaOcorrencia
    let descricao: String
    let ocorridoEm: Date
    let autorNome: String
    let lotes: [Lote]
    let notas: [NotaDeOcorrencia]
    let conclusao: String?
    let encerradaPorNome: String?
    let encerradaEm: Date?
    let pendente: Bool
}

@MainActor
extension Repositorio {

    /// Ocorrências da unidade, da mais recente para a mais antiga.
    func ocorrencias(daUnidade unidadeId: Id) -> [OcorrenciaNaTela] {
        let chave = unidadeId.valor
        let linhas = buscarModelos(
            OcorrenciaLocal.self, onde: #Predicate { $0.unidadeId == chave },
            ordenadoPor: [SortDescriptor(\.ocorridoEm, order: .reverse)]
        )
        var porId: [String: OcorrenciaNaTela.Lote] = [:]
        return linhas.compactMap { linha in
            guard let categoria = CategoriaDeOcorrencia(rawValue: linha.categoria) else { return nil }
            let lotes = linha.lotes.map { id -> OcorrenciaNaTela.Lote in
                if let conhecido = porId[id] { return conhecido }
                let achado = lote(Id(id)).map { OcorrenciaNaTela.Lote(id: id, codigo: $0.codigo, produto: $0.nomeDoProduto) }
                    ?? OcorrenciaNaTela.Lote(id: id, codigo: "Lote fora do aparelho", produto: "")
                porId[id] = achado
                return achado
            }
            return OcorrenciaNaTela(
                id: linha.identificador, categoria: categoria,
                situacao: SituacaoDaOcorrencia(rawValue: linha.situacao) ?? .aberta,
                descricao: linha.descricao, ocorridoEm: linha.ocorridoEm, autorNome: linha.autorNome,
                lotes: lotes, notas: linha.notas, conclusao: linha.conclusao,
                encerradaPorNome: linha.encerradaPorNome, encerradaEm: linha.encerradaEm, pendente: linha.pendente
            )
        }
    }

    /// A equipe com acesso à unidade registra, em qualquer módulo: o servidor
    /// libera ocorrência para todo vínculo ativo com a unidade.
    func podeRegistrarOcorrencia(em unidade: Id, autoria: Autoria) -> Bool {
        Modulo.allCases.contains { podeRegistrar(em: unidade, modulo: $0, autoria: autoria) }
    }

    /// Grava a ocorrência e enfileira o envio. O id nasce quando o formulário
    /// abre: um segundo toque em «Registrar» com o mesmo id não cria outra.
    func registrarOcorrencia(
        id: Id, unidadeId: Id, categoria: CategoriaDeOcorrencia?, descricao: String,
        ocorridoEm: Date, lotes: [String], autoria: Autoria
    ) throws {
        guard podeRegistrarOcorrencia(em: unidadeId, autoria: autoria) else {
            throw RecusaNoAparelho(mensagem: "Seu acesso não permite registrar ocorrência nesta unidade.")
        }
        let ocorridoMs = Int64((ocorridoEm.timeIntervalSince1970 * 1000).rounded())
        let agoraMs = Int64((autoria.em.timeIntervalSince1970 * 1000).rounded())
        if let motivo = RegraDaOcorrencia.erroNoRegistro(categoria: categoria?.rawValue, descricao: descricao,
                                                         ocorridoEmMillis: ocorridoMs, agoraMillis: agoraMs, lotes: lotes) {
            throw RecusaNoAparelho(mensagem: RegraDaOcorrencia.mensagem(motivo))
        }
        guard let categoria else { return }
        let chave = id.valor
        // Toque repetido no mesmo formulário: a ocorrência já está na fila.
        guard primeiroModelo(OcorrenciaLocal.self, onde: #Predicate { $0.identificador == chave }) == nil else { return }
        let texto = descricao.trimmingCharacters(in: .whitespacesAndNewlines)
        contexto.insert(OcorrenciaLocal(
            identificador: chave, unidadeId: unidadeId.valor, categoria: categoria.rawValue, descricao: texto,
            ocorridoEm: ocorridoEm, registradoEm: autoria.em, autorId: autoria.profissionalId.valor,
            autorNome: autoria.nome, situacao: SituacaoDaOcorrencia.aberta.rawValue,
            lotesJson: ImportadorDeSnapshot.json(lotes), pendente: true
        ))
        let corpo: [String: Any] = [
            "id": chave, "unidadeId": unidadeId.valor, "categoria": categoria.rawValue, "descricao": texto,
            "ocorridoEmMillis": ocorridoMs, "registradoEmMillis": agoraMs,
            "situacao": SituacaoDaOcorrencia.aberta.rawValue, "lotesIds": lotes,
            "autorId": autoria.profissionalId.valor, "autorNome": autoria.nome
        ]
        let nomeDaUnidade = unidade(unidadeId)?.nome ?? "Unidade"
        registrar(
            entidade: .ocorrencia, registroId: id, tipo: .criacao, acao: .criacao,
            descricao: "Ocorrência registrada: \(categoria.rotulo) · \(nomeDaUnidade)",
            corpo: ImportadorDeSnapshot.json(corpo), autoria: autoria, unidadeId: unidadeId,
            valorNovo: categoria.rotulo
        )
    }

    func acrescentarNota(naOcorrencia id: Id, texto: String, autoria: Autoria) throws {
        let atual = try ocorrenciaLocal(id)
        guard podeRegistrarOcorrencia(em: Id(atual.unidadeId), autoria: autoria) else {
            throw RecusaNoAparelho(mensagem: "Seu acesso não permite registrar ocorrência nesta unidade.")
        }
        guard atual.situacao != SituacaoDaOcorrencia.encerrada.rawValue else {
            throw RecusaNoAparelho(mensagem: RegraDaOcorrencia.mensagem("OCORRENCIA_ENCERRADA"))
        }
        guard RegraDaOcorrencia.notaValida(texto) else { throw RecusaNoAparelho(mensagem: "Escreva a nota antes de salvar.") }
        alterar(atual, autoria: autoria, nota: texto.trimmingCharacters(in: .whitespacesAndNewlines), situacao: nil,
                conclusao: nil, descricaoDaTrilha: "Nota na ocorrência")
    }

    /// Só a gestão (responsável técnica e nutricionista) muda a situação.
    func mudarSituacao(daOcorrencia id: Id, para depois: SituacaoDaOcorrencia, conclusao: String?, autoria: Autoria) throws {
        let atual = try ocorrenciaLocal(id)
        guard podeRegistrar(em: Id(atual.unidadeId), modulo: .visitas, autoria: autoria, tecnico: true) else {
            throw RecusaNoAparelho(mensagem: RegraDaOcorrencia.mensagem("SEM_PERMISSAO"))
        }
        let antes = SituacaoDaOcorrencia(rawValue: atual.situacao) ?? .aberta
        if let motivo = RegraDaOcorrencia.erroNaMudanca(antes: antes, depois: depois, gestao: true, conclusao: conclusao) {
            throw RecusaNoAparelho(mensagem: RegraDaOcorrencia.mensagem(motivo))
        }
        let limpa = conclusao?.trimmingCharacters(in: .whitespacesAndNewlines)
        alterar(atual, autoria: autoria, nota: nil, situacao: depois, conclusao: depois == .encerrada ? limpa : nil,
                descricaoDaTrilha: "Ocorrência: \(antes.rotulo) → \(depois.rotulo)", anterior: antes)
    }

    private func ocorrenciaLocal(_ id: Id) throws -> OcorrenciaLocal {
        let chave = id.valor
        guard let linha = primeiroModelo(OcorrenciaLocal.self, onde: #Predicate { $0.identificador == chave }) else {
            throw RecusaNoAparelho(mensagem: "Ocorrência não encontrada no aparelho.")
        }
        return linha
    }

    /// Atualização esparsa: só o que muda sobe. A nota fica visível no aparelho
    /// marcada como pendente até o snapshot trazer a versão do servidor.
    private func alterar(
        _ atual: OcorrenciaLocal, autoria: Autoria, nota: String?, situacao: SituacaoDaOcorrencia?,
        conclusao: String?, descricaoDaTrilha: String, anterior: SituacaoDaOcorrencia? = nil
    ) {
        let agoraMs = Int64((autoria.em.timeIntervalSince1970 * 1000).rounded())
        var notaLocal: [String: Any] = [
            "id": Id.novo().valor, "emMillis": agoraMs, "autorId": autoria.profissionalId.valor,
            "autorNome": autoria.nome, "pendente": true
        ]
        if let nota { notaLocal["texto"] = nota }
        if let situacao { notaLocal["situacao"] = situacao.rawValue; notaLocal["situacaoAnterior"] = atual.situacao }
        var notas = (try? JSONSerialization.jsonObject(with: Data(atual.notasJson.utf8)) as? [[String: Any]]) ?? []
        notas.append(notaLocal)
        atual.notasJson = ImportadorDeSnapshot.json(notas)
        if let situacao { atual.situacao = situacao.rawValue }
        if situacao == .encerrada {
            atual.conclusao = conclusao
            atual.encerradaPorNome = autoria.nome
            atual.encerradaEm = autoria.em
        }
        atual.pendente = true

        var corpo: [String: Any] = ["id": atual.identificador, "unidadeId": atual.unidadeId]
        if let nota { corpo["novaNota"] = nota }
        if let situacao { corpo["situacao"] = situacao.rawValue }
        if let conclusao { corpo["conclusao"] = conclusao }
        registrar(
            entidade: .ocorrencia, registroId: Id(atual.identificador), tipo: .atualizacao, acao: .alteracao,
            descricao: descricaoDaTrilha, corpo: ImportadorDeSnapshot.json(corpo), autoria: autoria,
            unidadeId: Id(atual.unidadeId), valorAnterior: anterior?.rotulo, valorNovo: situacao?.rotulo ?? nota
        )
    }
}

extension ImportadorDeSnapshot {

    /// Ocorrência do servidor: autoridade sobre situação, notas e encerramento.
    static func ocorrencia(id: String, unidade: String, _ b: [String: Any]) throws -> OcorrenciaLocal {
        let categoria = try exigir(b, "categoria")
        guard CategoriaDeOcorrencia(rawValue: categoria) != nil else { throw Falha.campo("categoria") }
        let situacao = texto(b, "situacao") ?? SituacaoDaOcorrencia.aberta.rawValue
        guard SituacaoDaOcorrencia(rawValue: situacao) != nil else { throw Falha.campo("situacao") }
        let lotes = (b["lotesIds"] as? [Any] ?? []).compactMap { $0 as? String }.map { Id($0).valor }
        return OcorrenciaLocal(
            identificador: id, unidadeId: unidade, categoria: categoria, descricao: try exigir(b, "descricao"),
            ocorridoEm: try data(b, "ocorridoEmMillis"),
            registradoEm: try dataOpcional(b, "registradoEmMillis") ?? data(b, "ocorridoEmMillis"),
            autorId: texto(b, "autorId") ?? "", autorNome: texto(b, "autorNome") ?? "Equipe",
            situacao: situacao, lotesJson: json(lotes), notasJson: json(b["notas"] as? [Any] ?? []),
            conclusao: texto(b, "conclusao"), encerradaPorNome: texto(b, "encerradaPorNome"),
            encerradaEm: try dataOpcional(b, "encerradaEmMillis"), pendente: false
        )
    }

    /// Ciclo da ação corretiva e 5W2H, como o servidor devolve. Campo ausente
    /// fica vazio: apontamento antigo continua legível como ação pendente.
    static func lerCicloDaAcao(_ b: [String: Any], em linha: NaoConformidadeLocal) throws {
        linha.acaoCorretiva = texto(b, "acaoCorretiva")
        linha.situacaoAcao = texto(b, "situacaoAcao").flatMap { SituacaoDaAcaoCorretiva(rawValue: $0)?.rawValue }
        linha.execucaoDescricao = texto(b, "execucaoDescricao")
        linha.execucaoEm = try dataOpcional(b, "execucaoEmMillis")
        linha.resultadoEficacia = texto(b, "resultadoEficacia").flatMap { ResultadoDaEficacia(rawValue: $0)?.rawValue }
        linha.verificacaoDescricao = texto(b, "verificacaoDescricao")
        linha.verificacaoEm = try dataOpcional(b, "verificacaoEmMillis")
        linha.porQue = texto(b, "porQue")
        linha.onde = texto(b, "onde")
        linha.como = texto(b, "como")
        linha.custoEstimadoCentavos = (b["custoEstimadoCentavos"] as? NSNumber)?.intValue
    }

    /// A versão de cada modelo no servidor, base da detecção de conflito quando
    /// o aparelho altera um rascunho. Modelo com alteração pendente fica como está.
    static func registrarVersoesDosRoteiros(_ linhas: [[String: Any]]?, em contexto: ModelContext, pendentes: Set<String>) throws {
        for linha in linhas ?? [] {
            guard let id = texto(linha, "id"), let versao = linha["versao"] as? Int, versao > 0 else { continue }
            let chave = "roteiro:" + Id(id).valor
            guard !pendentes.contains(chave) else { continue }
            if let velha = try contexto.fetch(FetchDescriptor<VersaoDeRegistroLocal>(predicate: #Predicate { $0.chave == chave })).first {
                velha.versao = versao
            } else {
                contexto.insert(VersaoDeRegistroLocal(chave: chave, versao: versao))
            }
        }
    }
}
