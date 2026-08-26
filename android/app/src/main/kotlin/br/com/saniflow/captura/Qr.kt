package br.com.saniflow.captura

import android.graphics.Bitmap
import android.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.modelo.Id
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel

/**
 * QR de rastreio.
 *
 * A impressora desenha o seu próprio QR a partir do dado — é mais nítido em
 * térmica que uma imagem enviada como bitmap. Este gerador serve à tela: a
 * pré-visualização da etiqueta e a apresentação do código quando não há
 * impressora por perto e alguém precisa ler o lote com outro aparelho.
 */
object Qr {

    fun bitmap(conteudo: String, ladoEmPixels: Int = 512): Bitmap {
        val dicas = mapOf(
            // Nível M: sobrevive a etiqueta suja de gordura sem inflar o código.
            EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M,
            EncodeHintType.MARGIN to 1,
            EncodeHintType.CHARACTER_SET to "UTF-8"
        )
        val matriz = QRCodeWriter().encode(
            conteudo, BarcodeFormat.QR_CODE, ladoEmPixels, ladoEmPixels, dicas
        )

        val bitmap = Bitmap.createBitmap(ladoEmPixels, ladoEmPixels, Bitmap.Config.RGB_565)
        for (x in 0 until ladoEmPixels) {
            for (y in 0 until ladoEmPixels) {
                bitmap.setPixel(x, y, if (matriz[x, y]) Color.BLACK else Color.WHITE)
            }
        }
        return bitmap
    }

    fun imagem(conteudo: String, ladoEmPixels: Int = 512): ImageBitmap =
        bitmap(conteudo, ladoEmPixels).asImageBitmap()

    /**
     * Extrai o id do lote de um QR lido.
     *
     * Aceita a URL completa e também o id cru, porque um QR pode chegar por
     * caminhos diferentes: a câmera do sistema entrega a URL, um leitor externo
     * às vezes entrega só o texto.
     */
    fun loteDe(conteudoLido: String): Id? {
        val texto = conteudoLido.trim()
        val prefixo = EtiquetaDeManipulado.BASE_DO_QR
        return when {
            texto.startsWith(prefixo) -> texto.removePrefix(prefixo).takeIf { it.isNotBlank() }?.let(::Id)
            texto.contains("/l/") -> texto.substringAfterLast("/l/").takeIf { it.isNotBlank() }?.let(::Id)
            texto.isNotBlank() && !texto.contains(' ') -> Id(texto)
            else -> null
        }
    }
}
