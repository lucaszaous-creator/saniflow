import SwiftUI

/// Identidade visual do aplicativo.
///
/// `design-system/tokens.json` é a fonte única. O branco estrutura as telas;
/// azul é a ação principal, enquanto verde pertence à marca e aos estados positivos.
struct CoresSaniflow {
    let papel: Color
    let papel2: Color
    let papel3: Color
    let tinta: Color
    let tinta2: Color
    let tinta3: Color
    let tinta4: Color
    let linha: Color
    let linha2: Color
    let acento: Color
    let acentoForte: Color
    let acentoFundo: Color
    let ok: Color
    let okFundo: Color
    let atencao: Color
    let atencaoFundo: Color
    let critico: Color
    let criticoFundo: Color
    let info: Color
    let infoFundo: Color
    let ambar: Color
    let ambarForte: Color
    let coral: Color
    let menta: Color
    let noite: Color
    let noiteTexto: Color
    let criticoBorda: Color
    let linhaForte: Color

    static let claras = CoresSaniflow(
        papel: Color(hex: 0xFFFFFF),
        papel2: Color(hex: 0xF6F5F0),
        papel3: Color(hex: 0xEEF0F5),
        tinta: Color(hex: 0x0B1324),
        tinta2: Color(hex: 0x2B3550),
        tinta3: Color(hex: 0x4A5470),
        tinta4: Color(hex: 0x55607A),
        linha: Color(hex: 0xE3E4EA),
        linha2: Color(hex: 0xEEF0F4),
        acento: Color(hex: 0x1D4ED8),
        acentoForte: Color(hex: 0x1E3A8A),
        acentoFundo: Color(hex: 0xE8EEFF),
        ok: Color(hex: 0x0B6B4C),
        okFundo: Color(hex: 0xE3F3EA),
        atencao: Color(hex: 0x8A5A00),
        atencaoFundo: Color(hex: 0xFFF4DF),
        critico: Color(hex: 0xB42318),
        criticoFundo: Color(hex: 0xFDECEB),
        info: Color(hex: 0x205C82),
        infoFundo: Color(hex: 0xEAF1F8),
        ambar: Color(hex: 0xF2B544),
        ambarForte: Color(hex: 0xF0A020),
        coral: Color(hex: 0xE2593F),
        menta: Color(hex: 0x7FE0A8),
        noite: Color(hex: 0x0B1324),
        noiteTexto: Color(hex: 0xB9BCC6),
        criticoBorda: Color(hex: 0xF5C9C3),
        linhaForte: Color(hex: 0xD9DBE3)
    )

    static let escuras = CoresSaniflow(
        papel: Color(hex: 0x0B0F1A),
        papel2: Color(hex: 0x121827),
        papel3: Color(hex: 0x182033),
        tinta: Color(hex: 0xE8EBF3),
        tinta2: Color(hex: 0xA3AAC0),
        tinta3: Color(hex: 0x7C849B),
        tinta4: Color(hex: 0x5D6680),
        linha: Color(hex: 0x252D42),
        linha2: Color(hex: 0x1D2436),
        acento: Color(hex: 0x7FA2FF),
        acentoForte: Color(hex: 0xA9C1FF),
        acentoFundo: Color(hex: 0x131D3D),
        ok: Color(hex: 0x54C89C),
        okFundo: Color(hex: 0x102A1E),
        atencao: Color(hex: 0xDFAF57),
        atencaoFundo: Color(hex: 0x261F12),
        critico: Color(hex: 0xF2857B),
        criticoFundo: Color(hex: 0x2A1917),
        info: Color(hex: 0x77B2E8),
        infoFundo: Color(hex: 0x152029),
        ambar: Color(hex: 0xE9B04A),
        ambarForte: Color(hex: 0xDFAF57),
        coral: Color(hex: 0xFF8A73),
        menta: Color(hex: 0x7FE0A8),
        noite: Color(hex: 0x05080F),
        noiteTexto: Color(hex: 0xA3AAC0),
        criticoBorda: Color(hex: 0x5A2520),
        linhaForte: Color(hex: 0x2C3550)
    )
}

private struct ChaveDeCores: EnvironmentKey {
    static let defaultValue = CoresSaniflow.claras
}

extension EnvironmentValues {
    var cores: CoresSaniflow {
        get { self[ChaveDeCores.self] }
        set { self[ChaveDeCores.self] = newValue }
    }
}

/// Mantém a experiência branca definida para o produto nas três plataformas.
struct TemaSaniflow: ViewModifier {
    func body(content: Content) -> some View {
        content
            .environment(\.cores, .claras)
            .tint(CoresSaniflow.claras.acento)
            .preferredColorScheme(.light)
    }
}

extension View {
    func temaSaniflow() -> some View { modifier(TemaSaniflow()) }
}

/// Raios, espaçamentos e alturas mínimas de toque.
enum Medidas {
    static let raio1: CGFloat = 10
    static let raio2: CGFloat = 16
    static let raio3: CGFloat = 24
    static let raio4: CGFloat = 28

    static let margem: CGFloat = 20
    static let espacoCurto: CGFloat = 8
    static let espaco: CGFloat = 12
    static let espacoLongo: CGFloat = 20

