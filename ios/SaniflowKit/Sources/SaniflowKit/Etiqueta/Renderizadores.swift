import Foundation

/// Layout semântico da etiqueta.
///
/// Deliberadamente não é uma lista de coordenadas. ZPL, CPCL e EPL posicionam por
/// ponto; ESC/POS imprime linha a linha e não tem coordenada nenhuma. Descrever a
/// etiqueta pelo significado de cada bloco é o que permite que o mesmo layout saia
/// correto nos quatro dialetos.
public enum BlocoDeEtiqueta: Hashable, Sendable {
    /// Marca e unidade, no topo, em corpo pequeno.
    case cabecalho(marca: String, unidade: String)
    /// Nome do produto, o maior texto da etiqueta.
    case titulo(String)
    /// Par rótulo/valor, o formato da maioria das linhas.
    case campo(rotulo: String, valor: String)
    /// Campo em corpo maior — a validade é o que se lê a três metros da câmara.
    case destaque(rotulo: String, valor: String)
    case separador
    case qr(conteudo: String, legenda: String?)
    /// Rodapé em corpo miúdo: normas de referência.
    case rodape(String)
}

public struct LayoutDeEtiqueta: Hashable, Sendable {
    public let larguraEmMm: Double
    public let alturaEmMm: Double
    public let margemEmMm: Double
    public let blocos: [BlocoDeEtiqueta]

    public init(larguraEmMm: Double, alturaEmMm: Double, margemEmMm: Double = 2, blocos: [BlocoDeEtiqueta]) {
        self.larguraEmMm = larguraEmMm; self.alturaEmMm = alturaEmMm
        self.margemEmMm = margemEmMm; self.blocos = blocos
    }
}

/// Alturas de corpo usadas pelos dialetos que posicionam por ponto, em milímetros.
enum Corpo {
    static let cabecalho = 2.4
    static let titulo = 4.2
    static let campoRotulo = 2.0
    static let campoValor = 3.0
    static let destaqueValor = 4.6
    static let rodape = 2.0
    static let espaco = 1.0
    static let qrLado = 12.0

    /// Respiro entre linhas na etiqueta compacta (rótulo e valor na mesma linha).
    static let espacoDeLinha = 0.5
    static let separador = 1.2

    /// Abaixo disso a letra fica pequena demais para a térmica de 203 dpi.
    static let menorEscala = 0.55

    /// Linhas do título: uma se couber na largura do texto, duas se não couber.
    static func linhasDoTitulo(_ texto: String, larguraDoTextoEmMm: Double) -> Int {
        Double(texto.count) * titulo * 0.55 <= larguraDoTextoEmMm ? 1 : 2
    }

    /// Altura, em mm na escala 1, dos blocos que fluem de cima (o QR e o rodapé ficam presos embaixo).
    static func alturaQueFlui(_ blocos: [BlocoDeEtiqueta], larguraDoTextoEmMm: Double) -> Double {
        blocos.reduce(0) { soma, bloco in
            switch bloco {
            case .cabecalho: soma + cabecalho + espacoDeLinha
            case let .titulo(texto): soma + titulo * Double(linhasDoTitulo(texto, larguraDoTextoEmMm: larguraDoTextoEmMm)) + espacoDeLinha
            case .campo: soma + campoValor + espacoDeLinha
            case .destaque: soma + destaqueValor + espacoDeLinha
            case .separador: soma + separador
            case .qr, .rodape: soma
            }
        }
    }

    /// Quanto a letra precisa diminuir para tudo caber: 1 quando já cabe.
    static func escala(disponivelEmMm: Double, necessarioEmMm: Double) -> Double {
        necessarioEmMm <= 0 ? 1 : min(max(disponivelEmMm / necessarioEmMm, menorEscala), 1)
    }
}

/// Layout padrão do manipulado, o mesmo desenhado no site.
///
/// A ordem dos campos não é estética: produto, manipulação e validade primeiro
/// porque são o que a fiscalização procura, e o QR por último porque é o único
/// elemento que sobrevive a uma etiqueta parcialmente descolada.
public enum LayoutPadrao {

