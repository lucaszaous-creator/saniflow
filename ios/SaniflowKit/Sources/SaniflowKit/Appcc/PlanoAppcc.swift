import Foundation

/// O que o gerador do Plano APPCC recebe. Formato neutro, o mesmo dos casos
/// compartilhados com o portal e o Android (`core/src/test/resources/appcc-casos.json`):
/// o aplicativo converte o cadastro local (`PlanoAppcc.gerar(unidade:...)`) e o
/// portal converte o snapshot.
public struct EntradaAppcc: Hashable, Sendable {
    public struct Unidade: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let uf: String?
        public let segmento: String?
        public init(id: String, nome: String, uf: String? = nil, segmento: String? = nil) {
            self.id = id; self.nome = nome; self.uf = uf; self.segmento = segmento
        }
    }

    public struct Passo: Hashable, Sendable {
        public let descricao: String
        public let critico: Bool
        public init(descricao: String, critico: Bool = false) { self.descricao = descricao; self.critico = critico }
    }

    public struct Ingrediente: Hashable, Sendable {
        public let nome: String
        public let insumoId: String?
        public init(nome: String, insumoId: String?) { self.nome = nome; self.insumoId = insumoId }
    }

    public struct Ficha: Hashable, Sendable {
        public let id: String
        public let nome: String
        /// `RESFRIADO`, `CONGELADO`, `AMBIENTE` ou `DESCONGELAMENTO`, como no contrato.
        public let conservacao: String?
        public let validadeEmDias: Int?
        public let passos: [Passo]
        public let ingredientes: [Ingrediente]
        public let ativa: Bool
        public init(id: String, nome: String, conservacao: String?, validadeEmDias: Int? = nil,
                    passos: [Passo] = [], ingredientes: [Ingrediente] = [], ativa: Bool = true) {
            self.id = id; self.nome = nome; self.conservacao = conservacao; self.validadeEmDias = validadeEmDias
            self.passos = passos; self.ingredientes = ingredientes; self.ativa = ativa
        }
    }

    public struct Insumo: Hashable, Sendable {
        public let id: String
        public let nome: String
        /// Códigos do contrato (`TRIGO`, `CASTANHA_DE_CAJU`).
        public let alergenicos: [String]
        public init(id: String, nome: String, alergenicos: [String] = []) {
            self.id = id; self.nome = nome; self.alergenicos = alergenicos
        }
    }

    public struct Equipamento: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let minimo: Double?
        public let maximo: Double?
        /// `MANHA`, `TARDE`, `NOITE`.
        public let turnos: [String]
        public let ativo: Bool
        public init(id: String, nome: String, minimo: Double?, maximo: Double?, turnos: [String] = [], ativo: Bool = true) {
            self.id = id; self.nome = nome; self.minimo = minimo; self.maximo = maximo; self.turnos = turnos; self.ativo = ativo
        }
    }

    public struct Regra: Hashable, Sendable {
        public let quantidade: Int
        /// `DIAS` ou `HORAS`.
        public let unidade: String
        public init(quantidade: Int, unidade: String) { self.quantidade = quantidade; self.unidade = unidade }
    }

    public struct Produto: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let fichaId: String?
        public let regras: [String: Regra]
        public let ativo: Bool
        public init(id: String, nome: String, fichaId: String? = nil, regras: [String: Regra] = [:], ativo: Bool = true) {
            self.id = id; self.nome = nome; self.fichaId = fichaId; self.regras = regras; self.ativo = ativo
        }
    }

    public let unidade: Unidade
    public let fichas: [Ficha]
    public let insumos: [Insumo]
    public let equipamentos: [Equipamento]
    public let produtos: [Produto]

    public init(unidade: Unidade, fichas: [Ficha] = [], insumos: [Insumo] = [], equipamentos: [Equipamento] = [],
                produtos: [Produto] = []) {
        self.unidade = unidade; self.fichas = fichas; self.insumos = insumos
        self.equipamentos = equipamentos; self.produtos = produtos
    }
}

/// Plano APPCC proposto para uma unidade (docs/plano-ondas-1-4.md, item 16).
///
/// Espelha `PlanoAppcc.kt` e `site/portal/appcc.js` passo a passo: o modo de
/// preparo e a conservação de cada ficha dizem por quais etapas a preparação
/// passa; a faixa de cada equipamento diz o que ele guarda e qual rotina de
/// medição monitora a etapa. É proposta — só vale depois que a responsável
/// técnica confere no local, valida e assina pelo portal. Determinístico: mesma
/// entrada, mesmo plano, mesma `impressao`.
public struct PlanoAppcc: Hashable, Sendable {

    public struct Produto: Hashable, Sendable {
        public let id: String
        /// `ficha` ou `produto` (produto do catálogo sem ficha técnica).
        public let tipo: String
        public let nome: String
        public let familia: String
        public let conservacao: String?
        public let servico: String?
        public let alergenicos: [String]
        public let fatos: [String]
        public let passosCriticos: [String]
        public let fluxo: [String]
    }

