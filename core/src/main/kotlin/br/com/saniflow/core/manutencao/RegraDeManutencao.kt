package br.com.saniflow.core.manutencao

import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * Manutenção, chamados e calibração de termômetros (G9, sem hardware).
 *
 * Registro, não automação: a consultoria precisa mostrar à fiscalização que a
 * câmara tem manutenção preventiva em dia e que o termômetro que mede tudo foi
 * calibrado contra um padrão. As mesmas regras valem no servidor
 * (20261030130000_manutencao_e_calibracao.sql), na API (api/src/manutencao.js)
 * e aqui; os casos compartilhados estão em `manutencao-casos.json`.
 *
 * Por que não reaproveitar [br.com.saniflow.core.agenda.Recorrencia]: a visita
 * contratual é presa ao calendário (dia 15 de cada mês, faça chuva ou sol). A
 * manutenção preventiva conta a partir da última realização: a limpeza do
 * condensador feita com uma semana de atraso empurra a próxima uma semana. E a
 * manutenção precisa de trimestral, semestral e anual, que a visita não tem.
 */
enum class PeriodicidadeDeManutencao(val rotulo: String, val dias: Long, val meses: Long) {
    SEMANAL("Semanal", 7, 0),
    QUINZENAL("Quinzenal", 14, 0),
    MENSAL("Mensal", 0, 1),
    BIMESTRAL("Bimestral", 0, 2),
    TRIMESTRAL("Trimestral", 0, 3),
    SEMESTRAL("Semestral", 0, 6),
    ANUAL("Anual", 0, 12);

    companion object {
        fun de(codigo: String?): PeriodicidadeDeManutencao? = entries.firstOrNull { it.name == codigo }
    }
}

enum class UrgenciaDoChamado(val rotulo: String) {
    BAIXA("Baixa"), MEDIA("Média"), ALTA("Alta");

    companion object {
        fun de(codigo: String?): UrgenciaDoChamado? = entries.firstOrNull { it.name == codigo }
    }
}

enum class SituacaoDoChamado(val rotulo: String) {
    ABERTO("Aberto"), EM_ATENDIMENTO("Em atendimento"), RESOLVIDO("Resolvido");

    companion object {
        fun de(codigo: String?): SituacaoDoChamado? = entries.firstOrNull { it.name == codigo }
    }
}

enum class CodigoDoPrazo { ATRASADO, VENCE_EM_BREVE, EM_DIA }

/** Situação de uma data de vencimento: `Venceu em 20/10/2026`, `Vence em 3 dias`, `Em dia até 15/12/2026`. */
data class Prazo(val codigo: CodigoDoPrazo, val texto: String, val dias: Long)

data class PlanoPreventivo(
    val id: String,
    val unidadeId: String,
    val equipamentoId: String,
    val equipamentoNome: String,
    val titulo: String,
    val periodicidade: PeriodicidadeDeManutencao,
    val inicio: LocalDate,
    val ultimaRealizacao: LocalDate?,
    val ativo: Boolean = true
)

data class CalibracaoDeInstrumento(
    val id: String,
    val unidadeId: String,
    val equipamentoId: String,
    val equipamentoNome: String,
    val calibradoEm: LocalDate,
    val desvioC: Double,
    val toleranciaC: Double,
    val validadeMeses: Int,
    val registradaEmMillis: Long = 0
)

data class ChamadoDeManutencao(
    val id: String,
    val unidadeId: String,
    val equipamentoId: String,
    val equipamentoNome: String,
    val urgencia: UrgenciaDoChamado,
    val situacao: SituacaoDoChamado
)

enum class TipoDePendencia { CHAMADO_URGENTE, CALIBRACAO_REPROVADA, CALIBRACAO_VENCIDA, PREVENTIVA_ATRASADA }

/** O que entra no Início e nas pendências do portal: só o que já pede ação. */
data class PendenciaDeManutencao(
    val tipo: TipoDePendencia,
    val unidadeId: String,
    val equipamentoId: String,
    val titulo: String,
    val detalhe: String,
    val critica: Boolean
)

object RegraDeManutencao {