    public static func manipulado(
        _ etiqueta: EtiquetaDeManipulado,
        larguraEmMm: Double = 60,
        alturaEmMm: Double = 40
    ) -> LayoutDeEtiqueta {
        var blocos: [BlocoDeEtiqueta] = [
            .cabecalho(marca: TextosDaEtiqueta.cabecalho, unidade: "UN. " + etiqueta.nomeDaUnidade.uppercased()),
            .titulo(etiqueta.nomeDoProduto.uppercased()),
            .separador,
            .campo(rotulo: rotuloDoInicio(etiqueta.conservacao), valor: etiqueta.linhaDeManipulacao),
            .destaque(rotulo: rotuloDaValidade(etiqueta.conservacao), valor: etiqueta.linhaDeValidade),
            .campo(rotulo: "CONSERVAÇÃO", valor: etiqueta.conservacao.descricaoEtiqueta)
        ]
        blocos.append(contentsOf: avisos(etiqueta))
        if let quantidade = etiqueta.quantidade {
            blocos.append(.campo(rotulo: "QTD. DO LOTE", valor: quantidade))
        }
        blocos.append(.campo(rotulo: "LOTE", valor: etiqueta.codigoDoLote))
        blocos.append(.campo(rotulo: "RESPONSÁVEL", valor: etiqueta.responsavel))
        blocos.append(.qr(conteudo: etiqueta.urlDoQr, legenda: etiqueta.codigoDoLote))
        blocos.append(.rodape(etiqueta.normas))

        return LayoutDeEtiqueta(larguraEmMm: larguraEmMm, alturaEmMm: alturaEmMm, blocos: blocos)
    }

    /// Congelado e descongelamento têm a primeira data com nome próprio (igual ao `LayoutPadrao` do núcleo).
    public static func rotuloDoInicio(_ c: Conservacao) -> String {
        switch c {
        case .congelado: TextosDaEtiqueta.rotuloCongeladoEm
        case .descongelamento: TextosDaEtiqueta.rotuloInicioDescongelamento
        default: TextosDaEtiqueta.rotuloManipulacao
        }
    }

    public static func rotuloDaValidade(_ c: Conservacao) -> String {
        c == .descongelamento ? TextosDaEtiqueta.rotuloConsumirAte : TextosDaEtiqueta.rotuloValidade
    }

    /// Congelado: prazo após descongelar (com a regra do produto) e "não recongelar".
    /// Descongelamento: quando congelou e o mesmo aviso.
    public static func avisos(_ etiqueta: EtiquetaDeManipulado) -> [BlocoDeEtiqueta] {
        let naoRecongelar = BlocoDeEtiqueta.campo(rotulo: TextosDaEtiqueta.rotuloAtencao, valor: TextosDaEtiqueta.avisoNaoRecongelar)
        switch etiqueta.conservacao {
        case .congelado:
            var blocos: [BlocoDeEtiqueta] = []
            if let prazo = etiqueta.aposDescongelar, prazo.quantidade > 0 {
                blocos.append(.campo(rotulo: TextosDaEtiqueta.rotuloAposDescongelar, valor: "\(prazo.texto) EM 0 A 5 °C"))
            }
            return blocos + [naoRecongelar]
        case .descongelamento:
            var blocos: [BlocoDeEtiqueta] = []
            if let dia = etiqueta.linhaDoCongelamento { blocos.append(.campo(rotulo: TextosDaEtiqueta.rotuloCongeladoEm, valor: dia)) }
            return blocos + [naoRecongelar]
        default:
            return []
        }
    }

    /// Etiqueta menor, para pote de porcionamento: só o essencial e o QR.
    public static func compacto(
        _ etiqueta: EtiquetaDeManipulado,
        larguraEmMm: Double = 40,
        alturaEmMm: Double = 25
    ) -> LayoutDeEtiqueta {
        LayoutDeEtiqueta(
            larguraEmMm: larguraEmMm,
            alturaEmMm: alturaEmMm,
            blocos: [
                .titulo(etiqueta.nomeDoProduto.uppercased()),
                .destaque(rotulo: "VAL", valor: etiqueta.linhaDeValidade),
                .campo(rotulo: "LOTE", valor: etiqueta.codigoDoLote),
                .qr(conteudo: etiqueta.urlDoQr, legenda: nil)
            ]
        )
    }
}

/// Traduz um layout para os bytes de um dialeto.
public protocol Renderizador: Sendable {
    var dialeto: Dialeto { get }
    func renderizar(_ layout: LayoutDeEtiqueta, impressora: ModeloDeImpressora, copias: Int) -> Data?
}