    public struct Familia: Hashable, Sendable {
        public let chave: String
        public let nome: String
        public let produtos: [String]
        public let fluxo: [String]
    }

    public struct Equipamento: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let faixa: String
        public let uso: String?
        public let usoRotulo: String?
        public let turnos: String
    }

    public struct Perigo: Hashable, Sendable {
        public let tipo: String
        public let descricao: String
        public let alergenico: Bool

        public var rotuloDoTipo: String {
            if alergenico { return "Químico (alergênico)" }
            switch tipo {
            case "biologico": return "Biológico"
            case "quimico": return "Químico"
            default: return "Físico"
            }
        }
    }

    public struct Decisao: Hashable, Sendable {
        public let respostas: String
        public let porque: String
    }

    public struct Limite: Hashable, Sendable {
        public let descricao: String
        public let valor: String
        public let fonte: String
        public let url: String
        public let aPartirDe: String?
    }

    public struct Monitoramento: Hashable, Sendable {
        public let oque: String
        public let como: String
        public let frequencia: String
        public let responsavel: String
        public let noBopra: String
    }

    public struct Etapa: Hashable, Sendable, Identifiable {
        public let id: String
        public let nome: String
        public let produtos: [String]
        public let equipamentos: [String]
        public let medidaDeControle: String
        public let perigos: [Perigo]
        public let pcc: Bool
        public let numero: String?
        public let decisao: Decisao
        public let limites: [Limite]
        public let monitoramento: Monitoramento
        public let acaoCorretiva: String
        public let verificacao: String
        public let registro: String
        public let aConfirmar: [String]

        /// Etapa que entrou pela cozinha (equipamento, secos), sem preparação ligada.
        public var comumACozinha: Bool { produtos.isEmpty }
        public var classificacao: String { numero ?? "PC" }
    }

    /// `dado` falta no cadastro; `conferir` é decisão da RT. `alvoTipo`: unidade, ficha, equipamento ou produto.
    public struct Pendencia: Hashable, Sendable {
        public let codigo: String
        public let tipo: String
        public let texto: String
        public let alvoTipo: String
        public let alvoId: String?
    }

    public let catalogo: String
    public let unidade: EntradaAppcc.Unidade
    /// `2026-10-28`.
    public let data: String
    /// Norma paulista aplicada, ou nulo fora de SP.
    public let normaSp: String?
    public let produtos: [Produto]
    public let familias: [Familia]
    public let equipamentos: [Equipamento]
    public let etapas: [Etapa]
    public let pendencias: [Pendencia]
    public let avisos: [String]
    public let registrosGerais: String
    public let revisao: String
    public let mesesDeValidade: Int
    public let fontes: [CatalogoAppcc.Fonte]
    /// Resumo do conteúdo (etapas, PCC, preparações, pendências): muda quando o plano muda.
    public let impressao: String

    public var pccs: [Etapa] { etapas.filter(\.pcc) }
    public var pendenciasDeDados: [Pendencia] { pendencias.filter { $0.tipo == "dado" } }
    public var pendenciasAConferir: [Pendencia] { pendencias.filter { $0.tipo == "conferir" } }

    /// `data` em ISO (`2026-10-28`).
    public static func gerar(_ entrada: EntradaAppcc, data: String, catalogo: CatalogoAppcc) -> PlanoAppcc {
        var gerador = GeradorAppcc(entrada: entrada, dataIso: data, cat: catalogo)
        return gerador.gerar()
    }

    // MARK: - Utilidades compartilhadas com o portal (mesmo comportamento em appcc.js)

    /// Sem acento, minúsculas, só letras e números separados por um espaço.
    public static func normalizar(_ texto: String) -> String {
        let semMarcas = String(String.UnicodeScalarView(texto.decomposedStringWithCanonicalMapping.unicodeScalars.filter { escalar in
            switch escalar.properties.generalCategory {
            case .nonspacingMark, .spacingMark, .enclosingMark: return false
            default: return true
            }
        })).lowercased()
        var saida = ""
        var separar = false
        for escalar in semMarcas.unicodeScalars {
            let v = escalar.value
            if (v >= 0x61 && v <= 0x7A) || (v >= 0x30 && v <= 0x39) {
                if separar, !saida.isEmpty { saida.append(" ") }
                separar = false
                saida.unicodeScalars.append(escalar)
            } else {
                separar = true
            }
        }
        return saida
    }

    /// Algum termo aparece no texto já normalizado? `*` no fim do termo casa com o começo da palavra.
    public static func casa(_ termos: [String], _ normalizado: String) -> Bool {
        let palavras = normalizado.split(separator: " ").map(String.init)
        return termos.contains { termo in
            let partes = termo.components(separatedBy: " ")
            guard partes.count <= palavras.count else { return false }
            return (0...(palavras.count - partes.count)).contains { i in
                partes.indices.allSatisfy { k in
                    let p = partes[k]
                    return p.hasSuffix("*") ? palavras[i + k].hasPrefix(String(p.dropLast())) : palavras[i + k] == p
                }
            }
        }
    }

    /// `2`, `-18`, `2,5`: o número como sai no plano.
    public static func numero(_ v: Double) -> String {
        if v == v.rounded(.down), v.isFinite { return String(Int64(v)) }
        return String(format: "%.1f", v).replacingOccurrences(of: ".", with: ",")
    }

    public static func faixa(_ minimo: Double?, _ maximo: Double?) -> String {
        if let minimo, let maximo { return "\(numero(minimo)) a \(numero(maximo)) °C" }
        if let minimo { return "mínimo \(numero(minimo)) °C" }
        if let maximo { return "máximo \(numero(maximo)) °C" }
        return "sem faixa"
    }

    /// `2026-10-28` → `28/10/2026`.
    public static func dataBr(_ iso: String) -> String {
        iso.components(separatedBy: "-").reversed().joined(separator: "/")
    }

    /// FNV-1a de 32 bits em hexadecimal: o mesmo número no portal, no Android e no iOS.
    public static func fnv1a(_ texto: String) -> String {
        var h: UInt32 = 0x811c9dc5
        for b in texto.utf8 {
            h ^= UInt32(b)
            h = h &* 0x01000193
        }
        return String(format: "%08x", h)
    }

    /// `cozinhaIndustrial` → `COZINHA_INDUSTRIAL`: o código do contrato a partir do caso Swift.
    public static func codigo(_ valor: String) -> String {
        valor.replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1_$2", options: .regularExpression).uppercased()
    }
}