    /** Preventiva avisa uma semana antes; calibração, um mês (é preciso agendar o laboratório). */
    const val AVISO_PREVENTIVA_DIAS = 7L
    const val AVISO_CALIBRACAO_DIAS = 30L
    const val DESCRICAO_MINIMA = 10
    const val DESCRICAO_MAXIMA = 1000

    private val BR = DateTimeFormatter.ofPattern("dd/MM/yyyy")

    fun dataBr(data: LocalDate): String = data.format(BR)

    /** Soma um período. Mês curto não estoura: 31/01 + 1 mês = 28/02 (ou 29 no bissexto). */
    fun somar(data: LocalDate, periodicidade: PeriodicidadeDeManutencao): LocalDate =
        if (periodicidade.dias > 0) data.plusDays(periodicidade.dias) else data.plusMonths(periodicidade.meses)

    /** Sem realização, a primeira é no início do plano; depois, um período após a última. */
    fun proximaPreventiva(inicio: LocalDate, ultimaRealizacao: LocalDate?, periodicidade: PeriodicidadeDeManutencao): LocalDate =
        ultimaRealizacao?.let { somar(it, periodicidade) } ?: inicio

    fun proximaPreventiva(plano: PlanoPreventivo): LocalDate =
        proximaPreventiva(plano.inicio, plano.ultimaRealizacao, plano.periodicidade)

    fun prazo(vencimento: LocalDate, hoje: LocalDate, avisoDias: Long): Prazo {
        val dias = ChronoUnit.DAYS.between(hoje, vencimento)
        return when {
            dias < 0 -> Prazo(CodigoDoPrazo.ATRASADO, "Venceu em ${dataBr(vencimento)}", dias)
            dias == 0L -> Prazo(CodigoDoPrazo.VENCE_EM_BREVE, "Vence hoje", 0)
            dias <= avisoDias -> Prazo(CodigoDoPrazo.VENCE_EM_BREVE, "Vence em $dias ${if (dias == 1L) "dia" else "dias"}", dias)
            else -> Prazo(CodigoDoPrazo.EM_DIA, "Em dia até ${dataBr(vencimento)}", dias)
        }
    }

    /** Em centésimos de grau, como o banco guarda (numeric com 2 casas): |desvio| ≤ tolerância. */
    fun dentroDaTolerancia(desvioC: Double, toleranciaC: Double): Boolean =
        abs((desvioC * 100).roundToLong()) <= (toleranciaC * 100).roundToLong()

    fun proximaCalibracao(calibradoEm: LocalDate, validadeMeses: Int): LocalDate = calibradoEm.plusMonths(validadeMeses.toLong())

    /** A calibração que vale para o equipamento: a mais recente; empate, a registrada por último. */
    fun calibracaoVigente(calibracoes: List<CalibracaoDeInstrumento>): CalibracaoDeInstrumento? =
        calibracoes.maxWithOrNull(compareBy<CalibracaoDeInstrumento> { it.calibradoEm }.thenBy { it.registradaEmMillis })

    /** `1,5 °C`, `-0,25 °C`, `2,0 °C`. */
    fun graus(valor: Double): String {
        val centesimos = abs((valor * 100).roundToLong())
        val sinal = if (valor < 0 && centesimos > 0) "-" else ""
        val resto = centesimos % 100
        val casas = if (resto % 10 == 0L) (resto / 10).toString() else "%02d".format(resto)
        return "$sinal${centesimos / 100},$casas °C"
    }

    // ── Chamados ──────────────────────────────────────────────────────────

    fun erroNaAbertura(descricao: String, urgencia: String?): String? = when {
        descricao.trim().length < DESCRICAO_MINIMA -> "CHAMADO_DESCRICAO_CURTA"
        descricao.trim().length > DESCRICAO_MAXIMA -> "TEXTO_LONGO"
        UrgenciaDoChamado.de(urgencia) == null -> "CHAMADO_URGENCIA_INVALIDA"
        else -> null
    }

    private val TRANSICOES = setOf(
        SituacaoDoChamado.ABERTO to SituacaoDoChamado.EM_ATENDIMENTO,
        SituacaoDoChamado.ABERTO to SituacaoDoChamado.RESOLVIDO,
        SituacaoDoChamado.EM_ATENDIMENTO to SituacaoDoChamado.RESOLVIDO
    )