public extension Renderizador {
    func renderizar(_ layout: LayoutDeEtiqueta, impressora: ModeloDeImpressora) -> Data? {
        renderizar(layout, impressora: impressora, copias: 1)
    }
}

public enum Renderizadores {
    public static func para(_ dialeto: Dialeto) -> Renderizador {
        switch dialeto {
        case .zpl: RenderizadorZpl()
        case .escPos: RenderizadorEscPos()
        case .cpcl: RenderizadorCpcl()
        case .epl: RenderizadorEpl()
        }
    }

    public static func para(_ impressora: ModeloDeImpressora) -> Renderizador {
        para(impressora.dialeto)
    }
}

// MARK: - Apoio comum

enum ApoioDeQr {
    /// Escolhe a magnificação para o QR caber no espaço reservado.
    ///
    /// A versão do QR cresce com o tamanho do dado; um lote com URL longa pode
    /// estourar o quadrado se a magnificação for fixa, e um QR cortado é ilegível
    /// sem aviso nenhum.
    static func magnificacao(
        impressora: ModeloDeImpressora,
        ladoEmMm: Double,
        conteudo: String
    ) -> Int {
        let modulos = modulosDoQr(tamanhoDoDado: conteudo.count)
        let pontosDisponiveis = impressora.pontos(ladoEmMm)
        return min(max(pontosDisponiveis / modulos, 1), 10)
    }

    /// Módulos por lado, aproximados pela capacidade das versões de QR em nível M.
    static func modulosDoQr(tamanhoDoDado: Int) -> Int {
        switch tamanhoDoDado {
        case ...32: 25   // versão 2
        case ...53: 29   // versão 3
        case ...78: 33   // versão 4
        case ...106: 37  // versão 5
        case ...134: 41  // versão 6
        default: 45      // versão 7 em diante
        }
    }
}

enum QuebraDeTexto {
    /// Quebra em palavras; palavra maior que a linha é cortada em vez de estourar.
    static func quebrar(_ texto: String, colunas: Int) -> [String] {
        guard colunas > 0 else { return [texto] }
        var linhas: [String] = []
        var atual = ""

        for palavra in texto.split(separator: " ", omittingEmptySubsequences: false) {
            var restante = String(palavra)
            while restante.count > colunas {
                if !atual.isEmpty { linhas.append(atual); atual = "" }
                linhas.append(String(restante.prefix(colunas)))
                restante = String(restante.dropFirst(colunas))
            }
            if atual.isEmpty {
                atual = restante
            } else if atual.count + 1 + restante.count <= colunas {
                atual += " " + restante
            } else {
                linhas.append(atual)
                atual = restante
            }
        }
        if !atual.isEmpty { linhas.append(atual) }
        return linhas.isEmpty ? [""] : linhas
    }
}

// MARK: - ZPL

/// ZPL II — Zebra e compatíveis.
///
/// Posiciona por ponto a partir do canto superior esquerdo. `^CI28` liga UTF-8,
/// o que dispensa transliteração.
public struct RenderizadorZpl: Renderizador {
    public let dialeto = Dialeto.zpl

    public init() {}

