import Foundation

/// Traduz o Codable do domínio para o contrato compartilhado com Android e API.
public enum CorpoDeSincronizacao {
    public enum Falha: Error { case objeto, data }

    public static func preparar(_ corpo: String, entidade: Entidade) throws -> String {
        guard let objeto = try JSONSerialization.jsonObject(with: Data(corpo.utf8)) as? [String: Any],
              var b = normalizar(objeto) as? [String: Any] else { throw Falha.objeto }
        if let autoria = b.removeValue(forKey: "autoria") as? [String: Any] {
            b["autorId"] = autoria["profissionalId"]; b["autorNome"] = autoria["nome"]
            b["autorRegistro"] = autoria["registroProfissional"]
            if let local = autoria["onde"] as? [String: Any] { b["latitude"] = local["latitude"]; b["longitude"] = local["longitude"] }
            if entidade == .lote { b["criadoEmMillis"] = autoria["em"] }
            if entidade == .medicao || entidade == .movimentoDeLote { b["emMillis"] = autoria["em"] }
        }
        func mover(_ origem: String, _ destino: String) { if let valor = b.removeValue(forKey: origem) { b[destino] = valor } }
        switch entidade {
        case .produto:
            if let regras = b["regras"] as? [String: Any] {
                b["regras"] = Dictionary(uniqueKeysWithValues: regras.map { (enumApi($0.key), $0.value) })
            } else if let pares = b["regras"] as? [Any] {
                // Codable representa dicionários com chave enum como pares alternados.
                guard pares.count.isMultiple(of: 2) else { throw Falha.objeto }
                var regras: [String: Any] = [:]
                for indice in stride(from: 0, to: pares.count, by: 2) {
                    guard let conservacao = pares[indice] as? String, pares[indice + 1] is [String: Any] else { throw Falha.objeto }
                    regras[enumApi(conservacao)] = pares[indice + 1]
                }
                b["regras"] = regras
            }
        case .equipamento:
            if let faixa = b.removeValue(forKey: "faixa") as? [String: Any] { b["minimo"] = faixa["minimo"]; b["maximo"] = faixa["maximo"] }
            mover("turnosObrigatorios", "turnos")
        case .lote:
            if let medida = b["unidadeDeMedida"] as? String {
                let aliases = ["un.": "UNIDADE", "un": "UNIDADE", "porções": "UNIDADE", "porcoes": "UNIDADE",
                    "g": "GRAMA", "kg": "QUILO", "ml": "MILILITRO", "l": "LITRO"]
                let limpa = medida.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                let unidade = aliases[limpa] ?? medida.uppercased()
                guard ["UNIDADE", "GRAMA", "QUILO", "MILILITRO", "LITRO"].contains(unidade) else { throw Falha.objeto }
                b["unidadeDeMedida"] = unidade
            }
            if let validade = b.removeValue(forKey: "validade") as? [String: Any] {
                b["manipuladoEmIso"] = try iso(validade["manipuladoEm"], civil: false)
                b["venceEmIso"] = try iso(validade["venceEm"], civil: false)
                b["conservacao"] = validade["conservacao"]; b["regra"] = validade["regraAplicada"]
                b["regraSugerida"] = validade["regraSugerida"]
            }
            if let baixa = b.removeValue(forKey: "baixa") as? [String: Any] {
                b["baixaMotivo"] = baixa["motivo"]; b["baixaQuantidade"] = baixa["quantidade"]; b["baixaObservacao"] = baixa["observacao"]
                b["baixaCustoEstimado"] = (baixa["custoEstimado"] as? [String: Any])?["centavos"]
                b["baixaEmMillis"] = (baixa["autoria"] as? [String: Any])?["em"]
            }
        case .medicao:
            if let faixa = b.removeValue(forKey: "faixa") as? [String: Any] { b["minimo"] = faixa["minimo"]; b["maximo"] = faixa["maximo"] }
            if let acao = b["acaoCorretiva"] as? [String: Any] {
                b["acaoCorretiva"] = acao["descricao"]; b["acaoCorretivaEmMillis"] = (acao["autoria"] as? [String: Any])?["em"]
            }
        case .resfriamento:
            mover("iniciadoEm", "iniciadoEmMillis"); mover("concluidoEm", "concluidoEmMillis")
            if let leituras = b["leituras"] as? [[String: Any]] {
                b["leituras"] = leituras.map { item in ["emMillis": item["em"] ?? item["emMillis"] ?? NSNull(), "temperatura": item["temperatura"] ?? NSNull()] }
            }
        case .visita:
            mover("iniciadaEm", "iniciadaEmMillis"); mover("encerradaEm", "encerradaEmMillis")
            if let assinatura = b.removeValue(forKey: "assinatura") as? [String: Any] {
                b["assinaturaNome"] = assinatura["nomeDeQuemRecebeu"]; b["assinaturaCargo"] = assinatura["cargo"]; b["assinaturaEmMillis"] = assinatura["coletadaEm"]
            }
            // Respostas e NC são eventos próprios, com versões e ids próprios.
            b.removeValue(forKey: "respostas"); b.removeValue(forKey: "naoConformidades")
            if let extras = b["itensExtras"] as? [[String: Any]] { b["itensExtras"] = extras.map(itemDoContrato) }
        case .respostaDeVisita:
            mover("respondidoEm", "respondidoEmMillis")
        case .naoConformidade:
            if let prazo = b.removeValue(forKey: "prazo") { b["prazoIso"] = try iso(prazo, civil: true) }
            mover("abertaEm", "abertaEmMillis"); mover("fechadaEm", "fechadaEmMillis")
        case .documento:
            if let emitida = b.removeValue(forKey: "emitidoEm") { b["emitidoEmIso"] = try iso(emitida, civil: true) }
            if let vence = b.removeValue(forKey: "venceEm") { b["venceEmIso"] = try iso(vence, civil: true) }
        case .compromisso:
            if let quando = b["quando"], quando is NSNumber { b["quando"] = try iso(quando, civil: false) }
        case .fichaTecnica:
            mover("atualizadaEm", "atualizadaEmMillis")
        case .insumo:
            if let preco = b.removeValue(forKey: "preco") as? [String: Any] {
                b["precoCentavos"] = (preco["valor"] as? [String: Any])?["centavos"]
                b["precoPorQuantidade"] = (preco["por"] as? [String: Any])?["valor"]
                b["precoPorUnidade"] = (preco["por"] as? [String: Any])?["unidade"]
            }
        default: break
        }
        if let anexos = b["anexos"] as? [[String: Any]] { b["anexos"] = anexos.compactMap { $0["id"] as? String } }
        let dados = try JSONSerialization.data(withJSONObject: b, options: [.sortedKeys])
        return String(decoding: dados, as: UTF8.self)
    }