    /// Alvo de toque de 56pt, acima do mínimo de 44pt da Apple.
    ///
    /// O aplicativo é usado de luva, com pressa, muitas vezes com o celular na
    /// mão errada. Botão apertado é erro de registro, e erro de registro numa
    /// planilha de conformidade é o que o produto existe para evitar.
    static let alvoDeToque: CGFloat = 56
    static let alvoDeToqueGrande: CGFloat = 64

    /// Largura máxima do conteúdo de lista e formulário no iPad (classe
    /// horizontal regular): a linha de leitura não passa de ~80 caracteres e o
    /// cartão não vira uma faixa de ponta a ponta. Ver `larguraDeLeitura()`.
    static let larguraDeLeitura: CGFloat = 700
}

/// Tipografia do produto.
///
/// As três famílias de `design-system/tokens.json`, que é a fonte vista antes
/// de assinar. Com a fonte do sistema o aplicativo fica parecido, não igual — e
/// "parecido" é o que faz a pessoa desconfiar de que não é o mesmo produto.
///
/// Os arquivos vão dentro do pacote, reduzidos ao latim e à pontuação que o
/// produto usa. Fonte baixada da rede não serve: a cozinha do subsolo não tem
/// sinal, e a tela não pode mudar de cara quando ele volta.
///
/// Todo tamanho acompanha o ajuste de texto do iPhone (`relativeTo:`): o valor
/// declarado é o do tamanho padrão do sistema e cresce com o estilo de texto
/// correspondente. Quem usa letra grande na cozinha é quem mais precisa ler a
/// validade. Os números em mono seguem em `lineLimit(1)` onde aparecem, porque
/// quebrar `−18°C` em duas linhas muda o que a pessoa lê; a linha é que se
/// empilha quando o texto cresce (`PilhaAdaptavel`).
///
/// A exceção é a etiqueta desenhada (`EtiquetaDesenhada`): documento impresso
/// de largura conhecida, que trava o próprio tamanho.
enum Tipografia {

    /// Nomes internos das famílias, como o sistema os registra.
    private enum Familia {
        static let displayRegular = "BricolageGrotesque-Regular"
        static let displayMedio = "BricolageGrotesque-Medium"
        static let displaySemibold = "BricolageGrotesque-SemiBold"
        static let displayNegrito = "BricolageGrotesque-Bold"
        static let corpoRegular = "Figtree-Regular"
        static let corpoMedio = "Figtree-Medium"
        static let corpoSemibold = "Figtree-SemiBold"
        static let monoRegular = "JetBrainsMono-Regular"
        static let monoMedio = "JetBrainsMono-Medium"
        static let monoSemibold = "JetBrainsMono-SemiBold"
    }

    /// Títulos e números grandes em Bricolage 700, como na landing. O
    /// espaçamento negativo (−0,03 a −0,045 em) vai na `Text`, com
    /// `Tipografia.apertado(_:)`, porque `Font` não carrega tracking.
    static let display = Font.custom(Familia.displayNegrito, size: 34, relativeTo: .largeTitle)
    static let titulo = Font.custom(Familia.displayNegrito, size: 26, relativeTo: .title)
    static let secao = Font.custom(Familia.displayNegrito, size: 22, relativeTo: .title2)
    /// Número de indicador: `2`, `18/21`, `92`.
    static let numero = Font.custom(Familia.displayNegrito, size: 38, relativeTo: .largeTitle)
    static let cabecalhoDeLinha = Font.custom(Familia.corpoSemibold, size: 16, relativeTo: .body)
    static let corpo = Font.custom(Familia.corpoRegular, size: 16, relativeTo: .body)
    static let corpoMenor = Font.custom(Familia.corpoRegular, size: 14, relativeTo: .subheadline)
    static let miudo = Font.custom(Familia.corpoRegular, size: 13, relativeTo: .footnote)
    /// Rótulo de indicador e de campo, em Figtree 600 e caixa normal.
    static let rotulo = Font.custom(Familia.corpoSemibold, size: 14, relativeTo: .subheadline)
    /// Texto da pílula de estado: Figtree 600, 13.
    static let selo = Font.custom(Familia.corpoSemibold, size: 13, relativeTo: .footnote)
    static let botao = Font.custom(Familia.corpoSemibold, size: 16, relativeTo: .body)

    /// Mono para código de lote, temperatura e qualquer número que se compara.
    static let mono = Font.custom(Familia.monoMedio, size: 16, relativeTo: .body)
    static let monoGrande = Font.custom(Familia.monoMedio, size: 34, relativeTo: .largeTitle)
    static let monoMedio = Font.custom(Familia.monoMedio, size: 21, relativeTo: .title2)
    static let monoMiudo = Font.custom(Familia.monoRegular, size: 11, relativeTo: .caption2)
    static let rotuloMono = Font.custom(Familia.monoMedio, size: 11, relativeTo: .caption2)
    /// Valor em destaque na linha de pendência: `7,8 °C`, `−1d`.
    static let monoForte = Font.custom(Familia.monoSemibold, size: 16, relativeTo: .body)

    /// Espaçamento negativo dos títulos em Bricolage, em pontos: −0,04 em.
    static func apertado(_ tamanho: CGFloat) -> CGFloat { -0.04 * tamanho }
}

extension Color {
    init(hex: UInt32) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: 1
        )
    }
}