    public func renderizar(
        _ layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        copias: Int
    ) -> Data? {
        guard (1...999).contains(copias) else { return nil }

        let margem = impressora.pontos(layout.margemEmMm)
        let larguraUtil = impressora.pontos(layout.larguraEmMm - 2 * layout.margemEmMm)

        var comandos = "^XA^CI28"
        comandos += "^PW\(impressora.pontos(layout.larguraEmMm))"
        comandos += "^LL\(impressora.pontos(layout.alturaEmMm))"
        comandos += "^LH0,0^MNY"

        let temQr = layout.blocos.contains { if case .qr = $0 { return true } else { return false } }
        let larguraDoTexto = temQr
            ? larguraUtil - impressora.pontos(Corpo.qrLado + 2)
            : larguraUtil
        let temRodape = layout.blocos.contains { if case .rodape = $0 { return true } else { return false } }
        let alturaDoRodape = temRodape ? Corpo.rodape + Corpo.espacoDeLinha : 0
        let larguraDoTextoEmMm = Double(larguraDoTexto) / Double(impressora.pontosPorMilimetro)

        // Cabe na etiqueta: rótulo e valor na mesma linha e, se ainda faltar
        // altura, a letra inteira diminui junto (nunca abaixo de menorEscala).
        // O que passava da altura não saía: a impressora corta o resto.
        let disponivel = layout.alturaEmMm - 2 * layout.margemEmMm - alturaDoRodape
        let escala = Corpo.escala(
            disponivelEmMm: disponivel,
            necessarioEmMm: Corpo.alturaQueFlui(layout.blocos, larguraDoTextoEmMm: larguraDoTextoEmMm)
        )
        let e = { (mm: Double) in impressora.pontos(mm * escala) }
        var y = margem

        for bloco in layout.blocos {
            switch bloco {
            case let .cabecalho(marca, unidade):
                let altura = e(Corpo.cabecalho)
                comandos += texto(margem, y, altura, marca, larguraDoTexto, alinhamento: "L")
                comandos += texto(margem, y, altura, unidade, larguraDoTexto, alinhamento: "R")
                y += altura + e(Corpo.espacoDeLinha)

            case let .titulo(conteudo):
                let altura = e(Corpo.titulo)
                let linhas = Corpo.linhasDoTitulo(conteudo, larguraDoTextoEmMm: larguraDoTextoEmMm)
                comandos += texto(margem, y, altura, conteudo, larguraDoTexto, linhas: linhas)
                y += altura * linhas + e(Corpo.espacoDeLinha)

            case let .campo(rotulo, valor):
                let altura = e(Corpo.campoValor)
                comandos += texto(margem, y, altura, "\(rotulo) \(valor)", larguraDoTexto)
                y += altura + e(Corpo.espacoDeLinha)

            case let .destaque(rotulo, valor):
                let altura = e(Corpo.destaqueValor)
                comandos += texto(margem, y, altura, "\(rotulo) \(valor)", larguraDoTexto)
                y += altura + e(Corpo.espacoDeLinha)

            case .separador:
                comandos += "^FO\(margem),\(y)^GB\(larguraDoTexto),1,1^FS"
                y += e(Corpo.separador)

            case let .qr(conteudo, _):
                let x = impressora.pontos(layout.larguraEmMm - layout.margemEmMm - Corpo.qrLado)
                let yQr = impressora.pontos(layout.alturaEmMm - layout.margemEmMm - Corpo.qrLado)
                let magnificacao = ApoioDeQr.magnificacao(
                    impressora: impressora, ladoEmMm: Corpo.qrLado, conteudo: conteudo
                )
                comandos += "^FO\(x),\(yQr)^BQN,2,\(magnificacao)^FDQA,\(escapa(conteudo))^FS"

            case let .rodape(conteudo):
                let altura = impressora.pontos(Corpo.rodape)
                let yRodape = impressora.pontos(layout.alturaEmMm - layout.margemEmMm) - altura
                comandos += texto(margem, yRodape, altura, conteudo, larguraDoTexto)
            }
        }

        comandos += "^PQ\(copias)^XZ"
        return Data(comandos.utf8)
    }

    private func texto(
        _ x: Int, _ y: Int, _ altura: Int, _ conteudo: String, _ largura: Int,
        linhas: Int = 1, alinhamento: String = "L"
    ) -> String {
        let corpo = Int(Double(altura) * 0.55)
        return "^FO\(x),\(y)^A0N,\(altura),\(corpo)^FB\(largura),\(linhas),0,\(alinhamento),0^FD\(escapa(conteudo))^FS"
    }

    /// `^`, `~` e `\` são metacaracteres do ZPL e precisam ser neutralizados.
    private func escapa(_ texto: String) -> String {
        texto
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "^", with: "\\5E")
            .replacingOccurrences(of: "~", with: "\\7E")
    }
}

// MARK: - ESC/POS

/// ESC/POS — o dialeto mais comum do mercado brasileiro.
///
/// Ao contrário de ZPL e EPL, ESC/POS não posiciona por coordenada: imprime linha
/// a linha. O layout semântico é então achatado em linhas, com o corpo controlado
/// por `GS ! n` e o negrito por `ESC E`.
public struct RenderizadorEscPos: Renderizador {
    public let dialeto = Dialeto.escPos

    private let esc: UInt8 = 0x1B
    private let gs: UInt8 = 0x1D
    private let lf: UInt8 = 0x0A

    public init() {}

