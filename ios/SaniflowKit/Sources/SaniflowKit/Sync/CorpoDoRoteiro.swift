import Foundation

/// Modelo de visita no formato do contrato (`docs/contrato-modelos-de-visita.md`).
///
/// Espelho de `RoteiroJson.corpo` do Android: o mesmo corpo sobe pela fila do
/// iPhone e do Android, e o servidor confere os dois com a mesma regra
/// (`api/src/roteiros.js`). Os campos de tipo só existem no tipo que os usa.
public enum CorpoDoRoteiro {

    public static func dicionario(_ roteiro: Roteiro, unidadeId: Id? = nil) -> [String: Any] {
        var corpo: [String: Any] = [
            "id": roteiro.id.valor,
            "nome": roteiro.nome,
            "segmento": roteiro.segmento.map { codigoDaApi($0.rawValue) } ?? NSNull(),
            "versao": roteiro.versao,
            "substituiVersao": roteiro.substituiVersao?.valor ?? NSNull(),
            "origemId": roteiro.origemId?.valor ?? NSNull(),
            "situacao": roteiro.situacao.rawValue,
            "doSistema": roteiro.doSistema,
            "itens": roteiro.itens.sorted { $0.ordem < $1.ordem }.map(item)
        ]
        // O modelo é da organização e o servidor ignora a unidade; ela vai só para
        // a fila seguir o formato dos demais cadastros.
        if let unidadeId { corpo["unidadeId"] = unidadeId.valor }
        return corpo
    }

    public static func texto(_ roteiro: Roteiro, unidadeId: Id? = nil) -> String {
        let dados = (try? JSONSerialization.data(withJSONObject: dicionario(roteiro, unidadeId: unidadeId), options: [.sortedKeys])) ?? Data("{}".utf8)
        return String(decoding: dados, as: UTF8.self)
    }

    static func item(_ i: ItemDeRoteiro) -> [String: Any] {
        var corpo: [String: Any] = [
            "id": i.id.valor,
            "ordem": i.ordem,
            "bloco": i.bloco,
            "titulo": i.titulo,
            "texto": i.texto,
            "tipo": i.tipo.rawValue,
            "exigeFotoQuandoNaoConforme": i.exigeFotoQuandoNaoConforme,
            "gravidadePadrao": codigoDaApi(i.gravidadePadrao.rawValue),
            "normaReferencia": i.normaReferencia ?? NSNull(),
            "permiteNaoSeAplica": i.permiteNaoSeAplica
        ]
        if i.tipo == .simNao { corpo["naoConformeQuando"] = i.naoConformeQuandoSim ? "sim" : "nao" }
        if i.tipo == .numero, let faixa = i.faixa {
            corpo["faixa"] = [
                "minimo": faixa.minimo ?? NSNull(),
                "maximo": faixa.maximo ?? NSNull(),
                "unidade": faixa.unidade ?? NSNull()
            ] as [String: Any]
        }
        if i.tipo == .multiplaEscolha {
            corpo["opcoes"] = i.opcoes.map { ["rotulo": $0.rotulo, "conforme": $0.conforme] as [String: Any] }
        }
        return corpo
    }

    /// `alimentacaoEscolar` vira `ALIMENTACAO_ESCOLAR`, como o enum do Kotlin.
    static func codigoDaApi(_ valor: String) -> String {
        valor.replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1_$2", options: .regularExpression).uppercased()
    }
}

/// Regras de gravação de modelo, sem banco. Espelho de `RegrasDeModelo` do
/// Android: repetem o que o servidor confere (`ROTEIRO_PUBLICADO_IMUTAVEL`,
/// `ROTEIRO_VERSAO_INVALIDA`) para o aparelho não enfileirar uma alteração que
/// vai voltar recusada dias depois.
public enum RegrasDeModelo {

    /// Devolve a frase da recusa, ou `nil` quando a gravação pode seguir.
    public static func conferirGravacao(_ rascunho: RascunhoDeRoteiro, anterior: Roteiro?, todos: [Roteiro]) -> String? {
        if let anterior {
            if anterior.doSistema { return "O modelo do sistema não pode ser alterado. Use Duplicar para partir dele." }
            if !ModelosDeVisita.podeEditarItens(anterior) {
                return "Modelo publicado não muda. Crie uma nova versão para alterar os itens."
            }
            if anterior.versao != rascunho.versao || anterior.substituiVersao != rascunho.substituiVersao {
                return "A versão do rascunho não corresponde à gravada. Abra o modelo novamente."
            }
            return nil
        }
        guard let substitui = rascunho.substituiVersao else {
            return rascunho.versao == 1 ? nil : "Uma nova versão precisa apontar para o modelo que está substituindo."
        }
        guard let origem = todos.first(where: { $0.id == substitui }) else {
            return "A versão anterior não está disponível neste aparelho. Sincronize e tente novamente."
        }
        if origem.versao + 1 != rascunho.versao { return "A versão anterior não corresponde à revisão informada." }
        if !ModelosDeVisita.podeCriarNovaVersao(origem, todos) {
            return "Só a versão publicada mais recente do modelo pode ganhar uma nova versão."
        }
        return nil
    }

    public static func conferirMudanca(_ roteiro: Roteiro, para: SituacaoDoRoteiro) -> String? {
        if roteiro.doSistema { return "O modelo do sistema não pode ser alterado." }
        if ModelosDeVisita.podeMudar(roteiro, para: para) { return nil }
        return "Um modelo \(roteiro.situacao.rotulo.lowercased()) não pode passar para \(para.rotulo.lowercased())."
    }
}
