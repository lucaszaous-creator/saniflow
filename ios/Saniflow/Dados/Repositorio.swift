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
    private let sessaoInformada: Sessao?
    let lerCredencial: () -> Credencial?
    let obterAparelho: () throws -> String
    var emDemonstracao: Bool { (sessaoInformada ?? Sessao()).emDemonstracao }

    init(contexto: ModelContext, sessao: Sessao? = nil,
         lerCredencial: @escaping () -> Credencial? = { Cofre().ler() },
         obterAparelho: @escaping () throws -> String = { try IdentidadeDoAparelho().obter() }) {
        self.contexto = contexto
        sessaoInformada = sessao
        self.lerCredencial = lerCredencial
        self.obterAparelho = obterAparelho
    }

    /// Verificação local antes da gravação. A API e o RLS conferem novamente ao enviar.
    func podeRegistrar(em unidade: Id, modulo: Modulo, autoria: Autoria, tecnico: Bool = false) -> Bool {
        let sessao = sessaoInformada ?? Sessao()
        guard sessao.autenticado, sessao.profissionalId == autoria.profissionalId, !sessao.perfil.somenteLeitura,
              self.unidade(unidade) != nil else { return false }
        let autor = autoria.profissionalId.valor
        guard let profissional = primeiroModelo(ProfissionalLocal.self, onde: #Predicate { $0.identificador == autor }),
              profissional.ativo else { return false }
        let perfil = Perfil.recebidoDaApi(profissional.perfil)
        guard !perfil.somenteLeitura else { return false }
        if tecnico, !perfil.conduzVisita || !sessao.perfil.conduzVisita { return false }
        if sessao.emDemonstracao { return true }
        guard lerCredencial()?.profissionalId == autor, profissional.unidades.contains(unidade.valor) else { return false }
        if perfil.conduzVisita { return true }
        guard let dados = profissional.modulosPorUnidadeJson.data(using: .utf8),
              let vinculos = try? JSONDecoder().decode([String: [String]].self, from: dados) else { return false }
        return vinculos[unidade.valor]?.contains(modulo.rawValue) == true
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
        let chaveDaVersao = ImportadorDeSnapshot.chave(entidade: entidade.rawValue, id: registroId.valor, corpo: corpo)
        let lida = primeiroModelo(VersaoDeRegistroLocal.self, onde: #Predicate { $0.chave == chaveDaVersao })?.versao
        let anteriores = buscarModelos(AlteracaoPendenteLocal.self, ordenadoPor: [SortDescriptor(\.criadaEm)]).filter {
            $0.entidade == entidade.rawValue && ImportadorDeSnapshot.chave(entidade: $0.entidade, id: $0.registroId, corpo: $0.corpo) == chaveDaVersao
        }
        let cadastro = [Entidade.unidade, .profissional, .produto, .equipamento, .local, .insumo, .fichaTecnica, .roteiro].contains(entidade)
        let versao = PlanejamentoDeVersao.proxima(tipo: tipo, cadastro: cadastro, versaoLida: lida, anteriores: anteriores)
        contexto.insert(
            AlteracaoPendenteLocal(
                identificador: Id.novo().valor,
                entidade: entidade.rawValue,
                registroId: registroId.valor,
                tipo: tipo.rawValue,
                corpo: corpo,
                criadaEm: autoria.em,
                autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome,
                versaoBase: versao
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
        let chave = id.valor
        return primeiroModelo(UnidadeLocal.self, onde: #Predicate { $0.identificador == chave })?.dominio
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
        let chave = id.valor
        return primeiroModelo(ProdutoLocal.self, onde: #Predicate { $0.identificador == chave })?.dominio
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
        let chave = id.valor
        return primeiroModelo(LoteLocal.self, onde: #Predicate { $0.identificador == chave })?.dominio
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
        let chave = id.valor
        return primeiroModelo(VisitaLocal.self, onde: #Predicate { $0.identificador == chave })
    }

    func roteiro(_ id: Id) -> Roteiro? {
        let chave = id.valor
        return primeiroModelo(RoteiroLocal.self, onde: #Predicate { $0.identificador == chave })?.dominio
            ?? (chave == RoteiroRdc216.id ? RoteiroRdc216.roteiro() : nil)
    }

    /// Modelos que podem abrir uma visita agora. Sem nada importado, a RDC 216.
    func modelosVigentes() -> [Roteiro] {
        let todos = ((try? contexto.fetch(FetchDescriptor<RoteiroLocal>())) ?? []).map(\.dominio)
        let vigentes = ModelosDeVisita.vigentes(todos.filter { !$0.itens.isEmpty })
        return vigentes.isEmpty ? [RoteiroRdc216.roteiro()] : vigentes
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
        let chave = fichaId.valor
        guard let ficha = primeiroModelo(
            FichaLocal.self, onde: #Predicate { $0.identificador == chave }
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
        let chave = id.valor
        return primeiroModelo(TrabalhoDeImpressaoLocal.self, onde: #Predicate { $0.identificador == chave })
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

    /// A carteira inteira, inclusive quem saiu.
    ///
    /// Diferente de `profissionais()`, que devolve só quem está ativo porque
    /// serve para escolher com quem entrar. A tela de equipe precisa de quem
    /// saiu: o relatório antigo continua assinado por essa pessoa, e sumir com
    /// ela da lista faz a assinatura parecer de alguém que nunca existiu.
    func carteira() -> [Profissional] {
        buscarModelos(ProfissionalLocal.self, ordenadoPor: [SortDescriptor(\.nome)])
            .map(\.dominio)
    }

    // MARK: - Documentos

    /// Pasta da unidade, ordenada por urgência.
    ///
    /// A ordenação e o filtro de versões substituídas ficam no núcleo, não aqui:
    /// a mesma pasta é montada no Android, e uma ordem diferente entre os dois
    /// aplicativos faria a mesma unidade parecer duas.
    func pastaDeDocumentos(daUnidade unidadeId: Id, hoje: Date = .now) -> [DocumentoNaLista] {
        PastaDaUnidade.montar(documentos(daUnidade: unidadeId), hoje: hoje)
    }

    /// Dossiê de inspeção do período.
    ///
    /// É o documento que o site promete entregar "em um clique" quando a
    /// fiscalização chega. Conta registros por seção e devolve o que faltou:
    /// dossiê com lacuna é pior que dossiê curto, porque a lacuna aparece na
    /// inspeção de qualquer forma.
    func dossie(
        daUnidade unidadeId: Id,
        nome: String,
        de inicio: Date,
        ate fim: Date,
        geradoPor: String,
        calendario: Calendar = .brasileiro
    ) -> DossieDeInspecao {
        let comeco = calendario.startOfDay(for: inicio)
        let termino = calendario.date(byAdding: .day, value: 1, to: calendario.startOfDay(for: fim)) ?? fim
        let chave = unidadeId.valor

        let lotes = buscarModelos(
            LoteLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.manipuladoEm >= comeco && $0.manipuladoEm < termino }
        )
        let medicoes = buscarModelos(
            MedicaoLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.em >= comeco && $0.em < termino }
        )
        let visitas = buscarModelos(
            VisitaLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.encerradaEm != nil }
        ).filter { ($0.encerradaEm ?? .distantPast) >= comeco }
        let apontamentos = naoConformidadesAbertas(daUnidade: unidadeId)
        let vigentes = pastaDeDocumentos(daUnidade: unidadeId, hoje: fim)
        let aRenovar = vigentes.filter(\.situacao.exigeAcao).count

        return DossieDeInspecao(
            unidadeId: unidadeId,
            nomeDaUnidade: nome,
            de: inicio,
            ate: fim,
            geradoEm: .now,
            geradoPor: geradoPor,
            secoes: [
                SecaoDoDossie(nome: "Etiquetas de manipulado", quantidade: lotes.count),
                SecaoDoDossie(
                    nome: "Baixas registradas",
                    quantidade: lotes.filter { $0.baixaEm != nil }.count,
                    observacao: "Toda baixa carrega motivo, quantidade e autoria."
                ),
                SecaoDoDossie(nome: "Medições de temperatura", quantidade: medicoes.count),
                SecaoDoDossie(nome: "Visitas técnicas encerradas", quantidade: visitas.count),
                SecaoDoDossie(
                    nome: "Não conformidades em aberto",
                    quantidade: apontamentos.count,
                    observacao: "Cada uma com prazo e responsável."
                ),
                SecaoDoDossie(
                    nome: "Documentos vigentes",
                    quantidade: vigentes.count,
                    observacao: aRenovar > 0 ? "\(aRenovar) exigem renovação." : nil
                )
            ],
            // A trilha completa é grande e não cabe na tela: o documento é
            // montado com o resumo, e a trilha inteira acompanha a exportação.
            trilha: []
        )
    }

    // MARK: - Perdas e comparativo

    /// Relatório de perdas do período.
    ///
    /// O recorte é por manipulação e não por baixa: a perda pertence ao mês em
    /// que o alimento foi produzido, senão um lote produzido em março e
    /// descartado em abril tornaria abril pior do que foi.
    func relatorioDePerdas(
        daUnidade unidadeId: Id,
        de inicio: Date,
        ate fim: Date,
        calendario: Calendar = .brasileiro
    ) -> RelatorioDePerdas {
        let comeco = calendario.startOfDay(for: inicio)
        let termino = calendario.date(byAdding: .day, value: 1, to: calendario.startOfDay(for: fim)) ?? fim
        let chave = unidadeId.valor
        let lotes = buscarModelos(
            LoteLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.manipuladoEm >= comeco && $0.manipuladoEm < termino }
        ).map(\.dominio)

        let partes = { (data: Date) -> String in
            let c = calendario.dateComponents([.day, .month], from: data)
            return String(format: "%02d/%02d", c.day ?? 0, c.month ?? 0)
        }
        return RelatorioDePerdas.de(lotes: lotes, periodo: "\(partes(inicio)) a \(partes(fim))")
    }

    /// As duas últimas visitas encerradas, comparadas.
    ///
    /// Devolve `nil` quando não há nenhuma visita encerrada — e não um
    /// comparativo vazio, que a tela teria de tratar como se fosse resultado.
    func comparativoDeVisitas(daUnidade unidadeId: Id) -> ComparativoDeVisitas? {
        let encerradas = visitasEncerradas(daUnidade: unidadeId, limite: 2)
        guard let ultima = encerradas.first,
              let roteiro = roteiro(ultima.roteiroId)
        else { return nil }

        return Comparativo.entre(
            anterior: encerradas.count > 1 ? encerradas[1] : nil,
            atual: ultima,
            roteiro: roteiro
        )
    }

    /// Série de conformidade das últimas visitas encerradas.
    func serieDeConformidade(daUnidade unidadeId: Id) -> [PontoDeConformidade] {
        let encerradas = visitasEncerradas(daUnidade: unidadeId, limite: Comparativo.pontosNoGrafico)
        guard let roteiro = encerradas.first.flatMap({ roteiro($0.roteiroId) }) else { return [] }
        return Comparativo.serie(encerradas, roteiro: roteiro)
    }

    /// Encerradas da unidade, da mais recente para a mais antiga.
    private func visitasEncerradas(daUnidade unidadeId: Id, limite: Int) -> [Visita] {
        let chave = unidadeId.valor
        return buscarModelos(
            VisitaLocal.self,
            onde: #Predicate { $0.unidadeId == chave && $0.encerradaEm != nil },
            ordenadoPor: [SortDescriptor(\.encerradaEm, order: .reverse)]
        ).prefix(limite).map(\.dominio)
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
