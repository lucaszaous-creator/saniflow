import Foundation
import SwiftData
import SaniflowKit

/// Leituras e gravações das telas de gestão: equipamentos, recolhimento,
/// insumos e alérgenos.
///
/// Espelha os pedaços de `RepositorioDeGestao.kt`, `RepositorioDeCadastro.kt` e
/// do `ModeloDeRecolhimento` do Android que o iOS ainda não tinha. Tudo lê do
/// banco local; o que grava passa por `registrar(...)`, com fila de envio e
/// trilha no mesmo gesto, como o resto do repositório.
extension Repositorio {

    // MARK: - Equipamentos

    /// Todos os equipamentos da unidade, ativos e inativos: a gestão precisa ver
    /// o inativo para reativar. A tela de temperaturas continua com os ativos.
    func equipamentosDaGestao(daUnidade unidadeId: Id) -> [Equipamento] {
        let chave = unidadeId.valor
        return buscarModelos(EquipamentoLocal.self, onde: #Predicate { $0.unidadeId == chave },
                             ordenadoPor: [SortDescriptor(\.nome)]).compactMap(\.dominio)
    }

    func equipamento(_ id: Id) -> Equipamento? {
        let chave = id.valor
        return primeiroModelo(EquipamentoLocal.self, onde: #Predicate { $0.identificador == chave })?.dominio
    }

    /// Leituras fora da faixa do equipamento nos últimos 14 dias, da mais nova
    /// para a mais antiga (até 10): o chamado pode citar a leitura que motivou.
    func leiturasForaDaFaixa(doEquipamento equipamentoId: Id, agora: Date = .now) -> [MedicaoDeTemperatura] {
        let chave = equipamentoId.valor
        let inicio = agora.addingTimeInterval(-14 * 86_400)
        return buscarModelos(MedicaoLocal.self, onde: #Predicate { $0.equipamentoId == chave && $0.em >= inicio && $0.em <= agora },
                             ordenadoPor: [SortDescriptor(\.em, order: .reverse)])
            .compactMap(\.dominio)
            .filter(\.desvio)
            .prefix(10)
            .map { $0 }
    }

    /// O que a tela de equipamento recebe de volta.
    enum ResultadoDoEquipamento: Equatable {
        case salvo(Equipamento)
        case semPermissao
        case invalido(String)
    }

    /// Validação do cadastro, a mesma do `RepositorioDeGestao.salvarEquipamento` do Android.
    nonisolated static func erroNoEquipamento(nome: String, minimo: Double?, maximo: Double?, turnos: Set<Turno>) -> String? {
        let limpo = nome.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (2...160).contains(limpo.count) else { return "Informe o nome do equipamento." }
        guard let minimo, let maximo else { return "Informe o mínimo e o máximo da faixa, em °C." }
        guard minimo.isFinite, maximo.isFinite, minimo <= maximo, minimo >= -100, maximo <= 300 else {
            return "Informe uma faixa válida, com mínimo menor ou igual ao máximo."
        }
        guard !turnos.isEmpty else { return "Selecione ao menos um turno obrigatório." }
        return nil
    }

    /// Cria ou altera um equipamento. Só a gestão (RT e nutricionista), na
    /// unidade em que tem o módulo de temperaturas; a faixa nova vale para as
    /// próximas medições, e o histórico fica como foi registrado.
    @discardableResult
    func salvarEquipamento(id: Id?, unidadeId: Id, nome: String, minimo: Double?, maximo: Double?,
                           turnos: Set<Turno>, ativo: Bool, autoria: Autoria) -> ResultadoDoEquipamento {
        guard podeRegistrar(em: unidadeId, modulo: .temperaturas, autoria: autoria, tecnico: true) else { return .semPermissao }
        if let erro = Self.erroNoEquipamento(nome: nome, minimo: minimo, maximo: maximo, turnos: turnos) { return .invalido(erro) }
        guard let minimo, let maximo, let faixa = FaixaTemperatura(minimo: minimo, maximo: maximo) else {
            return .invalido("Informe uma faixa válida, com mínimo menor ou igual ao máximo.")
        }
        let limpo = nome.trimmingCharacters(in: .whitespacesAndNewlines)
        let anterior = id.flatMap { equipamento($0) }
        if id != nil {
            guard let anterior else { return .invalido("Equipamento indisponível.") }
            guard anterior.unidadeId == unidadeId else { return .invalido("O equipamento pertence a outra unidade.") }
        }
        let ordenados = Turno.allCases.filter(turnos.contains)
        let novo = Equipamento(id: id ?? .novo(), unidadeId: unidadeId, nome: limpo, faixa: faixa,
                               turnosObrigatorios: Set(ordenados), ativo: ativo)
        let chave = novo.id.valor
        if let linha = primeiroModelo(EquipamentoLocal.self, onde: #Predicate { $0.identificador == chave }) {
            linha.nome = limpo; linha.minimo = minimo; linha.maximo = maximo
            linha.turnos = ordenados.map(\.rawValue); linha.ativo = ativo
        } else {
            contexto.insert(EquipamentoLocal(identificador: chave, unidadeId: unidadeId.valor, nome: limpo,
                                             minimo: minimo, maximo: maximo, turnos: ordenados.map(\.rawValue), ativo: ativo))
        }
        registrar(
            entidade: .equipamento, registroId: novo.id,
            tipo: anterior == nil ? .criacao : .atualizacao,
            acao: anterior == nil ? .criacao : .alteracao,
            descricao: anterior == nil ? "Equipamento cadastrado: \(limpo)" : "Equipamento alterado: \(limpo)",
            corpo: Serializacao.texto(novo), autoria: autoria, unidadeId: unidadeId,
            valorAnterior: anterior.map { "\($0.nome) · \($0.faixa.rotulo)" },
            valorNovo: "\(limpo) · \(faixa.rotulo)"
        )
        return .salvo(novo)
    }

    // MARK: - Recolhimento

    /// Lotes, fichas e insumos de todas as unidades guardadas no aparelho, no
    /// formato da regra do núcleo (`Recall`).
    struct DadosDoRecolhimento {
        var lotes: [LoteNoRecall] = []
        var fichas: [FichaNoRecall] = []
        var insumos: [InsumoNoRecall] = []
    }

    /// O código do motivo da baixa no contrato da API: `descartePorAvaria` vira `DESCARTE_AVARIA`, como no Kotlin.
    nonisolated static func codigoDoMotivo(_ motivo: String?) -> String? {
        guard let motivo, !motivo.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        if let conhecido = MotivoDeBaixa(rawValue: motivo) { return conhecido.codigoDaApi }
        return motivo.replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1_$2", options: .regularExpression).uppercased()
    }

    /// Fichas para o recolhimento.
    ///
    /// No iOS a ficha não guarda o produto: o vínculo é o `fichaTecnicaId` do
    /// produto, que aponta para a versão mais nova. As outras versões da mesma
    /// ficha (mesmo nome, na mesma unidade) entram ligadas ao mesmo produto,
    /// como o Android faz com todas as versões — na dúvida, o lote entra na
    /// lista e a responsável técnica decide.
    nonisolated static func fichasNoRecall(fichas: [(id: String, unidadeId: String, nome: String, versao: Int, insumoIds: [String])],
                                           produtoDaFicha: [String: String]) -> [FichaNoRecall] {
        var produtoPorNome: [String: String] = [:]
        for f in fichas {
            if let produto = produtoDaFicha[f.id] { produtoPorNome["\(f.unidadeId)|\(Recall.chave(f.nome))"] = produto }
        }
        return fichas.map { f in
            FichaNoRecall(id: f.id, unidadeId: f.unidadeId,
                          produtoId: produtoDaFicha[f.id] ?? produtoPorNome["\(f.unidadeId)|\(Recall.chave(f.nome))"],
                          nome: f.nome, versao: f.versao, insumoIds: f.insumoIds)
        }
    }

    func dadosDoRecolhimento() -> DadosDoRecolhimento {
        let unidades = buscarModelos(UnidadeLocal.self)
        var nomes: [String: String] = [:]
        var fusos: [String: TimeZone] = [:]
        for u in unidades {
            nomes[u.identificador] = u.nome
            fusos[u.identificador] = u.timeZone.flatMap(TimeZone.init(identifier:))
        }
        var produtoDaFicha: [String: String] = [:]
        for p in buscarModelos(ProdutoLocal.self) {
            if let ficha = p.fichaTecnicaId { produtoDaFicha[ficha] = p.identificador }
        }
        let fichas = buscarModelos(FichaLocal.self).map { f in
            (id: f.identificador, unidadeId: f.unidadeId, nome: f.nome, versao: f.versao,
             insumoIds: Serializacao.ingredientes(de: f.ingredientesJson).map(\.insumoId.valor))
        }
        let insumos = buscarModelos(InsumoLocal.self).map { InsumoNoRecall(id: $0.identificador, unidadeId: $0.unidadeId, nome: $0.nome) }
        let lotes = buscarModelos(LoteLocal.self, ordenadoPor: [SortDescriptor(\.manipuladoEm, order: .reverse)]).prefix(5000).map { l in
            var calendario = Calendar.brasileiro
            if let fuso = fusos[l.unidadeId] ?? l.timeZone.flatMap(TimeZone.init(identifier:)) { calendario.timeZone = fuso }
            return LoteNoRecall(id: l.identificador, unidadeId: l.unidadeId, nomeDaUnidade: nomes[l.unidadeId] ?? "Unidade",
                                produtoId: l.produtoId, nomeDoProduto: l.nomeDoProduto, codigo: l.codigo,
                                manipuladoEm: DataCivil(l.manipuladoEm, calendario: calendario),
                                venceEm: DataCivil(l.venceEm, calendario: calendario),
                                baixaMotivo: l.baixaEm == nil ? nil : Self.codigoDoMotivo(l.baixaMotivo) ?? "BAIXA")
        }
        return DadosDoRecolhimento(lotes: lotes, fichas: Self.fichasNoRecall(fichas: fichas, produtoDaFicha: produtoDaFicha),
                                   insumos: insumos)
    }

    /// Dá baixa com motivo Recolhimento em cada lote marcado, pela mesma fila
    /// das outras baixas. Devolve os que ficaram baixados e os que não puderam
    /// ser gravados (sem permissão na unidade, lote já baixado em outro aparelho).
    func recolher(_ lotes: [LoteNoRecall], observacao: String, autoria: Autoria) -> (recolhidos: [LoteNoRecall], falhas: [LoteNoRecall]) {
        var recolhidos: [LoteNoRecall] = []
        var falhas: [LoteNoRecall] = []
        for lote in lotes {
            let chave = lote.id
            // Já baixado (aqui ou noutro aparelho, e chegado pela sincronização) não recebe segunda baixa.
            guard let linha = primeiroModelo(LoteLocal.self, onde: #Predicate { $0.identificador == chave }), linha.ativo else {
                falhas.append(lote); continue
            }
            darBaixa(loteId: Id(lote.id), motivo: .recolhimento, observacao: observacao, autoria: autoria)
            if !linha.ativo, linha.baixaMotivo == MotivoDeBaixa.recolhimento.rawValue {
                recolhidos.append(lote)
            } else {
                falhas.append(lote)
            }
        }
        return (recolhidos, falhas)
    }

    // MARK: - Insumos e alérgenos

    /// Insumos da unidade em ordem de nome, com o que o cadastro local tem.
    func listaDeInsumos(daUnidade unidadeId: Id) -> [Insumo] {
        insumos(daUnidade: unidadeId).values.sorted { Recall.chave($0.nome) < Recall.chave($1.nome) }
    }

    /// Matriz de alérgenos da unidade, montada no aparelho pela regra do núcleo.
    ///
    /// O cadastro local do iOS não guarda versão substituída nem ficha
    /// arquivada (o snapshot só manda o que vale), então toda ficha guardada
    /// entra como vigente.
    func matrizDeAlergenos(daUnidade unidadeId: Id) -> MatrizDeAlergenos.Matriz {
        let chave = unidadeId.valor
        let fichas = buscarModelos(FichaLocal.self, onde: #Predicate { $0.unidadeId == chave }).map { f in
            MatrizDeAlergenos.Ficha(id: f.identificador, nome: f.nome, versao: f.versao,
                                    insumoIds: Serializacao.ingredientes(de: f.ingredientesJson).map { Optional($0.insumoId.valor) })
        }
        let insumos = buscarModelos(InsumoLocal.self, onde: #Predicate { $0.unidadeId == chave }).map { i in
            MatrizDeAlergenos.Insumo(id: i.identificador,
                                     alergenicos: i.alergenicos.compactMap(Alergenico.init(rawValue:)).map(MatrizDeAlergenos.codigo),
                                     podeConter: i.podeConter.compactMap(Alergenico.init(rawValue:)).map(MatrizDeAlergenos.codigo))
        }
        return MatrizDeAlergenos.montar(fichas: fichas, insumos: insumos)
    }

    // MARK: - Plano APPCC e Manual de Boas Práticas

    /// A unidade como o cadastro local a guarda, ou o mínimo para o gerador
    /// apontar o que falta (sem UF, sem responsável).
    private func unidadeParaDocumentos(_ unidadeId: Id, nome: String) -> Unidade {
        self.unidade(unidadeId) ?? Unidade(id: unidadeId, nome: nome.isEmpty ? "Unidade" : nome, segmento: .restaurante)
    }

    /// Plano APPCC da unidade, montado no aparelho pelo mesmo gerador do
    /// portal e do Android (`PlanoAppcc`), com fichas, insumos, produtos e
    /// equipamentos guardados localmente: funciona sem rede.
    func planoAppcc(daUnidade unidadeId: Id, nome: String, catalogo: CatalogoAppcc,
                    hoje: DataCivil = DataCivil(.now)) -> PlanoAppcc {
        PlanoAppcc.gerar(unidade: unidadeParaDocumentos(unidadeId, nome: nome),
                         fichas: fichas(daUnidade: unidadeId),
                         equipamentos: equipamentosDaGestao(daUnidade: unidadeId),
                         produtos: produtos(daUnidade: unidadeId),
                         insumos: listaDeInsumos(daUnidade: unidadeId),
                         data: hoje.iso, catalogo: catalogo)
    }

    /// Manual de Boas Práticas e os 4 POPs da unidade, com o cadastro local e
    /// a última lista de fornecedores guardada. A RT da sessão entra como
    /// responsável técnica; o texto livre dela fica no portal.
    func manualDeBoasPraticas(daUnidade unidadeId: Id, nome: String, catalogo: CatalogoDeBoasPraticas,
                              fornecedores: [Fornecedor], responsavel: EntradaBoasPraticas.Responsavel?,
                              hoje: DataCivil = DataCivil(.now)) -> ManualDeBoasPraticas {
        let lista = fornecedores.map { f in
            EntradaBoasPraticas.Fornecedor(id: f.id, nome: f.nome, categorias: f.categorias,
                                           documentos: f.documentos.map { EntradaBoasPraticas.DocumentoDoFornecedor(tipo: $0.tipo, validade: $0.validade) })
        }
        let entrada = ManualDeBoasPraticas.entrada(
            unidade: unidadeParaDocumentos(unidadeId, nome: nome),
            equipamentos: equipamentosDaGestao(daUnidade: unidadeId),
            fichas: fichas(daUnidade: unidadeId),
            insumos: listaDeInsumos(daUnidade: unidadeId),
            documentos: documentos(daUnidade: unidadeId),
            fornecedores: lista, responsavelTecnica: responsavel, consultoria: nil
        )
        return ManualDeBoasPraticas.gerar(entrada, data: hoje.iso, catalogo: catalogo)
    }
}

/// Catálogos empacotados no aplicativo (project.yml): os mesmos arquivos de
/// `site/portal/dados/` que o portal lê e o Android leva como asset.
enum CatalogosEmpacotados {
    static func dados(_ nome: String, pacote: Bundle = .main) throws -> Data {
        guard let url = pacote.url(forResource: nome, withExtension: "json") else { throw CocoaError(.fileNoSuchFile) }
        return try Data(contentsOf: url)
    }

    static func appcc() throws -> CatalogoAppcc { try CatalogoAppcc.de(dados("appcc")) }
    static func boasPraticas() throws -> CatalogoDeBoasPraticas { try CatalogoDeBoasPraticas.de(dados("boas-praticas")) }
    static func treinamentos() throws -> CatalogoDeTreinamentos { try CatalogoDeTreinamentos.decodificar(dados("treinamentos")) }
}
