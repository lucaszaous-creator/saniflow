import Foundation

/// Modelos do Manual de Boas Práticas e dos 4 POPs obrigatórios da RDC 216/2004.
///
/// Espelha `CatalogoDeBoasPraticas.kt`. O conteúdo mora em
/// `site/portal/dados/boas-praticas.json`, o mesmo arquivo que o portal lê,
/// empacotado no aplicativo (project.yml). Texto é dado, não código.
public struct CatalogoDeBoasPraticas: Sendable {

    public struct Norma: Hashable, Sendable {
        public let id: String
        public let rotulo: String
        public let ambito: String
        public let vigenteDe: String?
        public let vigenteAte: String?
        public let url: String
    }

    /// Dado que falta no cadastro: o código da pendência e o marcador que entra no texto.
    public struct Falta: Hashable, Sendable {
        public let chave: String
        public let codigo: String
        public let tipo: String
        public let alvoTipo: String
        public let marcador: String
        public let texto: String
    }

    public struct Mensagem: Hashable, Sendable {
        public let tipo: String
        public let alvoTipo: String
        public let texto: String
    }

    /// Texto que depende da norma: entra quando todas as condições valem.
    public struct Opcao: Hashable, Sendable {
        public let quando: [String]
        public let texto: String
    }

    public struct Variavel: Hashable, Sendable {
        public let nome: String
        public let opcoes: [Opcao]
    }

    public struct Bloco: Hashable, Sendable {
        public let colunas: [String]
        public let vazio: String
        public let campos: [String]
    }

    public struct Complemento: Hashable, Sendable {
        public let id: String
        public let rotulo: String
        public let ajuda: String
    }

    public struct SecaoDoManual: Hashable, Sendable {
        public let id: String
        public let titulo: String
        public let bloco: String?
        public let paragrafos: [String]
        public let complementos: [Complemento]
    }

    public struct Pop: Hashable, Sendable {
        public let id: String
        public let numero: Int
        public let tipo: String
        public let titulo: String
        public let base: String
        /// Textos por seção (objetivo, campo, responsaveis...).
        public let textos: [String: [String]]
        public let complementos: [Complemento]
    }

    public struct SecaoDoPop: Hashable, Sendable {
        public let id: String
        public let titulo: String
        public let numerada: Bool
    }

    public struct Fonte: Hashable, Sendable {
        public let rotulo: String
        public let url: String
    }

    public let versao: String
    /// Na ordem do arquivo: é a ordem em que o manual cita as normas.
    public let normas: [Norma]
    public let segmentos: ParesDeTexto
    public let turnos: ParesDeTexto
    public let conservacoes: ParesDeTexto
    public let alergenicos: ParesDeTexto
    public let tiposDeDocumento: ParesDeTexto
    public let prefixoPlanoAppcc: String
    public let faltas: [Falta]
    public let mensagens: [String: Mensagem]
    public let valores: ParesDeTexto
    /// Na ordem do arquivo: cada variável pode usar as anteriores.
    public let variaveis: [Variavel]
    public let blocos: [String: Bloco]
    public let manualId: String
    public let manualTipo: String
    public let manualTitulo: String
    public let manualBase: String
    public let secoesDoManual: [SecaoDoManual]
    public let secoesDoPop: [SecaoDoPop]
    public let pops: [Pop]
    public let mesesDeValidade: Int
    public let avisos: [String]
    public let conferir: [String]
    public let fontes: [Fonte]

    public func norma(_ id: String) -> Norma? { normas.first { $0.id == id } }

    /// Texto fixo do catálogo (`valores`); vazio quando a chave falta.
    public func valor(_ chave: String) -> String { valores[chave] ?? "" }

    public static func de(_ dados: Data) throws -> CatalogoDeBoasPraticas {
        try CatalogoDeBoasPraticas(try JsonOrdenado.ler(dados))
    }

