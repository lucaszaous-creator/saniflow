import Foundation

/// Catálogo do Plano APPCC: etapas típicas de serviço de alimentação, perigos,
/// árvore decisória, limites com a norma de origem, monitoramento, ação
/// corretiva, verificação e as regras que ligam a ficha técnica às etapas.
///
/// Espelha `CatalogoAppcc.kt`. O conteúdo mora em `site/portal/dados/appcc.json`,
/// o mesmo arquivo que o portal lê, empacotado no aplicativo (project.yml).
/// Conteúdo é dado, não código: corrigir um limite é editar o JSON, e os três
/// geradores (portal, Android e iOS) acompanham.
public struct CatalogoAppcc: Sendable {

    public struct Norma: Hashable, Sendable {
        public let id: String
        public let rotulo: String
        public let citacao: String
        public let ambito: String
        public let vigenteDe: String?
        public let vigenteAte: String?
        public let url: String
    }

    public struct Perigo: Hashable, Sendable {
        public let tipo: String
        public let descricao: String
        public let alergenico: Bool
    }

    /// A P4 da árvore: sim, não, ou "depende da etapa seguinte" de cada preparação.
    public enum RespostaP4: Hashable, Sendable {
        case sim, nao, etapaSeguinte, ausente
    }

    public struct Arvore: Hashable, Sendable {
        public let significativo: Bool
        public let p2: Bool?
        public let p3: Bool?
        public let p4: RespostaP4
    }

    public struct Limite: Hashable, Sendable {
        public let descricao: String
        public let valor: String
        public let fonte: String
        public let norma: String
    }

    public struct Monitoramento: Hashable, Sendable {
        public let oque: String
        public let como: String
        public let frequencia: String
        public let responsavel: String
    }

