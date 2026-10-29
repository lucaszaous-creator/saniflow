package br.com.saniflow.core.painel

import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.Turno
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import kotlin.math.roundToInt

/**
 * O que a unidade cumpriu num dia, em números.
 *
 * É o contrato da nota do dia: o app conta a partir do banco local e o portal
 * a partir do snapshot, e os dois entregam estes mesmos cinco números para a
 * mesma conta. Os casos de `nota-do-dia-casos.json` valem para os dois lados.
 */
data class FatosDoDia(
    /** Medições exigidas até agora: equipamento ativo × turno obrigatório já começado. */
    val medicoesEsperadas: Int,
    /** Quantas dessas foram feitas (uma por equipamento e turno). */
    val medicoesFeitas: Int,
    /** Leituras do dia fora da faixa e sem ação corretiva. */
    val desviosSemAcao: Int,
    /** Lotes vencidos antes do dia e ainda sem baixa nele. */
    val lotesVencidosSemBaixa: Int,
    /** Não conformidades abertas com prazo antes do dia. */
    val acoesAtrasadas: Int
)

/** Uma das três partes da nota, já em 0..100; nula quando não se aplica ao dia. */
data class ParteDaNota(val nome: String, val peso: Int, val valor: Int?)

/**
 * Nota operacional do dia, de 0 a 100.
 *
 * Diferente da nota da visita, que mede a cozinha num momento, esta mede a
 * rotina: medir no turno, agir no desvio, dar baixa no vencido, cumprir o
 * prazo da ação. Temperatura pesa metade porque é a rotina diária; validades e
 * ações dividem o resto. A parte que não se aplica (unidade sem equipamento
 * exigindo medição) sai da conta, como o N/A da visita.
 */
data class NotaDoDia(val dia: LocalDate, val valor: Int, val partes: List<ParteDaNota>) {
    val faixa: FaixaDeConformidade get() = FaixaDeConformidade.de(valor)
    val semaforo: SemaforoDaCarteira get() = SemaforoDaCarteira.de(valor)

    /** A parte que mais derrubou a nota, para a tela dizer onde agir. */
    val piorParte: ParteDaNota? get() = partes.filter { it.valor != null && it.valor < 100 }.minByOrNull { it.valor!! }

    companion object {
        const val PESO_TEMPERATURA = 50
        const val PESO_VALIDADES = 25
        const val PESO_ACOES = 25

        fun de(dia: LocalDate, fatos: FatosDoDia): NotaDoDia {
            val temperatura = if (fatos.medicoesEsperadas == 0 && fatos.desviosSemAcao == 0) null else {
                val possiveis = maxOf(fatos.medicoesEsperadas, fatos.medicoesFeitas, 1)
                val pontos = (minOf(fatos.medicoesFeitas, possiveis) - fatos.desviosSemAcao).coerceAtLeast(0)
                (pontos * 100.0 / possiveis).roundToInt()
            }
            // Cada lote vencido sem baixa tira metade da parte; cada ação atrasada, um terço.
            val validades = (100 - 50 * fatos.lotesVencidosSemBaixa).coerceAtLeast(0)
            val acoes = (100 - 34 * fatos.acoesAtrasadas).coerceAtLeast(0)
            val partes = listOf(
                ParteDaNota("Temperaturas", PESO_TEMPERATURA, temperatura),
                ParteDaNota("Validades", PESO_VALIDADES, validades),
                ParteDaNota("Ações", PESO_ACOES, acoes)
            )
            val validas = partes.filter { it.valor != null }
            val valor = (validas.sumOf { it.peso * it.valor!! }.toDouble() / validas.sumOf { it.peso }).roundToInt()
            return NotaDoDia(dia, valor, partes)
        }
    }
}

/** Semáforo da carteira: as mesmas réguas da nota da visita, em três cores. */
enum class SemaforoDaCarteira(val rotulo: String) {
    VERMELHO("Crítica"), AMARELO("Atenção"), VERDE("Em dia");

    companion object {
        fun de(valor: Int): SemaforoDaCarteira = when (FaixaDeConformidade.de(valor)) {
            FaixaDeConformidade.CRITICA -> VERMELHO
            FaixaDeConformidade.ATENCAO -> AMARELO
            else -> VERDE
        }
    }
}

/** Nota de hoje com a série dos últimos dias, do mais antigo para hoje. */
data class TendenciaDaNota(val serie: List<NotaDoDia>) {
    val hoje: NotaDoDia? get() = serie.lastOrNull()

