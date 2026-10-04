package br.com.saniflow.dados.rede

import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId

/** Data local é literal; um offset representa um instante no fuso aprovado do lote. */
fun dataHoraDoLote(texto: String, timeZone: String): LocalDateTime {
    val fuso = ZoneId.of(timeZone)
    require(Regex("\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,9})?)?(Z|[+-]\\d{2}:\\d{2})?)?").matches(texto)) {
        "Data do lote inválida."
    }
    return when {
        texto.length == 10 -> LocalDate.parse(texto).atStartOfDay()
        texto.endsWith("Z") || Regex("[+-]\\d{2}:\\d{2}$").containsMatchIn(texto) ->
            OffsetDateTime.parse(texto).toInstant().atZone(fuso).toLocalDateTime()
        else -> LocalDateTime.parse(texto)
    }
}
