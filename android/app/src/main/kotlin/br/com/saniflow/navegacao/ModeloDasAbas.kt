package br.com.saniflow.navegacao

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.dados.repositorio.RepositorioDoPainel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import java.time.LocalDateTime

/**
 * O perfil que escolhe a barra e os números dos selos.
 *
 * «Ações» conta as ações corretivas atrasadas da unidade atual; «Validades», os
 * lotes que vencem hoje. São os mesmos números do Início, lidos pelo mesmo
 * repositório, para a barra e a tela nunca discordarem.
 */
class ModeloDasAbas(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val perfil: Perfil? = null,
        val contadores: RepositorioDoPainel.Contadores = RepositorioDoPainel.Contadores()
    )

    @OptIn(ExperimentalCoroutinesApi::class)
    val estado: StateFlow<Estado> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            val relogio = flow {
                while (true) {
                    emit(Unit)
                    delay(UM_MINUTO)
                }
            }
            combine(aplicacao.banco.sincronizacaoDao().observarPendentes(), relogio) { _, _ -> Unit }
                .mapLatest {
                    val contadores = try {
                        aplicacao.repositorioDoPainel.contadores(sessao.unidadeAtual, LocalDateTime.now())
                    } catch (cancelado: CancellationException) {
                        throw cancelado
                    } catch (_: Exception) {
                        RepositorioDoPainel.Contadores()
                    }
                    Estado(sessao.perfil, contadores)
                }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    private companion object {
        const val UM_MINUTO = 60_000L
    }
}