    /** Só a gestão move o chamado; resolvido não volta; resolver pede o que foi feito. */
    fun erroNaTransicao(antes: SituacaoDoChamado, depois: SituacaoDoChamado, gestao: Boolean, resolucao: String?): String? = when {
        antes == depois -> null
        !gestao -> "SEM_PERMISSAO"
        antes == SituacaoDoChamado.RESOLVIDO -> "CHAMADO_RESOLVIDO"
        (antes to depois) !in TRANSICOES -> "CHAMADO_TRANSICAO_INVALIDA"
        depois == SituacaoDoChamado.RESOLVIDO && (resolucao?.trim()?.length ?: 0) < DESCRICAO_MINIMA -> "CHAMADO_RESOLUCAO_OBRIGATORIA"
        else -> null
    }

    fun proximasSituacoes(atual: SituacaoDoChamado, gestao: Boolean): List<SituacaoDoChamado> =
        if (!gestao) emptyList() else TRANSICOES.filter { it.first == atual }.map { it.second }

    fun urgente(chamado: ChamadoDeManutencao): Boolean =
        chamado.urgencia == UrgenciaDoChamado.ALTA && chamado.situacao != SituacaoDoChamado.RESOLVIDO

    // ── Calibração ────────────────────────────────────────────────────────

    /** Mesma validação do servidor, para avisar antes de enviar. */
    fun erroNaCalibracao(padrao: String, desvioC: Double?, toleranciaC: Double?, validadeMeses: Int?, calibradoEm: LocalDate?, hoje: LocalDate): String? = when {
        calibradoEm == null || calibradoEm.isAfter(hoje) || calibradoEm.isBefore(hoje.minusDays(1830)) -> "CALIBRACAO_DATA_INVALIDA"
        padrao.trim().length < 2 -> "CALIBRACAO_PADRAO_OBRIGATORIO"
        desvioC == null || desvioC < -10 || desvioC > 10 -> "CALIBRACAO_DESVIO_INVALIDO"
        toleranciaC == null || toleranciaC < 0.1 || toleranciaC > 5 -> "CALIBRACAO_TOLERANCIA_INVALIDA"
        validadeMeses == null || validadeMeses !in 1..36 -> "CALIBRACAO_VALIDADE_INVALIDA"
        else -> null
    }

    /** A frase de cada código, igual à que a API devolve em `erro`. */
    val MENSAGENS: Map<String, String> = mapOf(
        "CHAMADO_DESCRICAO_CURTA" to "Descreva o problema com pelo menos 10 caracteres.",
        "CHAMADO_URGENCIA_INVALIDA" to "Escolha a urgência: baixa, média ou alta.",
        "CHAMADO_TRANSICAO_INVALIDA" to "Esta mudança de situação não é permitida.",
        "CHAMADO_RESOLVIDO" to "Este chamado já foi resolvido e não muda mais.",
        "CHAMADO_RESOLUCAO_OBRIGATORIA" to "Conte o que foi feito para resolver (pelo menos 10 caracteres).",
        "CHAMADO_LEITURA_INVALIDA" to "A leitura escolhida não é deste equipamento ou não está fora da faixa.",
        "CHAMADO_IMUTAVEL" to "Equipamento, descrição e leitura não mudam depois que o chamado é aberto.",
        "SEM_PERMISSAO" to "Só a responsável técnica ou a nutricionista muda a situação do chamado.",
        "EQUIPAMENTO_INVALIDO" to "Escolha um equipamento desta unidade.",
        "PLANO_TITULO_OBRIGATORIO" to "Diga o que a preventiva faz (2 a 160 caracteres).",
        "PLANO_PERIODICIDADE_INVALIDA" to "Escolha de quanto em quanto tempo a preventiva se repete.",
        "PLANO_INICIO_OBRIGATORIO" to "Informe a data da primeira realização.",
        "PLANO_REALIZACAO_INVALIDA" to "A data da realização vai até hoje.",
        "PLANO_IMUTAVEL" to "O equipamento do plano não muda. Crie outro plano.",
        "CALIBRACAO_DATA_INVALIDA" to "Informe a data da calibração: até hoje e nos últimos 5 anos.",
        "CALIBRACAO_PADRAO_OBRIGATORIO" to "Informe o padrão de referência usado na calibração.",
        "CALIBRACAO_DESVIO_INVALIDO" to "Informe o desvio medido, entre -10 e 10 °C.",
        "CALIBRACAO_TOLERANCIA_INVALIDA" to "Informe a tolerância aceita, entre 0,1 e 5 °C.",
        "CALIBRACAO_VALIDADE_INVALIDA" to "A validade da calibração vai de 1 a 36 meses.",
        "CALIBRACAO_CERTIFICADO_INVALIDO" to "Escolha um documento desta unidade como certificado.",
        "CALIBRACAO_IMUTAVEL" to "Os dados medidos não mudam depois de gravados. Registre uma nova calibração.",
        "TEXTO_INVALIDO" to "Remova caracteres especiais do texto.",
        "TEXTO_LONGO" to "Um dos textos passou do limite.",
        "DATA_INVALIDA" to "Informe uma data válida."
    )

