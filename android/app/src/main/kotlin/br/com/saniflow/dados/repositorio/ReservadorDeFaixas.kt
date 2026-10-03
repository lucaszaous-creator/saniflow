package br.com.saniflow.dados.repositorio

import br.com.saniflow.dados.local.FaixaDeSequencialEntidade
import br.com.saniflow.dados.rede.PedidoDeFaixa
import br.com.saniflow.dados.rede.ReservaDeFaixa
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.LocalDate
import java.util.UUID

/** A intenção é gravada antes da rede: uma resposta perdida reutiliza o mesmo pedido. */
class ReservadorDeFaixas(
    private val deviceId: () -> String,
    private val ler: suspend (String, LocalDate) -> FaixaDeSequencialEntidade?,
    private val salvar: suspend (FaixaDeSequencialEntidade) -> Unit,
    private val reservar: suspend (PedidoDeFaixa) -> ReservaDeFaixa,
    private val exigirContaAtiva: suspend () -> Unit
) {
    suspend fun garantir(unidadeId: String, data: LocalDate) = trava.withLock {
        exigirContaAtiva()
        val aparelho = deviceId()
        val atual = ler(unidadeId, data)
        if (atual?.deviceId == aparelho && atual.reservaId != null && atual.timeZone != null && atual.inicio in 1..999 &&
            atual.fim in atual.inicio..999 && atual.proximo in atual.inicio..atual.fim) return@withLock
        val pendente = if (atual?.deviceId == aparelho && atual.reservaId == null && atual.requestId != null) atual else {
            FaixaDeSequencialEntidade("$unidadeId:$data", unidadeId, data, 0, 0, 0,
                requestId = UUID.randomUUID().toString(), deviceId = aparelho).also { salvar(it) }
        }
        val pedido = PedidoDeFaixa(unidadeId, aparelho, data.toString(), requireNotNull(pendente.requestId))
        val recebida = reservar(pedido)
        recebida.validar(pedido)
        exigirContaAtiva()
        salvar(pendente.copy(inicio = recebida.inicio, fim = recebida.fim, proximo = recebida.inicio,
            reservaId = recebida.reservaId, timeZone = recebida.timeZone))
    }

    companion object { private val trava = Mutex() }
}
