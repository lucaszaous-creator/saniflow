package br.com.saniflow

import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.pdf.PaginasDeEtiqueta
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** As páginas do PDF de etiquetas em rolo (Etiquetar e reimpressão em lote sem a térmica). */
class EtiquetasEmPdfTest {
    @Test fun umaPaginaPorCopiaNaOrdemDosLotes() {
        val paginas = PaginasDeEtiqueta.planejar(listOf(3, 1, 2), FormatoDeEtiqueta.ETIQUETA_60X40)
        assertEquals(6, paginas.size)
        assertEquals(listOf(0, 0, 0, 1, 2, 2), paginas.map { it.item })
    }

    @Test fun paginaTemOTamanhoDoRolo() {
        // 60 × 40 mm = 170 × 113 pt; 100 × 50 mm = 283 × 142 pt (72 pt por polegada).
        val pequena = PaginasDeEtiqueta.planejar(listOf(1), FormatoDeEtiqueta.ETIQUETA_60X40).single()
        assertEquals(170, pequena.larguraPt)
        assertEquals(113, pequena.alturaPt)
        val grande = PaginasDeEtiqueta.planejar(listOf(2), FormatoDeEtiqueta.ETIQUETA_100X50)
        assertTrue(grande.all { it.larguraPt == 283 && it.alturaPt == 142 })
    }

    @Test fun recusaFolhaA4ListaVaziaECopiasForaDaFaixa() {
        assertThrows(IllegalArgumentException::class.java) { PaginasDeEtiqueta.planejar(listOf(1), FormatoDeEtiqueta.A4_21) }
        assertThrows(IllegalArgumentException::class.java) { PaginasDeEtiqueta.planejar(emptyList(), FormatoDeEtiqueta.ETIQUETA_60X40) }
        assertThrows(IllegalArgumentException::class.java) { PaginasDeEtiqueta.planejar(listOf(0), FormatoDeEtiqueta.ETIQUETA_60X40) }
        assertThrows(IllegalArgumentException::class.java) { PaginasDeEtiqueta.planejar(listOf(201), FormatoDeEtiqueta.ETIQUETA_60X40) }
    }
}