    public func renderizar(
        _ layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        copias: Int
    ) -> Data? {
        guard (1...999).contains(copias) else { return nil }

        var saida = Data()
        let colunas = Self.colunas(de: impressora)

        for _ in 0..<copias {
            saida.append(contentsOf: [esc, 0x40])              // inicializa
            saida.append(contentsOf: [esc, 0x74, 0x02])        // página CP850
            saida.append(contentsOf: [esc, 0x61, 0x00])        // alinha à esquerda

            for bloco in layout.blocos {
                switch bloco {
                case let .cabecalho(marca, unidade):
                    let livre = max(1, colunas - marca.count - unidade.count)
                    linha(&saida, marca + String(repeating: " ", count: livre) + unidade)

                case let .titulo(conteudo):
                    corpo(&saida, largura: 1, altura: 1)
                    negrito(&saida, true)
                    for parte in QuebraDeTexto.quebrar(conteudo, colunas: colunas / 2) {
                        linha(&saida, parte)
                    }
                    negrito(&saida, false)
                    corpo(&saida, largura: 0, altura: 0)

                case let .campo(rotulo, valor):
                    linha(&saida, rotulo)
                    negrito(&saida, true)
                    for parte in QuebraDeTexto.quebrar(valor, colunas: colunas) {
                        linha(&saida, parte)
                    }
                    negrito(&saida, false)

                case let .destaque(rotulo, valor):
                    linha(&saida, rotulo)
                    corpo(&saida, largura: 1, altura: 1)
                    negrito(&saida, true)
                    for parte in QuebraDeTexto.quebrar(valor, colunas: colunas / 2) {
                        linha(&saida, parte)
                    }
                    negrito(&saida, false)
                    corpo(&saida, largura: 0, altura: 0)

                case .separador:
                    linha(&saida, String(repeating: "-", count: colunas))

                case let .qr(conteudo, legenda):
                    saida.append(contentsOf: [esc, 0x61, 0x01])  // centraliza
                    qr(&saida, conteudo)
                    if let legenda { linha(&saida, legenda) }
                    saida.append(contentsOf: [esc, 0x61, 0x00])

                case let .rodape(conteudo):
                    linha(&saida, conteudo)
                }
            }

            saida.append(contentsOf: [esc, 0x64, 0x03])          // avança 3 linhas
            saida.append(contentsOf: [gs, 0x56, 0x42, 0x00])     // corte parcial
        }
        return saida
    }

    private func linha(_ saida: inout Data, _ texto: String) {
        saida.append(TextoDeImpressora.bytes(texto, usandoCp850: true))
        saida.append(lf)
    }

    private func negrito(_ saida: inout Data, _ ligado: Bool) {
        saida.append(contentsOf: [esc, 0x45, ligado ? 0x01 : 0x00])
    }

    /// `GS ! n` — nibble alto multiplica a largura, nibble baixo multiplica a altura.
    private func corpo(_ saida: inout Data, largura: Int, altura: Int) {
        let n = UInt8((min(max(largura, 0), 7) << 4) | min(max(altura, 0), 7))
        saida.append(contentsOf: [gs, 0x21, n])
    }

    /// QR nativo do ESC/POS, na sequência `GS ( k`.
    ///
    /// São quatro comandos: modelo, tamanho do módulo, correção de erro e
    /// armazenamento do dado, seguidos do comando de impressão. Impressora que não
    /// implementa a família ignora os bytes em silêncio — por isso a legenda com o
    /// código do lote vai impressa logo abaixo.
    func qr(_ saida: inout Data, _ conteudo: String, tamanhoDoModulo: Int = 6) {
        let dado = Array(TextoDeImpressora.transliterar(conteudo).utf8)

        // Modelo 2.
        saida.append(contentsOf: [gs, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00])
        // Tamanho do módulo.
        saida.append(contentsOf: [
            gs, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, UInt8(min(max(tamanhoDoModulo, 1), 16))
        ])
        // Correção de erro nível M — equilíbrio entre densidade e etiqueta suja.
        saida.append(contentsOf: [gs, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x31])
        // Armazena o dado. O tamanho inclui os três bytes de cabeçalho `31 50 30`.
        let tamanho = dado.count + 3
        saida.append(contentsOf: [
            gs, 0x28, 0x6B, UInt8(tamanho & 0xFF), UInt8((tamanho >> 8) & 0xFF), 0x31, 0x50, 0x30
        ])
        saida.append(contentsOf: dado)
        // Imprime.
        saida.append(contentsOf: [gs, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30])
    }

