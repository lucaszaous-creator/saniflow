package br.com.saniflow.design

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import br.com.bopra.R

/**
 * Identidade visual do aplicativo.
 *
 * O padrão da landing: fundo papel morno (`papel2`), cartões brancos com borda
 * `linha`, títulos grandes em Bricolage Grotesque e ação principal em `acento`.
 * O tema segue o do sistema: claro por padrão e escuro quando o aparelho está
 * no modo escuro, com as cores escuras de `design-system/tokens.json`.
 */
@Immutable
data class CoresSaniflow(
    val papel: Color,
    val papel2: Color,
    val papel3: Color,
    val tinta: Color,
    val tinta2: Color,
    val tinta3: Color,
    val tinta4: Color,
    val linha: Color,
    val linha2: Color,
    val acento: Color,
    val acentoForte: Color,
    val acentoFundo: Color,
    val ok: Color,
    val okFundo: Color,
    val atencao: Color,
    val atencaoFundo: Color,
    val critico: Color,
    val criticoFundo: Color,
    val info: Color,
    val infoFundo: Color,
    val ambar: Color,
    val ambarForte: Color,
    val coral: Color,
    val menta: Color,
    val noite: Color,
    val noiteTexto: Color,
    val criticoBorda: Color,
    val linhaForte: Color,
    val escuro: Boolean
)

private val CoresClaras = CoresSaniflow(
    papel = Color(0xFFFFFFFF),
    papel2 = Color(0xFFF6F5F0),
    papel3 = Color(0xFFEEF0F5),
    tinta = Color(0xFF0B1324),
    tinta2 = Color(0xFF2B3550),
    tinta3 = Color(0xFF4A5470),
    tinta4 = Color(0xFF55607A),
    linha = Color(0xFFE3E4EA),
    linha2 = Color(0xFFEEF0F4),
    acento = Color(0xFF1D4ED8),
    acentoForte = Color(0xFF1E3A8A),
    acentoFundo = Color(0xFFE8EEFF),
    ok = Color(0xFF0B6B4C),
    okFundo = Color(0xFFE3F3EA),
    atencao = Color(0xFF8A5A00),
    atencaoFundo = Color(0xFFFFF4DF),
    critico = Color(0xFFB42318),
    criticoFundo = Color(0xFFFDECEB),
    info = Color(0xFF205C82),
    infoFundo = Color(0xFFEAF1F8),
    ambar = Color(0xFFF2B544),
    ambarForte = Color(0xFFF0A020),
    coral = Color(0xFFE2593F),
    menta = Color(0xFF7FE0A8),
    noite = Color(0xFF0B1324),
    noiteTexto = Color(0xFFB9BCC6),
    criticoBorda = Color(0xFFF5C9C3),
    linhaForte = Color(0xFFD9DBE3),
    escuro = false
)

private val CoresEscuras = CoresSaniflow(
    papel = Color(0xFF0B0F1A),
    papel2 = Color(0xFF121827),
    papel3 = Color(0xFF182033),
    tinta = Color(0xFFE8EBF3),
    tinta2 = Color(0xFFA3AAC0),
    tinta3 = Color(0xFF7C849B),
    tinta4 = Color(0xFF5D6680),
    linha = Color(0xFF252D42),
    linha2 = Color(0xFF1D2436),
    acento = Color(0xFF7FA2FF),
    acentoForte = Color(0xFFA9C1FF),
    acentoFundo = Color(0xFF131D3D),
    ok = Color(0xFF54C89C),
    okFundo = Color(0xFF102A1E),
    atencao = Color(0xFFDFAF57),
    atencaoFundo = Color(0xFF261F12),
    critico = Color(0xFFF2857B),
    criticoFundo = Color(0xFF2A1917),
    info = Color(0xFF77B2E8),
    infoFundo = Color(0xFF152029),
    ambar = Color(0xFFE9B04A),
    ambarForte = Color(0xFFDFAF57),
    coral = Color(0xFFFF8A73),
    menta = Color(0xFF7FE0A8),
    noite = Color(0xFF05080F),
    noiteTexto = Color(0xFFA3AAC0),
    criticoBorda = Color(0xFF5A2520),
    linhaForte = Color(0xFF2C3550),
    escuro = true
)

val LocalCores = staticCompositionLocalOf { CoresClaras }

/**
 * Texto e ícone sobre `acento` cheio (botão primário, opção escolhida, selo
 * crítico). No tema escuro o `acento` é claro, e o branco perderia o contraste
 * de 4,5:1; a frente passa a ser o `papel` escuro.
 */
val CoresSaniflow.sobreAcento: Color get() = if (escuro) papel else Color.White

/** Raios, espaçamentos e alturas mínimas de toque. */
object Medidas {
    val raio1 = 10.dp
    val raio2 = 16.dp
    val raio3 = 24.dp
    val raio4 = 28.dp

