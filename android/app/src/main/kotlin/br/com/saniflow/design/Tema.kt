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
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import br.com.saniflow.R

/**
 * Identidade visual do aplicativo.
 *
 * Os tokens são os mesmos do site: base clara, régua fina em vez de sombra,
 * verde como única cor de ação. Repetir a paleta aqui não é duplicação
 * desnecessária — é o que faz o aplicativo parecer o mesmo produto que a pessoa
 * viu antes de assinar.
 *
 * O tema escuro não é o claro invertido: usa o papel quase preto e o verde mais
 * claro do documento de arquitetura, porque cozinha à noite e câmara fria são
 * onde o aplicativo mais é usado.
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
    val escuro: Boolean
)

private val CoresClaras = CoresSaniflow(
    papel = Color(0xFFFFFFFF),
    papel2 = Color(0xFFFAFAF9),
    papel3 = Color(0xFFF4F5F3),
    tinta = Color(0xFF0D1211),
    tinta2 = Color(0xFF4A5451),
    tinta3 = Color(0xFF79827F),
    tinta4 = Color(0xFFA3ABA8),
    linha = Color(0xFFE2E6E3),
    linha2 = Color(0xFFEDF0EE),
    acento = Color(0xFF0B6B4C),
    acentoForte = Color(0xFF084F38),
    acentoFundo = Color(0xFFEDF4F0),
    ok = Color(0xFF0B6B4C),
    okFundo = Color(0xFFEAF3EF),
    atencao = Color(0xFF8A5A00),
    atencaoFundo = Color(0xFFFAF3E5),
    critico = Color(0xFFA32017),
    criticoFundo = Color(0xFFFBEEEC),
    info = Color(0xFF1A4F8A),
    infoFundo = Color(0xFFEAF1F8),
    escuro = false
)

private val CoresEscuras = CoresSaniflow(
    papel = Color(0xFF0E1211),
    papel2 = Color(0xFF161C1A),
    papel3 = Color(0xFF1B2220),
    tinta = Color(0xFFE9EEEB),
    tinta2 = Color(0xFFA3ADA9),
    tinta3 = Color(0xFF7C8683),
    tinta4 = Color(0xFF5D6764),
    linha = Color(0xFF262E2B),
    linha2 = Color(0xFF1E2523),
    acento = Color(0xFF54C89C),
    acentoForte = Color(0xFF7BD9B4),
    acentoFundo = Color(0xFF14261F),
    ok = Color(0xFF54C89C),
    okFundo = Color(0xFF14261F),
    atencao = Color(0xFFDFAF57),
    atencaoFundo = Color(0xFF261F12),
    critico = Color(0xFFF2857B),
    criticoFundo = Color(0xFF2A1917),
    info = Color(0xFF77B2E8),
    infoFundo = Color(0xFF152029),
    escuro = true
)

val LocalCores = staticCompositionLocalOf { CoresClaras }

/** Raios, espaçamentos e alturas mínimas de toque. */
object Medidas {
    val raio1 = 3.dp
    val raio2 = 6.dp
    val raio3 = 10.dp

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
 * As três famílias do site.
 *
 * `site/styles.css` declara `--fd: Instrument Sans`, `--fb: Inter` e
 * `--fm: IBM Plex Mono`, e é o site que quem assina viu antes de assinar. Com a
 * fonte do sistema o aplicativo fica parecido, não igual — e "parecido" é o que
 * faz a pessoa desconfiar de que não é o mesmo produto.
 *
 * Os arquivos vão junto no APK, reduzidos ao latim e à pontuação que o produto
 * usa: 468 KB para as dez variantes, contra 1,7 MB dos originais. Fonte baixada
 * da rede não serve — a cozinha do subsolo não tem sinal, e a tela não pode
 * mudar de cara quando ele volta.
 */
private val Titulos = FontFamily(
    Font(R.font.instrument_sans_regular, FontWeight.Normal),
    Font(R.font.instrument_sans_medium, FontWeight.Medium),
    Font(R.font.instrument_sans_semibold, FontWeight.SemiBold),
    Font(R.font.instrument_sans_bold, FontWeight.Bold)
)

private val Corpo = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold)
)

