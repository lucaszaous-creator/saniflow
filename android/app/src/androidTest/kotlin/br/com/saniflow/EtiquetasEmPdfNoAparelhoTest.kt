package br.com.saniflow

import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import br.com.saniflow.core.etiqueta.DadosDaEtiqueta
import br.com.saniflow.core.etiqueta.EtiquetaEmPdf
import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.pdf.EtiquetaEmPdfNoAparelho
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

/**
 * O PDF de vários lotes sem a térmica (Etiquetar e reimpressão em lote): uma
 * etiqueta por página, no tamanho do rolo, e cada lote com as cópias que pediu.
 */
@RunWith(AndroidJUnit4::class)
class EtiquetasEmPdfNoAparelhoTest {
    private fun dados(produto: String, codigo: String) = DadosDaEtiqueta(
        nomeDaUnidade = "Vila Nova", nomeDoProduto = produto, codigoDoLote = codigo,
        manipuladoEmIso = "2026-11-05T08:00", venceEmIso = "2026-11-08T08:00", conservacao = "RESFRIADO",
        responsavelNome = "Ana Ribeiro"
    )

    @Test fun geraUmaPaginaPorCopiaNoTamanhoDoRolo() = runBlocking {
        val contexto = ApplicationProvider.getApplicationContext<SaniflowApp>()
        listOf(FormatoDeEtiqueta.ETIQUETA_60X40 to (170 to 113), FormatoDeEtiqueta.ETIQUETA_100X50 to (283 to 142))
            .forEach { (formato, tamanho) ->
                val itens = listOf(
                    EtiquetaEmPdf.conteudo(dados("Arroz cozido", "L-001"), formato) to 3,
                    EtiquetaEmPdf.conteudo(dados("Feijão carioca", "L-002"), formato) to 2
                )
                val arquivo = EtiquetaEmPdfNoAparelho(contexto).gerarVarios(itens, formato, "teste-${formato.name}.pdf")
                try {
                    ParcelFileDescriptor.open(arquivo, ParcelFileDescriptor.MODE_READ_ONLY).use { descritor ->
                        PdfRenderer(descritor).use { pdf ->
                            assertEquals(5, pdf.pageCount)
                            repeat(pdf.pageCount) { i ->
                                pdf.openPage(i).use { pagina ->
                                    assertEquals(tamanho.first, pagina.width)
                                    assertEquals(tamanho.second, pagina.height)
                                }
                            }
                        }
                    }
                } finally { arquivo.delete() }
            }
    }
}