    /// Colunas de texto disponíveis, deduzidas da largura útil da cabeça.
    static func colunas(de impressora: ModeloDeImpressora) -> Int {
        let bruto = (impressora.larguraMaximaEmMm * impressora.pontosPorMilimetro) / 12
        return min(max(bruto, 24), 64)
    }
}

// MARK: - CPCL

/// CPCL — impressoras portáteis Zebra e compatíveis.
///
/// Posiciona por ponto como o ZPL, mas o cabeçalho já declara a altura da
/// etiqueta e a quantidade de cópias, e `FORM` fecha o desenho antes do `PRINT`.
public struct RenderizadorCpcl: Renderizador {
    public let dialeto = Dialeto.cpcl

    /// Altura de cada fonte residente, em pontos a 203 dpi, com folga: o manual
    /// varia por modelo, e sobrar espaço é melhor que cortar a última linha.
    static let alturaDaFonte = [0: 12, 4: 47, 5: 24, 7: 24]
    private static let larguraDaFonte0 = 8

    public init() {}

    public func renderizar(
        _ layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        copias: Int
    ) -> Data? {
        guard (1...999).contains(copias) else { return nil }

        let pontosPorPolegada = impressora.pontosPorMilimetro * 25
        let margem = impressora.pontos(layout.margemEmMm)
        let larguraUtil = impressora.pontos(layout.larguraEmMm - 2 * layout.margemEmMm)
        let temQr = layout.blocos.contains { if case .qr = $0 { return true } else { return false } }
        let larguraDoTexto = temQr
            ? larguraUtil - impressora.pontos(Corpo.qrLado + 2)
            : larguraUtil

        var saida = "! 0 \(pontosPorPolegada) \(pontosPorPolegada) "
        saida += "\(impressora.pontos(layout.alturaEmMm)) \(copias)\r\n"
        saida += "PAGE-WIDTH \(impressora.pontos(layout.larguraEmMm))\r\n"

        // Fontes fixas: primeiro o tamanho normal; se passar da altura, a versão
        // compacta (título e validade na fonte 7) e, por último, a mínima
        // (valores na fonte 0, linhas juntas). O que passava da altura não saía:
        // a impressora corta o resto da etiqueta.
        let temRodape = layout.blocos.contains { if case .rodape = $0 { return true } else { return false } }
        let limite = impressora.pontos(layout.alturaEmMm - layout.margemEmMm)
            - (temRodape ? impressora.pontos(Corpo.rodape) + 4 : 0)
        let escolhido = (0...2)
            .map { corpo(layout, impressora: impressora, margem: margem, larguraDoTexto: larguraDoTexto, nivel: $0) }
            .first { $0.fim <= limite }
            ?? corpo(layout, impressora: impressora, margem: margem, larguraDoTexto: larguraDoTexto, nivel: 2)
        saida += escolhido.texto

        saida += "FORM\r\n"
        saida += "PRINT\r\n"
        // O texto de cada bloco já foi transliterado ao ser escrito. Transliterar
        // a saída inteira aqui destruiria o `\r` do fim de linha do CPCL, que não
        // é um caractere imprimível e viraria espaço.
        return Data(saida.utf8)
    }