    val margem = 20.dp
    val espacoCurto = 8.dp
    val espaco = 12.dp
    val espacoLongo = 20.dp

    /**
     * Alvo de toque de 56dp, acima do mínimo de 48dp do sistema.
     *
     * O aplicativo é usado de luva, com pressa, muitas vezes com o celular na
     * mão errada. Botão apertado é erro de registro, e erro de registro numa
     * planilha de conformidade é o que o produto existe para evitar.
     */
    val alvoDeToque = 56.dp
    val alvoDeToqueGrande = 64.dp
}

/*
 * As três famílias de `design-system/tokens.json`.
 *
 * Com a
 * fonte do sistema o aplicativo fica parecido, não igual — e "parecido" é o que
 * faz a pessoa desconfiar de que não é o mesmo produto.
 *
 * Os arquivos vão junto no APK, reduzidos ao latim e à pontuação que o produto
 * usa: as dez variantes somam cerca de 420 KB. Fonte baixada
 * da rede não serve — a cozinha do subsolo não tem sinal, e a tela não pode
 * mudar de cara quando ele volta.
 */
private val Titulos = FontFamily(
    Font(R.font.bricolage_grotesque_regular, FontWeight.Normal),
    Font(R.font.bricolage_grotesque_medium, FontWeight.Medium),
    Font(R.font.bricolage_grotesque_semibold, FontWeight.SemiBold),
    Font(R.font.bricolage_grotesque_bold, FontWeight.Bold)
)

private val Corpo = FontFamily(
    Font(R.font.figtree_regular, FontWeight.Normal),
    Font(R.font.figtree_medium, FontWeight.Medium),
    Font(R.font.figtree_semibold, FontWeight.SemiBold)
)

/** Mono para código de lote, temperatura e qualquer número que se compara. */
val Monoespacada = FontFamily(
    Font(R.font.jetbrains_mono_regular, FontWeight.Normal),
    Font(R.font.jetbrains_mono_medium, FontWeight.Medium),
    Font(R.font.jetbrains_mono_semibold, FontWeight.SemiBold)
)

private val recorteDeLinha = LineHeightStyle(
    alignment = LineHeightStyle.Alignment.Center,
    trim = LineHeightStyle.Trim.None
)

private val TipografiaBase = Typography(
    // Título de tela e saudação: 34sp, a medida do celular no padrão da landing
    // (34 a 36 px). Bricolage Grotesque em 700 — o 800 da landing não vai no APK
    // — com o espaçamento negativo de −0,045 em.
    displayMedium = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.Bold,
        fontSize = 34.sp, lineHeight = 37.sp, letterSpacing = (-1.5).sp,
        lineHeightStyle = recorteDeLinha
    ),
    displaySmall = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.Bold,
        fontSize = 30.sp, lineHeight = 34.sp, letterSpacing = (-1.2).sp,
        lineHeightStyle = recorteDeLinha
    ),
    headlineMedium = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.Bold,
        fontSize = 25.sp, lineHeight = 30.sp, letterSpacing = (-0.9).sp,
        lineHeightStyle = recorteDeLinha
    ),
    headlineSmall = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.Bold,
        fontSize = 21.sp, lineHeight = 26.sp, letterSpacing = (-0.6).sp,
        lineHeightStyle = recorteDeLinha
    ),
    titleLarge = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.Bold,
        fontSize = 18.sp, lineHeight = 24.sp, letterSpacing = (-0.45).sp
    ),
    titleMedium = TextStyle(
        // Figtree, e não Bricolage Grotesque: no site, `.sc-li b` e `.sc-vl b` não
        // declaram família e herdam `--fb` do body. O iOS já lia assim; era o
        // Android que divergia. Bricolage Grotesque fica nos títulos (`headline*`,
        // `titleLarge`) e nos números de cartão.
        fontFamily = Corpo, fontWeight = FontWeight.Medium,
        fontSize = 16.sp, lineHeight = 22.sp, letterSpacing = (-0.2).sp
    ),
    bodyLarge = TextStyle(
        fontFamily = Corpo, fontWeight = FontWeight.Normal,
        fontSize = 16.sp, lineHeight = 24.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = Corpo, fontWeight = FontWeight.Normal,
        fontSize = 14.sp, lineHeight = 21.sp
    ),
    bodySmall = TextStyle(
        fontFamily = Corpo, fontWeight = FontWeight.Normal,
        fontSize = 13.sp, lineHeight = 18.sp
    ),
    labelLarge = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.Medium,
        fontSize = 16.sp, lineHeight = 22.sp
    ),
    labelMedium = TextStyle(
        fontFamily = Corpo, fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp, lineHeight = 18.sp, letterSpacing = 0.6.sp
    ),
    labelSmall = TextStyle(
        fontFamily = Corpo, fontWeight = FontWeight.Normal,
        fontSize = 11.sp, lineHeight = 14.sp, letterSpacing = 0.2.sp
    )
)

