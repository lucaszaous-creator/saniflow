import Foundation
import SwiftData
import SaniflowKit

/// Importa um snapshot completo em uma transação; uma fila local nunca é sobrescrita.
@MainActor
enum ImportadorDeSnapshot {
    enum Falha: Error { case formato, entidade(String), campo(String), unidade }
    struct Registro {
        let id: String
        let unidade: String
        let versao: Int
        let corpo: [String: Any]
        let atualizadoEm: String
        let timeZone: String?
        let registradoEmMillis: Int?
    }

    static func aplicar(_ dados: Data, em contexto: ModelContext, profissionalId: String) throws {
        guard let raiz = try JSONSerialization.jsonObject(with: dados) as? [String: Any],
              let unidades = raiz["unidades"] as? [[String: Any]],
              let pessoas = raiz["profissionais"] as? [[String: Any]],
              let tipos = raiz["registros"] as? [String: [[String: Any]]],
              pessoas.contains(where: { texto($0, "id") == profissionalId })
        else { throw Falha.formato }
        let autorizadas = Set(try unidades.map { try exigir($0, "id") })
        let pendentes = try contexto.fetch(FetchDescriptor<AlteracaoPendenteLocal>())
        let chavesPendentes = Set(pendentes.map { chave(entidade: $0.entidade, id: $0.registroId, corpo: $0.corpo) })
        let ordem = ["produto", "equipamento", "local", "insumo", "ficha_tecnica", "lote", "medicao", "resfriamento", "visita", "documento", "compromisso", "movimento_de_lote", "resposta_de_visita", "nao_conformidade", "ocorrencia", "anexo"]
        for tipo in tipos.keys where !ordem.contains(tipo) { throw Falha.entidade(tipo) }
        let autoSave = contexto.autosaveEnabled
        contexto.autosaveEnabled = false
        defer { contexto.autosaveEnabled = autoSave }
        do {
            for velha in try contexto.fetch(FetchDescriptor<UnidadeLocal>()) { contexto.delete(velha) }
            for velha in try contexto.fetch(FetchDescriptor<ProfissionalLocal>()) { contexto.delete(velha) }
            for unidade in unidades {
                let fuso = texto(unidade, "timeZone") ?? "America/Sao_Paulo"
                guard TimeZone(identifier: fuso) != nil else { throw Falha.campo("timeZone") }
                contexto.insert(UnidadeLocal(identificador: try exigir(unidade, "id"), nome: try exigir(unidade, "nome"),
                    segmento: enumSwift(try exigir(unidade, "segmento")), municipio: texto(unidade, "municipio"),
                    uf: texto(unidade, "uf"), responsavelLocal: texto(unidade, "responsavelLocal"), atualizadoEm: .now, timeZone: fuso))
            }
            for pessoa in pessoas {
                let profissional = ProfissionalLocal(identificador: try exigir(pessoa, "id"), nome: try exigir(pessoa, "nome"),
                    email: texto(pessoa, "email") ?? "", perfil: Perfil.recebidoDaApi(texto(pessoa, "perfil") ?? "").rawValue,
                    registroProfissional: texto(pessoa, "registroProfissional"), unidades: lista(pessoa, "unidades"),
                    modulos: lista(pessoa, "modulos").map(enumSwift))
                profissional.modulosPorUnidadeJson = json(pessoa["modulosPorUnidade"] ?? [:])
                contexto.insert(profissional)
            }
            try importarRoteiros(raiz["roteiros"] as? [[String: Any]], em: contexto, pendentes: chavesPendentes)
            try registrarVersoesDosRoteiros(raiz["roteiros"] as? [[String: Any]], em: contexto, pendentes: chavesPendentes)
            // Removidos/revogados deixam de ser visíveis; pendências de campo continuam guardadas.
            let presentes = Set(tipos.flatMap { tipo, linhas in linhas.compactMap { linha -> String? in
                guard let id = texto(linha, "id"), let corpo = linha["corpo"] as? [String: Any] else { return nil }
                return chave(entidade: enumSwift(tipo), id: id, corpo: json(corpo))
            } })
            try removerAusentes(contexto, preservar: presentes.union(chavesPendentes))
            for tipo in ordem {
                for linha in tipos[tipo] ?? [] {
                    guard let corpo = linha["corpo"] as? [String: Any], let versao = linha["versao"] as? Int, versao > 0 else { throw Falha.formato }
                    let registrado: Int?
                    if linha["registradoEmMillis"] == nil || linha["registradoEmMillis"] is NSNull { registrado = nil }
                    else { registrado = try inteiro(linha,"registradoEmMillis") }
                    let registro = Registro(id: try exigir(linha, "id"), unidade: try exigir(linha, "unidadeId"), versao: versao, corpo: corpo, atualizadoEm: try exigir(linha, "atualizadoEm"), timeZone: texto(linha, "timeZone"), registradoEmMillis: registrado)
                    guard autorizadas.contains(registro.unidade) else { throw Falha.unidade }
                    let chave = chave(entidade: enumSwift(tipo), id: registro.id, corpo: json(corpo))
                    guard !chavesPendentes.contains(chave) else { continue }
                    try importar(tipo, registro, em: contexto, profissionalId: profissionalId)
                    if let velha = try contexto.fetch(FetchDescriptor<VersaoDeRegistroLocal>(predicate: #Predicate { $0.chave == chave })).first {
                        velha.versao = versao
                    } else { contexto.insert(VersaoDeRegistroLocal(chave: chave, versao: versao)) }
                }
            }
            for linha in tipos["ficha_tecnica"] ?? [] {
                guard let id = texto(linha, "id"), let corpo = linha["corpo"] as? [String: Any],
                      let produtoId = texto(corpo, "produtoId") else { continue }
                if let produto = try contexto.fetch(FetchDescriptor<ProdutoLocal>(predicate: #Predicate { $0.identificador == produtoId })).first,
                   !chavesPendentes.contains("produto:" + produtoId) { produto.fichaTecnicaId = id }
            }
            try contexto.save()
        } catch { contexto.rollback(); throw error }
    }

    /// Modelos de visita vêm fora de `registros`: valem para a organização, não
    /// para uma unidade. Servidor antigo não manda a chave, e a RDC 216 do
    /// domínio continua disponível. Modelo com alteração local pendente fica como está.
    static func importarRoteiros(_ linhas: [[String: Any]]?, em contexto: ModelContext, pendentes: Set<String>) throws {
        var recebidos: [Roteiro] = []
        for linha in linhas ?? [] {
            guard let corpo = linha["corpo"] as? [String: Any] else { throw Falha.formato }
            var comId = corpo
            if comId["id"] == nil { comId["id"] = linha["id"] }
            guard let roteiro = roteiroDoServidor(comId) else { throw Falha.campo("roteiro") }
            recebidos.append(roteiro)
        }
        if !recebidos.contains(where: { $0.id.valor == RoteiroRdc216.id }) { recebidos.append(RoteiroRdc216.roteiro()) }
        let locais = try contexto.fetch(FetchDescriptor<RoteiroLocal>())
        let ids = Set(recebidos.map(\.id.valor))
        if linhas != nil {
            for velho in locais where !ids.contains(velho.identificador) && !pendentes.contains("roteiro:" + velho.identificador) {
                contexto.delete(velho)
            }
        }
        for roteiro in recebidos where !pendentes.contains("roteiro:" + roteiro.id.valor) {
            let chave = roteiro.id.valor
            let local = locais.first { $0.identificador == chave } ?? {
                let novo = RoteiroLocal(identificador: chave, nome: roteiro.nome, versao: roteiro.versao, itensJson: "[]")
                contexto.insert(novo)
                return novo
            }()
            local.nome = roteiro.nome; local.segmento = roteiro.segmento?.rawValue; local.versao = roteiro.versao
            local.itensJson = Serializacao.texto(itens: roteiro.itens)
            local.situacao = roteiro.situacao.rawValue; local.substituiVersao = roteiro.substituiVersao?.valor
            local.origemId = roteiro.origemId?.valor; local.doSistema = roteiro.doSistema
        }
    }

    static func roteiroDoServidor(_ b: [String: Any]) -> Roteiro? {
        guard let id = texto(b, "id"), let nome = texto(b, "nome"),
              let itens = b["itens"] as? [[String: Any]] else { return nil }
        let convertidos = itens.compactMap(itemDoServidor)
        guard convertidos.count == itens.count else { return nil }
        return Roteiro(
            id: Id(id), nome: nome, segmento: texto(b, "segmento").flatMap { Segmento(rawValue: enumSwift($0)) },
            versao: b["versao"] as? Int ?? 1, itens: convertidos,
            substituiVersao: texto(b, "substituiVersao").map(Id.init), origemId: texto(b, "origemId").map(Id.init),
            situacao: SituacaoDoRoteiro.de(codigo: texto(b, "situacao")),
            doSistema: b["doSistema"] as? Bool ?? false
        )
    }

    static func itemDoServidor(_ b: [String: Any]) -> ItemDeRoteiro? {
        guard let id = texto(b, "id"), let ordem = b["ordem"] as? Int,
              let bloco = texto(b, "bloco"), let titulo = texto(b, "titulo") else { return nil }
        let faixa = (b["faixa"] as? [String: Any]).map {
            FaixaNumerica(minimo: ($0["minimo"] as? NSNumber)?.doubleValue, maximo: ($0["maximo"] as? NSNumber)?.doubleValue,
                          unidade: texto($0, "unidade"))
        }
        let opcoes = ((b["opcoes"] as? [[String: Any]]) ?? []).compactMap { o -> OpcaoDeEscolha? in
            guard let rotulo = texto(o, "rotulo") else { return nil }
            return OpcaoDeEscolha(rotulo: rotulo, conforme: o["conforme"] as? Bool ?? true)
        }
        return ItemDeRoteiro(
            id: Id(id), ordem: ordem, bloco: bloco, titulo: titulo, texto: texto(b, "texto") ?? titulo,
            exigeFotoQuandoNaoConforme: b["exigeFotoQuandoNaoConforme"] as? Bool ?? true,
            gravidadePadrao: texto(b, "gravidadePadrao").flatMap { Gravidade(rawValue: enumSwift($0)) } ?? .media,
            normaReferencia: texto(b, "normaReferencia"),
            permiteNaoSeAplica: b["permiteNaoSeAplica"] as? Bool ?? true,
            tipo: TipoDeItem.de(codigo: texto(b, "tipo")),
            naoConformeQuandoSim: texto(b, "naoConformeQuando") == "sim",
            faixa: faixa, opcoes: opcoes
        )
    }

    static func chave(entidade: String, id: String, corpo: String) -> String {
        if entidade == "respostaDeVisita", let dados = corpo.data(using: .utf8),
           let objeto = (try? JSONSerialization.jsonObject(with: dados)) as? [String: Any],
           let visita = texto(objeto, "visitaId"), let item = texto(objeto, "itemId") {
            return entidade + ":" + visita + ":" + item
        }
        return entidade + ":" + Id(id).valor
    }

    private static func importar(_ tipo: String, _ r: Registro, em c: ModelContext, profissionalId: String) throws {
        let b = r.corpo
        func excluir<T: PersistentModel>(_ tipo: T.Type, _ predicado: Predicate<T>) throws {
            for velha in try c.fetch(FetchDescriptor<T>(predicate: predicado)) { c.delete(velha) }
        }
        let id = r.id
        switch tipo {
        case "produto":
            try excluir(ProdutoLocal.self, #Predicate { $0.identificador == id })
            let regras = (b["regras"] as? [String: Any]) ?? [:]
            var locais: [String: Any] = [:]
            for (conservacao, regra) in regras { locais[enumSwift(conservacao)] = normalizar(regra) }
            c.insert(ProdutoLocal(identificador: id, unidadeId: r.unidade, nome: try exigir(b, "nome"), categoria: texto(b, "categoria"),
                regrasJson: json(locais), fichaTecnicaId: texto(b, "fichaTecnicaId"), ativo: b["ativo"] as? Bool ?? true))
        case "equipamento":
            try excluir(EquipamentoLocal.self, #Predicate { $0.identificador == id })
            let faixa = (b["faixa"] as? [String: Any]) ?? b
            let minimo = numero(faixa, "minimo"), maximo = numero(faixa, "maximo")
            guard FaixaTemperatura(minimo: minimo, maximo: maximo) != nil else { throw Falha.campo("faixa") }
            c.insert(EquipamentoLocal(identificador: id, unidadeId: r.unidade, nome: try exigir(b, "nome"), minimo: minimo, maximo: maximo,
                turnos: lista(b, "turnos").map(enumSwift), ativo: b["ativo"] as? Bool ?? true))
        case "lote":
            try excluir(LoteLocal.self, #Predicate { $0.identificador == id })
            let unidadeDoLote = r.unidade
            let unidadeLocal = try c.fetch(FetchDescriptor<UnidadeLocal>(predicate: #Predicate { $0.identificador == unidadeDoLote })).first
            let fuso = r.timeZone ?? unidadeLocal?.timeZone ?? "America/Sao_Paulo"
            let manipulado = try DataHoraDoLote.interpretar(exigir(b, "manipuladoEmIso"), timeZone: fuso)
            let vence = try DataHoraDoLote.interpretar(exigir(b, "venceEmIso"), timeZone: fuso)
            guard vence >= manipulado else { throw Falha.campo("venceEmIso") }
            let regraJson = json(normalizar(b["regra"] ?? [:]))
            let regraAusente = b["regra"] == nil || b["regra"] is NSNull || (b["regra"] as? [String: Any])?.isEmpty == true
            if !regraAusente {
                guard let regra = Serializacao.regra(de: regraJson), regra.quantidade > 0 else { throw Falha.campo("regra") }
            }
            let medidaRecebida = try exigir(b, "unidadeDeMedida")
            guard let medida = UnidadeDeMedida.allCases.first(where: { $0.rawValue == enumSwift(medidaRecebida) || $0.sigla.lowercased() == medidaRecebida.lowercased() }) else { throw Falha.campo("unidadeDeMedida") }
            let criadoMillis: Int?
            if b["criadoEmMillis"] == nil || b["criadoEmMillis"] is NSNull { criadoMillis = r.registradoEmMillis }
            else { criadoMillis = try inteiro(b,"criadoEmMillis") }
            guard let criadoMillis else { throw Falha.campo("registradoEmMillis") }
            // Sem captura declarada, guarda o registro real do servidor; nenhuma
            // tela apresenta este fallback como horário de captura/manipulação.
            let criado = Date(timeIntervalSince1970: Double(criadoMillis) / 1000)
            let autorId = texto(b,"autorId"), autorNome = texto(b,"autorNome")
            let autorConhecido = !(autorId ?? "").isEmpty && !(autorNome ?? "").isEmpty
            let l = LoteLocal(identificador: id, unidadeId: r.unidade, produtoId: try exigir(b, "produtoId"), nomeDoProduto: try exigir(b, "nomeDoProduto"),
                codigo: try exigir(b, "codigo"), manipuladoEm: manipulado, venceEm: vence,
                conservacao: enumSwift(try exigir(b, "conservacao")), regraJson: regraJson,
                regraSugerida: !regraAusente && (b["regraSugerida"] as? Bool ?? false), quantidade: try exigirNumero(b, "quantidade"),
                unidadeDeMedida: medida.sigla, nomeDoLocal: texto(b, "nomeDoLocal"),
                autorId: autorConhecido ? autorId! : "sem-atribuicao", autorNome: autorConhecido ? autorNome! : "Atribuição indisponível", autorRegistro: autorConhecido ? texto(b, "autorRegistro") : nil,
                criadoEm: criado, etiquetasImpressas: (b["etiquetasImpressas"] as? Int) ?? 0, pendente: false)
            l.baixaMotivo = texto(b, "baixaMotivo").map { MotivoDeBaixa(codigoDaApi: $0)?.rawValue ?? enumSwift($0) }; l.baixaQuantidade = numero(b, "baixaQuantidade")
            l.reservaId = texto(b, "reservaId")
            l.timeZone = fuso
            if let fuso = l.timeZone, TimeZone(identifier: fuso) == nil { throw Falha.campo("timeZone") }
            l.baixaObservacao = texto(b, "baixaObservacao"); l.baixaCustoEstimado = b["baixaCustoEstimado"] as? Int
            l.baixaEm = try dataOpcional(b, "baixaEmMillis"); c.insert(l)
        case "movimento_de_lote":
            try excluir(MovimentoLocal.self, #Predicate { $0.identificador == id })
            c.insert(MovimentoLocal(identificador: id, loteId: try exigir(b, "loteId"), tipo: enumSwift(try exigir(b, "tipo")),
                detalhe: texto(b, "detalhe"), temperatura: numero(b, "temperatura"), autorId: try exigir(b, "autorId"),
                autorNome: try exigir(b, "autorNome"), em: try data(b, "emMillis"), latitude: numero(b, "latitude"), longitude: numero(b, "longitude")))
        case "medicao":
            try excluir(MedicaoLocal.self, #Predicate { $0.identificador == id })
            guard FaixaTemperatura(minimo: numero(b, "minimo"), maximo: numero(b, "maximo")) != nil else { throw Falha.campo("faixa") }
            let m = MedicaoLocal(identificador: id, unidadeId: r.unidade, equipamentoId: try exigir(b, "equipamentoId"),
                nomeDoEquipamento: try exigir(b, "nomeDoEquipamento"), minimo: numero(b, "minimo"), maximo: numero(b, "maximo"),
                leitura: try exigirNumero(b, "leitura"), turno: enumSwift(try exigir(b, "turno")), autorId: try exigir(b, "autorId"),
                autorNome: try exigir(b, "autorNome"), autorRegistro: texto(b, "autorRegistro"), em: try data(b, "emMillis"))
            m.acaoCorretiva = texto(b, "acaoCorretiva"); m.acaoCorretivaEm = try dataOpcional(b, "acaoCorretivaEmMillis"); c.insert(m)
        case "resfriamento":
            try excluir(ResfriamentoLocal.self, #Predicate { $0.identificador == id })
            let leituras = try ((b["leituras"] as? [[String: Any]]) ?? []).map { LeituraDeResfriamento(em: try data($0, "emMillis"), temperatura: try exigirNumero($0, "temperatura")) }
            c.insert(ResfriamentoLocal(identificador: id, unidadeId: r.unidade, loteId: texto(b, "loteId"), nomeDoProduto: try exigir(b, "nomeDoProduto"),
                codigoDoLote: texto(b, "codigoDoLote"), iniciadoEm: try data(b, "iniciadoEmMillis"), temperaturaInicial: try exigirNumero(b, "temperaturaInicial"),
                temperaturaAlvo: try exigirNumero(b, "temperaturaAlvo"), limiteEmHoras: try inteiro(b, "limiteEmHoras"),
                leiturasJson: Serializacao.texto(leituras: leituras), concluidoEm: try dataOpcional(b, "concluidoEmMillis"),
                autorId: try exigir(b, "autorId"), autorNome: try exigir(b, "autorNome")))
        case "visita":
            let v: VisitaLocal
            if let existente = try c.fetch(FetchDescriptor<VisitaLocal>(predicate: #Predicate { $0.identificador == id })).first { v = existente }
            else {
                v = VisitaLocal(identificador: id, unidadeId: r.unidade, nomeDaUnidade: "", roteiroId: "", nomeDoRoteiro: "", donoId: "", iniciadaEm: .now, situacao: "emAndamento")
                c.insert(v)
            }
            v.nomeDaUnidade = texto(b, "nomeDaUnidade") ?? "Unidade"; v.roteiroId = texto(b, "roteiroId") ?? RoteiroRdc216.roteiro().id.valor
            v.nomeDoRoteiro = texto(b, "nomeDoRoteiro") ?? RoteiroRdc216.roteiro().nome; v.donoId = try exigir(b, "donoId")
            v.iniciadaEm = try data(b, "iniciadaEmMillis"); v.encerradaEm = try dataOpcional(b, "encerradaEmMillis")
            v.situacao = enumSwift(try exigir(b, "situacao")); v.scoreAnterior = (b["scoreAnterior"] ?? b["score"]) as? Int
            v.roteiroVersao = b["roteiroVersao"] as? Int ?? 1
            v.itensExtrasJson = Serializacao.texto(itens: ((b["itensExtras"] as? [[String: Any]]) ?? []).compactMap(itemDoServidor))
            v.assinaturaNome = texto(b, "assinaturaNome"); v.assinaturaCargo = texto(b, "assinaturaCargo"); v.assinaturaEm = try dataOpcional(b, "assinaturaEmMillis")
        case "resposta_de_visita":
            let visitaId = try exigir(b, "visitaId"), itemId = try exigir(b, "itemId")
            guard let visita = try c.fetch(FetchDescriptor<VisitaLocal>(predicate: #Predicate { $0.identificador == visitaId })).first else { throw Falha.campo("visitaId") }
            if let anterior = visita.respostas.first(where: { $0.itemId == itemId }) { c.delete(anterior) }
            let resposta = RespostaLocal(itemId: itemId, resposta: enumSwift(try exigir(b, "resposta")), valor: texto(b, "valor"), comentario: texto(b, "comentario"),
                anexos: lista(b, "anexos"), respondidoEm: try data(b, "respondidoEmMillis"), visita: visita)
            c.insert(resposta)
        case "nao_conformidade":
            try excluir(NaoConformidadeLocal.self, #Predicate { $0.identificador == id })
            let visitaId = try exigir(b, "visitaId")
            guard let visita = try c.fetch(FetchDescriptor<VisitaLocal>(predicate: #Predicate { $0.identificador == visitaId })).first else { throw Falha.campo("visitaId") }
            let apontamento = NaoConformidadeLocal(identificador: id, unidadeId: r.unidade, itemId: texto(b, "itemId"), descricao: try exigir(b, "descricao"),
                gravidade: enumSwift(try exigir(b, "gravidade")), prazo: try data(b, "prazoIso"), responsavel: try exigir(b, "responsavel"),
                anexos: lista(b, "anexos"), abertaEm: try data(b, "abertaEmMillis"), fechadaEm: try dataOpcional(b, "fechadaEmMillis"), visita: visita)
            try lerCicloDaAcao(b, em: apontamento)
            c.insert(apontamento)
        case "ocorrencia":
            try excluir(OcorrenciaLocal.self, #Predicate { $0.identificador == id })
            c.insert(try ocorrencia(id: id, unidade: r.unidade, b))
        case "documento":
            try excluir(DocumentoLocal.self, #Predicate { $0.identificador == id })
            let documento = DocumentoLocal(identificador: id, unidadeId: r.unidade, titulo: try exigir(b, "titulo"), tipo: enumSwift(try exigir(b, "tipo")),
                versao: try inteiro(b, "versao"), emitidoEm: try data(b, "emitidoEmIso"), venceEm: try dataOpcional(b, "venceEmIso"))
            documento.arquivoCaminho = texto(b, "arquivoCaminho"); documento.arquivoNome = texto(b, "arquivoNome")
            c.insert(documento)
        case "compromisso":
            try excluir(CompromissoLocal.self, #Predicate { $0.identificador == id })
            c.insert(CompromissoLocal(identificador: id, unidadeId: r.unidade, nomeDaUnidade: texto(b, "nomeDaUnidade") ?? "Unidade",
                profissionalId: try exigir(b, "profissionalId"), quando: try data(b, "quando"), duracaoEmMinutos: try inteiro(b, "duracaoEmMinutos"),
                tipo: enumSwift(try exigir(b, "tipo")), situacao: enumSwift(try exigir(b, "situacao")), observacao: texto(b, "observacao")))
        case "insumo":
            try excluir(InsumoLocal.self, #Predicate { $0.identificador == id })
            let oculto = b["custoOculto"] as? Bool == true
            if !oculto { _ = try inteiro(b, "precoCentavos"); _ = try exigirNumero(b, "precoPorQuantidade"); _ = try exigir(b, "precoPorUnidade") }
            c.insert(InsumoLocal(identificador: id, unidadeId: r.unidade, nome: try exigir(b, "nome"), precoCentavos: (b["precoCentavos"] as? Int) ?? 0,
                precoPorQuantidade: numero(b, "precoPorQuantidade") ?? 1, precoPorUnidade: enumSwift(texto(b, "precoPorUnidade") ?? "GRAMA"),
                composicaoJson: try composicao(b), densidade: numero(b, "densidade") ?? 1,
                alergenicos: lista(b, "alergenicos").map(enumSwift), podeConter: lista(b, "podeConter").map(enumSwift),
                origemDaComposicao: enumSwift(texto(b, "origemDaComposicao") ?? "ESTIMADA"), referenciaDaComposicao: texto(b, "referenciaDaComposicao"), transgenico: b["transgenico"] as? Bool ?? false))
        case "ficha_tecnica":
            try excluir(FichaLocal.self, #Predicate { $0.identificador == id })
            guard let rendimento = b["rendimento"] as? [String: Any] else { throw Falha.campo("rendimento") }
            c.insert(FichaLocal(identificador: id, unidadeId: r.unidade, nome: try exigir(b, "nome"), tipo: texto(b, "tipo"), versao: try inteiro(b, "versao"),
                porcoes: try inteiro(b, "porcoes"), rendimentoValor: try exigirNumero(rendimento, "valor"), rendimentoUnidade: enumSwift(try exigir(rendimento, "unidade")),
                tempoDePreparoEmMinutos: b["tempoDePreparoEmMinutos"] as? Int, conservacao: enumSwift(try exigir(b, "conservacao")), validadeEmDias: b["validadeEmDias"] as? Int,
                ingredientesJson: json(normalizar(b["ingredientes"] ?? [])), modoDePreparoJson: json(normalizar(b["modoDePreparo"] ?? [])),
                utensilios: lista(b, "utensilios"), atualizadaEm: try data(["atualizadoEm": r.atualizadoEm], "atualizadoEm")))
        case "anexo":
            guard texto(b, "tipo") == "image/jpeg", UUID(uuidString: id) != nil,
                  let hash = texto(b, "sha256"), hash.count == 64, hash.allSatisfy({ $0.isHexDigit }) else { throw Falha.campo("anexo") }
            let caminho = URL.documentsDirectory.appending(path: "evidencias/\(BancoLocal.escopo(daConta: profissionalId))/\(id.lowercased()).jpg")
            let anexo: AnexoLocal
            if let existente = try c.fetch(FetchDescriptor<AnexoLocal>(predicate: #Predicate { $0.identificador == id })).first {
                guard existente.unidadeId == r.unidade, existente.visitaId == texto(b, "visitaId"),
                      existente.sha256 == nil || existente.sha256 == hash else { throw Falha.campo("anexo") }
                anexo = existente
            } else {
                anexo = AnexoLocal(identificador: id, unidadeId: r.unidade, visitaId: try exigir(b, "visitaId"),
                    capturadoEm: try data(b, "capturadoEmMillis"), caminhoLocal: caminho.path)
                c.insert(anexo)
            }
            anexo.sha256 = hash; anexo.caminhoRemoto = try exigir(b, "arquivoCaminho"); anexo.enviado = true
        case "local": break
        default: throw Falha.entidade(tipo)
        }
    }

    private static func removerAusentes(_ c: ModelContext, preservar: Set<String>) throws {
        func remover<T: PersistentModel>(_ tipo: T.Type, entidade: String, id: (T) -> String) throws {
            for linha in try c.fetch(FetchDescriptor<T>()) where !preservar.contains(entidade + ":" + Id(id(linha)).valor) { c.delete(linha) }
        }
        try remover(ProdutoLocal.self, entidade: "produto", id: { $0.identificador })
        try remover(EquipamentoLocal.self, entidade: "equipamento", id: { $0.identificador })
        try remover(InsumoLocal.self, entidade: "insumo", id: { $0.identificador })
        try remover(FichaLocal.self, entidade: "fichaTecnica", id: { $0.identificador })
        try remover(LoteLocal.self, entidade: "lote", id: { $0.identificador })
        try remover(MovimentoLocal.self, entidade: "movimentoDeLote", id: { $0.identificador })
        try remover(MedicaoLocal.self, entidade: "medicao", id: { $0.identificador })
        try remover(ResfriamentoLocal.self, entidade: "resfriamento", id: { $0.identificador })
        try remover(DocumentoLocal.self, entidade: "documento", id: { $0.identificador })
        try remover(CompromissoLocal.self, entidade: "compromisso", id: { $0.identificador })
        try remover(OcorrenciaLocal.self, entidade: "ocorrencia", id: { $0.identificador })
        // Uma visita pendente protege também seus filhos da exclusão em cascata.
        let visitasComFilhos = Set(try c.fetch(FetchDescriptor<AlteracaoPendenteLocal>()).compactMap { linha -> String? in
            guard let objeto = (try? JSONSerialization.jsonObject(with: Data(linha.corpo.utf8))) as? [String: Any] else { return nil }
            return texto(objeto, "visitaId")
        })
        for visita in try c.fetch(FetchDescriptor<VisitaLocal>()) where !preservar.contains("visita:" + visita.identificador) && !visitasComFilhos.contains(visita.identificador) { c.delete(visita) }
        try remover(NaoConformidadeLocal.self, entidade: "naoConformidade", id: { $0.identificador })
        for resposta in try c.fetch(FetchDescriptor<RespostaLocal>()) {
            let chave = "respostaDeVisita:" + (resposta.visita?.identificador ?? "") + ":" + resposta.itemId
            if !preservar.contains(chave) { c.delete(resposta) }
        }
    }

    static func texto(_ b: [String: Any], _ chave: String) -> String? {
        let valor = (b[chave] as? String) ?? ((b[chave] as? [String: Any])?["valor"] as? String)
        guard let valor else { return nil }
        return chave == "id" || chave.hasSuffix("Id") ? Id(valor).valor : valor
    }
    static func exigir(_ b: [String: Any], _ chave: String) throws -> String {
        guard let valor = texto(b, chave), !valor.isEmpty else { throw Falha.campo(chave) }; return valor
    }
    static func numero(_ b: [String: Any], _ chave: String) -> Double? { (b[chave] as? NSNumber)?.doubleValue }
    static func exigirNumero(_ b: [String: Any], _ chave: String) throws -> Double {
        guard let valor = numero(b, chave), valor.isFinite else { throw Falha.campo(chave) }; return valor
    }
    static func inteiro(_ b: [String: Any], _ chave: String) throws -> Int {
        let numero = try exigirNumero(b, chave)
        guard numero.rounded() == numero, numero >= Double(Int.min), numero < Double(Int.max) else { throw Falha.campo(chave) }; return Int(numero)
    }
    static func lista(_ b: [String: Any], _ chave: String) -> [String] { b[chave] as? [String] ?? [] }
    static func data(_ b: [String: Any], _ chave: String) throws -> Date {
        guard let data = try dataOpcional(b, chave) else { throw Falha.campo(chave) }; return data
    }
    static func dataOpcional(_ b: [String: Any], _ chave: String) throws -> Date? {
        guard let valor = b[chave], !(valor is NSNull) else { return nil }
        if let numero = valor as? NSNumber { return Date(timeIntervalSince1970: numero.doubleValue / 1000) }
        guard let texto = valor as? String else { throw Falha.campo(chave) }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let data = iso.date(from: texto) { return data }
        iso.formatOptions = [.withInternetDateTime]
        if let data = iso.date(from: texto) { return data }
        // O contrato de agenda/data civil usa o fuso de São Paulo, nunca UTC implícito.
        let civil = DateFormatter(); civil.locale = Locale(identifier: "en_US_POSIX"); civil.timeZone = TimeZone(identifier: "America/Sao_Paulo")
        for formato in ["yyyy-MM-dd'T'HH:mm:ss.SSS", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd"] {
            civil.dateFormat = formato
            if let data = civil.date(from: texto) { return data }
        }
        throw Falha.campo(chave)
    }
    static func enumSwift(_ valor: String) -> String {
        guard valor.contains("_") || valor == valor.uppercased() else { return valor }
        let palavras = valor.lowercased().split(separator: "_")
        return (palavras.first.map(String.init) ?? "") + palavras.dropFirst().map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined()
    }
    static func json(_ valor: Any) -> String {
        guard let dados = try? JSONSerialization.data(withJSONObject: valor, options: [.fragmentsAllowed, .sortedKeys]) else { return "null" }
        return String(decoding: dados, as: UTF8.self)
    }
    private static func composicao(_ b: [String: Any]) throws -> String {
        guard let bruto = (b["composicaoPor100"] ?? b["composicao"]) as? [String: Any] else { throw Falha.campo("composicao") }
        let campos = ["valorEnergeticoKcal":"kcal", "carboidratosTotaisG":"carboidratos", "acucaresTotaisG":"acucaresTotais",
                      "acucaresAdicionadosG":"acucaresAdicionados", "proteinasG":"proteinas", "gordurasTotaisG":"gordurasTotais",
                      "gordurasSaturadasG":"gordurasSaturadas", "gordurasTransG":"gordurasTrans", "fibraAlimentarG":"fibra", "sodioMg":"sodio"]
        var normalizada: [String: Double] = [:]
        for (longo, curto) in campos {
            guard let valor = numero(bruto, longo) ?? numero(bruto, curto), valor.isFinite, valor >= 0 else { throw Falha.campo(longo) }
            normalizada[longo] = valor
        }
        return json(normalizada)
    }
    private static func normalizar(_ valor: Any, chave: String = "") -> Any {
        if let objeto = valor as? [String: Any] {
            var resultado: [String: Any] = [:]
            for (k, v) in objeto { resultado[k] = normalizar(v, chave: k) }
            return resultado
        }
        if let lista = valor as? [Any] { return lista.map { normalizar($0, chave: chave) } }
        if let texto = valor as? String, ["unidade", "conservacao", "base", "criterio", "unidadeDePrazo"].contains(chave) { return enumSwift(texto) }
        if let texto = valor as? String, chave == "insumoId" { return ["valor": texto] }
        return valor
    }
}
