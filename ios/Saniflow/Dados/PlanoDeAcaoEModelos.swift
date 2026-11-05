import Foundation
import SwiftData
import SaniflowKit

/// Plano de ação e modelos de visita: as escritas da responsável técnica e da
/// nutricionista que o Android já fazia. Mesmos corpos do Android
/// (`RepositorioDeVisitas` e `RepositorioDeModelos`), para o servidor receber o
/// mesmo contrato dos dois aparelhos.
@MainActor
extension Repositorio {

    // MARK: - Plano de ação

    /// Todos os apontamentos da unidade, abertos e encerrados.
    func todasAsNaoConformidades(daUnidade unidadeId: Id) -> [NaoConformidade] {
        let chave = unidadeId.valor
        return FiltroDoPlano.ordenar(buscarModelos(
            NaoConformidadeLocal.self, onde: #Predicate { $0.unidadeId == chave }
        ).map(\.dominio))
    }

    /// Atribuir e registrar execução pedem o módulo de visitas na unidade.
    func podeAtualizarAcao(em unidade: Id, autoria: Autoria) -> Bool {
        podeRegistrar(em: unidade, modulo: .visitas, autoria: autoria)
    }

    /// Verificar eficácia e excluir apontamento são da gestão técnica.
    func podeVerificarAcao(em unidade: Id, autoria: Autoria) -> Bool {
        podeRegistrar(em: unidade, modulo: .visitas, autoria: autoria, tecnico: true)
    }

    func atribuirAcaoCorretiva(
        apontamentoId: Id, unidadeId: Id, descricao: String, responsavel: String, prazo: Date,
        detalhes: Acao5W2H.Detalhes = Acao5W2H.Detalhes(), podeInformarCusto: Bool, autoria: Autoria
    ) throws {
        guard podeAtualizarAcao(em: unidadeId, autoria: autoria) else { throw semPermissao }
        let acao = descricao.trimmingCharacters(in: .whitespacesAndNewlines)
        let dono = responsavel.trimmingCharacters(in: .whitespacesAndNewlines)
        let w = detalhes.normalizado()
        guard (4...2000).contains(acao.count) else { throw RecusaNoAparelho(mensagem: "Descreva a ação corretiva com pelo menos 4 caracteres.") }
        guard (3...160).contains(dono.count) else { throw RecusaNoAparelho(mensagem: "Informe quem vai executar a correção.") }
        if let problema = w.problema() { throw RecusaNoAparelho(mensagem: problema) }
        // Custo é campo financeiro: o servidor só aceita da gestão.
        if w.custoEstimadoCentavos != nil, !podeInformarCusto {
            throw RecusaNoAparelho(mensagem: "Só a responsável técnica ou a nutricionista informa o custo estimado.")
        }
        let linha = try apontamentoAberto(apontamentoId, unidadeId: unidadeId)
        guard (linha.situacaoAcao.flatMap(SituacaoDaAcaoCorretiva.init(rawValue:)) ?? .pendente) == .pendente else {
            throw RecusaNoAparelho(mensagem: "A ação já foi iniciada ou concluída.")
        }
        linha.acaoCorretiva = acao
        linha.responsavel = dono
        linha.prazo = prazo
        linha.situacaoAcao = SituacaoDaAcaoCorretiva.emAndamento.rawValue
        linha.porQue = w.porQue
        linha.onde = w.onde
        linha.como = w.como
        if podeInformarCusto { linha.custoEstimadoCentavos = w.custoEstimadoCentavos.map { Int($0) } }

        var corpo: [String: Any] = [
            "unidadeId": unidadeId.valor, "acaoCorretiva": acao, "responsavel": dono,
            "prazoIso": Self.prazoCivil(prazo), "situacaoAcao": SituacaoDaAcaoCorretiva.emAndamento.rawValue
        ]
        if let v = w.porQue { corpo["porQue"] = v }
        if let v = w.onde { corpo["onde"] = v }
        if let v = w.como { corpo["como"] = v }
        // Sem permissão de custo o campo não vai, e o valor da gestão continua no servidor.
        if podeInformarCusto, let v = w.custoEstimadoCentavos { corpo["custoEstimadoCentavos"] = v }
        registrar(
            entidade: .naoConformidade, registroId: apontamentoId, tipo: .atualizacao, acao: .alteracao,
            descricao: "Ação corretiva atribuída", corpo: ImportadorDeSnapshot.json(corpo), autoria: autoria,
            unidadeId: unidadeId, valorNovo: acao
        )
    }

