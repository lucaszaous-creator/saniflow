package br.com.saniflow.sync

import android.content.Context
import android.util.Log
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
import br.com.saniflow.core.sync.MotivoDeRecusa
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.sync.AlteracaoPendente
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.EsperaDeReenvio
import br.com.saniflow.core.sync.FilaDeSaida
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.dados.local.AlteracaoPendenteEntidade
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.ImportadorDeSnapshot
import br.com.saniflow.dados.local.ConfirmacaoDaFila
import br.com.saniflow.dados.repositorio.SincronizadorDeAnexos
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CancellationException

/**
 * Envio local e atualização da cópia da conta a partir do servidor.
 *
 * Roda em WorkManager e não em serviço próprio: quem decide quando há rede e
 * bateria é o sistema, e brigar com essa decisão só faz o Android matar o
 * aplicativo mais cedo. A fila local sobe primeiro; depois, o snapshot atualiza
 * os registros confirmados e preserva o que ainda aguarda envio.
 */
class TrabalhoDeSincronizacao(
    contexto: Context,
    parametros: WorkerParameters
) : CoroutineWorker(contexto, parametros) {

    override suspend fun doWork(): Result {
        val aplicacao = applicationContext as SaniflowApp
        aplicacao.sessao.reconciliarEscopoDoBanco()
        val api = aplicacao.api
        val credencial = aplicacao.credencialDeSincronizacao() ?: return Result.success()
        val estado = aplicacao.estadoDaSessao()
        if (estado.emDemonstracao || estado.profissionalId?.valor != credencial.profissionalId) return Result.success()
        // Pin the worker to the account that supplied its bearer. A concurrent
        // logout or account switch must never redirect this response elsewhere.
        val banco = BancoLocal.obter(applicationContext, credencial.profissionalId)
        val dao = banco.sincronizacaoDao()

        var pendentes = dao.pendentes().map { it.paraDominio() }
            .filter { it.autoria.profissionalId.valor == credencial.profissionalId }
        val arquivos = SincronizadorDeAnexos(applicationContext, banco, api, credencial) {
            val atual = aplicacao.estadoDaSessao()
            atual.autenticado && !atual.emDemonstracao && atual.profissionalId?.valor == credencial.profissionalId
        }
        // A visita precisa existir antes de receber bytes das evidências.
        val criacoesDeVisita = FilaDeSaida.proximoLote(pendentes.filter { it.entidade == Entidade.VISITA && it.tipo == TipoDeAlteracao.CRIACAO }, Instant.now())
        if (criacoesDeVisita.isNotEmpty()) {
            val pais = api.enviar(criacoesDeVisita, credencial).getOrElse {
                if (it is CancellationException) throw it
                dao.registrarFalha(criacoesDeVisita.map { item -> item.id.valor }, Instant.now(), it.message ?: "Visita não confirmada.")
                return Result.retry()
            }
            dao.remover(pais.aceitos)
            val faltantes = criacoesDeVisita.map { it.id.valor }.filter { it !in pais.aceitos }
            for (id in faltantes) dao.registrarFalha(listOf(id), Instant.now(), pais.recusados.firstOrNull { it.id == id }?.motivo ?: "Visita não confirmada.")
            if (faltantes.isNotEmpty()) return Result.retry()
            pendentes = dao.pendentes().map { it.paraDominio() }.filter { it.autoria.profissionalId.valor == credencial.profissionalId }
        }
        val anexosEnviados = arquivos.enviar(pendentes)
        // PDF de documento cadastrado no aparelho: sobe quando o servidor já
        // conhece o documento, e o vínculo entra na fila para a próxima rodada.
        val pdfsEnviados = br.com.saniflow.dados.repositorio.EnviadorDeDocumentos(
            banco, api, credencial, aplicacao.pastaDeDocumentosPendentes(credencial.profissionalId)
        ).enviar(pendentes)
        if (!pdfsEnviados) aplicacao.sessao.registrarFalhaDeSincronizacao(credencial.profissionalId,
            "Há PDFs de documentos aguardando envio. O cadastro continua no aparelho.")
        val semReserva = br.com.saniflow.dados.repositorio.bloqueiosDeLotesSemReserva(pendentes)
        if (semReserva.isNotEmpty()) {
            dao.registrarFalha(semReserva.toList(), Instant.now(), br.com.saniflow.dados.repositorio.MOTIVO_LOTE_SEM_RESERVA)
            pendentes = pendentes.filter { it.id.valor !in semReserva }
            aplicacao.sessao.registrarFalhaDeSincronizacao(credencial.profissionalId, br.com.saniflow.dados.repositorio.MOTIVO_LOTE_SEM_RESERVA)
        }
        if (!anexosEnviados) aplicacao.sessao.registrarFalhaDeSincronizacao(credencial.profissionalId,
            "Há fotos aguardando envio. As respostas com evidências continuam preservadas no aparelho.")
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

        if (falhaNaTrilha) aplicacao.sessao.registrarFalhaDeSincronizacao(credencial.profissionalId,
            "A trilha de auditoria ainda aguarda envio. O aplicativo tentará novamente quando houver conexão.")
        if (pendentes.isEmpty()) {
            val falhaNoSnapshot = !baixarESalvarSnapshot(aplicacao, banco, api, credencial)
            if (!falhaNaTrilha && !falhaNoSnapshot && anexosEnviados && semReserva.isEmpty()) marcarSincronizadoSeAindaAtiva(aplicacao, credencial)
            return if (falhaNaTrilha || falhaNoSnapshot || !anexosEnviados || semReserva.isNotEmpty()) Result.retry() else Result.success()
        }

        val agora = Instant.now()
        val lote = FilaDeSaida.proximoLote(
            FilaDeSaida.colapsarCadastros(pendentes),
            agora
        ).filter { arquivos.dependenciasEnviadas(it) }

        if (lote.isEmpty()) {
            // Há itens em espera de reenvio; ainda assim atualiza registros
            // remotos. O importador mantém intactos os registros na fila local.
            baixarESalvarSnapshot(aplicacao, banco, api, credencial)
            return Result.retry()
        }

        val resposta = api.enviar(lote, credencial)

        return resposta.fold(
            onSuccess = { recebida ->
                dao.remover(ConfirmacaoDaFila.ids(recebida.aceitos, lote, pendentes))
                val faltantes = lote.map { it.id.valor }.toSet() - recebida.aceitos.toSet()
                faltantes.forEach { id ->
                    val recusa = recebida.recusados.firstOrNull { it.id == id }
                    dao.registrarFalha(listOf(id), Instant.now(), recusa?.motivo ?: "Servidor não confirmou o registro.")
                }
                if (faltantes.isNotEmpty()) aplicacao.sessao.registrarFalhaDeSincronizacao(
                    credencial.profissionalId,
                    if (recebida.recusados.any { MotivoDeRecusa.ehDeAssinatura(it.motivo) })
                        "A assinatura da consultoria não está vigente. Os registros continuam no aparelho e seguem quando o plano for regularizado no portal."
                    else "Há registros recusados pelo servidor. Confira os motivos na fila antes de continuar."
                )
                val falhaNoSnapshot = !baixarESalvarSnapshot(aplicacao, banco, api, credencial)
                // Ainda há fila: pede outra rodada em vez de esperar o período.
                val restamDoUsuario = dao.pendentes().any { it.autorId == credencial.profissionalId }
                if (!restamDoUsuario && !falhaNaTrilha && !falhaNoSnapshot && anexosEnviados) marcarSincronizadoSeAindaAtiva(aplicacao, credencial)
                if (restamDoUsuario || falhaNaTrilha || falhaNoSnapshot || !anexosEnviados) Result.retry() else Result.success()
            },
            onFailure = { erro ->
                if (erro is CancellationException) throw erro
                aplicacao.sessao.registrarFalhaDeSincronizacao(credencial.profissionalId,
                    "Há registros locais aguardando envio. Confira a conexão e os detalhes na fila de sincronização.")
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

    private suspend fun baixarESalvarSnapshot(
        aplicacao: SaniflowApp,
        banco: br.com.saniflow.dados.local.BancoLocal,
        api: br.com.saniflow.dados.rede.ApiSaniflow,
        credencial: br.com.saniflow.core.acesso.Credencial
    ): Boolean {
        val snapshot = api.baixarSnapshot(credencial).getOrElse {
            if (it is CancellationException) throw it
            aplicacao.sessao.registrarFalhaDeSincronizacao(credencial.profissionalId,
                "Não foi possível baixar os dados atualizados. A cópia local continua disponível; confira a conexão e tente novamente.")
            return false
        }
        val estado = aplicacao.estadoDaSessao()
        if (estado.emDemonstracao || estado.profissionalId?.valor != credencial.profissionalId) return true
        return try {
            val resultado = ImportadorDeSnapshot.aplicar(
                banco = banco,
                snapshot = snapshot,
                profissionalId = credencial.profissionalId,
                nome = estado.nome,
                email = snapshot.profissionais.firstOrNull { it.id == credencial.profissionalId }?.email.orEmpty(),
                perfil = estado.perfil,
                registroProfissional = estado.registroProfissional
            )
            if (resultado.registrosInvalidos > 0) {
                Log.w("BopraSync", "Snapshot contém ${resultado.registrosInvalidos} registro(s) de tipos ainda não suportados.")
            }
            aplicacao.prepararFaixasDeHoje()
            // Cabeçalho dos PDFs; falha aqui não derruba a sincronização.
            runCatching { aplicacao.identidadeLocal.atualizar(snapshot.identidade) { api.baixarLogo(credencial).getOrNull() } }
                .onFailure { if (it is CancellationException) throw it }
            SincronizadorDeAnexos(applicationContext, banco, api, credencial) {
                val atual = aplicacao.estadoDaSessao()
                atual.autenticado && !atual.emDemonstracao && atual.profissionalId?.valor == credencial.profissionalId
            }.baixar()
        } catch (cancelado: CancellationException) {
            throw cancelado
        } catch (erro: Exception) {
            aplicacao.sessao.registrarFalhaDeSincronizacao(credencial.profissionalId,
                "A atualização recebida não pôde ser aplicada. A cópia local foi preservada. Se persistir, os registros do servidor precisam de revisão.")
            Log.w("BopraSync", "Atualização da carteira desfeita; cópia local preservada. Tipo: ${erro.javaClass.simpleName}")
            false
        }
    }

    private suspend fun marcarSincronizadoSeAindaAtiva(
        aplicacao: SaniflowApp,
        credencial: br.com.saniflow.core.acesso.Credencial
    ) {
        val estado = aplicacao.estadoDaSessao()
        if (!estado.emDemonstracao && estado.profissionalId?.valor == credencial.profissionalId) {
            aplicacao.sessao.registrarSincronizacao(Instant.now(), credencial.profissionalId)
        }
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

        /** Chamado depois de um registro: envia pendências e atualiza a carteira se houver rede. */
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
