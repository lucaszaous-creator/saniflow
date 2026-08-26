package br.com.saniflow.core.temperatura

import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.modelo.Turno
import java.time.Duration
import java.time.Instant

/**
 * Acompanhamento da curva de resfriamento.
 *
 * O processo tem alvo e limite: chegar à temperatura alvo dentro do tempo
 * definido no manual da unidade. O aplicativo mantém o cronômetro visível fora
 * dele — Live Activity no iOS, Live Update no Android — porque quem está na
 * cozinha não vai abrir o app a cada dez minutos.
 */
object AnaliseDeResfriamento {

    enum class Situacao(val rotulo: String) {
        EM_ANDAMENTO("Resfriamento ativo"),
        CONCLUIDO_NO_PRAZO("Concluído no prazo"),
        CONCLUIDO_FORA_DO_PRAZO("Concluído fora do prazo"),
        ESTOURADO("Limite de tempo estourado")
    }

    data class Estado(
        val situacao: Situacao,
        val temperaturaAtual: Double,
        val temperaturaAlvo: Double,
        val decorrido: Duration,
        val restante: Duration,
        val progresso: Float,
        /** Projeção simples pela taxa média observada. `null` enquanto não há duas leituras. */
        val previsaoDeChegada: Instant?
    ) {
        /** `14:00` — o tempo restante como o aplicativo mostra na Dynamic Island. */
        fun rotuloDoRestante(): String {
            val minutos = restante.toMinutes().coerceAtLeast(0)
            return "%02d:%02d".format(minutos / 60, minutos % 60)
        }

        val alcancouAlvo: Boolean get() = temperaturaAtual <= temperaturaAlvo
    }

    fun estado(resfriamento: Resfriamento, agora: Instant): Estado {
        val leituras = (
            listOf(
                br.com.saniflow.core.modelo.LeituraDeResfriamento(
                    resfriamento.iniciadoEm,
                    resfriamento.temperaturaInicial
                )
            ) + resfriamento.leituras
            ).sortedBy { it.em }

        val atual = leituras.last()
        val limite = resfriamento.iniciadoEm.plus(Duration.ofHours(resfriamento.limiteEmHoras.toLong()))
        val referencia = resfriamento.concluidoEm ?: agora
        val decorrido = Duration.between(resfriamento.iniciadoEm, referencia).coerceAtLeast(Duration.ZERO)
        val restante = Duration.between(referencia, limite)

        val situacao = when {
            resfriamento.concluidoEm != null && !resfriamento.concluidoEm.isAfter(limite) ->
                Situacao.CONCLUIDO_NO_PRAZO
            resfriamento.concluidoEm != null -> Situacao.CONCLUIDO_FORA_DO_PRAZO
            restante.isNegative -> Situacao.ESTOURADO
            else -> Situacao.EM_ANDAMENTO
        }

        val faixaTotal = resfriamento.temperaturaInicial - resfriamento.temperaturaAlvo
        val progresso = if (faixaTotal <= 0.0) 1f else
            ((resfriamento.temperaturaInicial - atual.temperatura) / faixaTotal)
                .coerceIn(0.0, 1.0).toFloat()

        return Estado(
            situacao = situacao,
            temperaturaAtual = atual.temperatura,
            temperaturaAlvo = resfriamento.temperaturaAlvo,
            decorrido = decorrido,
            restante = restante,
            progresso = progresso,
            previsaoDeChegada = preveChegada(leituras, resfriamento.temperaturaAlvo)
        )
    }

    /**
     * Projeção linear pela taxa média entre a primeira e a última leitura.
     *
     * Resfriamento real não é linear, então isto serve para avisar cedo que o
     * processo vai estourar — não para substituir a medição.
     */
    private fun preveChegada(
        leituras: List<br.com.saniflow.core.modelo.LeituraDeResfriamento>,
        alvo: Double
    ): Instant? {
        if (leituras.size < 2) return null
        val primeira = leituras.first()
        val ultima = leituras.last()
        val segundos = Duration.between(primeira.em, ultima.em).seconds
        if (segundos <= 0) return null
        val queda = primeira.temperatura - ultima.temperatura
        if (queda <= 0.0) return null
        val grausPorSegundo = queda / segundos
        val faltam = ultima.temperatura - alvo
        if (faltam <= 0.0) return ultima.em
        return ultima.em.plusSeconds((faltam / grausPorSegundo).toLong())
    }

    /** Avisa quando a projeção não cabe no limite — dispara alerta antes de estourar. */
    fun vaiEstourar(resfriamento: Resfriamento, agora: Instant): Boolean {
        val estado = estado(resfriamento, agora)
        if (estado.situacao != Situacao.EM_ANDAMENTO) return false
        val previsao = estado.previsaoDeChegada ?: return false
        val limite = resfriamento.iniciadoEm.plus(Duration.ofHours(resfriamento.limiteEmHoras.toLong()))
        return previsao.isAfter(limite)
    }
}

/**
 * Rotina de medição por turno.
 *
 * O aplicativo lembra a equipe do que ainda falta medir no turno corrente. A
 * pendência é por equipamento e por turno, não por dia: medir o freezer de manhã
 * não dispensa a leitura da tarde.
 */
object RotinaDeMedicao {

    data class Pendencia(
        val equipamentoId: Id,
        val nome: String,
        val turno: Turno
    )

    fun pendencias(
        equipamentos: List<Equipamento>,
        medicoesDoDia: List<MedicaoDeTemperatura>,
        turnoCorrente: Turno
    ): List<Pendencia> {
        val jaMedidos = medicoesDoDia
            .filter { it.turno == turnoCorrente }
            .map { it.equipamentoId }
            .toSet()

        return equipamentos
            .filter { it.ativo && turnoCorrente in it.turnosObrigatorios }
            .filter { it.id !in jaMedidos }
            .map { Pendencia(it.id, it.nome, turnoCorrente) }
    }

    /** Desvios do dia que ainda não têm ação corretiva registrada. */
    fun desviosEmAberto(medicoes: List<MedicaoDeTemperatura>): List<MedicaoDeTemperatura> =
        medicoes.filter { it.pendente }
}
