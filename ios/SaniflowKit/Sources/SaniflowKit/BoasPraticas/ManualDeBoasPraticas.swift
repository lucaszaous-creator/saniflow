import Foundation

/// O que o gerador do manual recebe. Formato neutro, o mesmo dos casos
/// compartilhados com o portal e o Android (`core/src/test/resources/boas-praticas-casos.json`).
public struct EntradaBoasPraticas: Hashable, Sendable {
    public struct Unidade: Hashable, Sendable {
        public var id: String
        public var nome: String
        public var cnpj: String?
        public var endereco: String?
        public var municipio: String?
        public var uf: String?
        public var segmento: String?
        public var responsavelLocal: String?
        public init(id: String, nome: String, cnpj: String? = nil, endereco: String? = nil, municipio: String? = nil,
                    uf: String? = nil, segmento: String? = nil, responsavelLocal: String? = nil) {
            self.id = id; self.nome = nome; self.cnpj = cnpj; self.endereco = endereco; self.municipio = municipio
            self.uf = uf; self.segmento = segmento; self.responsavelLocal = responsavelLocal
        }
    }

    public struct Responsavel: Hashable, Sendable {
        public let nome: String?
        public let registro: String?
        public init(nome: String?, registro: String?) { self.nome = nome; self.registro = registro }
    }

    public struct Equipamento: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let minimo: Double?
        public let maximo: Double?
        public let turnos: [String]
        public let ativo: Bool
        public init(id: String, nome: String, minimo: Double?, maximo: Double?, turnos: [String] = [], ativo: Bool = true) {
            self.id = id; self.nome = nome; self.minimo = minimo; self.maximo = maximo; self.turnos = turnos; self.ativo = ativo
        }
    }

    public struct DocumentoDoFornecedor: Hashable, Sendable {
        public let tipo: String
        public let validade: String?
        public init(tipo: String, validade: String?) { self.tipo = tipo; self.validade = validade }
    }

    public struct Fornecedor: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let categorias: [String]
        public let documentos: [DocumentoDoFornecedor]
        public let ativo: Bool
        public init(id: String, nome: String, categorias: [String] = [], documentos: [DocumentoDoFornecedor] = [], ativo: Bool = true) {
            self.id = id; self.nome = nome; self.categorias = categorias; self.documentos = documentos; self.ativo = ativo
        }
    }

    public struct Ficha: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let conservacao: String?
        public let passosCriticos: [String]
        public let ativa: Bool
        public init(id: String, nome: String, conservacao: String?, passosCriticos: [String] = [], ativa: Bool = true) {
            self.id = id; self.nome = nome; self.conservacao = conservacao; self.passosCriticos = passosCriticos; self.ativa = ativa
        }
    }

    public struct Insumo: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let alergenicos: [String]
        public init(id: String, nome: String, alergenicos: [String] = []) { self.id = id; self.nome = nome; self.alergenicos = alergenicos }
    }

    public struct Documento: Hashable, Sendable {
        public let id: String
        public let titulo: String
        public let tipo: String
        public let versao: Int
        public let emitidoEm: String?
        public let venceEm: String?
        public let substituido: Bool
        public init(id: String, titulo: String, tipo: String, versao: Int = 1, emitidoEm: String?, venceEm: String?, substituido: Bool = false) {
            self.id = id; self.titulo = titulo; self.tipo = tipo; self.versao = versao
            self.emitidoEm = emitidoEm; self.venceEm = venceEm; self.substituido = substituido
        }
    }

    public var unidade: Unidade
    public var responsavelTecnica: Responsavel?
    public var consultoria: String?
    public var equipamentos: [Equipamento]
    public var fornecedores: [Fornecedor]
    public var fichas: [Ficha]
    public var insumos: [Insumo]
    public var documentos: [Documento]
    /// Turnos da escala da unidade; vazio usa os turnos de medição dos equipamentos.
    public var turnos: [String]
    /// Texto da RT por campo: `"<documento>.<campo>"`, ex. `POP_HIGIENIZACAO.saneantes`.
    public var complementos: [String: String]

    public init(unidade: Unidade, responsavelTecnica: Responsavel? = nil, consultoria: String? = nil,
                equipamentos: [Equipamento] = [], fornecedores: [Fornecedor] = [], fichas: [Ficha] = [],
                insumos: [Insumo] = [], documentos: [Documento] = [], turnos: [String] = [], complementos: [String: String] = [:]) {
        self.unidade = unidade; self.responsavelTecnica = responsavelTecnica; self.consultoria = consultoria
        self.equipamentos = equipamentos; self.fornecedores = fornecedores; self.fichas = fichas; self.insumos = insumos
        self.documentos = documentos; self.turnos = turnos; self.complementos = complementos
    }
}