// MARK: - A partir do cadastro do aplicativo

extension PlanoAppcc {

    /// Fichas, insumos, equipamentos e produtos da unidade, com os tipos do
    /// domínio. `fichasArquivadas` entram como inativas e ficam fora do plano.
    public static func gerar(unidade: Unidade, fichas: [FichaTecnica], equipamentos: [SaniflowKit.Equipamento],
                             produtos: [SaniflowKit.Produto], insumos: [SaniflowKit.Insumo], data: String,
                             fichasArquivadas: Set<String> = [], catalogo: CatalogoAppcc) -> PlanoAppcc {
        gerar(entrada(unidade: unidade, fichas: fichas, equipamentos: equipamentos, produtos: produtos,
                      insumos: insumos, fichasArquivadas: fichasArquivadas),
              data: data, catalogo: catalogo)
    }

    public static func entrada(unidade: Unidade, fichas: [FichaTecnica], equipamentos: [SaniflowKit.Equipamento],
                               produtos: [SaniflowKit.Produto], insumos: [SaniflowKit.Insumo],
                               fichasArquivadas: Set<String> = []) -> EntradaAppcc {
        let u = EntradaAppcc.Unidade(id: unidade.id.valor, nome: unidade.nome, uf: unidade.uf,
                                     segmento: codigo(unidade.segmento.rawValue))
        let fs: [EntradaAppcc.Ficha] = fichas.map { f in
            let passos = f.modoDePreparo.sorted { $0.ordem < $1.ordem }
                .map { EntradaAppcc.Passo(descricao: $0.descricao, critico: $0.pontoCritico) }
            let ingredientes = f.ingredientes.map { EntradaAppcc.Ingrediente(nome: $0.nome, insumoId: $0.insumoId.valor) }
            return EntradaAppcc.Ficha(id: f.id.valor, nome: f.nome, conservacao: codigo(f.conservacao.rawValue),
                                      validadeEmDias: f.validadeEmDias, passos: passos, ingredientes: ingredientes,
                                      ativa: !fichasArquivadas.contains(f.id.valor))
        }
        let ins: [EntradaAppcc.Insumo] = insumos.map { i in
            let codigos = Alergenico.allCases.filter { i.alergenicos.contains($0) }.map(MatrizDeAlergenos.codigo)
            return EntradaAppcc.Insumo(id: i.id.valor, nome: i.nome, alergenicos: codigos)
        }
        let eqs: [EntradaAppcc.Equipamento] = equipamentos.map { e in
            let turnos = Turno.allCases.filter { e.turnosObrigatorios.contains($0) }.map { codigo($0.rawValue) }
            return EntradaAppcc.Equipamento(id: e.id.valor, nome: e.nome, minimo: e.faixa.minimo, maximo: e.faixa.maximo,
                                            turnos: turnos, ativo: e.ativo)
        }
        let ps: [EntradaAppcc.Produto] = produtos.map { p in
            var regras: [String: EntradaAppcc.Regra] = [:]
            for (conservacao, regra) in p.regras {
                regras[codigo(conservacao.rawValue)] = EntradaAppcc.Regra(quantidade: regra.quantidade,
                                                                          unidade: regra.unidade == .dias ? "DIAS" : "HORAS")
            }
            return EntradaAppcc.Produto(id: p.id.valor, nome: p.nome, fichaId: p.fichaTecnicaId?.valor, regras: regras, ativo: p.ativo)
        }
        return EntradaAppcc(unidade: u, fichas: fs, insumos: ins, equipamentos: eqs, produtos: ps)
    }
}

// MARK: - O algoritmo, passo a passo como em site/portal/appcc.js (`gerar`)

