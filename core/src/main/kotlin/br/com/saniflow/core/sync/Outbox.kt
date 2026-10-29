package br.com.saniflow.core.sync

import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import java.time.Duration
import java.time.Instant

/**
 * Sincronização offline-first.
 *
 * O eixo do sistema: o aparelho grava primeiro no banco local e só depois sobe.
 * Isso não é detalhe de implementação — é o que faz a etiquetagem funcionar na
 * câmara fria do subsolo, e é também o que cria a possibilidade de conflito que
 * as regras deste arquivo eliminam.
 */

/** O que uma alteração faz com o registro. */
enum class TipoDeAlteracao { CRIACAO, ATUALIZACAO, EXCLUSAO }

/** Tipos de registro que sincronizam. A ordem importa no envio: pai antes de filho. */
enum class Entidade(val ordemDeEnvio: Int) {
    UNIDADE(0),
    PROFISSIONAL(0),
    PRODUTO(1),
    EQUIPAMENTO(1),
    LOCAL(1),
    INSUMO(1),
    FICHA_TECNICA(1),
    ROTEIRO(1),
    LOTE(2),
    MOVIMENTO_DE_LOTE(3),
    MEDICAO(2),
    RESFRIAMENTO(2),
    VISITA(2),
    RESPOSTA_DE_VISITA(3),
    NAO_CONFORMIDADE(3),
    DOCUMENTO(2),
    ANEXO(4),
    COMPROMISSO(2),
    /** Ocorrência (G8): cita lotes, então sobe depois deles. */
    OCORRENCIA(3)
}

/**
 * Uma alteração à espera de subir.
 *
 * Guarda o corpo serializado em vez de referenciar o registro vivo: se a
 * profissional editar o mesmo lote três vezes sem sinal, sobem as três versões,
 * e o histórico do servidor reflete o que de fato aconteceu, não só o estado
 * final.
 */
data class AlteracaoPendente(
    val id: Id = Id.novo(),
    val entidade: Entidade,
    val registroId: Id,
    val tipo: TipoDeAlteracao,
    val corpo: String,
    val criadaEm: Instant,
    val autoria: Autoria,
    val tentativas: Int = 0,
    val ultimaTentativaEm: Instant? = null,
    val ultimoErro: String? = null,
    /** Versão do registro no servidor quando o aparelho o leu. Base da detecção de conflito. */
    val versaoBase: Long? = null
) {
    val bloqueada: Boolean get() = tentativas >= MAXIMO_DE_TENTATIVAS

    companion object {
        const val MAXIMO_DE_TENTATIVAS = 8
    }
}

/**
 * Espera entre tentativas.
 *
 * Cresce exponencialmente com teto de cinco minutos: sinal de cozinha oscila, e
 * um aparelho que tenta a cada segundo drena bateria sem nunca conseguir subir.
 */
object EsperaDeReenvio {
    private val TETO = Duration.ofMinutes(5)

    fun proxima(tentativas: Int): Duration {
        if (tentativas <= 0) return Duration.ZERO
        val segundos = (1L shl (tentativas - 1).coerceAtMost(20)) * 2
        val espera = Duration.ofSeconds(segundos)
        return if (espera > TETO) TETO else espera
    }

    fun podeTentar(alteracao: AlteracaoPendente, agora: Instant): Boolean {
        if (alteracao.bloqueada) return false
        val ultima = alteracao.ultimaTentativaEm ?: return true
        return !agora.isBefore(ultima.plus(proxima(alteracao.tentativas)))
    }
}

/** Situação da fila, exibida no cabeçalho do aplicativo. */
data class EstadoDaSincronizacao(
    val pendentes: Int,
    val bloqueadas: Int,
    val ultimaSincronizacao: Instant?,
    val enviando: Boolean = false
) {
    val emDia: Boolean get() = pendentes == 0 && bloqueadas == 0

    fun rotulo(agora: Instant): String = when {
        enviando -> "Sincronizando"
        bloqueadas > 0 -> "$bloqueadas registro" + (if (bloqueadas > 1) "s" else "") + " com erro"
        pendentes > 0 -> "$pendentes registro" + (if (pendentes > 1) "s" else "") + " aguardando sinal"
        ultimaSincronizacao == null -> "Nunca sincronizado"
        else -> "Sincronizado " + haQuantoTempo(ultimaSincronizacao, agora)
    }

    private fun haQuantoTempo(quando: Instant, agora: Instant): String {
        val minutos = Duration.between(quando, agora).toMinutes()
        return when {
            minutos < 1 -> "agora"
            minutos < 60 -> "há ${minutos}min"
            minutos < 60 * 24 -> "há ${minutos / 60}h"
            else -> "há ${minutos / (60 * 24)}d"
        }
    }
}

/**
 * Fila de saída.
 *
 * Pura de propósito: recebe a lista e devolve a lista. Quem persiste é o
 * aparelho — Room no Android, SwiftData no iOS — e quem decide a ordem e o que
 * pode subir é esta classe, igual nos dois.
 */
object FilaDeSaida {

    /**
     * Ordem de envio: entidades pai antes das filhas e, dentro do mesmo nível,
     * a mais antiga primeiro. Subir uma resposta de visita antes da visita faz o
     * servidor recusar por chave estrangeira, e o registro fica preso na fila.
     */
    fun ordenar(pendentes: List<AlteracaoPendente>): List<AlteracaoPendente> =
        pendentes.sortedWith(
            compareBy({ it.entidade.ordemDeEnvio }, { it.criadaEm }, { it.id.valor })
        )

    /** O próximo lote a enviar, respeitando a espera de reenvio. */
    fun proximoLote(
        pendentes: List<AlteracaoPendente>,
        agora: Instant,
        tamanho: Int = 50
    ): List<AlteracaoPendente> =
        ordenar(pendentes.filter { EsperaDeReenvio.podeTentar(it, agora) }).take(tamanho)

    fun estado(
        pendentes: List<AlteracaoPendente>,
        ultimaSincronizacao: Instant?,
        enviando: Boolean = false
    ): EstadoDaSincronizacao = EstadoDaSincronizacao(
        pendentes = pendentes.count { !it.bloqueada },
        bloqueadas = pendentes.count { it.bloqueada },
        ultimaSincronizacao = ultimaSincronizacao,
        enviando = enviando
    )

    /**
     * Colapsa atualizações repetidas do mesmo registro que ainda não subiram.
     *
     * Só é seguro para entidades de cadastro, onde o que importa é o estado
     * final. Registro de campo nunca é colapsado: a sequência de medições de uma
     * curva de resfriamento é o próprio dado.
     */
    fun colapsarCadastros(pendentes: List<AlteracaoPendente>): List<AlteracaoPendente> {
        val colapsaveis = setOf(
            Entidade.UNIDADE, Entidade.PROFISSIONAL, Entidade.PRODUTO,
            Entidade.EQUIPAMENTO, Entidade.LOCAL, Entidade.INSUMO, Entidade.FICHA_TECNICA,
            Entidade.ROTEIRO
        )
        val ultimaPorRegistro = LinkedHashMap<Pair<Entidade, Id>, AlteracaoPendente>()
        val resultado = mutableListOf<AlteracaoPendente>()

        for (alteracao in ordenar(pendentes)) {
            if (alteracao.entidade !in colapsaveis || alteracao.tipo != TipoDeAlteracao.ATUALIZACAO) {
                resultado += alteracao
                continue
            }
            ultimaPorRegistro[alteracao.entidade to alteracao.registroId] = alteracao
        }
        resultado += ultimaPorRegistro.values
        return ordenar(resultado)
    }
}