    func registrarExecucaoDaAcao(apontamentoId: Id, unidadeId: Id, descricao: String, autoria: Autoria) throws {
        guard podeAtualizarAcao(em: unidadeId, autoria: autoria) else { throw semPermissao }
        let execucao = descricao.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (4...2000).contains(execucao.count) else { throw RecusaNoAparelho(mensagem: "Descreva a correção realizada.") }
        let linha = try apontamentoAberto(apontamentoId, unidadeId: unidadeId)
        guard linha.situacaoAcao == SituacaoDaAcaoCorretiva.emAndamento.rawValue else {
            throw RecusaNoAparelho(mensagem: "Esta ação não está na etapa de execução. Atualize os dados e tente novamente.")
        }
        linha.execucaoDescricao = execucao
        linha.execucaoEm = autoria.em
        linha.situacaoAcao = SituacaoDaAcaoCorretiva.emVerificacao.rawValue
        let corpo: [String: Any] = [
            "unidadeId": unidadeId.valor, "execucaoDescricao": execucao,
            "execucaoEmMillis": Self.emMillis(autoria.em), "situacaoAcao": SituacaoDaAcaoCorretiva.emVerificacao.rawValue
        ]
        registrar(
            entidade: .naoConformidade, registroId: apontamentoId, tipo: .atualizacao, acao: .alteracao,
            descricao: "Execução enviada para verificação de eficácia", corpo: ImportadorDeSnapshot.json(corpo),
            autoria: autoria, unidadeId: unidadeId, valorNovo: execucao
        )
    }

    func verificarEficaciaDaAcao(apontamentoId: Id, unidadeId: Id, eficaz: Bool, evidencia: String, autoria: Autoria) throws {
        guard podeVerificarAcao(em: unidadeId, autoria: autoria) else { throw semPermissao }
        let nota = evidencia.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (4...2000).contains(nota.count) else { throw RecusaNoAparelho(mensagem: "Descreva como a eficácia foi verificada.") }
        let linha = try apontamentoAberto(apontamentoId, unidadeId: unidadeId)
        guard linha.situacaoAcao == SituacaoDaAcaoCorretiva.emVerificacao.rawValue else {
            throw RecusaNoAparelho(mensagem: "Esta ação ainda não aguarda verificação. Atualize os dados e tente novamente.")
        }
        let resultado: ResultadoDaEficacia = eficaz ? .eficaz : .naoEficaz
        let situacao: SituacaoDaAcaoCorretiva = eficaz ? .concluida : .emAndamento
        linha.resultadoEficacia = resultado.rawValue
        linha.verificacaoDescricao = nota
        linha.verificacaoEm = autoria.em
        linha.situacaoAcao = situacao.rawValue
        if eficaz { linha.fechadaEm = autoria.em }
        var corpo: [String: Any] = [
            "unidadeId": unidadeId.valor, "resultadoEficacia": resultado.rawValue, "verificacaoDescricao": nota,
            "verificacaoEmMillis": Self.emMillis(autoria.em), "situacaoAcao": situacao.rawValue, "fechada": eficaz
        ]
        corpo["fechadaEmMillis"] = eficaz ? (Self.emMillis(autoria.em) as Any) : NSNull()
        registrar(
            entidade: .naoConformidade, registroId: apontamentoId, tipo: .atualizacao, acao: .alteracao,
            descricao: eficaz ? "Eficácia confirmada; não conformidade concluída" : "Ação devolvida para nova execução",
            corpo: ImportadorDeSnapshot.json(corpo), autoria: autoria, unidadeId: unidadeId,
            valorNovo: "\(resultado.rotulo): \(nota)"
        )
    }