/**
 * Quebra por palavra, nunca no meio dela, e sem hifenizar: com a letra do
 * sistema em 1,5×, "Acompanhamento" saía partido em duas linhas. Títulos usam a
 * quebra equilibrada de título; o resto, a de parágrafo.
 */
private fun TextStyle.porPalavra(titulo: Boolean = false) =
    copy(lineBreak = if (titulo) LineBreak.Heading else LineBreak.Paragraph, hyphens = Hyphens.None)

private val TipografiaSaniflow = with(TipografiaBase) {
    copy(
        displayMedium = displayMedium.porPalavra(true), displaySmall = displaySmall.porPalavra(true),
        headlineMedium = headlineMedium.porPalavra(true), headlineSmall = headlineSmall.porPalavra(true),
        titleLarge = titleLarge.porPalavra(true), titleMedium = titleMedium.porPalavra(), titleSmall = titleSmall.porPalavra(),
        bodyLarge = bodyLarge.porPalavra(), bodyMedium = bodyMedium.porPalavra(), bodySmall = bodySmall.porPalavra(),
        labelLarge = labelLarge.porPalavra(), labelMedium = labelMedium.porPalavra(), labelSmall = labelSmall.porPalavra()
    )
}

@Composable
fun TemaSaniflow(
    escuro: Boolean = isSystemInDarkTheme(),
    conteudo: @Composable () -> Unit
) {
    val cores = if (escuro) CoresEscuras else CoresClaras

    val esquema = if (escuro) {
        darkColorScheme(
            primary = cores.acento,
            primaryContainer = cores.acentoFundo,
            onPrimaryContainer = cores.acentoForte,
            onPrimary = Color(0xFF06231A),
            secondary = cores.acento,
            onSecondary = Color(0xFF06231A),
            secondaryContainer = cores.acentoFundo,
            onSecondaryContainer = cores.acentoForte,
            tertiary = cores.info,
            tertiaryContainer = cores.infoFundo,
            onTertiaryContainer = cores.info,
            surface = cores.papel,
            onSurface = cores.tinta,
            surfaceVariant = cores.papel2,
            surfaceDim = cores.papel3,
            surfaceBright = cores.papel,
            surfaceContainerLowest = cores.papel,
            surfaceContainerLow = cores.papel2,
            surfaceContainer = cores.papel2,
            surfaceContainerHigh = cores.papel3,
            surfaceContainerHighest = cores.papel3,
            surfaceTint = cores.acento,
            onSurfaceVariant = cores.tinta2,
            background = cores.papel2,
            onBackground = cores.tinta,
            outline = cores.linha,
            outlineVariant = cores.linha2,
            error = cores.critico,
            errorContainer = cores.criticoFundo,
            onErrorContainer = cores.critico,
            onError = Color(0xFF2A1917)
        )
    } else {
        lightColorScheme(
            primary = cores.acento,
            primaryContainer = cores.acentoFundo,
            onPrimaryContainer = cores.acentoForte,
            onPrimary = Color.White,
            secondary = cores.acentoForte,
            onSecondary = Color.White,
            secondaryContainer = cores.acentoFundo,
            onSecondaryContainer = cores.acentoForte,
            tertiary = cores.info,
            tertiaryContainer = cores.infoFundo,
            onTertiaryContainer = cores.info,
            surface = cores.papel,
            onSurface = cores.tinta,
            surfaceVariant = cores.papel3,
            surfaceDim = cores.papel3,
            surfaceBright = cores.papel,
            surfaceContainerLowest = cores.papel,
            surfaceContainerLow = cores.papel2,
            surfaceContainer = cores.papel2,
            surfaceContainerHigh = cores.papel3,
            surfaceContainerHighest = cores.papel3,
            surfaceTint = cores.acento,
            onSurfaceVariant = cores.tinta2,
            background = cores.papel2,
            onBackground = cores.tinta,
            outline = cores.linha,
            outlineVariant = cores.linha2,
            error = cores.critico,
            errorContainer = cores.criticoFundo,
            onErrorContainer = cores.critico,
            onError = Color.White
        )
    }

    val vista = LocalView.current
    if (!vista.isInEditMode) {
        val contexto = LocalContext.current
        SideEffect {
            (contexto as? Activity)?.window?.let { janela ->
                WindowCompat.getInsetsController(janela, vista).isAppearanceLightStatusBars = !escuro
            }
        }
    }

    CompositionLocalProvider(LocalCores provides cores) {
        MaterialTheme(
            colorScheme = esquema,
            typography = TipografiaSaniflow,
            content = conteudo
        )
    }
}