    public struct Etapa: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let medidaDeControle: String
        public let perigos: [Perigo]
        public let arvore: Arvore
        public let porque: String
        public let limites: [Limite]
        public let monitoramento: Monitoramento
        public let equipamento: String?
        public let noBopra: String
        public let registro: String
        public let acaoCorretiva: String
        public let verificacao: String
        public let aConfirmar: [String]
    }

    /// Condição de uma regra: `conservacao` é lista; as demais chaves são verdadeiro ou falso.
    public struct Regra: Hashable, Sendable {
        public let conservacao: [String]?
        public let logicos: [String: Bool]
        public let incluir: [String]
    }

    public struct LimiteDeEquipamento: Hashable, Sendable {
        public let tipo: String
        public let valor: Double
        public let norma: String
        public let texto: String
    }

    public struct UsoDeEquipamento: Hashable, Sendable {
        public let uso: String
        public let rotulo: String
        public let maximoAte: Double?
        public let minimoDe: Double?
        public let nomes: [String]
        public let etapas: [String]
        public let limite: LimiteDeEquipamento
    }

    public struct Familia: Hashable, Sendable {
        public let chave: String
        public let nome: String
    }

    public struct Fonte: Hashable, Sendable {
        public let rotulo: String
        public let url: String
    }

    public let versao: String
    public let normas: [String: Norma]
    /// Código do insumo → rótulo, na ordem em que o plano lista.
    public let alergenicos: ParesDeTexto
    public let palavras: [String: [String]]
    public let regras: [Regra]
    public let familias: [Familia]
    public let sempre: [String]
    public let transporteNosSegmentos: [String]
    public let etapasQueEliminam: Set<String>
    public let depoisDoResfriamento: [String]
    public let usos: [UsoDeEquipamento]
    public let resfriadoDiasFederal: Int
    public let fonteValidadeFederal: String
    public let resfriadoDiasSpPosCoccao: Int
    public let fonteValidadeSp: String
    public let etapas: [Etapa]
    public let registrosGerais: String
    public let revisao: String
    public let mesesDeValidade: Int
    public let avisos: [String]
    public let fontes: [Fonte]

    public func etapa(_ id: String) -> Etapa? { etapas.first { $0.id == id } }

    public static func de(_ dados: Data) throws -> CatalogoAppcc { try CatalogoAppcc(try JsonOrdenado.ler(dados)) }

    init(_ raiz: JsonOrdenado) throws {
        versao = try raiz.texto("versao")
        var normas: [String: Norma] = [:]
        for par in try raiz.obj("normas").pares {
            let n = par.valor
            normas[par.chave] = Norma(id: par.chave, rotulo: try n.texto("rotulo"), citacao: try n.texto("citacao"),
                                      ambito: try n.texto("ambito"), vigenteDe: n.textoOuNulo("vigenteDe"),
                                      vigenteAte: n.textoOuNulo("vigenteAte"), url: try n.texto("url"))
        }
        self.normas = normas
        alergenicos = try raiz.paresDeTexto("alergenicos")
        var palavras: [String: [String]] = [:]
        for par in try raiz.obj("palavras").pares where !par.chave.hasPrefix("_") {
            palavras[par.chave] = par.valor.itens.compactMap(\.comoTexto)
        }
        self.palavras = palavras
        regras = try raiz.objetos("regras").map { r -> Regra in
            let quando = try r.obj("quando")
            var conservacao: [String]?
            var logicos: [String: Bool] = [:]
            for par in quando.pares {
                if par.chave == "conservacao" {
                    conservacao = par.valor.itens.compactMap(\.comoTexto)
                } else if let b = par.valor.comoLogico {
                    logicos[par.chave] = b
                }
            }
            return Regra(conservacao: conservacao, logicos: logicos, incluir: r.textos("incluir"))
        }
        familias = try raiz.objetos("familias").map { Familia(chave: try $0.texto("chave"), nome: try $0.texto("nome")) }
        sempre = raiz.textos("sempre")
        transporteNosSegmentos = raiz.textos("transporteNosSegmentos")
        etapasQueEliminam = Set(raiz.textos("etapasQueEliminam"))
        depoisDoResfriamento = raiz.textos("depoisDoResfriamento")
        usos = try raiz.objetos("equipamentos").map { u -> UsoDeEquipamento in
            let l = try u.obj("limite")
            return UsoDeEquipamento(
                uso: try u.texto("uso"), rotulo: try u.texto("rotulo"),
                maximoAte: u.numeroOuNulo("maximoAte"), minimoDe: u.numeroOuNulo("minimoDe"),
                nomes: u.textos("nomes"), etapas: u.textos("etapas"),
                limite: LimiteDeEquipamento(tipo: try l.texto("tipo"), valor: try l.numero("valor"),
                                            norma: try l.texto("norma"), texto: try l.texto("texto"))
            )
        }
        let validade = try raiz.obj("validade")
        resfriadoDiasFederal = Int(try validade.numero("resfriadoDiasFederal"))
        fonteValidadeFederal = try validade.texto("fonteFederal")
        resfriadoDiasSpPosCoccao = Int(try validade.numero("resfriadoDiasSpPosCoccao"))
        fonteValidadeSp = try validade.texto("fonteSp")
        etapas = try raiz.objetos("etapas").map(Self.etapa(de:))
        registrosGerais = try raiz.texto("registrosGerais")
        revisao = try raiz.texto("revisao")
        mesesDeValidade = Int(try raiz.numero("mesesDeValidade"))
        avisos = raiz.textos("avisos")
        fontes = try raiz.objetos("fontes").map { Fonte(rotulo: try $0.texto("rotulo"), url: try $0.texto("url")) }

        let ids = Set(etapas.map(\.id))
        let citadas = regras.flatMap(\.incluir) + sempre + Array(etapasQueEliminam) + depoisDoResfriamento
            + usos.flatMap(\.etapas) + ["transporte"]
        for id in citadas where !ids.contains(id) { throw JsonOrdenado.Erro("Etapa '\(id)' citada no catálogo e não descrita") }
        for norma in etapas.flatMap({ $0.limites.map(\.norma) }) + usos.map(\.limite.norma) where normas[norma] == nil {
            throw JsonOrdenado.Erro("Norma '\(norma)' sem descrição no catálogo")
        }
    }

    private static func etapa(de e: JsonOrdenado) throws -> Etapa {
        let a = try e.obj("arvore")
        let m = try e.obj("monitoramento")
        let p4: RespostaP4
        switch a["p4"] {
        case .logico(true)?: p4 = .sim
        case .logico(false)?: p4 = .nao
        case .texto("etapaSeguinte")?: p4 = .etapaSeguinte
        default: p4 = .ausente
        }
        let perigos = try e.objetos("perigos").map { p -> Perigo in
            Perigo(tipo: try p.texto("tipo"), descricao: try p.texto("descricao"), alergenico: p.verdadeiro("alergenico"))
        }
        let limites = try e.objetos("limites").map { l -> Limite in
            Limite(descricao: try l.texto("descricao"), valor: try l.texto("valor"), fonte: try l.texto("fonte"), norma: try l.texto("norma"))
        }
        return Etapa(
            id: try e.texto("id"),
            nome: try e.texto("nome"),
            medidaDeControle: try e.texto("medidaDeControle"),
            perigos: perigos,
            arvore: Arvore(significativo: a.verdadeiro("significativo"), p2: a["p2"]?.comoLogico, p3: a["p3"]?.comoLogico, p4: p4),
            porque: try e.texto("porque"),
            limites: limites,
            monitoramento: Monitoramento(oque: try m.texto("oque"), como: try m.texto("como"),
                                         frequencia: try m.texto("frequencia"), responsavel: try m.texto("responsavel")),
            equipamento: e.textoOuNulo("equipamento"),
            noBopra: try e.texto("noBopra"),
            registro: try e.texto("registro"),
            acaoCorretiva: try e.texto("acaoCorretiva"),
            verificacao: try e.texto("verificacao"),
            aConfirmar: e.textos("aConfirmar")
        )
    }
}