/// Manual de Boas Práticas e os 4 POPs obrigatórios da RDC 216/2004 (item
/// 4.11.4) propostos para uma unidade.
///
/// Espelha `ManualDeBoasPraticas.kt` e `site/portal/boas-praticas.js`. Os
/// modelos do catálogo são preenchidos com o cadastro (unidade, equipamentos,
/// fornecedores, fichas, alergênicos, laudos e o Plano APPCC validado em
/// Documentos); o texto muda com a UF, o município e a data. É proposta: cada
/// documento só vale depois de completado, conferido, datado e assinado pela
/// responsável técnica no portal.
public struct ManualDeBoasPraticas: Hashable, Sendable {

    public struct Unidade: Hashable, Sendable {
        public let id: String
        public let nome: String
        public let uf: String?
        public let municipio: String?
    }

    /// `situacao`: nulo (vigente), "até dd/mm/aaaa" ou "a partir de dd/mm/aaaa".
    public struct Norma: Hashable, Sendable {
        public let id: String
        public let rotulo: String
        public let url: String
        public let situacao: String?
        public var texto: String { situacao.map { "\(rotulo) \($0)" } ?? rotulo }
    }

    public struct Tabela: Hashable, Sendable {
        public let colunas: [String]
        public let linhas: [[String]]
        public let vazio: String
    }

    public struct Complemento: Hashable, Sendable {
        public let id: String
        public let chave: String
        public let rotulo: String
        public let ajuda: String
        public let valor: String?
    }

    public struct Secao: Hashable, Sendable, Identifiable {
        public let id: String
        public let titulo: String
        public let paragrafos: [String]
        public let numerada: Bool
        public let tabela: Tabela?
        public let complementos: [Complemento]
    }

    public struct Documento: Hashable, Sendable, Identifiable {
        public let id: String
        /// `MANUAL_BOAS_PRATICAS` ou `POP`, o tipo do registro em Documentos.
        public let tipo: String
        /// 0 no manual; 1 a 4 nos POPs.
        public let numero: Int
        public let titulo: String
        public let base: String
        public let secoes: [Secao]
        /// Resumo do conteúdo vindo do cadastro (sem a RT e sem o texto dela).
        public var impressao: String

        /// Campos de texto livre que a RT ainda não completou no portal.
        public var camposDaRtFaltando: Int { secoes.flatMap(\.complementos).filter { $0.valor == nil }.count }
    }

    /// `dado` falta no cadastro; `conferir` é da RT.
    public struct Pendencia: Hashable, Sendable {
        public let codigo: String
        public let tipo: String
        public let texto: String
        public let alvoTipo: String
        public let alvoId: String?
    }

    public let catalogo: String
    public let unidade: Unidade
    public let data: String
    public let normaSp: String?
    public let normas: [Norma]
    public let documentos: [Documento]
    public let pendencias: [Pendencia]
    public let avisos: [String]
    public let conferir: [String]
    public let fontes: [CatalogoDeBoasPraticas.Fonte]
    public let mesesDeValidade: Int

    public var manual: Documento? { documentos.first { $0.numero == 0 } }
    public var pops: [Documento] { documentos.filter { $0.numero > 0 } }

    /// `data` em ISO (`2026-10-30`).
    public static func gerar(_ entrada: EntradaBoasPraticas, data: String, catalogo: CatalogoDeBoasPraticas) -> ManualDeBoasPraticas {
        var real = GeradorDeBoasPraticas(entrada: entrada, dataIso: data, cat: catalogo, neutro: false)
        var neutro = GeradorDeBoasPraticas(entrada: entrada, dataIso: data, cat: catalogo, neutro: true)
        let r = real.montar()
        let n = neutro.montar()
        var documentos = r.documentos
        for i in documentos.indices where i < n.documentos.count {
            documentos[i].impressao = PlanoAppcc.fnv1a("\(catalogo.versao)|\(entrada.unidade.id)|\(documentos[i].id)|\(canonico(n.documentos[i]))")
        }
        return ManualDeBoasPraticas(
            catalogo: catalogo.versao, unidade: r.unidade, data: data, normaSp: r.normaSp, normas: r.normas,
            documentos: documentos,
            pendencias: r.pendencias.filter { $0.tipo == "dado" } + r.pendencias.filter { $0.tipo == "conferir" },
            avisos: catalogo.avisos, conferir: catalogo.conferir, fontes: catalogo.fontes, mesesDeValidade: catalogo.mesesDeValidade
        )
    }

