package br.com.saniflow.telas

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.sync.FilaDeSaida
import br.com.saniflow.dados.Sessao
import br.com.saniflow.dados.local.AlteracaoPendenteEntidade
import br.com.saniflow.dados.repositorio.RepositorioDoPainel
import br.com.saniflow.sync.paraDominio
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDateTime

/**
 * Estado do Início por perfil.
 *
 * Recalcula quando a sessão muda (outra unidade, snapshot novo), quando a fila de
 * saída muda — toda gravação local passa por ela —, quando a tela volta ao
 * primeiro plano e a cada minuto, porque «em 2 h» e «restam 48 min» envelhecem
 * sozinhos.
 */
class ModeloDoPainel(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val carregando: Boolean = true,
        val perfil: Perfil = Perfil.RESPONSAVEL_TECNICA,
        val nome: String = "",
        val profissionalId: Id? = null,
        val emDemonstracao: Boolean = false,
        val somenteLeitura: Boolean = false,
        val nomeDaUnidade: String = "",
        val sincronizacao: String = "",
        val temPendencia: Boolean = false,
        val campo: RepositorioDoPainel.PainelDeCampo? = null,
        val cozinha: RepositorioDoPainel.PainelDaCozinha? = null
    ) {
        /** Agendar segue a regra da Agenda: conta real, com escrita. */
        val podeAgendar: Boolean get() = profissionalId != null && !somenteLeitura && !emDemonstracao
    }

    private val gatilho = MutableStateFlow(0)

    private val relogio: Flow<Unit> = flow {
        while (true) {
            emit(Unit)
            delay(UM_MINUTO)
        }
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    val estado: StateFlow<Estado> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            combine(aplicacao.banco.sincronizacaoDao().observarPendentes(), gatilho, relogio) { pendentes, _, _ -> pendentes }
                .mapLatest { pendentes -> montar(sessao, pendentes) }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Estado())

    /** Volta ao primeiro plano: a agenda pode ter mudado em outra tela. */
    fun atualizar() {
        gatilho.value = gatilho.value + 1
    }

    /**
     * Torna a unidade atual e segue.
     *
     * Visita e carteira podem ser de outra unidade que não a atual; o checklist e
     * o resumo leem a unidade da sessão, então a troca vem antes da navegação.
     */
    fun abrirNaUnidade(unidadeId: Id, nome: String, depois: () -> Unit = {}) {
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            if (sessao.unidadeAtual != unidadeId) aplicacao.sessao.escolherUnidade(unidadeId, nome)
            depois()
        }
    }

    private suspend fun montar(sessao: Sessao.Estado, pendentes: List<AlteracaoPendenteEntidade>): Estado {
        val fila = FilaDeSaida.estado(pendentes.map { it.paraDominio() }, sessao.ultimaSincronizacao)
        val base = Estado(
            carregando = false,
            perfil = sessao.perfil,
            nome = sessao.nome,
            profissionalId = sessao.profissionalId,
            emDemonstracao = sessao.emDemonstracao,
            somenteLeitura = sessao.perfil.somenteLeitura,
            nomeDaUnidade = sessao.nomeDaUnidadeAtual,
            sincronizacao = fila.rotulo(Instant.now()),
            temPendencia = !fila.emDia
        )
        val eu = sessao.profissionalId ?: return base
        val agora = LocalDateTime.now()
        val repositorio = aplicacao.repositorioDoPainel
        return try {
            when {
                sessao.perfil.conduzVisita ->
                    base.copy(campo = repositorio.painelDeCampo(eu, sessao.unidadeAtual, agora))
                sessao.perfil == Perfil.EQUIPE_COZINHA -> sessao.unidadeAtual
                    ?.let { base.copy(cozinha = repositorio.painelDaCozinha(it, agora)) } ?: base
                else -> base
            }
        } catch (cancelado: CancellationException) {
            throw cancelado
        } catch (falha: Exception) {
            // Um registro malformado não pode derrubar a tela que abre o aplicativo:
            // o Início fica com o cabeçalho e a sincronização, e o erro vai ao log.
            Log.e(ETIQUETA, "Falha ao montar o Início", falha)
            base
        }
    }

    private companion object {
        const val UM_MINUTO = 60_000L
        const val ETIQUETA = "Bopra"
    }
}