private struct GeradorAppcc {
    let entrada: EntradaAppcc
    let dataIso: String
    let cat: CatalogoAppcc
    let uf: String?
    let sp: Bool
    let ordem: [String]
    var pendencias: [PlanoAppcc.Pendencia] = []

    struct Item {
        let id: String
        let tipo: String
        /// Ficha com modo de preparo: só ela diz o que vem depois de cada etapa (P4).
        let preparoConhecido: Bool
        let nome: String
        let familia: String
        let conservacao: String?
        let servico: String?
        let alergenicos: [String]
        let fatos: [String]
        let passosCriticos: [String]
        let fluxo: [String]
    }

    struct Flags {
        var conservacao: String?
        var coccao = false
        var resfriamento = false
        var servidoQuente = false
        var servidoFrio = false
        var hortifrutiCru = false

        func logico(_ chave: String) -> Bool? {
            switch chave {
            case "coccao": return coccao
            case "resfriamento": return resfriamento
            case "servidoQuente": return servidoQuente
            case "servidoFrio": return servidoFrio
            case "hortifrutiCru": return hortifrutiCru
            default: return nil
            }
        }
    }

    struct Classificado {
        let e: EntradaAppcc.Equipamento
        let uso: CatalogoAppcc.UsoDeEquipamento?
    }