    /// Texto que identifica o conteúdo vindo do cadastro (o mesmo `canonico` do portal).
    static func canonico(_ doc: Documento) -> String {
        doc.secoes.map { s in
            let linhas = s.tabela?.linhas.map { $0.joined(separator: "|") } ?? []
            return ([s.titulo] + s.paragrafos + linhas).joined(separator: "\n")
        }.joined(separator: "\n\n")
    }

    /// Troca `{nome}` pelo valor; nome desconhecido fica como está.
    public static func preencher(_ texto: String, _ valores: [String: String]) -> String {
        var saida = ""
        var i = texto.startIndex
        while i < texto.endIndex {
            let c = texto[i]
            if c == "{", let fim = texto[texto.index(after: i)...].firstIndex(of: "}") {
                let nome = texto[texto.index(after: i)..<fim]
                let valido = !nome.isEmpty && nome.unicodeScalars.allSatisfy { e in
                    let v = e.value
                    return (v >= 0x30 && v <= 0x39) || (v >= 0x41 && v <= 0x5A) || (v >= 0x61 && v <= 0x7A)
                }
                if valido {
                    saida += valores[String(nome)] ?? "{\(nome)}"
                    i = texto.index(after: fim)
                    continue
                }
            }
            saida.append(c)
            i = texto.index(after: i)
        }
        return saida
    }

    public static func juntarE(_ lista: [String]) -> String {
        guard lista.count > 1 else { return lista.joined() }
        return lista.dropLast().joined(separator: ", ") + " e " + (lista.last ?? "")
    }

    public static func cnpj(_ valor: String?) -> String {
        let limpo = (valor ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let d = Array(limpo.filter { $0.isASCII && $0.isNumber })
        guard d.count == 14 else { return limpo }
        let s = d.map { String($0) }
        return s[0..<2].joined() + "." + s[2..<5].joined() + "." + s[5..<8].joined() + "/" + s[8..<12].joined() + "-" + s[12...].joined()
    }
}

// MARK: - A partir do cadastro do aplicativo

extension ManualDeBoasPraticas {

    /// `documentos` são os da unidade (o manual e os POPs já guardados ficam de
    /// fora); `fichasArquivadas` saem do manual.
    public static func entrada(unidade: SaniflowKit.Unidade, equipamentos: [SaniflowKit.Equipamento], fichas: [FichaTecnica],
                               insumos: [SaniflowKit.Insumo], documentos: [SaniflowKit.Documento],
                               fornecedores: [EntradaBoasPraticas.Fornecedor], responsavelTecnica: EntradaBoasPraticas.Responsavel?,
                               consultoria: String?, fichasArquivadas: Set<String> = []) -> EntradaBoasPraticas {
        let u = EntradaBoasPraticas.Unidade(id: unidade.id.valor, nome: unidade.nome, cnpj: unidade.cnpj, endereco: nil,
                                            municipio: unidade.municipio, uf: unidade.uf,
                                            segmento: PlanoAppcc.codigo(unidade.segmento.rawValue),
                                            responsavelLocal: unidade.responsavelLocal)
        let eqs: [EntradaBoasPraticas.Equipamento] = equipamentos.map { e in
            let turnos = Turno.allCases.filter { e.turnosObrigatorios.contains($0) }.map { PlanoAppcc.codigo($0.rawValue) }
            return EntradaBoasPraticas.Equipamento(id: e.id.valor, nome: e.nome, minimo: e.faixa.minimo, maximo: e.faixa.maximo,
                                                   turnos: turnos, ativo: e.ativo)
        }
        let fs: [EntradaBoasPraticas.Ficha] = fichas.map { f in
            let criticos = f.modoDePreparo.sorted { $0.ordem < $1.ordem }.filter(\.pontoCritico).map(\.descricao)
            return EntradaBoasPraticas.Ficha(id: f.id.valor, nome: f.nome, conservacao: PlanoAppcc.codigo(f.conservacao.rawValue),
                                             passosCriticos: criticos, ativa: !fichasArquivadas.contains(f.id.valor))
        }
        let ins: [EntradaBoasPraticas.Insumo] = insumos.map { i in
            EntradaBoasPraticas.Insumo(id: i.id.valor, nome: i.nome,
                                       alergenicos: Alergenico.allCases.filter { i.alergenicos.contains($0) }.map(MatrizDeAlergenos.codigo))
        }
        let substituidos = Set(documentos.compactMap { $0.substituiVersao?.valor })
        let docs: [EntradaBoasPraticas.Documento] = documentos
            .filter { $0.tipo != .manualBoasPraticas && $0.tipo != .pop }
            .map { d in
                EntradaBoasPraticas.Documento(id: d.id.valor, titulo: d.titulo, tipo: PlanoAppcc.codigo(d.tipo.rawValue), versao: d.versao,
                                              emitidoEm: DataCivil(d.emitidoEm).iso, venceEm: d.venceEm.map { DataCivil($0).iso },
                                              substituido: substituidos.contains(d.id.valor))
            }
        return EntradaBoasPraticas(unidade: u, responsavelTecnica: responsavelTecnica, consultoria: consultoria,
                                   equipamentos: eqs, fornecedores: fornecedores, fichas: fs, insumos: ins, documentos: docs)
    }
}

// MARK: - O algoritmo, passo a passo como em site/portal/boas-praticas.js (`montar`)

private struct GeradorDeBoasPraticas {

