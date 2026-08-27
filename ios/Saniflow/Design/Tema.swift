import SwiftUI

/// Identidade visual do aplicativo.
///
/// Os tokens são os mesmos do site: base clara, régua fina em vez de sombra,
/// verde como única cor de ação. Repetir a paleta aqui não é duplicação
/// desnecessária — é o que faz o aplicativo parecer o mesmo produto que a pessoa
/// viu antes de assinar.
///
/// O tema escuro não é o claro invertido: usa o papel quase preto e o verde mais
/// claro do documento de arquitetura, porque cozinha à noite e câmara fria são
/// onde o aplicativo mais é usado.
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

    static let claras = CoresSaniflow(
        papel: Color(hex: 0xFFFFFF),
        papel2: Color(hex: 0xFAFAF9),
        papel3: Color(hex: 0xF4F5F3),
        tinta: Color(hex: 0x0D1211),
        tinta2: Color(hex: 0x4A5451),
        tinta3: Color(hex: 0x79827F),
        tinta4: Color(hex: 0xA3ABA8),
        linha: Color(hex: 0xE2E6E3),
        linha2: Color(hex: 0xEDF0EE),
        acento: Color(hex: 0x0B6B4C),
        acentoForte: Color(hex: 0x084F38),
        acentoFundo: Color(hex: 0xEDF4F0),
        ok: Color(hex: 0x0B6B4C),
        okFundo: Color(hex: 0xEAF3EF),
        atencao: Color(hex: 0x8A5A00),
        atencaoFundo: Color(hex: 0xFAF3E5),
        critico: Color(hex: 0xA32017),
        criticoFundo: Color(hex: 0xFBEEEC),
        info: Color(hex: 0x1A4F8A),
        infoFundo: Color(hex: 0xEAF1F8)
    )

    static let escuras = CoresSaniflow(
        papel: Color(hex: 0x0E1211),
        papel2: Color(hex: 0x161C1A),
        papel3: Color(hex: 0x1B2220),
        tinta: Color(hex: 0xE9EEEB),
        tinta2: Color(hex: 0xA3ADA9),
        tinta3: Color(hex: 0x7C8683),
        tinta4: Color(hex: 0x5D6764),
        linha: Color(hex: 0x262E2B),
        linha2: Color(hex: 0x1E2523),
        acento: Color(hex: 0x54C89C),
        acentoForte: Color(hex: 0x7BD9B4),
        acentoFundo: Color(hex: 0x14261F),
        ok: Color(hex: 0x54C89C),
        okFundo: Color(hex: 0x14261F),
        atencao: Color(hex: 0xDFAF57),
        atencaoFundo: Color(hex: 0x261F12),
        critico: Color(hex: 0xF2857B),
        criticoFundo: Color(hex: 0x2A1917),
        info: Color(hex: 0x77B2E8),
        infoFundo: Color(hex: 0x152029)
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

/// Aplica a paleta conforme o modo do sistema.
struct TemaSaniflow: ViewModifier {
    @Environment(\.colorScheme) private var esquema

    func body(content: Content) -> some View {
        content
            .environment(\.cores, esquema == .dark ? .escuras : .claras)
            .tint(esquema == .dark ? CoresSaniflow.escuras.acento : CoresSaniflow.claras.acento)
    }
}

extension View {
    func temaSaniflow() -> some View { modifier(TemaSaniflow()) }
}

/// Raios, espaçamentos e alturas mínimas de toque.
enum Medidas {
    static let raio1: CGFloat = 3
    static let raio2: CGFloat = 6
    static let raio3: CGFloat = 10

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
}

/// Tipografia do produto.
///
/// As três famílias do site: `site/styles.css` declara `--fd: Instrument Sans`,
/// `--fb: Inter` e `--fm: IBM Plex Mono`, e é o site que quem assina viu antes
/// de assinar. Com a fonte do sistema o aplicativo fica parecido, não igual — e
/// "parecido" é o que faz a pessoa desconfiar de que não é o mesmo produto.
///
/// Os arquivos vão dentro do pacote, reduzidos ao latim e à pontuação que o
/// produto usa. Fonte baixada da rede não serve: a cozinha do subsolo não tem
/// sinal, e a tela não pode mudar de cara quando ele volta.
///
/// Tamanhos fixos, e não estilos dinâmicos, nos números: a leitura de
/// temperatura e o código de lote precisam caber na linha com qualquer ajuste de
/// acessibilidade, porque quebrar `−18°C` em duas linhas muda o que a pessoa lê.
enum Tipografia {

    /// Nomes internos das famílias, como o sistema os registra.
    private enum Familia {
        static let displayRegular = "InstrumentSans-Regular"
        static let displayMedio = "InstrumentSans-Medium"
        static let displaySemibold = "InstrumentSans-SemiBold"
        static let corpoRegular = "Inter-Regular"
        static let corpoMedio = "Inter-Medium"
        static let monoRegular = "IBMPlexMono-Regular"
        static let monoMedio = "IBMPlexMono-Medium"
    }

    static let display = Font.custom(Familia.displaySemibold, fixedSize: 34)
    static let titulo = Font.custom(Familia.displaySemibold, fixedSize: 26)
    static let secao = Font.custom(Familia.displaySemibold, fixedSize: 21)
    static let cabecalhoDeLinha = Font.custom(Familia.corpoMedio, fixedSize: 16)
    static let corpo = Font.custom(Familia.corpoRegular, fixedSize: 16)
    static let corpoMenor = Font.custom(Familia.corpoRegular, fixedSize: 14)
    static let miudo = Font.custom(Familia.corpoRegular, fixedSize: 13)
    static let botao = Font.custom(Familia.displayMedio, fixedSize: 15)

    /// Mono para código de lote, temperatura e qualquer número que se compara.
    static let mono = Font.custom(Familia.monoMedio, fixedSize: 16)
    static let monoGrande = Font.custom(Familia.monoMedio, fixedSize: 34)
    static let monoMedio = Font.custom(Familia.monoMedio, fixedSize: 21)
    static let monoMiudo = Font.custom(Familia.monoRegular, fixedSize: 11)
    static let rotuloMono = Font.custom(Familia.monoMedio, fixedSize: 11)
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
