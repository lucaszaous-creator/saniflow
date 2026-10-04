package br.com.saniflow.dados.rede

import br.com.saniflow.core.modelo.UnidadeDeMedida
import java.util.Locale

/** A etiqueta mostra a sigla; o servidor valida a unidade pelo enum compartilhado. */
fun unidadeDoLoteNoContrato(valor: String): String {
    val limpa = valor.trim()
    if (limpa.lowercase(Locale.ROOT) in setOf("un.", "un", "porções", "porcoes")) return "UNIDADE"
    return requireNotNull(UnidadeDeMedida.entries.firstOrNull {
        it.name.equals(limpa, ignoreCase = true) || it.sigla.equals(limpa, ignoreCase = true)
    }) { "Selecione uma unidade de medida válida para o lote." }.name
}

fun unidadeDoLoteParaExibicao(valor: String): String =
    UnidadeDeMedida.valueOf(unidadeDoLoteNoContrato(valor)).sigla