    init(entrada: EntradaAppcc, dataIso: String, cat: CatalogoAppcc) {
        self.entrada = entrada
        self.dataIso = dataIso
        self.cat = cat
        let limpa = (entrada.unidade.uf ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        uf = limpa.isEmpty ? nil : limpa
        sp = limpa == "SP"
        ordem = cat.etapas.map(\.id)
    }

    mutating func pendencia(_ codigo: String, _ tipo: String, _ texto: String, _ alvoTipo: String, _ alvoId: String?) {
        pendencias.append(PlanoAppcc.Pendencia(codigo: codigo, tipo: tipo, texto: texto, alvoTipo: alvoTipo, alvoId: alvoId))
    }

    func aplicarRegras(_ flags: Flags) -> Set<String> {
        var etapas = Set<String>()
        for regra in cat.regras {
            var vale = true
            if let lista = regra.conservacao {
                if let c = flags.conservacao { vale = lista.contains(c) } else { vale = false }
            }
            for (chave, esperado) in regra.logicos where vale {
                vale = flags.logico(chave) == esperado
            }
            if vale { etapas.formUnion(regra.incluir) }
        }
        return etapas
    }

    func ordenar(_ ids: Set<String>) -> [String] {
        var lista = ordem.filter { ids.contains($0) }
        if lista.contains("resfriamento") {
            let mover = cat.depoisDoResfriamento.filter { lista.contains($0) }
            lista.removeAll { mover.contains($0) }
            if let i = lista.firstIndex(of: "resfriamento") { lista.insert(contentsOf: mover, at: i + 1) }
        }
        return lista
    }

    func rotuloConservacao(_ c: String) -> String {
        switch c {
        case "CONGELADO": return "congelada"
        case "RESFRIADO": return "resfriada"
        case "AMBIENTE": return "em temperatura ambiente"
        case "DESCONGELAMENTO": return "em descongelamento"
        default: return c.lowercased()
        }
    }

    func ordenarAlergenicos(_ codigos: [String]) -> [String] {
        let conhecidos = cat.alergenicos.chaves.filter { codigos.contains($0) }
        var outros: [String] = []
        for c in codigos where !cat.alergenicos.contem(c) && !outros.contains(c) { outros.append(c) }
        return (conhecidos + outros).map { cat.alergenicos[$0] ?? $0.lowercased() }
    }

    func familia(coccao: Bool, resfriamento: Bool, quente: Bool, frio: Bool, hortifrutiCru: Bool) -> String {
        if coccao && resfriamento && quente { return "COZIDA_REAQUECIDA" }
        if coccao && quente { return "COZIDA_QUENTE" }
        if coccao && frio { return "COZIDA_FRIA" }
        if coccao { return "COZIDA_GUARDADA" }
        if hortifrutiCru { return "CRUA_HORTIFRUTI" }
        if frio { return "PRONTA_FRIA" }
        return "ARMAZENADA"
    }

    func normaAplicavel(_ id: String) -> Bool {
        guard let n = cat.normas[id] else { return false }
        if n.ambito == "federal" { return true }
        guard sp else { return false }
        guard let ate = n.vigenteAte else { return true }
        return dataIso <= ate
    }

    func palavras(_ chave: String) -> [String] { cat.palavras[chave] ?? [] }

    static func juntarE(_ lista: [String]) -> String {
        guard lista.count > 1 else { return lista.joined() }
        return lista.dropLast().joined(separator: ", ") + " e " + (lista.last ?? "")
    }

    // MARK: Itens

    mutating func itemDaFicha(_ f: EntradaAppcc.Ficha, insumos: [String: EntradaAppcc.Insumo]) -> Item {
        let preparo = PlanoAppcc.normalizar(f.passos.map(\.descricao).joined(separator: " "))
        let ingredientes = PlanoAppcc.normalizar(f.ingredientes.map(\.nome).joined(separator: " "))
        let coccao = PlanoAppcc.casa(palavras("coccao"), preparo)
        let resfrTexto = PlanoAppcc.casa(palavras("resfriamento"), preparo)
        let quenteTexto = PlanoAppcc.casa(palavras("servidoQuente"), preparo)
        let frioTexto = PlanoAppcc.casa(palavras("servidoFrio"), preparo)
        let higTexto = PlanoAppcc.casa(palavras("higienizacao"), preparo)
        let temHortifruti = PlanoAppcc.casa(palavras("hortifruti"), ingredientes)
        let conservacao = f.conservacao
        var quente = quenteTexto
        var frio = frioTexto
        var deduzido: String?
        if !quenteTexto && !frioTexto {
            if coccao { quente = true; deduzido = "quente" } else if conservacao == "RESFRIADO" { frio = true; deduzido = "frio" }
        }
        let guardadaFria = ["RESFRIADO", "CONGELADO", "DESCONGELAMENTO"].contains(conservacao ?? "")
        let resfriamento = resfrTexto || (coccao && guardadaFria) || (coccao && frio)
        let hortifrutiCru = higTexto || (!coccao && temHortifruti)

        let codigos = f.ingredientes.compactMap { $0.insumoId.flatMap { insumos[$0] } }.flatMap(\.alergenicos)
        let semInsumo = f.ingredientes.filter { i in i.insumoId.map { insumos[$0] == nil } ?? true }.count

        if f.passos.isEmpty {
            pendencia("FICHA_SEM_MODO_DE_PREPARO", "dado",
                      "«\(f.nome)» não tem modo de preparo: as etapas saíram só da conservação. Descreva o preparo para o plano incluir cocção, resfriamento e serviço.",
                      "ficha", f.id)
        }
        if semInsumo > 0 {
            let quantos = semInsumo == 1 ? "1 ingrediente" : "\(semInsumo) ingredientes"
            pendencia("INGREDIENTE_SEM_INSUMO", "dado",
                      "«\(f.nome)» tem \(quantos) sem insumo cadastrado; os alergênicos podem estar incompletos.", "ficha", f.id)
        }
        if let deduzido {
            let origem = deduzido == "quente" ? "da cocção" : "da conservação"
            pendencia("SERVICO_DEDUZIDO", "conferir",
                      "«\(f.nome)»: o serviço \(deduzido) foi deduzido \(origem). Escreva «servir quente» ou «servir frio» no modo de preparo para confirmar.",
                      "ficha", f.id)
        }
        if conservacao == "RESFRIADO", let dias = f.validadeEmDias {
            let limite = sp && coccao ? cat.resfriadoDiasSpPosCoccao : cat.resfriadoDiasFederal
            let fonte = sp && coccao ? cat.fonteValidadeSp : cat.fonteValidadeFederal
            if dias > limite {
                pendencia("VALIDADE_ACIMA_DO_LIMITE", "conferir",
                          "«\(f.nome)»: validade de \(dias) dias resfriada passa do limite de \(limite) dias (\(fonte)). Confirme o prazo.",
                          "ficha", f.id)
            }
        }

        let flags = Flags(conservacao: conservacao, coccao: coccao, resfriamento: resfriamento,
                          servidoQuente: quente, servidoFrio: frio, hortifrutiCru: hortifrutiCru)
        var fatos: [String] = []
        if coccao {
            fatos.append("Cocção encontrada no modo de preparo.")
        } else {
            fatos.append(f.passos.isEmpty ? "Sem modo de preparo cadastrado." : "Sem cocção no modo de preparo.")
        }
        if let conservacao {
            fatos.append("Guardada \(rotuloConservacao(conservacao)), conforme a ficha.")
        } else {
            fatos.append("Ficha sem forma de conservação.")
        }
        if resfriamento {
            if resfrTexto {
                fatos.append("Resfriamento citado no modo de preparo.")
            } else if coccao && guardadaFria {
                fatos.append("Resfriamento deduzido: cozida e guardada \(rotuloConservacao(conservacao ?? "")).")
            } else {
                fatos.append("Resfriamento deduzido: cozida e servida fria.")
            }
        }
        if quenteTexto && frioTexto {
            fatos.append("Servida quente e fria, conforme o modo de preparo.")
        } else if quenteTexto {
            fatos.append("Servida quente, conforme o modo de preparo.")
        } else if frioTexto {
            fatos.append("Servida fria, conforme o modo de preparo.")
        } else if deduzido == "quente" {
            fatos.append("Servida quente, deduzido da cocção: confirme.")
        } else if deduzido == "frio" {
            fatos.append("Servida fria, deduzido da conservação: confirme.")
        }
        if hortifrutiCru { fatos.append(higTexto ? "Higienização citada no modo de preparo." : "Hortifrúti cru entre os ingredientes.") }

        let servico: String? = quente && frio ? "quente e frio" : (quente ? "quente" : (frio ? "frio" : nil))
        return Item(id: f.id, tipo: "ficha", preparoConhecido: !f.passos.isEmpty, nome: f.nome,
                    familia: familia(coccao: coccao, resfriamento: resfriamento, quente: quente, frio: frio, hortifrutiCru: hortifrutiCru),
                    conservacao: conservacao, servico: servico, alergenicos: ordenarAlergenicos(codigos), fatos: fatos,
                    passosCriticos: f.passos.filter(\.critico).map(\.descricao), fluxo: ordenar(aplicarRegras(flags)))
    }

    mutating func itemDoProduto(_ p: EntradaAppcc.Produto, idsDeFicha: Set<String>) -> Item? {
        if p.regras.isEmpty {
            pendencia("PRODUTO_SEM_REGRA", "dado", "«\(p.nome)» não tem regra de validade cadastrada.", "produto", p.id)
        }
        if let resfriado = p.regras["RESFRIADO"], resfriado.unidade == "DIAS", resfriado.quantidade > cat.resfriadoDiasFederal {
            pendencia("VALIDADE_ACIMA_DO_LIMITE", "conferir",
                      "«\(p.nome)»: regra de \(resfriado.quantidade) dias resfriado passa do limite de \(cat.resfriadoDiasFederal) dias para preparado a 4 °C (\(cat.fonteValidadeFederal)). Confirme se o prazo vem do fabricante.",
                      "produto", p.id)
        }
        if let fichaId = p.fichaId, idsDeFicha.contains(fichaId) { return nil }
        let presentes = ["CONGELADO", "RESFRIADO", "AMBIENTE", "DESCONGELAMENTO"].filter { p.regras[$0] != nil }
        guard let primeira = presentes.first else { return nil }
        var etapas = Set<String>()
        for c in presentes { etapas.formUnion(aplicarRegras(Flags(conservacao: c))) }
        let rotulos = presentes.map { rotuloConservacao($0) }.joined(separator: ", ")
        return Item(id: p.id, tipo: "produto", preparoConhecido: false, nome: p.nome, familia: "ARMAZENADA",
                    conservacao: primeira, servico: nil, alergenicos: [],
                    fatos: ["Sem ficha técnica: etapas pela regra de validade (\(rotulos))."],
                    passosCriticos: [], fluxo: ordenar(etapas))
    }

    /// O uso de cada equipamento sai da faixa (e do nome, para balcão de exposição).
    mutating func classificar(_ e: EntradaAppcc.Equipamento) -> Classificado {
        let faixa = PlanoAppcc.faixa(e.minimo, e.maximo)
        if e.minimo == nil && e.maximo == nil {
            pendencia("EQUIPAMENTO_SEM_FAIXA", "dado",
                      "«\(e.nome)» não tem faixa de temperatura. Informe o mínimo e o máximo para ele entrar no monitoramento.",
                      "equipamento", e.id)
            return Classificado(e: e, uso: nil)
        }
        let nome = PlanoAppcc.normalizar(e.nome)
        let uso = cat.usos.first { u in
            let cabeMaximo = u.maximoAte.map { ate in e.maximo.map { $0 <= ate } ?? false } ?? true
            let cabeMinimo = u.minimoDe.map { de in e.minimo.map { $0 >= de } ?? false } ?? true
            return cabeMaximo && cabeMinimo && (u.nomes.isEmpty || PlanoAppcc.casa(u.nomes, nome))
        }
        if let uso {
            if normaAplicavel(uso.limite.norma) {
                let l = uso.limite
                let fora: Bool = l.tipo == "maximo"
                    ? (e.maximo.map { $0 > l.valor } ?? true)
                    : (e.minimo.map { $0 < l.valor } ?? true)
                if fora {
                    pendencia("FAIXA_FORA_DO_LIMITE", "conferir",
                              "A faixa de «\(e.nome)» (\(faixa)) não cumpre o limite de \(l.texto). Revise a faixa ou confirme o uso do equipamento.",
                              "equipamento", e.id)
                }
            }
        } else {
            pendencia("EQUIPAMENTO_FAIXA_INDEFINIDA", "dado",
                      "A faixa de «\(e.nome)» (\(faixa)) não indica se é refrigeração, congelamento ou manutenção a quente. Revise o mínimo e o máximo.",
                      "equipamento", e.id)
        }
        return Classificado(e: e, uso: uso)
    }

    // MARK: Árvore decisória

    /// Codex: P1 é sempre sim nestas etapas, que têm medida de controle.
    func decidir(_ e: CatalogoAppcc.Etapa, naEtapa: [Item]) -> (pcc: Bool, respostas: String) {
        let a = e.arvore
        if !a.significativo { return (false, "Perigo controlado pelos pré-requisitos (Boas Práticas e POP): não é PCC.") }
        if a.p2 == true {
            return (true, "P1 sim: há medida de controle. P2 sim: a etapa foi feita para eliminar ou reduzir o perigo a nível aceitável.")
        }
        if a.p3 == false { return (false, "P1 sim. P2 não. P3 não: o perigo não chega a nível inaceitável nesta etapa.") }
        if a.p4 == .nao {
            return (true, "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 não: nenhuma etapa seguinte elimina o perigo.")
        }
        if a.p4 == .etapaSeguinte {
            // Só conta quem tem modo de preparo: sem ele não se sabe o que vem depois.
            let comFicha = naEtapa.filter(\.preparoConhecido)
            let semEliminacao = comFicha.filter { item in
                guard let i = item.fluxo.firstIndex(of: e.id) else { return true }
                return !item.fluxo[(i + 1)...].contains { cat.etapasQueEliminam.contains($0) }
            }
            if comFicha.isEmpty {
                return (false, "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim, presumido: nenhuma ficha com modo de preparo mostra o que vem depois desta etapa; confirme.")
            }
            if semEliminacao.isEmpty {
                return (false, "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim: uma etapa seguinte (cocção, reaquecimento ou higienização) elimina ou reduz o perigo.")
            }
            let nomes = semEliminacao.map(\.nome).joined(separator: ", ")
            return (true, "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 não para \(nomes): nenhuma etapa seguinte elimina o perigo.")
        }
        return (false, "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim: uma etapa seguinte elimina ou reduz o perigo.")
    }

    // MARK: Plano

    mutating func gerar() -> PlanoAppcc {
        let un = entrada.unidade
        if uf == nil {
            pendencia("UNIDADE_SEM_UF", "dado", "Informe a UF de «\(un.nome)»: sem ela o plano usa só os limites federais.", "unidade", un.id)
        }
        let fichas = entrada.fichas.filter(\.ativa)
        if fichas.isEmpty {
            pendencia("SEM_FICHAS", "dado",
                      "Nenhuma ficha técnica ativa nesta unidade. O plano traz só as etapas comuns à cozinha; cadastre as fichas para montar o fluxo de cada preparação.",
                      "ficha", nil)
        }
        var insumos: [String: EntradaAppcc.Insumo] = [:]
        for i in entrada.insumos { insumos[i.id] = i }

        var itens: [Item] = []
        for f in fichas { itens.append(itemDaFicha(f, insumos: insumos)) }
        let idsDeFicha = Set(fichas.map(\.id))
        for p in entrada.produtos where p.ativo {
            if let item = itemDoProduto(p, idsDeFicha: idsDeFicha) { itens.append(item) }
        }

        var classificados: [Classificado] = []
        for e in entrada.equipamentos where e.ativo { classificados.append(classificar(e)) }

        var incluidas = Set<String>()
        for item in itens { incluidas.formUnion(item.fluxo) }
        for c in classificados { if let uso = c.uso { incluidas.formUnion(uso.etapas) } }
        incluidas.formUnion(cat.sempre)
        if let segmento = un.segmento?.uppercased(), cat.transporteNosSegmentos.contains(segmento) {
            incluidas.insert("transporte")
            pendencia("TRANSPORTE_DEDUZIDO", "conferir",
                      "«\(un.nome)» é de catering: o plano incluiu o transporte de refeições. Confirme com a cozinha.", "unidade", un.id)
        }

        let turnosRotulo = ["MANHA": "manhã", "TARDE": "tarde", "NOITE": "noite"]
        let equipamentos: [PlanoAppcc.Equipamento] = classificados.map { c in
            let turnos = Self.juntarE(c.e.turnos.map { turnosRotulo[$0] ?? $0.lowercased() })
            return PlanoAppcc.Equipamento(id: c.e.id, nome: c.e.nome, faixa: PlanoAppcc.faixa(c.e.minimo, c.e.maximo),
                                          uso: c.uso?.uso, usoRotulo: c.uso?.rotulo, turnos: turnos)
        }

        let todosAlergenicos = itens.flatMap(\.alergenicos)
        var avisados = Set<String>()
        var numero = 0
        var etapas: [PlanoAppcc.Etapa] = []
        for id in ordem where incluidas.contains(id) {
            guard let e = cat.etapa(id) else { continue }
            let naEtapa = itens.filter { $0.fluxo.contains(id) }
            let eqs: [PlanoAppcc.Equipamento] = e.equipamento.map { uso in equipamentos.filter { $0.uso == uso } } ?? []
            let decisao = decidir(e, naEtapa: naEtapa)

            let alergenicos = naEtapa.isEmpty ? todosAlergenicos : naEtapa.flatMap(\.alergenicos)
            var rotulos = cat.alergenicos.valores.filter { alergenicos.contains($0) }
            for a in alergenicos where !cat.alergenicos.valores.contains(a) && !rotulos.contains(a) { rotulos.append(a) }
            let perigos: [PlanoAppcc.Perigo] = e.perigos.map { p in
                let descricao = p.alergenico && !rotulos.isEmpty ? "\(p.descricao) Nesta unidade: \(rotulos.joined(separator: ", "))." : p.descricao
                return PlanoAppcc.Perigo(tipo: p.tipo, descricao: descricao, alergenico: p.alergenico)
            }

            let limites: [PlanoAppcc.Limite] = e.limites.filter { normaAplicavel($0.norma) }.compactMap { l in
                guard let n = cat.normas[l.norma] else { return nil }
                let aPartirDe = n.vigenteDe.flatMap { de in dataIso < de ? PlanoAppcc.dataBr(de) : nil }
                return PlanoAppcc.Limite(descricao: l.descricao, valor: l.valor, fonte: n.citacao + l.fonte, url: n.url, aPartirDe: aPartirDe)
            }

            let noBopra: String
            if !eqs.isEmpty {
                let lista = eqs.map { q in "\(q.nome) (\(q.faixa)\(q.turnos.isEmpty ? "" : "; \(q.turnos)"))" }
                noBopra = "Medição de temperatura no Bopra: " + lista.joined(separator: "; ") + "."
            } else {
                if let uso = e.equipamento, avisados.insert(uso).inserted {
                    let rotulo = (cat.usos.first { $0.uso == uso }?.rotulo ?? uso).lowercased()
                    pendencia("SEM_EQUIPAMENTO_PARA_ETAPA", "dado",
                              "O plano tem «\(e.nome)», mas nenhum equipamento de \(rotulo) está cadastrado. Cadastre-o em Temperaturas para a medição entrar na rotina.",
                              "equipamento", nil)
                }
                noBopra = e.noBopra
            }
            if decisao.pcc { numero += 1 }
            let m = e.monitoramento
            etapas.append(PlanoAppcc.Etapa(
                id: id, nome: e.nome, produtos: naEtapa.map(\.nome), equipamentos: eqs.map(\.nome),
                medidaDeControle: e.medidaDeControle, perigos: perigos, pcc: decisao.pcc,
                numero: decisao.pcc ? "PCC \(numero)" : nil,
                decisao: PlanoAppcc.Decisao(respostas: decisao.respostas, porque: e.porque), limites: limites,
                monitoramento: PlanoAppcc.Monitoramento(oque: m.oque, como: m.como, frequencia: m.frequencia,
                                                        responsavel: m.responsavel, noBopra: noBopra),
                acaoCorretiva: e.acaoCorretiva, verificacao: e.verificacao, registro: e.registro, aConfirmar: e.aConfirmar
            ))
        }

        var nomesDeFamilia: [String: String] = [:]
        for f in cat.familias { nomesDeFamilia[f.chave] = f.nome }
        let familias: [PlanoAppcc.Familia] = cat.familias.compactMap { f in
            let membros = itens.filter { $0.familia == f.chave }
            guard !membros.isEmpty else { return nil }
            return PlanoAppcc.Familia(chave: f.chave, nome: f.nome, produtos: membros.map(\.nome),
                                      fluxo: ordenar(Set(membros.flatMap(\.fluxo))))
        }
        let produtos: [PlanoAppcc.Produto] = itens.map { i in
            PlanoAppcc.Produto(id: i.id, tipo: i.tipo, nome: i.nome, familia: nomesDeFamilia[i.familia] ?? i.familia,
                               conservacao: i.conservacao, servico: i.servico, alergenicos: i.alergenicos, fatos: i.fatos,
                               passosCriticos: i.passosCriticos, fluxo: i.fluxo)
        }

        let ordenadas = pendencias.filter { $0.tipo == "dado" } + pendencias.filter { $0.tipo == "conferir" }
        let normaSp = Self.normaSp(sp: sp, dataIso: dataIso, cvs5: cat.normas["CVS5"], cvs3: cat.normas["CVS3"])

        let trechoDasEtapas = etapas.map { e in
            "\(e.id)\(e.pcc ? "*" : "")[\(e.produtos.joined(separator: ","))]{\(e.equipamentos.joined(separator: ","))}"
        }.joined(separator: ";")
        let trechoDasPendencias = ordenadas.map { "\($0.codigo):\($0.alvoId ?? "")" }.joined(separator: ";")
        let canonico = "\(cat.versao)|\(un.id)|\(uf ?? "")|\(trechoDasEtapas)|\(trechoDasPendencias)"

        return PlanoAppcc(
            catalogo: cat.versao, unidade: un, data: dataIso, normaSp: normaSp,
            produtos: produtos, familias: familias, equipamentos: equipamentos, etapas: etapas, pendencias: ordenadas,
            avisos: cat.avisos, registrosGerais: cat.registrosGerais, revisao: cat.revisao, mesesDeValidade: cat.mesesDeValidade,
            fontes: cat.fontes, impressao: PlanoAppcc.fnv1a(canonico)
        )
    }

    /// A norma paulista do dia: CVS 5/2013 até a virada, CVS 3/2026 depois.
    static func normaSp(sp: Bool, dataIso: String, cvs5: CatalogoAppcc.Norma?, cvs3: CatalogoAppcc.Norma?) -> String? {
        guard sp, let inicio = cvs3?.vigenteDe else { return nil }
        if dataIso < inicio {
            let fim = cvs5?.vigenteAte.map(PlanoAppcc.dataBr) ?? ""
            return "Portaria CVS 5/2013, até \(fim); a CVS 3/2026 passa a valer em \(PlanoAppcc.dataBr(inicio))"
        }
        return "Portaria CVS 3/2026, desde \(PlanoAppcc.dataBr(inicio))"
    }
}
