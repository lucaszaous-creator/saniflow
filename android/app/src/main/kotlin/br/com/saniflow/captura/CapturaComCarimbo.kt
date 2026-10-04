package br.com.saniflow.captura

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import androidx.core.content.ContextCompat
import br.com.saniflow.core.modelo.Anexo
import br.com.saniflow.core.modelo.Coordenada
import br.com.saniflow.core.modelo.Id
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.io.FileOutputStream
import java.time.Instant
import java.time.ZoneId
import kotlin.coroutines.resume

/**
 * Foto de não conformidade com data, hora e coordenada gravadas na imagem.
 *
 * O carimbo é desenhado nos pixels, não só nos metadados EXIF. Metadado se perde
 * quando a imagem passa por WhatsApp, é recortada ou é reexportada — e é
 * exatamente esse trajeto que a foto costuma fazer antes de virar anexo de um
 * processo. O que está desenhado na imagem viaja com ela.
 *
 * O carimbo não é prova criptográfica e o produto não afirma que é: a garantia de
 * integridade vem da trilha de auditoria, que guarda o mesmo par de data e
 * coordenada no servidor no momento da captura.
 */
class CapturaComCarimbo(private val contexto: Context) {

    data class Resultado(val anexo: Anexo, val arquivo: File)

    suspend fun carimbar(
        arquivoOriginal: File,
        capturadoEm: Instant,
        onde: Coordenada?,
        rotuloDaUnidade: String,
        fuso: ZoneId = ZoneId.systemDefault()
    ): Resultado = withContext(Dispatchers.IO) {
        val original = BitmapFactory.decodeFile(arquivoOriginal.absolutePath)
            ?: error("Não foi possível ler a foto capturada")

        val comCarimbo = desenharCarimbo(original, capturadoEm, onde, rotuloDaUnidade, fuso)

        val estado = (contexto.applicationContext as br.com.saniflow.SaniflowApp).estadoDaSessao()
        val conta = if (estado.emDemonstracao) "demonstracao" else estado.profissionalId?.valor?.let {
            br.com.saniflow.dados.rede.hashDeAnexo(it.toByteArray())
        } ?: error("Entre com uma conta antes de capturar evidência.")
        val identificador = Id.novo()
        val pasta = File(pastaDeEvidencias(), conta).apply { check(isDirectory || mkdirs()) }
        val destino = File(pasta, "${identificador.valor}.jpg")
        FileOutputStream(destino).use { saida ->
            comCarimbo.compress(Bitmap.CompressFormat.JPEG, QUALIDADE, saida)
        }
        if (comCarimbo !== original) comCarimbo.recycle()
        original.recycle()
        if (arquivoOriginal != destino) arquivoOriginal.delete()

        Resultado(
            anexo = Anexo(
                id = identificador,
                caminhoLocal = destino.absolutePath,
                tipo = "image/jpeg",
                capturadoEm = capturadoEm,
                onde = onde
            ),
            arquivo = destino
        )
    }

    private fun desenharCarimbo(
        origem: Bitmap,
        capturadoEm: Instant,
        onde: Coordenada?,
        rotuloDaUnidade: String,
        fuso: ZoneId
    ): Bitmap {
        val destino = origem.copy(Bitmap.Config.ARGB_8888, true) ?: return origem
        val tela = Canvas(destino)

        val local = capturadoEm.atZone(fuso)
        val linhas = listOfNotNull(
            "SANIFLOW · " + rotuloDaUnidade.uppercase(),
            "%02d/%02d/%04d · %02d:%02d".format(
                local.dayOfMonth, local.monthValue, local.year, local.hour, local.minute
            ),
            onde?.let { it.rotulo() }
        )

        // O corpo do texto acompanha a largura da foto: carimbo fixo em pixels
        // fica ilegível num sensor de 12 MP e gigante numa foto reduzida.
        val corpo = (destino.width * 0.028f).coerceIn(18f, 64f)
        val margem = corpo * 0.7f

        val tinta = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = corpo
            typeface = android.graphics.Typeface.create("monospace", android.graphics.Typeface.BOLD)
        }
        val fundo = Paint().apply { color = Color.argb(170, 0, 0, 0) }

        val alturaDaFaixa = margem * 2 + corpo * linhas.size * 1.35f
        val topo = destino.height - alturaDaFaixa
        tela.drawRect(
            Rect(0, topo.toInt(), destino.width, destino.height),
            fundo
        )

        var y = topo + margem + corpo
        for (linha in linhas) {
            tela.drawText(linha, margem, y, tinta)
            y += corpo * 1.35f
        }
        return destino
    }

    /**
     * Coordenada da captura.
     *
     * Espera no máximo oito segundos e desiste. Uma foto sem coordenada continua
     * sendo evidência válida — o carimbo mostra data e hora, e a trilha registra
     * que a localização não estava disponível. Travar a vistoria esperando o GPS
     * pegar sinal dentro de uma câmara fria é que não serve a ninguém.
     */
    @SuppressLint("MissingPermission")
    suspend fun coordenadaAtual(): Coordenada? {
        if (!temPermissaoDeLocalizacao()) return null

        val provedor = LocationServices.getFusedLocationProviderClient(contexto)
        return withTimeoutOrNull(TEMPO_LIMITE_DE_GPS) {
            suspendCancellableCoroutine { continuacao ->
                provedor.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                    .addOnSuccessListener { posicao ->
                        continuacao.resume(
                            posicao?.let {
                                Coordenada(it.latitude, it.longitude, it.accuracy.toDouble())
                            }
                        )
                    }
                    .addOnFailureListener { continuacao.resume(null) }
            }
        }
    }

    fun temPermissaoDeLocalizacao(): Boolean =
        ContextCompat.checkSelfPermission(contexto, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(contexto, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    fun temPermissaoDeCamera(): Boolean =
        ContextCompat.checkSelfPermission(contexto, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED

    fun pastaDeEvidencias(): File =
        File(contexto.filesDir, "evidencias").apply { if (!exists()) mkdirs() }

    fun arquivoTemporario(): File =
        File(pastaDeEvidencias(), "captura-${System.currentTimeMillis()}.jpg")

    private companion object {
        const val QUALIDADE = 88
        const val TEMPO_LIMITE_DE_GPS = 8_000L
    }
}
