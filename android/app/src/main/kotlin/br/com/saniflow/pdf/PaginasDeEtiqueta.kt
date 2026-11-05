package br.com.saniflow.pdf

import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import kotlin.math.roundToInt

/**
 * As páginas do PDF de etiquetas em rolo, sem desenhar nada.
 *
 * No rolo (60 × 40 e 100 × 50 mm) cada etiqueta é uma página do tamanho dela,
 * e cada lote ocupa tantas páginas quantas cópias pediu, na ordem da lista. É o
 * mesmo PDF que o portal e o iOS geram quando a cozinha não tem a térmica: a
 * impressora do sistema recebe o papel já no tamanho do rolo.
 */
object PaginasDeEtiqueta {
    const val PT_POR_MM = 72f / 25.4f
    const val MAXIMO_DE_COPIAS = 200

    /** Uma página: qual item da lista ela imprime e o tamanho, em pontos. */
    data class Pagina(val item: Int, val larguraPt: Int, val alturaPt: Int)

    fun larguraPt(formato: FormatoDeEtiqueta) = (formato.larguraMm.toFloat() * PT_POR_MM).roundToInt()
    fun alturaPt(formato: FormatoDeEtiqueta) = (formato.alturaMm.toFloat() * PT_POR_MM).roundToInt()

    fun planejar(copiasPorItem: List<Int>, formato: FormatoDeEtiqueta): List<Pagina> {
        require(!formato.emFolhaA4) { "O PDF de vários lotes sai no tamanho do rolo: 60 × 40 ou 100 × 50 mm." }
        require(copiasPorItem.isNotEmpty()) { "Nada a imprimir." }
        require(copiasPorItem.all { it in 1..MAXIMO_DE_COPIAS }) { "Informe de 1 a $MAXIMO_DE_COPIAS cópias por lote." }
        val largura = larguraPt(formato)
        val altura = alturaPt(formato)
        return copiasPorItem.flatMapIndexed { item, copias -> List(copias) { Pagina(item, largura, altura) } }
    }
}