    /// Monta os blocos e devolve o texto e onde terminou o que flui de cima, em pontos.
    private func corpo(
        _ layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        margem: Int,
        larguraDoTexto: Int,
        nivel: Int
    ) -> (texto: String, fim: Int) {
        var saida = ""
        let compacto = nivel >= 1
        let fonteGrande = compacto ? 7 : 4
        let fonteDoValor = nivel >= 2 ? 0 : 5
        let folga = nivel >= 2 ? 2 : 4
        let altura0 = Self.alturaDaFonte[0]!
        var y = margem
        for bloco in layout.blocos {
            switch bloco {
            case let .cabecalho(marca, unidade):
                texto(&saida, fonte: 0, x: margem, y: y, conteudo: marca)
                let larguraAproximada = unidade.count * Self.larguraDaFonte0
                texto(
                    &saida, fonte: 0,
                    x: max(margem, margem + larguraDoTexto - larguraAproximada),
                    y: y, conteudo: unidade
                )
                y += altura0 + 4

            case let .titulo(conteudo):
                for parte in QuebraDeTexto.quebrar(conteudo, colunas: compacto ? 28 : 14).prefix(2) {
                    texto(&saida, fonte: fonteGrande, x: margem, y: y, conteudo: parte)
                    y += Self.alturaDaFonte[fonteGrande]!
                }
                y += 4

            // Rótulo e valor na mesma linha: rótulo na fonte 0, valor na 5.
            case let .campo(rotulo, valor):
                let alturaDoValor = Self.alturaDaFonte[fonteDoValor]!
                texto(&saida, fonte: 0, x: margem, y: y + alturaDoValor - altura0, conteudo: rotulo)
                let x = margem + (rotulo.count + 1) * Self.larguraDaFonte0
                texto(&saida, fonte: fonteDoValor, x: x, y: y, conteudo: valor)
                y += alturaDoValor + folga

            case let .destaque(rotulo, valor):
                let altura = Self.alturaDaFonte[fonteGrande]!
                texto(&saida, fonte: 0, x: margem, y: y + altura - altura0, conteudo: rotulo)
                let x = margem + (rotulo.count + 1) * Self.larguraDaFonte0
                texto(&saida, fonte: fonteGrande, x: x, y: y, conteudo: valor)
                y += altura + 4

            case .separador:
                saida += "LINE \(margem) \(y) \(margem + larguraDoTexto) \(y) 1\r\n"
                y += 8

            case let .qr(conteudo, _):
                let x = impressora.pontos(layout.larguraEmMm - layout.margemEmMm - Corpo.qrLado)
                let yQr = impressora.pontos(layout.alturaEmMm - layout.margemEmMm - Corpo.qrLado)
                let magnificacao = ApoioDeQr.magnificacao(
                    impressora: impressora, ladoEmMm: Corpo.qrLado, conteudo: conteudo
                )
                saida += "B QR \(x) \(yQr) M 2 U \(magnificacao)\r\n"
                saida += "MA,\(TextoDeImpressora.transliterar(conteudo))\r\n"
                saida += "ENDQR\r\n"

            case let .rodape(conteudo):
                let yRodape = impressora.pontos(layout.alturaEmMm - layout.margemEmMm)
                    - impressora.pontos(Corpo.rodape)
                texto(&saida, fonte: 0, x: margem, y: yRodape, conteudo: conteudo)
            }
        }
        return (saida, y)
    }

    private func texto(_ saida: inout String, fonte: Int, x: Int, y: Int, conteudo: String) {
        saida += "T \(fonte) 0 \(x) \(y) \(TextoDeImpressora.transliterar(conteudo))\r\n"
    }
}

// MARK: - EPL

/// EPL2 — Argox, Elgin (PPLB) e modelos Zebra antigos.
///
/// O mais limitado dos quatro: fontes fixas de 1 a 5, sem quebra automática de
/// linha e sem UTF-8. Está aqui porque é o que existe instalado na cozinha de
/// quem já comprou impressora antes de contratar o Saniflow.
public struct RenderizadorEpl: Renderizador {
    public let dialeto = Dialeto.epl

    /// Largura de caractere de cada fonte EPL em pontos, a 203 dpi.
    static let larguraDaFonte = [1: 8, 2: 10, 3: 12, 4: 14, 5: 32]
    /// Altura de caractere de cada fonte EPL em pontos, a 203 dpi.
    static let alturaDaFonte = [1: 12, 2: 16, 3: 20, 4: 24, 5: 48]

    public init() {}

    public func renderizar(
        _ layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        copias: Int
    ) -> Data? {
        guard (1...999).contains(copias) else { return nil }

        let margem = impressora.pontos(layout.margemEmMm)
        let larguraUtil = impressora.pontos(layout.larguraEmMm - 2 * layout.margemEmMm)
        let temQr = layout.blocos.contains { if case .qr = $0 { return true } else { return false } }
        let larguraDoTexto = temQr
            ? larguraUtil - impressora.pontos(Corpo.qrLado + 2)
            : larguraUtil

        var saida = "N\n"
        saida += "q\(impressora.pontos(layout.larguraEmMm))\n"
        saida += "Q\(impressora.pontos(layout.alturaEmMm)),24\n"

        // Fontes fixas: primeiro o tamanho normal; se passar da altura, a versão
        // compacta (título e validade sem o dobro de altura). O que passava da
        // altura não saía: a impressora corta o resto da etiqueta.
        let temRodape = layout.blocos.contains { if case .rodape = $0 { return true } else { return false } }
        let limite = impressora.pontos(layout.alturaEmMm - layout.margemEmMm)
            - (temRodape ? Self.alturaDaFonte[1]! + 4 : 0)
        let normal = corpo(layout, impressora: impressora, margem: margem, larguraDoTexto: larguraDoTexto, compacto: false)
        saida += normal.fim <= limite
            ? normal.texto
            : corpo(layout, impressora: impressora, margem: margem, larguraDoTexto: larguraDoTexto, compacto: true).texto

        saida += "P\(copias)\n"
        return Data(saida.utf8)
    }