    /// Só para apontamento lançado por engano. Sai do plano e fica na trilha.
    func excluirApontamento(_ apontamentoId: Id, autoria: Autoria) throws {
        let chave = apontamentoId.valor
        guard let linha = primeiroModelo(NaoConformidadeLocal.self, onde: #Predicate { $0.identificador == chave }) else {
            throw RecusaNoAparelho(mensagem: "Este apontamento não está mais disponível.")
        }
        let unidadeId = Id(linha.unidadeId)
        guard podeVerificarAcao(em: unidadeId, autoria: autoria) else { throw semPermissao }
        let descricao = linha.descricao
        let corpo: [String: Any] = ["unidadeId": linha.unidadeId, "visitaId": linha.visita?.identificador ?? ""]
        linha.visita?.naoConformidades.removeAll { $0.identificador == chave }
        contexto.delete(linha)
        registrar(
            entidade: .naoConformidade, registroId: apontamentoId, tipo: .exclusao, acao: .alteracao,
            descricao: "Apontamento excluído · \(descricao.prefix(80))", corpo: ImportadorDeSnapshot.json(corpo),
            autoria: autoria, unidadeId: unidadeId, valorAnterior: descricao
        )
    }

    private var semPermissao: RecusaNoAparelho {
        RecusaNoAparelho(mensagem: "Seu acesso não permite atualizar o plano de ação desta unidade.")
    }

    private func apontamentoAberto(_ id: Id, unidadeId: Id) throws -> NaoConformidadeLocal {
        let chave = id.valor
        guard let linha = primeiroModelo(NaoConformidadeLocal.self, onde: #Predicate { $0.identificador == chave }) else {
            throw RecusaNoAparelho(mensagem: "Esta não conformidade não está disponível neste aparelho.")
        }
        guard linha.unidadeId == unidadeId.valor, linha.fechadaEm == nil else {
            throw RecusaNoAparelho(mensagem: "A não conformidade não está aberta nesta unidade.")
        }
        return linha
    }

    static func emMillis(_ data: Date) -> Int64 { Int64((data.timeIntervalSince1970 * 1000).rounded()) }

    /// `2026-11-05`, no calendário brasileiro: o prazo é data civil, sem hora.
    static func prazoCivil(_ data: Date) -> String {
        let p = Calendar.brasileiro.dateComponents([.year, .month, .day], from: data)
        return String(format: "%04d-%02d-%02d", p.year ?? 0, p.month ?? 0, p.day ?? 0)
    }

    // MARK: - Modelos de visita

    enum ResultadoDoModelo: Equatable {
        case salvo(Roteiro)
        case semPermissao
        case invalido([String])
    }

    /// Todos os modelos no aparelho, de qualquer situação. A RDC 216 sempre está.
    func todosOsModelos() -> [Roteiro] {
        var todos = buscarModelos(RoteiroLocal.self).map(\.dominio)
        if !todos.contains(where: { $0.id.valor == RoteiroRdc216.id }) { todos.append(RoteiroRdc216.roteiro()) }
        return todos
    }

    /// Alteração do modelo ainda na fila: a tela avisa em vez de prometer o que o servidor não viu.
    func modeloAguardaEnvio(_ id: Id) -> Bool {
        alteracoesPendentes().contains { $0.entidade == .roteiro && $0.registroId == id }
    }

    /// O modelo vale para a organização; pede o perfil técnico, como as fichas.
    func podeGerirModelos(unidadeId: Id?, autoria: Autoria) -> Bool {
        guard let unidadeId else { return false }
        return podeRegistrar(em: unidadeId, modulo: .visitas, autoria: autoria, tecnico: true)
    }

