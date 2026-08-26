import Foundation
import SwiftData
import SaniflowKit

/// Escrita e leitura do banco local.
///
/// Todo registro passa por aqui em vez de a tela falar direto com o
/// `ModelContext`. Assim gravar um registro, enfileirar o envio e registrar a
/// trilha viram um gesto só — e não há caminho no aplicativo que grave sem deixar
/// rastro, que é justamente o que sustenta a promessa de trilha sem edição
/// retroativa.
@MainActor
final class Repositorio {

    let contexto: ModelContext

    init(contexto: ModelContext) {
        self.contexto = contexto
    }

    // MARK: - Auditoria

    /// Grava a alteração na fila de saída e o evento na trilha, na mesma operação.
    func registrar(
        entidade: Entidade,
        registroId: Id,
        tipo: TipoDeAlteracao,
        acao: AcaoDeTrilha,
        descricao: String,
        corpo: String,
        autoria: Autoria,
        unidadeId: Id? = nil,
        valorAnterior: String? = nil,
        valorNovo: String? = nil
    ) {
        contexto.insert(
            AlteracaoPendenteLocal(
                identificador: Id.novo().valor,
                entidade: entidade.rawValue,
                registroId: registroId.valor,
                tipo: tipo.rawValue,
                corpo: corpo,
                criadaEm: autoria.em,
                autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome
            )
        )
        contexto.insert(
            EventoDeTrilhaLocal(
                identificador: Id.novo().valor,
                unidadeId: unidadeId?.valor,
                entidade: entidade.rawValue,
                registroId: registroId.valor,
                acao: acao.rawValue,
                descricao: descricao,
                autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome,
                autorRegistro: autoria.registroProfissional,
                latitude: autoria.onde?.latitude,
                longitude: autoria.onde?.longitude,
                valorAnterior: valorAnterior,
                valorNovo: valorNovo,
                registradoEm: autoria.em
            )
        )
        salvar()
    }

    /// Evento que não gera envio: impressão e exportação não alteram registro, mas
    /// precisam aparecer na trilha.
    func apenasTrilha(
        entidade: Entidade,
        registroId: Id,
        acao: AcaoDeTrilha,
        descricao: String,
        autoria: Autoria,
        unidadeId: Id? = nil,
        valorNovo: String? = nil
    ) {
        contexto.insert(
            EventoDeTrilhaLocal(
                identificador: Id.novo().valor,
                unidadeId: unidadeId?.valor,
                entidade: entidade.rawValue,
                registroId: registroId.valor,
                acao: acao.rawValue,
                descricao: descricao,
                autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome,
                autorRegistro: autoria.registroProfissional,
                latitude: autoria.onde?.latitude,
                longitude: autoria.onde?.longitude,
                valorNovo: valorNovo,
                registradoEm: autoria.em
            )
        )
        salvar()
    }

    func salvar() {
        do {
            try contexto.save()
        } catch {
            // Falha de gravação local é grave: significa registro de campo
            // perdido. Sobe como erro visível em vez de sumir no log.
            assertionFailure("Falha ao gravar no banco local: \(error)")
        }
    }

    // MARK: - Consultas

    func unidades() -> [Unidade] {
        buscarModelos(UnidadeLocal.self, ordenadoPor: [SortDescriptor(\.nome)])
            .filter(\.ativa)
            .map(\.dominio)
    }

    func unidade(_ id: Id) -> Unidade? {
        primeiroModelo(UnidadeLocal.self, onde: #Predicate { $0.identificador == id.valor })?.dominio
    }

    func produtos(daUnidade unidadeId: Id) -> [Produto] {
        let chave = unidadeId.valor
        return buscarModelos(
            ProdutoLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.ativo },
            ordenadoPor: [SortDescriptor(\.nome)]
        ).map(\.dominio)
    }

