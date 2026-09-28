package br.com.saniflow.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.EsperaDeReenvio
import br.com.saniflow.core.sync.FilaDeSaida
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.dados.local.AlteracaoPendenteEntidade
import java.time.Duration
import java.time.Instant

/**
 * Envio do que foi registrado em campo.
 *
 * Roda em WorkManager e não em serviço próprio: quem decide quando há rede e
 * bateria é o sistema, e brigar com essa decisão só faz o Android matar o
 * aplicativo mais cedo. A ordem de envio e a espera entre tentativas vêm do
 * núcleo, iguais às do iOS.
 */
class TrabalhoDeSincronizacao(
    contexto: Context,
    parametros: WorkerParameters
) : CoroutineWorker(contexto, parametros) {

    override suspend fun doWork(): Result {
        val aplicacao = applicationContext as SaniflowApp
        val dao = aplicacao.banco.sincronizacaoDao()
        val api = aplicacao.api
        val credencial = aplicacao.credencialDeSincronizacao() ?: return Result.success()

        val pendentes = dao.pendentes().map { it.paraDominio() }
            .filter { it.autoria.profissionalId.valor == credencial.profissionalId }
        val trilha = dao.trilhaNaoEnviada(credencial.profissionalId)
        val falhaNaTrilha = if (trilha.isNotEmpty()) {
            api.enviarTrilha(trilha, credencial).fold(
                onSuccess = {
                    dao.marcarTrilhaEnviada(trilha.map { evento -> evento.id })
                    false
                },
                onFailure = { true }
            )
        } else {
            false
        }

        if (pendentes.isEmpty()) {
            if (!falhaNaTrilha) aplicacao.marcarSincronizado(Instant.now())
            return if (falhaNaTrilha) Result.retry() else Result.success()
        }

        val agora = Instant.now()
        val lote = FilaDeSaida.proximoLote(
            FilaDeSaida.colapsarCadastros(pendentes),
            agora
        )

        if (lote.isEmpty()) {
            // Há itens em espera de reenvio; a trilha já foi tentada nesta rodada.
            return Result.retry()
        }

        val resposta = api.enviar(lote, credencial)

        return resposta.fold(
            onSuccess = { aceitos ->
                dao.remover(aceitos)
                if (!falhaNaTrilha) aplicacao.marcarSincronizado(Instant.now())

                // Ainda há fila: pede outra rodada em vez de esperar o período.
                val restamDoUsuario = dao.pendentes().any { it.autorId == credencial.profissionalId }
                if (restamDoUsuario || falhaNaTrilha) Result.retry() else Result.success()
            },
            onFailure = { erro ->
                dao.registrarFalha(
                    ids = lote.map { it.id.valor },
                    em = Instant.now(),
                    erro = erro.message ?: "Falha de rede"
                )
                val aindaTentavel = dao.pendentes().any {
                    it.autorId == credencial.profissionalId &&
                        EsperaDeReenvio.podeTentar(it.paraDominio(), Instant.now().plusSeconds(600))
                }
                if (aindaTentavel || falhaNaTrilha) Result.retry() else Result.success()
            }
        )
    }

    companion object {
        private const val PERIODICO = "sincronizacao-periodica"
        private const val IMEDIATO = "sincronizacao-imediata"

        /**
         * Agenda a sincronização de fundo.
         *
         * Quinze minutos é o menor período que o WorkManager aceita; pedir menos
         * não deixa o envio mais rápido, só faz o sistema ignorar. O envio
         * imediato depois de cada registro cobre a urgência.
         */
        fun agendar(contexto: Context) {
            val restricoes = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            WorkManager.getInstance(contexto).enqueueUniquePeriodicWork(
                PERIODICO,
                ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<TrabalhoDeSincronizacao>(Duration.ofMinutes(15))
                    .setConstraints(restricoes)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, Duration.ofSeconds(30))
                    .build()
            )
        }

        /** Chamado logo depois de um registro: sobe agora se houver rede. */
        fun agora(contexto: Context) {
            val restricoes = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            WorkManager.getInstance(contexto).enqueueUniqueWork(
                IMEDIATO,
                ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<TrabalhoDeSincronizacao>()
                    .setConstraints(restricoes)
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, Duration.ofSeconds(15))
                    .build()
            )
        }
    }
}

/** Conversão da linha do banco para o modelo de fila do núcleo. */
fun AlteracaoPendenteEntidade.paraDominio() = AlteracaoPendente(
    id = Id(id),
    entidade = runCatching { Entidade.valueOf(entidade) }.getOrDefault(Entidade.LOTE),
    registroId = Id(registroId),
    tipo = runCatching { TipoDeAlteracao.valueOf(tipo) }.getOrDefault(TipoDeAlteracao.ATUALIZACAO),
    corpo = corpo,
    criadaEm = criadaEm,
    autoria = Autoria(Id(autorId), autorNome, em = criadaEm),
    tentativas = tentativas,
    ultimaTentativaEm = ultimaTentativaEm,
    ultimoErro = ultimoErro,
    versaoBase = versaoBase
)