    /// Item de roteiro no formato do contrato: tipo em minúsculas (`sim_nao`),
    /// gravidade como enum da API e a polaridade do sim/não como `naoConformeQuando`.
    static func itemDoContrato(_ item: [String: Any]) -> [String: Any] {
        var i = item
        if let tipo = i["tipo"] as? String { i["tipo"] = tipo.lowercased() }
        if let gravidade = i["gravidadePadrao"] as? String { i["gravidadePadrao"] = enumApi(gravidade) }
        if let sim = i.removeValue(forKey: "naoConformeQuandoSim") as? Bool {
            if (i["tipo"] as? String) == TipoDeItem.simNao.rawValue { i["naoConformeQuando"] = sim ? "sim" : "nao" }
        }
        if i["faixa"] is NSNull { i.removeValue(forKey: "faixa") }
        if (i["opcoes"] as? [Any])?.isEmpty == true { i.removeValue(forKey: "opcoes") }
        return i
    }

    private static func normalizar(_ valor: Any, chave: String = "") -> Any {
        if let d = valor as? [String: Any] {
            if d.count == 1, let id = d["valor"] as? String { return Id(id).valor }
            var resultado: [String: Any] = [:]
            for (k, v) in d { resultado[k] = normalizar(v, chave: k) }
            return resultado
        }
        if let a = valor as? [Any] { return a.map { normalizar($0, chave: chave) } }
        if let id = valor as? String, chave == "id" || chave.hasSuffix("Id") { return Id(id).valor }
        let enums: Set<String> = ["conservacao", "base", "criterio", "unidade", "perfil", "tipo", "situacao", "resposta", "gravidade", "motivo", "origemDaComposicao", "alergenicos", "podeConter", "turnos", "turnosObrigatorios"]
        if let s = valor as? String, enums.contains(chave) { return enumApi(s) }
        return valor
    }
    private static func enumApi(_ valor: String) -> String {
        valor.replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1_$2", options: .regularExpression).uppercased()
    }
    private static func iso(_ valor: Any?, civil: Bool) throws -> String {
        guard let valor else { throw Falha.data }
        if valor is NSNull { throw Falha.data }
        if let string = valor as? String { return string }
        guard let millis = valor as? NSNumber, millis.doubleValue.isFinite else { throw Falha.data }
        let data = Date(timeIntervalSince1970: millis.doubleValue / 1000)
        if civil {
            let formato = DateFormatter(); formato.locale = Locale(identifier: "en_US_POSIX"); formato.timeZone = TimeZone(identifier: "America/Sao_Paulo"); formato.dateFormat = "yyyy-MM-dd"
            return formato.string(from: data)
        }
        let formato = ISO8601DateFormatter(); formato.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formato.string(from: data)
    }
}