    /** Média dos sete dias anteriores a hoje; nula sem histórico. */
    val mediaDaSemanaAnterior: Int?
        get() = serie.dropLast(1).takeLast(7).takeIf { it.isNotEmpty() }?.map { it.valor }?.average()?.roundToInt()

    /** Pontos de hoje contra a média da semana anterior: `+6`, `-12`. */
    val variacao: Int? get() = hoje?.let { h -> mediaDaSemanaAnterior?.let { h.valor - it } }

    fun rotuloDaVariacao(): String? = variacao?.let {
        when {
            it > 0 -> "+$it pontos sobre a semana"
            it < 0 -> "$it pontos sobre a semana"
            else -> "igual à semana"
        }
    }
}

/**
 * Conta os fatos de um dia a partir dos registros da unidade.
 *
 * Para dias passados vale o dia inteiro; para hoje, só os turnos já começados
 * (ninguém perde ponto às 9h pela medição da tarde). Lote e ação são vistos
 * como estavam no fim daquele dia: baixa ou fechamento depois dele não conta.
 */
object ContagemDoDia {

    fun fatos(
        dia: LocalDate,
        agora: LocalDateTime,
        zona: ZoneId,
        equipamentos: List<Equipamento>,
        medicoes: List<MedicaoDeTemperatura>,
        lotes: List<Lote>,
        naoConformidades: List<NaoConformidade>
    ): FatosDoDia {
        val doDia = medicoes.filter { it.autoria.em.atZone(zona).toLocalDate() == dia }
        val turnosValidos: Set<Turno> = when {
            dia.isBefore(agora.toLocalDate()) -> Turno.entries.toSet()
            dia == agora.toLocalDate() -> Turno.entries.filter { it.ordinal <= Turno.de(agora.hour).ordinal }.toSet()
            else -> emptySet()
        }
        val esperadas = equipamentos.filter { it.ativo }
            .flatMap { e -> e.turnosObrigatorios.filter { it in turnosValidos }.map { e.id to it } }
            .toSet()
        val feitas = doDia.map { it.equipamentoId to it.turno }.toSet().count { it in esperadas }
        val fimDoDia: Instant = dia.plusDays(1).atStartOfDay(zona).toInstant()
        val lotesVencidos = lotes.count { l ->
            l.validade.venceEm.toLocalDate().isBefore(dia) &&
                l.autoria.em.isBefore(fimDoDia) &&
                (l.baixa == null || !l.baixa.autoria.em.isBefore(fimDoDia))
        }
        val atrasadas = naoConformidades.count { n ->
            n.prazo.isBefore(dia) && n.abertaEm.isBefore(fimDoDia) && (n.fechadaEm == null || !n.fechadaEm.isBefore(fimDoDia))
        }
        return FatosDoDia(
            medicoesEsperadas = esperadas.size,
            medicoesFeitas = feitas,
            desviosSemAcao = doDia.count { it.pendente },
            lotesVencidosSemBaixa = lotesVencidos,
            acoesAtrasadas = atrasadas
        )
    }

    /**
     * Os últimos [dias] dias até hoje, do mais antigo para hoje.
     *
     * A série começa no primeiro dia com medição da unidade: dia anterior ao uso
     * do Bopra não é dia sem rotina, é dia sem registro, e não entra na conta.
     * Sem medição nenhuma, a série é só hoje.
     */
    fun tendencia(
        agora: LocalDateTime,
        zona: ZoneId,
        equipamentos: List<Equipamento>,
        medicoes: List<MedicaoDeTemperatura>,
        lotes: List<Lote>,
        naoConformidades: List<NaoConformidade>,
        dias: Int = 30
    ): TendenciaDaNota {
        val hoje = agora.toLocalDate()
        val primeiro = medicoes.minOfOrNull { it.autoria.em.atZone(zona).toLocalDate() } ?: hoje
        val desde = maxOf(hoje.minusDays((dias - 1).toLong()), minOf(primeiro, hoje))
        val quantos = java.time.temporal.ChronoUnit.DAYS.between(desde, hoje).toInt() + 1
        return TendenciaDaNota((quantos - 1 downTo 0).map { atras ->
            val dia = hoje.minusDays(atras.toLong())
            NotaDoDia.de(dia, fatos(dia, agora, zona, equipamentos, medicoes, lotes, naoConformidades))
        })
    }
}