/** Mono para código de lote, temperatura e qualquer número que se compara. */
val Monoespacada = FontFamily(
    Font(R.font.ibm_plex_mono_regular, FontWeight.Normal),
    Font(R.font.ibm_plex_mono_medium, FontWeight.Medium),
    Font(R.font.ibm_plex_mono_semibold, FontWeight.SemiBold)
)

private val recorteDeLinha = LineHeightStyle(
    alignment = LineHeightStyle.Alignment.Center,
    trim = LineHeightStyle.Trim.None
)

private val TipografiaSaniflow = Typography(
    displaySmall = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.SemiBold,
        fontSize = 34.sp, lineHeight = 38.sp, letterSpacing = (-1).sp,
        lineHeightStyle = recorteDeLinha
    ),
    headlineMedium = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.SemiBold,
        fontSize = 26.sp, lineHeight = 30.sp, letterSpacing = (-0.7).sp,
        lineHeightStyle = recorteDeLinha
    ),
    headlineSmall = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.SemiBold,
        fontSize = 21.sp, lineHeight = 26.sp, letterSpacing = (-0.4).sp,
        lineHeightStyle = recorteDeLinha
    ),
    titleLarge = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.SemiBold,
        fontSize = 18.sp, lineHeight = 24.sp, letterSpacing = (-0.3).sp
    ),
    titleMedium = TextStyle(
        // Inter, e não Instrument Sans: no site, `.sc-li b` e `.sc-vl b` não
        // declaram família e herdam `--fb` do body. O iOS já lia assim; era o
        // Android que divergia. Instrument Sans fica nos títulos (`headline*`,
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
        fontSize = 14.sp, lineHeight = 20.sp
    ),
    bodySmall = TextStyle(
        fontFamily = Corpo, fontWeight = FontWeight.Normal,
        fontSize = 13.sp, lineHeight = 18.sp
    ),
    labelLarge = TextStyle(
        fontFamily = Titulos, fontWeight = FontWeight.Medium,
        fontSize = 15.sp, lineHeight = 20.sp
    ),
    labelMedium = TextStyle(
        fontFamily = Monoespacada, fontWeight = FontWeight.Medium,
        fontSize = 11.sp, lineHeight = 14.sp, letterSpacing = 1.5.sp
    ),
    labelSmall = TextStyle(
        fontFamily = Monoespacada, fontWeight = FontWeight.Normal,
        fontSize = 11.sp, lineHeight = 14.sp, letterSpacing = 0.2.sp
    )
)

@Composable
fun TemaSaniflow(
    escuro: Boolean = isSystemInDarkTheme(),
    conteudo: @Composable () -> Unit
) {
    val cores = if (escuro) CoresEscuras else CoresClaras

    val esquema = if (escuro) {
        darkColorScheme(
            primary = cores.acento,
            onPrimary = Color(0xFF06231A),
            surface = cores.papel,
            onSurface = cores.tinta,
            surfaceVariant = cores.papel2,
            onSurfaceVariant = cores.tinta2,
            background = cores.papel,
            onBackground = cores.tinta,
            outline = cores.linha,
            outlineVariant = cores.linha2,
            error = cores.critico,
            onError = Color(0xFF2A1917)
        )
    } else {
        lightColorScheme(
            primary = cores.acento,
            onPrimary = Color.White,
            surface = cores.papel,
            onSurface = cores.tinta,
            surfaceVariant = cores.papel3,
            onSurfaceVariant = cores.tinta2,
            background = cores.papel,
            onBackground = cores.tinta,
            outline = cores.linha,
            outlineVariant = cores.linha2,
            error = cores.critico,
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