    /// Grava um rascunho, novo ou existente, ou publica direto. Rascunho já
    /// salvo continua com o mesmo id; nova versão e cópia nascem com id próprio.
    func salvarModelo(_ rascunho: RascunhoDeRoteiro, publicar: Bool, unidadeId: Id?, autoria: Autoria) -> ResultadoDoModelo {
        guard podeGerirModelos(unidadeId: unidadeId, autoria: autoria) else { return .semPermissao }
        let erros = ValidacaoDeRoteiro.validar(rascunho)
        guard erros.isEmpty else { return .invalido(erros.map(\.mensagem)) }
        guard let roteiro = ValidacaoDeRoteiro.converter(rascunho, situacao: publicar ? .publicado : .rascunho) else {
            return .invalido(["Não foi possível montar o modelo."])
        }
        let chave = roteiro.id.valor
        let linha = primeiroModelo(RoteiroLocal.self, onde: #Predicate { $0.identificador == chave })
        let anterior = linha?.dominio
        if let motivo = RegrasDeModelo.conferirGravacao(rascunho, anterior: anterior, todos: todosOsModelos()) {
            return .invalido([motivo])
        }
        gravar(roteiro, em: linha)
        let criacao = anterior == nil
        registrar(
            entidade: .roteiro, registroId: roteiro.id, tipo: criacao ? .criacao : .atualizacao,
            acao: criacao ? .criacao : .alteracao,
            descricao: roteiro.versao > 1 && criacao
                ? "Nova versão do modelo de visita: \(roteiro.nome) · versão \(roteiro.versao)"
                : (criacao ? "Modelo de visita criado: \(roteiro.nome)" : "Modelo de visita alterado: \(roteiro.nome)"),
            corpo: CorpoDoRoteiro.texto(roteiro, unidadeId: unidadeId), autoria: autoria, unidadeId: unidadeId,
            valorAnterior: anterior.map(Self.descreverModelo), valorNovo: Self.descreverModelo(roteiro)
        )
        return .salvo(roteiro)
    }

    /// Publicar, arquivar ou desarquivar. Itens e nome não mudam aqui.
    func mudarSituacaoDoModelo(_ id: Id, para: SituacaoDoRoteiro, unidadeId: Id?, autoria: Autoria) -> ResultadoDoModelo {
        guard podeGerirModelos(unidadeId: unidadeId, autoria: autoria) else { return .semPermissao }
        let chave = id.valor
        guard let linha = primeiroModelo(RoteiroLocal.self, onde: #Predicate { $0.identificador == chave }) else {
            return .invalido(["Este modelo não está mais disponível neste aparelho."])
        }
        let atual = linha.dominio
        if let motivo = RegrasDeModelo.conferirMudanca(atual, para: para) { return .invalido([motivo]) }
        let novo = Roteiro(
            id: atual.id, nome: atual.nome, segmento: atual.segmento, versao: atual.versao, itens: atual.itens,
            substituiVersao: atual.substituiVersao, origemId: atual.origemId, situacao: para, doSistema: atual.doSistema
        )
        gravar(novo, em: linha)
        registrar(
            entidade: .roteiro, registroId: id, tipo: .atualizacao, acao: .alteracao,
            descricao: "Modelo de visita \(para.rotulo.lowercased()): \(atual.nome)",
            corpo: CorpoDoRoteiro.texto(novo, unidadeId: unidadeId), autoria: autoria, unidadeId: unidadeId,
            valorAnterior: atual.situacao.rawValue, valorNovo: para.rawValue
        )
        return .salvo(novo)
    }

    private func gravar(_ roteiro: Roteiro, em existente: RoteiroLocal?) {
        let linha: RoteiroLocal
        if let existente {
            linha = existente
        } else {
            linha = RoteiroLocal(identificador: roteiro.id.valor, nome: roteiro.nome, versao: roteiro.versao, itensJson: "[]")
            contexto.insert(linha)
        }
        linha.nome = roteiro.nome
        linha.segmento = roteiro.segmento?.rawValue
        linha.versao = roteiro.versao
        linha.itensJson = Serializacao.texto(itens: roteiro.itens)
        linha.situacao = roteiro.situacao.rawValue
        linha.substituiVersao = roteiro.substituiVersao?.valor
        linha.origemId = roteiro.origemId?.valor
        linha.doSistema = roteiro.doSistema
    }

    static func descreverModelo(_ roteiro: Roteiro) -> String {
        "\(roteiro.nome) · versão \(roteiro.versao) · \(roteiro.situacao.rotulo.lowercased()) · \(roteiro.itens.count) itens"
    }
}