    fun mensagem(codigo: String): String = MENSAGENS[codigo] ?: "Não foi possível salvar. Revise os dados."

    // ── Pendências ────────────────────────────────────────────────────────

    /**
     * O que já pede ação, do mais grave ao menos grave: chamado urgente aberto,
     * termômetro reprovado na última calibração, calibração vencida e preventiva
     * atrasada. "Vence em breve" não entra: aparece na tela do equipamento, mas
     * não disputa o Início com o que já passou do prazo.
     */
    fun pendencias(
        planos: List<PlanoPreventivo>,
        calibracoes: List<CalibracaoDeInstrumento>,
        chamados: List<ChamadoDeManutencao>,
        hoje: LocalDate
    ): List<PendenciaDeManutencao> = buildList {
        chamados.filter(::urgente).sortedBy { it.equipamentoNome.lowercase() }.forEach {
            add(PendenciaDeManutencao(TipoDePendencia.CHAMADO_URGENTE, it.unidadeId, it.equipamentoId,
                "${it.equipamentoNome}: chamado urgente", it.situacao.rotulo, critica = true))
        }
        val vigentes = calibracoes.groupBy { it.equipamentoId }.values.mapNotNull(::calibracaoVigente)
            .sortedWith(compareBy({ proximaCalibracao(it.calibradoEm, it.validadeMeses) }, { it.equipamentoNome.lowercase() }))
        vigentes.filter { !dentroDaTolerancia(it.desvioC, it.toleranciaC) }.forEach {
            add(PendenciaDeManutencao(TipoDePendencia.CALIBRACAO_REPROVADA, it.unidadeId, it.equipamentoId,
                "${it.equipamentoNome}: termômetro fora da tolerância",
                "Desvio de ${graus(it.desvioC)} na calibração de ${dataBr(it.calibradoEm)}", critica = true))
        }
        vigentes.filter { dentroDaTolerancia(it.desvioC, it.toleranciaC) && proximaCalibracao(it.calibradoEm, it.validadeMeses).isBefore(hoje) }.forEach {
            add(PendenciaDeManutencao(TipoDePendencia.CALIBRACAO_VENCIDA, it.unidadeId, it.equipamentoId,
                "${it.equipamentoNome}: calibração vencida", "Venceu em ${dataBr(proximaCalibracao(it.calibradoEm, it.validadeMeses))}", critica = false))
        }
        planos.filter { it.ativo && proximaPreventiva(it).isBefore(hoje) }
            .sortedWith(compareBy({ proximaPreventiva(it) }, { it.equipamentoNome.lowercase() })).forEach {
                add(PendenciaDeManutencao(TipoDePendencia.PREVENTIVA_ATRASADA, it.unidadeId, it.equipamentoId,
                    "${it.equipamentoNome}: ${it.titulo}", "Preventiva atrasada desde ${dataBr(proximaPreventiva(it))}", critica = false))
            }
    }
}