    func produto(_ id: Id) -> Produto? {
        primeiroModelo(ProdutoLocal.self, onde: #Predicate { $0.identificador == id.valor })?.dominio
    }

    func equipamentos(daUnidade unidadeId: Id) -> [Equipamento] {
        let chave = unidadeId.valor
        return buscarModelos(
            EquipamentoLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.ativo },
            ordenadoPor: [SortDescriptor(\.nome)]
        ).compactMap(\.dominio)
    }

    func lotesAtivos(daUnidade unidadeId: Id) -> [Lote] {
        let chave = unidadeId.valor
        return buscarModelos(
            LoteLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.baixaEm == nil },
            ordenadoPor: [SortDescriptor(\.venceEm)]
        ).map(\.dominio)
    }

    func lote(_ id: Id) -> Lote? {
        primeiroModelo(LoteLocal.self, onde: #Predicate { $0.identificador == id.valor })?.dominio
    }

    func movimentos(doLote loteId: Id) -> [MovimentoDeLote] {
        let chave = loteId.valor
        return buscarModelos(
            MovimentoLocal.self,
            onde: #Predicate { $0.loteId == chave },
            ordenadoPor: [SortDescriptor(\.em)]
        ).map(\.dominio)
    }

    func medicoes(daUnidade unidadeId: Id, em dia: Date) -> [MedicaoDeTemperatura] {
        let chave = unidadeId.valor
        let calendario = Calendar.brasileiro
        let inicio = calendario.startOfDay(for: dia)
        let fim = calendario.date(byAdding: .day, value: 1, to: inicio) ?? dia

        return buscarModelos(
            MedicaoLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.em >= inicio && $0.em < fim },
            ordenadoPor: [SortDescriptor(\.em, order: .reverse)]
        ).compactMap(\.dominio)
    }

    func resfriamentosAtivos(daUnidade unidadeId: Id) -> [Resfriamento] {
        let chave = unidadeId.valor
        return buscarModelos(
            ResfriamentoLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.concluidoEm == nil },
            ordenadoPor: [SortDescriptor(\.iniciadoEm)]
        ).map(\.dominio)
    }

    func visitas(daUnidade unidadeId: Id) -> [Visita] {
        let chave = unidadeId.valor
        return buscarModelos(
            VisitaLocal.self,
            onde: #Predicate { $0.unidadeId == chave },
            ordenadoPor: [SortDescriptor(\.iniciadaEm, order: .reverse)]
        ).map(\.dominio)
    }

    func visita(_ id: Id) -> VisitaLocal? {
        primeiroModelo(VisitaLocal.self, onde: #Predicate { $0.identificador == id.valor })
    }

    func roteiro(_ id: Id) -> Roteiro? {
        primeiroModelo(RoteiroLocal.self, onde: #Predicate { $0.identificador == id.valor })?.dominio
    }

    func naoConformidadesAbertas(daUnidade unidadeId: Id) -> [NaoConformidade] {
        let chave = unidadeId.valor
        return buscarModelos(
            NaoConformidadeLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.fechadaEm == nil },
            ordenadoPor: [SortDescriptor(\.prazo)]
        ).map(\.dominio)
    }

    func documentos(daUnidade unidadeId: Id) -> [Documento] {
        let chave = unidadeId.valor
        return buscarModelos(DocumentoLocal.self, onde: #Predicate { $0.unidadeId == chave })
            .map(\.dominio)
    }

    func compromissos(doProfissional profissionalId: Id, entre inicio: Date, e fim: Date) -> [Compromisso] {
        let chave = profissionalId.valor
        return buscarModelos(
            CompromissoLocal.self,
            onde: #Predicate { $0.profissionalId == chave && $0.quando >= inicio && $0.quando < fim },
            ordenadoPor: [SortDescriptor(\.quando)]
        ).map(\.dominio)
    }

    func fichas(daUnidade unidadeId: Id) -> [FichaTecnica] {
        let chave = unidadeId.valor
        return buscarModelos(
            FichaLocal.self,
            onde: #Predicate { $0.unidadeId == chave },
            ordenadoPor: [SortDescriptor(\.nome)]
        ).compactMap(\.dominio)
    }

    func insumos(daUnidade unidadeId: Id) -> [Id: Insumo] {
        let chave = unidadeId.valor
        let lista = buscarModelos(InsumoLocal.self, onde: #Predicate { $0.unidadeId == chave })
            .compactMap(\.dominio)
        return Dictionary(uniqueKeysWithValues: lista.map { ($0.id, $0) })
    }

    /// Ficha com custo e composição já resolvidos.
    ///
    /// Combina a ficha com os insumos porque o custo por porção muda quando o
    /// preço do insumo muda, sem ninguém tocar na ficha. É a amarração que o site
    /// promete: mudou um ingrediente, o custo e o rótulo se atualizam.
    func fichaCalculada(_ fichaId: Id, unidadeId: Id) -> FichaCalculada? {
        guard let ficha = primeiroModelo(
            FichaLocal.self, onde: #Predicate { $0.identificador == fichaId.valor }
        )?.dominio else { return nil }
        return FichaCalculada(ficha: ficha, insumos: insumos(daUnidade: unidadeId))
    }

    func impressoras() -> [ImpressoraLocal] {
        buscarModelos(ImpressoraLocal.self, ordenadoPor: [SortDescriptor(\.nome)])
    }

    func impressoraPadrao() -> ImpressoraLocal? {
        impressoras().first { $0.padrao } ?? impressoras().first
    }

    func trabalho(_ id: Id) -> TrabalhoDeImpressaoLocal? {
        primeiroModelo(TrabalhoDeImpressaoLocal.self, onde: #Predicate { $0.identificador == id.valor })
    }

    func alteracoesPendentes() -> [AlteracaoPendente] {
        buscarModelos(AlteracaoPendenteLocal.self, ordenadoPor: [SortDescriptor(\.criadaEm)])
            .map(\.dominio)
    }

    func trilha(daUnidade unidadeId: Id, entre inicio: Date, e fim: Date) -> [EventoDeTrilha] {
        let chave = unidadeId.valor
        return buscarModelos(
            EventoDeTrilhaLocal.self,
            onde: #Predicate {
                $0.unidadeId == chave && $0.registradoEm >= inicio && $0.registradoEm < fim
            },
            ordenadoPor: [SortDescriptor(\.registradoEm)]
        ).map(\.dominio)
    }

    // MARK: - Resumo

    /// O resumo que abre o aplicativo.
    ///
    /// Reúne cinco consultas locais e devolve a fila de ações. Fica aqui e não na
    /// tela porque a mesma composição alimenta a Live Activity e o widget — e as
    /// três precisam concordar sobre o que é urgente.
    func resumo(daUnidade unidadeId: Id, nome: String, agora: Date = .now) -> ResumoDaUnidade {
        ResumoDaUnidade.montar(
            unidadeId: unidadeId,
            nomeDaUnidade: nome,
            lotes: lotesAtivos(daUnidade: unidadeId),
            equipamentos: equipamentos(daUnidade: unidadeId),
            medicoesDeHoje: medicoes(daUnidade: unidadeId, em: agora),
            naoConformidadesAbertas: naoConformidadesAbertas(daUnidade: unidadeId),
            documentos: documentos(daUnidade: unidadeId),
            ultimoScore: scoreDaUltimaVisita(daUnidade: unidadeId),
            agora: agora
        )
    }

    /// Score da última visita encerrada, usado como comparação da próxima.
    ///
    /// É recalculado das respostas em vez de lido de uma coluna: se o roteiro
    /// mudou entre as duas visitas, comparar percentuais de denominadores
    /// diferentes daria uma variação que não aconteceu.
    func scoreDaUltimaVisita(daUnidade unidadeId: Id) -> ScoreDeConformidade? {
        let chave = unidadeId.valor
        guard let ultima = buscarModelos(
            VisitaLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.encerradaEm != nil },
            ordenadoPor: [SortDescriptor(\.encerradaEm, order: .reverse)]
        ).first,
            let roteiro = roteiro(Id(ultima.roteiroId))
        else { return nil }

        return ScoreDeConformidade.de(visita: ultima.dominio, roteiro: roteiro)
    }

}
