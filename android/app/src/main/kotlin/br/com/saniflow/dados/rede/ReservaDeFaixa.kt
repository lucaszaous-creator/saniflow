package br.com.saniflow.dados.rede

import br.com.saniflow.core.acesso.Credencial
import io.ktor.client.call.body
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.util.UUID
import java.time.Instant
import java.time.ZoneId

fun dataDaUnidade(instante: Instant, timeZone: String): LocalDate = instante.atZone(ZoneId.of(timeZone)).toLocalDate()

@Serializable
data class PedidoDeFaixa(val unidadeId: String, val deviceId: String, val data: String, val requestId: String)

@Serializable
data class ReservaDeFaixa(val reservaId: String, val unidadeId: String, val data: String, val inicio: Int, val fim: Int, val timeZone: String) {
    fun validar(pedido: PedidoDeFaixa) {
        ZoneId.of(timeZone)
        require(UUID.fromString(reservaId).toString() == reservaId.lowercase()) { "Reserva de lote inválida." }
        require(unidadeId.equals(pedido.unidadeId, true) && data == pedido.data && LocalDate.parse(data).toString() == data &&
            inicio in 1..999 && fim in inicio..999 && fim - inicio < 99) { "Reserva de lote inválida." }
    }
}

suspend fun ApiSaniflow.reservarFaixa(pedido: PedidoDeFaixa, credencial: Credencial): ReservaDeFaixa {
    val resposta = cliente.post("$base/v1/lotes/faixa") {
        header(HttpHeaders.Authorization, "Bearer ${credencial.token}")
        contentType(ContentType.Application.Json)
        setBody(pedido)
    }
    check(resposta.status.value in 200..299) {
        when (resposta.status.value) {
            409 -> "Os 999 códigos de lote desta unidade já foram reservados para este dia."
            403 -> "Sua conta não pode reservar lotes nesta unidade."
            400 -> "A data do lote deve estar entre hoje e os próximos sete dias da unidade."
            else -> "Conecte-se para reservar códigos de lote antes de emitir uma etiqueta."
        }
    }
    return resposta.body<ReservaDeFaixa>().also { it.validar(pedido) }
}