    /// Monta os blocos e devolve o texto e onde terminou o que flui de cima, em pontos.
    private func corpo(
        _ layout: LayoutDeEtiqueta,
        impressora: ModeloDeImpressora,
        margem: Int,
        larguraDoTexto: Int,
        compacto: Bool
    ) -> (texto: String, fim: Int) {
        var saida = ""
        let multiplicadorGrande = compacto ? 1 : 2
        let largura1 = Self.larguraDaFonte[1]!
        let altura1 = Self.alturaDaFonte[1]!
        var y = margem
        for bloco in layout.blocos {
            switch bloco {
            case let .cabecalho(marca, unidade):
                texto(&saida, x: margem, y: y, fonte: 1, conteudo: marca)
                let largura = unidade.count * largura1
                texto(
                    &saida, x: max(margem, margem + larguraDoTexto - largura),
                    y: y, fonte: 1, conteudo: unidade
                )
                y += altura1 + 4

            case let .titulo(conteudo):
                let colunas = larguraDoTexto / (Self.larguraDaFonte[3]! * multiplicadorGrande)
                for parte in QuebraDeTexto.quebrar(conteudo, colunas: colunas).prefix(2) {
                    texto(&saida, x: margem, y: y, fonte: 3, conteudo: parte, multiplicador: multiplicadorGrande)
                    y += Self.alturaDaFonte[3]! * multiplicadorGrande
                }
                y += 4

            // Rótulo e valor na mesma linha: rótulo na fonte 1, valor na 2.
            case let .campo(rotulo, valor):
                texto(&saida, x: margem, y: y + 3, fonte: 1, conteudo: rotulo)
                let x = margem + (rotulo.count + 1) * largura1
                texto(&saida, x: x, y: y, fonte: 2, conteudo: valor)
                y += Self.alturaDaFonte[2]! + 4

            case let .destaque(rotulo, valor):
                let altura = Self.alturaDaFonte[3]! * multiplicadorGrande
                texto(&saida, x: margem, y: y + altura - altura1, fonte: 1, conteudo: rotulo)
                let x = margem + (rotulo.count + 1) * largura1
                texto(&saida, x: x, y: y, fonte: 3, conteudo: valor, multiplicador: multiplicadorGrande)
                y += altura + 4

            case .separador:
                saida += "LO\(margem),\(y),\(larguraDoTexto),2\n"
                y += 8

            case let .qr(conteudo, _):
                let x = impressora.pontos(layout.larguraEmMm - layout.margemEmMm - Corpo.qrLado)
                let yQr = impressora.pontos(layout.alturaEmMm - layout.margemEmMm - Corpo.qrLado)
                let magnificacao = ApoioDeQr.magnificacao(
                    impressora: impressora, ladoEmMm: Corpo.qrLado, conteudo: conteudo
                )
                // b<x>,<y>,Q,m<magnificação>,"dado" — código bidimensional QR do EPL2.
                saida += "b\(x),\(yQr),Q,m\(magnificacao),\"\(escapa(TextoDeImpressora.transliterar(conteudo)))\"\n"

            case let .rodape(conteudo):
                let yRodape = impressora.pontos(layout.alturaEmMm - layout.margemEmMm) - altura1
                texto(&saida, x: margem, y: yRodape, fonte: 1, conteudo: conteudo)
            }
        }
        return (saida, y)
    }

    private func texto(
        _ saida: inout String, x: Int, y: Int, fonte: Int,
        conteudo: String, multiplicador: Int = 1
    ) {
        // A<x>,<y>,<rotação>,<fonte>,<mult. horizontal>,<mult. vertical>,<reverso>,"dado"
        let preparado = escapa(TextoDeImpressora.transliterar(conteudo))
        saida += "A\(x),\(y),0,\(fonte),\(multiplicador),\(multiplicador),N,\"\(preparado)\"\n"
    }

    /// Aspa e barra invertida terminam o campo de dado do EPL se não forem escapadas.
    private func escapa(_ texto: String) -> String {
        texto
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
    }
}