    struct Resultado {
        let unidade: ManualDeBoasPraticas.Unidade
        let normas: [ManualDeBoasPraticas.Norma]
        let normaSp: String?
        let documentos: [ManualDeBoasPraticas.Documento]
        let pendencias: [ManualDeBoasPraticas.Pendencia]
    }

    let entrada: EntradaBoasPraticas
    let dataIso: String
    let cat: CatalogoDeBoasPraticas
    let neutro: Bool
    var pendencias: [ManualDeBoasPraticas.Pendencia] = []

    init(entrada: EntradaBoasPraticas, dataIso: String, cat: CatalogoDeBoasPraticas, neutro: Bool) {
        self.entrada = entrada; self.dataIso = dataIso; self.cat = cat; self.neutro = neutro
    }

    var un: EntradaBoasPraticas.Unidade { entrada.unidade }

    func limpo(_ s: String?) -> String { (s ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }

    func dataBr(_ iso: String?) -> String { (iso ?? "").components(separatedBy: "-").reversed().joined(separator: "/") }

    func v(_ chave: String) -> String { cat.valor(chave) }

    mutating func pendencia(_ codigo: String, _ valores: [String: String] = [:], alvoId: String? = nil) {
        guard let m = cat.mensagens[codigo] else { return }
        var todos = ["unidade": un.nome]
        for (k, valor) in valores { todos[k] = valor }
        pendencias.append(ManualDeBoasPraticas.Pendencia(codigo: codigo, tipo: m.tipo, texto: ManualDeBoasPraticas.preencher(m.texto, todos),
                                                         alvoTipo: m.alvoTipo, alvoId: alvoId))
    }

    func faixa(_ minimo: Double?, _ maximo: Double?) -> String {
        if let minimo, let maximo { return "\(PlanoAppcc.numero(minimo)) a \(PlanoAppcc.numero(maximo)) °C" }
        if let minimo { return "mínimo \(PlanoAppcc.numero(minimo)) °C" }
        if let maximo { return "máximo \(PlanoAppcc.numero(maximo)) °C" }
        return v("semFaixa")
    }

    func situacaoDoc(_ venceEm: String?) -> String {
        guard let venceEm, !venceEm.isEmpty else { return v("situacaoSemVencimento") }
        if venceEm < dataIso { return ManualDeBoasPraticas.preencher(v("situacaoVencida"), ["data": dataBr(venceEm)]) }
        return ManualDeBoasPraticas.preencher(v("situacaoVigente"), ["data": dataBr(venceEm)])
    }

    func turnoRotulo(_ t: String) -> String { cat.turnos[t] ?? t.lowercased() }

    func ordenarTurnos(_ ts: [String]) -> [String] {
        let ordem = cat.turnos.chaves
        var saida = ordem.filter { ts.contains($0) }
        for t in ts where !ordem.contains(t) && !saida.contains(t) { saida.append(t) }
        return saida
    }

    /// Documentos da unidade: o mais recente de cada tipo, sem as versões substituídas.
    func ultimo(_ docs: [EntradaBoasPraticas.Documento], _ filtro: (EntradaBoasPraticas.Documento) -> Bool) -> EntradaBoasPraticas.Documento? {
        docs.filter(filtro).sorted { a, b in
            if a.versao != b.versao { return a.versao > b.versao }
            let ea = a.emitidoEm ?? "", eb = b.emitidoEm ?? ""
            if ea != eb { return ea > eb }
            return a.id < b.id
        }.first
    }

    mutating func textoDoLaudo(_ docs: [EntradaBoasPraticas.Documento], tipo: String, ausente: String, vencido: String) -> String {
        guard let d = ultimo(docs, { $0.tipo == tipo }) else {
            pendencia(ausente)
            return v("laudoAusente")
        }
        let valores = ["nome": d.titulo, "emitido": dataBr(d.emitidoEm), "vence": dataBr(d.venceEm), "data": dataBr(d.venceEm)]
        guard let vence = d.venceEm, !vence.isEmpty else { return ManualDeBoasPraticas.preencher(v("laudoSemVencimento"), valores) }
        if vence < dataIso {
            pendencia(vencido, valores, alvoId: d.id)
            return ManualDeBoasPraticas.preencher(v("laudoVencido"), valores)
        }
        return ManualDeBoasPraticas.preencher(v("laudoVigente"), valores)
    }

    func ehAppcc(_ d: EntradaBoasPraticas.Documento) -> Bool { d.tipo == "OUTRO" && d.titulo.hasPrefix(cat.prefixoPlanoAppcc) }

    // MARK: Normas

    struct Contexto {
        let uf: String?
        let municipio: String?
        let sp: Bool
        let capital: Bool
        let flags: Set<String>
    }

    func contexto() -> Contexto {
        let ufLimpa = limpo(un.uf).uppercased()
        let uf: String? = ufLimpa.isEmpty ? nil : ufLimpa
        let municipioLimpo = limpo(un.municipio)
        let municipio: String? = municipioLimpo.isEmpty ? nil : municipioLimpo
        let sp = uf == "SP"
        let capital = sp && PlanoAppcc.normalizar(municipio ?? "") == "sao paulo"
        var flags: Set<String> = ["FEDERAL", capital ? "SP_CAPITAL" : "FORA_DA_CAPITAL", sp ? "SP" : "FORA_SP"]
        if sp, let ate = cat.norma("CVS5")?.vigenteAte, dataIso <= ate { flags.insert("CVS5") }
        if sp, let de = cat.norma("CVS3")?.vigenteDe { flags.insert(dataIso >= de ? "CVS3" : "CVS3_FUTURA") }
        return Contexto(uf: uf, municipio: municipio, sp: sp, capital: capital, flags: flags)
    }

    func normasAplicaveis(_ c: Contexto) -> [ManualDeBoasPraticas.Norma] {
        cat.normas.filter { n in
            if n.ambito == "federal" { return true }
            if n.ambito == "SP" && c.sp { return n.vigenteAte.map { dataIso <= $0 } ?? true }
            return n.ambito == "SP_CAPITAL" && c.capital
        }.map { n -> ManualDeBoasPraticas.Norma in
            var situacao: String?
            if let de = n.vigenteDe, dataIso < de {
                situacao = "a partir de \(dataBr(de))"
            } else if let ate = n.vigenteAte {
                situacao = "até \(dataBr(ate))"
            }
            return ManualDeBoasPraticas.Norma(id: n.id, rotulo: n.rotulo, url: n.url, situacao: situacao)
        }
    }

    // MARK: Montagem

    mutating func montar() -> Resultado {
        let c = contexto()
        let normas = normasAplicaveis(c)
        let normaSp = Self.normaSp(sp: c.sp, dataIso: dataIso, cvs5: cat.norma("CVS5"), cvs3: cat.norma("CVS3"))

        // Turnos: os da escala, quando vierem; senão, os da medição dos equipamentos.
        let equipamentos = entrada.equipamentos.filter(\.ativo)
        let codigosDeTurno = entrada.turnos.isEmpty ? equipamentos.flatMap(\.turnos) : entrada.turnos
        let turnos = ManualDeBoasPraticas.juntarE(ordenarTurnos(codigosDeTurno).map { turnoRotulo($0) })

        let docs = entrada.documentos.filter { !$0.substituido }
        var dados = dadosDaUnidade(c, turnos: turnos)
        let faltando = faltas(dados, contexto: c, turnos: turnos)
        for f in cat.faltas where faltando[f.chave] == true {
            let texto = ManualDeBoasPraticas.preencher(f.texto, ["unidade": un.nome])
            pendencias.append(ManualDeBoasPraticas.Pendencia(codigo: f.codigo, tipo: f.tipo, texto: texto, alvoTipo: f.alvoTipo,
                                                             alvoId: f.alvoTipo == "unidade" ? un.id : nil))
            if (dados[f.chave] ?? "").isEmpty { dados[f.chave] = f.marcador }
        }

        // Equipamentos, fornecedores e fichas viram as tabelas do manual.
        if equipamentos.isEmpty { pendencia("SEM_EQUIPAMENTOS") }
        var linhasEquip: [[String]] = []
        for e in equipamentos {
            if e.minimo == nil && e.maximo == nil { pendencia("EQUIPAMENTO_SEM_FAIXA", ["nome": e.nome], alvoId: e.id) }
            let medicao = e.turnos.isEmpty ? v("semTurno") : ManualDeBoasPraticas.juntarE(ordenarTurnos(e.turnos).map { turnoRotulo($0) })
            linhasEquip.append([e.nome, faixa(e.minimo, e.maximo), medicao])
        }
        let fornecedores = entrada.fornecedores.filter(\.ativo)
        if fornecedores.isEmpty { pendencia("SEM_FORNECEDORES") }
        var linhasForn: [[String]] = []
        for f in fornecedores {
            let vencidos = f.documentos.filter { d in d.validade.map { !$0.isEmpty && $0 < dataIso } ?? false }
            if !vencidos.isEmpty {
                pendencia("FORNECEDOR_DOCUMENTO_VENCIDO", ["nome": f.nome, "documentos": vencidos.map(\.tipo).joined(separator: ", ")], alvoId: f.id)
            }
            let categorias = f.categorias.isEmpty ? v("semCategoria") : f.categorias.joined(separator: ", ")
            let documentos = f.documentos.isEmpty ? v("semDocumento")
                : f.documentos.map { "\($0.tipo): \(situacaoDoc($0.validade))" }.joined(separator: "; ")
            linhasForn.append([f.nome, categorias, documentos])
        }
        let fichas = entrada.fichas.filter(\.ativa)
        if fichas.isEmpty { pendencia("SEM_FICHAS") }
        let linhasFichas: [[String]] = fichas.map { f -> [String] in
            let conservacao = f.conservacao.flatMap { cat.conservacoes[$0] } ?? "-"
            let passos = f.passosCriticos.isEmpty ? v("semPassoCritico") : f.passosCriticos.joined(separator: "; ")
            return [f.nome, conservacao, passos]
        }

        dados["qtdFichas"] = fichas.isEmpty ? "nenhuma ficha" : (fichas.count == 1 ? "1 ficha" : "\(fichas.count) fichas")
        dados["alergenicos"] = textoDosAlergenicos()
        dados["limpezaReservatorio"] = textoDoLaudo(docs, tipo: "LAUDO_LIMPEZA_CAIXA", ausente: "SEM_LIMPEZA_RESERVATORIO", vencido: "LIMPEZA_RESERVATORIO_VENCIDA")
        dados["laudoPragas"] = textoDoLaudo(docs, tipo: "LAUDO_PRAGAS", ausente: "SEM_LAUDO_PRAGAS", vencido: "LAUDO_PRAGAS_VENCIDO")
        dados["laudoAgua"] = textoDoLaudo(docs, tipo: "LAUDO_AGUA", ausente: "SEM_LAUDO_AGUA", vencido: "LAUDO_AGUA_VENCIDO")
        let hoje = dataIso
        let appcc = ultimo(docs) { d in ehAppcc(d) && (d.venceEm.map { $0.isEmpty || $0 >= hoje } ?? true) }
        if appcc == nil { pendencia("SEM_PLANO_APPCC") }
        if let appcc {
            dados["planoAppcc"] = ManualDeBoasPraticas.preencher(v("appccValidado"), ["emitido": dataBr(appcc.emitidoEm), "versao": String(appcc.versao)])
        } else {
            dados["planoAppcc"] = v("appccAusente")
        }
        dados["normasAplicaveis"] = ManualDeBoasPraticas.juntarE(normas.map(\.texto))
        for variavel in cat.variaveis {
            let textos = variavel.opcoes.filter { o in o.quando.allSatisfy { c.flags.contains($0) } }
                .map { ManualDeBoasPraticas.preencher($0.texto, dados) }
            dados[variavel.nome] = textos.joined(separator: " ")
        }

        let tabelas: [String: [[String]]] = [
            "identificacao": linhasDeIdentificacao(dados, faltando: faltando),
            "equipamentos": linhasEquip,
            "fornecedores": linhasForn,
            "preparacoes": linhasFichas,
            "documentos": linhasDeDocumentos(docs)
        ]
        let documentos = montarDocumentos(dados, tabelas: tabelas)
        for d in documentos {
            let vazios = d.secoes.flatMap(\.complementos).filter { $0.valor == nil }
            if !vazios.isEmpty {
                pendencia("COMPLEMENTO_VAZIO", ["documento": d.titulo, "campos": ManualDeBoasPraticas.juntarE(vazios.map { "«\($0.rotulo)»" })], alvoId: d.id)
            }
        }
        return Resultado(unidade: ManualDeBoasPraticas.Unidade(id: un.id, nome: un.nome, uf: c.uf, municipio: c.municipio),
                         normas: normas, normaSp: normaSp, documentos: documentos, pendencias: pendencias)
    }

    func dadosDaUnidade(_ c: Contexto, turnos: String) -> [String: String] {
        let rt = neutro ? nil : entrada.responsavelTecnica
        let cidadeUf: String
        if let municipio = c.municipio, let uf = c.uf {
            cidadeUf = "\(municipio)/\(uf)"
        } else {
            cidadeUf = c.municipio ?? c.uf ?? ""
        }
        let segmento = limpo(un.segmento)
        let endereco = [limpo(un.endereco), cidadeUf].filter { !$0.isEmpty }.joined(separator: ", ")
        let rotuloDoSegmento = cat.segmentos[segmento.uppercased()] ?? segmento
        let cvs5Fim = dataBr(cat.norma("CVS5")?.vigenteAte)
        let cvs3Inicio = dataBr(cat.norma("CVS3")?.vigenteDe)
        var dados: [String: String] = [:]
        dados["unidade"] = un.nome
        dados["cnpj"] = ManualDeBoasPraticas.cnpj(un.cnpj)
        dados["endereco"] = endereco
        dados["segmento"] = rotuloDoSegmento
        dados["responsavelLocal"] = limpo(un.responsavelLocal)
        dados["rt"] = limpo(rt?.nome)
        dados["rtRegistro"] = limpo(rt?.registro)
        dados["consultoria"] = limpo(entrada.consultoria)
        dados["turnos"] = turnos
        dados["cvs5Fim"] = cvs5Fim
        dados["cvs3Inicio"] = cvs3Inicio
        return dados
    }

    func faltas(_ dados: [String: String], contexto c: Contexto, turnos: String) -> [String: Bool] {
        [
            "cnpj": (dados["cnpj"] ?? "").isEmpty,
            "endereco": c.uf == nil || c.municipio == nil,
            "responsavelLocal": (dados["responsavelLocal"] ?? "").isEmpty,
            "rt": (dados["rt"] ?? "").isEmpty,
            "rtRegistro": (dados["rtRegistro"] ?? "").isEmpty,
            "turnos": turnos.isEmpty
        ]
    }

    func textoDosAlergenicos() -> String {
        let codigos = entrada.insumos.flatMap(\.alergenicos)
        var alerg = cat.alergenicos.chaves.filter { codigos.contains($0) }.compactMap { cat.alergenicos[$0] }
        var outros: [String] = []
        for c in codigos where !cat.alergenicos.contem(c) && !outros.contains(c) { outros.append(c) }
        alerg += outros.map { $0.lowercased() }
        return alerg.isEmpty ? v("alergenicosNenhum") : ManualDeBoasPraticas.juntarE(alerg)
    }

    func linhasDeIdentificacao(_ dados: [String: String], faltando: [String: Bool]) -> [[String]] {
        let campos = cat.blocos["identificacao"]?.campos ?? []
        guard campos.count >= 7 else { return [] }
        let rt = dados["rt"] ?? ""
        let linhaRt = faltando["rt"] == true || faltando["rtRegistro"] == true ? rt : "\(rt) (\(dados["rtRegistro"] ?? ""))"
        let segmento = dados["segmento"] ?? ""
        var linhas: [[String]] = [
            [campos[0], dados["unidade"] ?? ""],
            [campos[1], dados["cnpj"] ?? ""],
            [campos[2], dados["endereco"] ?? ""],
            [campos[3], segmento.isEmpty ? v("segmentoAusente") : segmento],
            [campos[4], dados["responsavelLocal"] ?? ""],
            [campos[5], linhaRt]
        ]
        let consultoria = dados["consultoria"] ?? ""
        if !consultoria.isEmpty { linhas.append([campos[6], consultoria]) }
        return linhas
    }

    func linhasDeDocumentos(_ docs: [EntradaBoasPraticas.Documento]) -> [[String]] {
        var linhas: [[String]] = cat.tiposDeDocumento.itens.map { item -> [String] in
            if let d = ultimo(docs, { $0.tipo == item.chave }) { return [d.titulo, item.valor, situacaoDoc(d.venceEm)] }
            return ["-", item.valor, v("documentoAusente")]
        }
        if let d = ultimo(docs, { ehAppcc($0) }) {
            linhas.append([d.titulo, cat.prefixoPlanoAppcc, situacaoDoc(d.venceEm)])
        } else {
            linhas.append(["-", cat.prefixoPlanoAppcc, v("documentoAusente")])
        }
        return linhas
    }

    func paragrafos(_ lista: [String], _ dados: [String: String]) -> [String] {
        lista.map { ManualDeBoasPraticas.preencher($0, dados).trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    }

    func complementosDe(_ docId: String, _ lista: [CatalogoDeBoasPraticas.Complemento]) -> [ManualDeBoasPraticas.Complemento] {
        lista.map { c -> ManualDeBoasPraticas.Complemento in
            let chave = "\(docId).\(c.id)"
            let texto = neutro ? "" : String(limpo(entrada.complementos[chave]).prefix(2000))
            return ManualDeBoasPraticas.Complemento(id: c.id, chave: chave, rotulo: c.rotulo, ajuda: c.ajuda, valor: texto.isEmpty ? nil : texto)
        }
    }

    func montarDocumentos(_ dados: [String: String], tabelas: [String: [[String]]]) -> [ManualDeBoasPraticas.Documento] {
        func tabela(_ codigo: String?) -> ManualDeBoasPraticas.Tabela? {
            guard let codigo, let b = cat.blocos[codigo] else { return nil }
            return ManualDeBoasPraticas.Tabela(colunas: b.colunas, linhas: tabelas[codigo] ?? [], vazio: b.vazio)
        }
        var documentos: [ManualDeBoasPraticas.Documento] = []
        let secoesDoManual: [ManualDeBoasPraticas.Secao] = cat.secoesDoManual.map { s -> ManualDeBoasPraticas.Secao in
            ManualDeBoasPraticas.Secao(id: s.id, titulo: s.titulo, paragrafos: paragrafos(s.paragrafos, dados), numerada: false,
                                       tabela: tabela(s.bloco), complementos: complementosDe(cat.manualId, s.complementos))
        }
        documentos.append(ManualDeBoasPraticas.Documento(id: cat.manualId, tipo: cat.manualTipo, numero: 0, titulo: cat.manualTitulo,
                                                         base: cat.manualBase, secoes: secoesDoManual, impressao: ""))
        for pop in cat.pops {
            var secoes: [ManualDeBoasPraticas.Secao] = cat.secoesDoPop.map { s -> ManualDeBoasPraticas.Secao in
                let textos = s.id == "normas"
                    ? [ManualDeBoasPraticas.preencher(v("baseLegal"), ["base": pop.base])]
                    : (pop.textos[s.id] ?? [])
                return ManualDeBoasPraticas.Secao(id: s.id, titulo: s.titulo, paragrafos: paragrafos(textos, dados), numerada: s.numerada,
                                                  tabela: nil, complementos: [])
            }
            secoes.append(ManualDeBoasPraticas.Secao(id: "complementos", titulo: v("tituloComplementos"), paragrafos: [], numerada: false,
                                                     tabela: nil, complementos: complementosDe(pop.id, pop.complementos)))
            documentos.append(ManualDeBoasPraticas.Documento(id: pop.id, tipo: pop.tipo, numero: pop.numero, titulo: pop.titulo,
                                                             base: pop.base, secoes: secoes, impressao: ""))
        }
        return documentos
    }

    static func normaSp(sp: Bool, dataIso: String, cvs5: CatalogoDeBoasPraticas.Norma?, cvs3: CatalogoDeBoasPraticas.Norma?) -> String? {
        guard sp, let inicio = cvs3?.vigenteDe else { return nil }
        if dataIso < inicio {
            let fim = cvs5?.vigenteAte.map(PlanoAppcc.dataBr) ?? ""
            return "Portaria CVS 5/2013, até \(fim); a CVS 3/2026 passa a valer em \(PlanoAppcc.dataBr(inicio))"
        }
        return "Portaria CVS 3/2026, desde \(PlanoAppcc.dataBr(inicio))"
    }
}