    init(_ raiz: JsonOrdenado) throws {
        versao = try raiz.texto("versao")
        normas = try raiz.obj("normas").pares.map { par -> Norma in
            let n = par.valor
            return Norma(id: par.chave, rotulo: try n.texto("rotulo"), ambito: try n.texto("ambito"),
                         vigenteDe: n.textoOuNulo("vigenteDe"), vigenteAte: n.textoOuNulo("vigenteAte"), url: try n.texto("url"))
        }
        segmentos = try raiz.paresDeTexto("segmentos")
        turnos = try raiz.paresDeTexto("turnos")
        conservacoes = try raiz.paresDeTexto("conservacoes")
        alergenicos = try raiz.paresDeTexto("alergenicos")
        tiposDeDocumento = try raiz.paresDeTexto("tiposDeDocumento")
        prefixoPlanoAppcc = try raiz.texto("prefixoPlanoAppcc")
        faltas = try raiz.obj("faltas").pares.map { par -> Falta in
            let f = par.valor
            return Falta(chave: par.chave, codigo: try f.texto("codigo"), tipo: try f.texto("tipo"), alvoTipo: try f.texto("alvoTipo"),
                         marcador: try f.texto("marcador"), texto: try f.texto("texto"))
        }
        var mensagens: [String: Mensagem] = [:]
        for par in try raiz.obj("mensagens").pares {
            let m = par.valor
            mensagens[par.chave] = Mensagem(tipo: try m.texto("tipo"), alvoTipo: try m.texto("alvoTipo"), texto: try m.texto("texto"))
        }
        self.mensagens = mensagens
        valores = try raiz.paresDeTexto("valores")
        variaveis = try raiz.obj("variaveis").pares.map { par -> Variavel in
            let opcoes = try par.valor.itens.map { o in Opcao(quando: o.textos("quando"), texto: try o.texto("texto")) }
            return Variavel(nome: par.chave, opcoes: opcoes)
        }
        var blocos: [String: Bloco] = [:]
        for par in try raiz.obj("blocos").pares {
            let b = par.valor
            blocos[par.chave] = Bloco(colunas: b.textos("colunas"), vazio: try b.texto("vazio"), campos: b.textos("campos"))
        }
        self.blocos = blocos
        let manual = try raiz.obj("manual")
        manualId = try manual.texto("id")
        manualTipo = try manual.texto("tipo")
        manualTitulo = try manual.texto("titulo")
        manualBase = try manual.texto("base")
        secoesDoManual = try manual.objetos("secoes").map { s -> SecaoDoManual in
            SecaoDoManual(id: try s.texto("id"), titulo: try s.texto("titulo"), bloco: s.textoOuNulo("bloco"),
                          paragrafos: s.textos("paragrafos"), complementos: try Self.complementos(de: s))
        }
        let secoesDoPop = try raiz.objetos("secoesDoPop").map { s -> SecaoDoPop in
            SecaoDoPop(id: try s.texto("id"), titulo: try s.texto("titulo"), numerada: s.verdadeiro("numerada"))
        }
        self.secoesDoPop = secoesDoPop
        pops = try raiz.objetos("pops").map { p -> Pop in
            var textos: [String: [String]] = [:]
            for s in secoesDoPop where s.id != "normas" { textos[s.id] = p.textos(s.id) }
            return Pop(id: try p.texto("id"), numero: Int(try p.numero("numero")), tipo: try p.texto("tipo"),
                       titulo: try p.texto("titulo"), base: try p.texto("base"), textos: textos,
                       complementos: try Self.complementos(de: p))
        }
        mesesDeValidade = Int(try raiz.numero("mesesDeValidade"))
        avisos = raiz.textos("avisos")
        conferir = raiz.textos("conferir")
        fontes = try raiz.objetos("fontes").map { Fonte(rotulo: try $0.texto("rotulo"), url: try $0.texto("url")) }

        for bloco in secoesDoManual.compactMap(\.bloco) where blocos[bloco] == nil {
            throw JsonOrdenado.Erro("Bloco '\(bloco)' citado e não descrito")
        }
        guard blocos["identificacao"]?.campos.count == 7 else { throw JsonOrdenado.Erro("O bloco de identificação tem 7 campos") }
        for id in ["CVS5", "CVS3", "RDC216"] where !normas.contains(where: { $0.id == id }) {
            throw JsonOrdenado.Erro("Norma '\(id)' ausente do catálogo")
        }
    }

    private static func complementos(de m: JsonOrdenado) throws -> [Complemento] {
        try m.objetos("complementos").map { Complemento(id: try $0.texto("id"), rotulo: try $0.texto("rotulo"), ajuda: try $0.texto("ajuda")) }
    }
}
