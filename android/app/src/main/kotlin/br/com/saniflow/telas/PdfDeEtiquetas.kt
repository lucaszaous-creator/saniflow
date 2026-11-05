package br.com.saniflow.telas

import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.pdf.EtiquetaEmPdfNoAparelho
import java.io.File

/**
 * PDF de etiquetas pronto (Etiquetar e reimpressão em lote sem a térmica): os
 * lotes já estão registrados, e o PDF vai para o serviço de impressão do Android
 * ou é compartilhado, como no portal e no iOS.
 */
data class PdfDeEtiquetas(val arquivo: File, val formato: FormatoDeEtiqueta, val titulo: String, val etiquetas: Int)

fun imprimirPdfDeEtiquetas(contexto: Context, pdf: PdfDeEtiquetas) =
    EtiquetaEmPdfNoAparelho(contexto).imprimir(contexto, pdf.arquivo, pdf.formato, pdf.titulo)

fun compartilharPdfDeEtiquetas(contexto: Context, pdf: PdfDeEtiquetas) {
    val uri = FileProvider.getUriForFile(contexto, "${contexto.packageName}.arquivos", pdf.arquivo)
    val envio = Intent(Intent.ACTION_SEND).apply {
        type = "application/pdf"
        putExtra(Intent.EXTRA_STREAM, uri)
        clipData = ClipData.newUri(contexto.contentResolver, pdf.titulo, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    contexto.startActivity(Intent.createChooser(envio, "Compartilhar etiquetas"))
}

@Composable
internal fun CartaoDoPdfDeEtiquetas(pdf: PdfDeEtiquetas, aoFechar: () -> Unit, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    var falha by remember(pdf) { mutableStateOf<String?>(null) }
    val forma = RoundedCornerShape(Medidas.raio3)
    Column(modifier.fillMaxWidth().clip(forma).background(cores.papel).border(1.dp, cores.linha, forma).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("PDF das etiquetas pronto", Modifier.semantics { heading() },
            style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        Text("${if (pdf.etiquetas == 1) "1 etiqueta" else "${pdf.etiquetas} etiquetas"} em ${pdf.formato.rotulo.lowercase()}, " +
            "uma por página. Imprima pela impressora do celular ou envie o arquivo.",
            style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
        BotaoPrimario("Imprimir PDF") {
            falha = runCatching { imprimirPdfDeEtiquetas(contexto, pdf) }.exceptionOrNull()
                ?.let { "Não foi possível abrir a impressão. Compartilhe o PDF." }
        }
        BotaoSecundario("Compartilhar PDF") {
            falha = runCatching { compartilharPdfDeEtiquetas(contexto, pdf) }.exceptionOrNull()
                ?.let { "Nenhum aplicativo recebeu o PDF. Tente imprimir." }
        }
        falha?.let { AvisoDeFormulario(it) }
        TextButton(onClick = aoFechar, modifier = Modifier.align(Alignment.End).heightIn(min = 48.dp)) { Text("Fechar") }
    }
}
