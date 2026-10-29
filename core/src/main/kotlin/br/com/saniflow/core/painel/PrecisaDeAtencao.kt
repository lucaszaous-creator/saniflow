package br.com.saniflow.core.painel

import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.formatarTemperatura
import br.com.saniflow.core.ocorrencia.CategoriaDeOcorrencia
import java.time.LocalDateTime

/**
 * «Precisa de atenção»: os riscos da unidade em até quatro números.
 *
 * Cada número abre a lista que o explica, e número zero não aparece. Um bloco de
 * alertas que mostra «0 ações atrasadas» todo dia ensina a pessoa a não olhar
 * para ele — e é justamente no dia em que vira 3 que ela precisa olhar.
 */
enum class TipoDeAlerta { ACOES_ATRASADAS, OCORRENCIAS, TEMPERATURA, LOTES_DE_HOJE, DOCUMENTOS }

/** A cor do cartão: crítico em vermelho, atenção em âmbar, informativo em azul. */
enum class GravidadeDoAlerta { CRITICA, ATENCAO, INFORMATIVA }

data class AlertaDoPainel(
    val tipo: TipoDeAlerta,
    /** O número grande: `3`, `7,4°C`, `20 d`. */
    val valor: String,
    /** A frase pequena embaixo: `ações corretivas atrasadas`. */
    val rotulo: String,
    val gravidade: GravidadeDoAlerta
)

object PrecisaDeAtencao {

    /** Documento que vence nesta janela entra no bloco. É o mesmo corte da fila do resumo. */
    const val DIAS_PARA_DOCUMENTO = 30

    /**
     * Os alertas da unidade, na ordem fixa do cartão.
     *
     * A temperatura considera a leitura mais recente de cada equipamento: uma
     * câmara que estava fora da faixa às 7h e voltou às 9h não é mais risco, e
     * repetir a leitura antiga faria a cozinha corrigir o que já corrigiu.
     */
    fun alertas(
        naoConformidadesAbertas: List<NaoConformidade>,
        medicoes: List<MedicaoDeTemperatura>,
        lotesAtivos: List<Lote>,
        documentos: List<Documento>,
        agora: LocalDateTime,
        /** Categorias das ocorrências abertas ou em investigação (G8). */
        ocorrenciasAbertas: List<CategoriaDeOcorrencia> = emptyList()
    ): List<AlertaDoPainel> {
        val hoje = agora.toLocalDate()
        return buildList {
            val atrasadas = naoConformidadesAbertas.count { it.atrasada(hoje) }
            if (atrasadas > 0) add(
                AlertaDoPainel(
                    TipoDeAlerta.ACOES_ATRASADAS, atrasadas.toString(),
                    if (atrasadas == 1) "ação corretiva atrasada" else "ações corretivas atrasadas",
                    GravidadeDoAlerta.CRITICA
                )
            )

            // Suspeita de DTA e corpo estranho pedem resposta no mesmo dia.
            if (ocorrenciasAbertas.isNotEmpty()) add(
                AlertaDoPainel(
                    TipoDeAlerta.OCORRENCIAS, ocorrenciasAbertas.size.toString(),
                    if (ocorrenciasAbertas.size == 1) "ocorrência sem encerramento" else "ocorrências sem encerramento",
                    if (ocorrenciasAbertas.any { it.grave }) GravidadeDoAlerta.CRITICA else GravidadeDoAlerta.ATENCAO
                )
            )

            val foraDaFaixa = ultimasLeituras(medicoes).filter { it.desvio }
            when (foraDaFaixa.size) {
                0 -> Unit
                1 -> foraDaFaixa.single().let {
                    add(
                        AlertaDoPainel(
                            TipoDeAlerta.TEMPERATURA, formatarTemperatura(it.leitura, casas = 1),
                            "${it.nomeDoEquipamento} fora da faixa", GravidadeDoAlerta.CRITICA
                        )
                    )
                }
                else -> add(
                    AlertaDoPainel(
                        TipoDeAlerta.TEMPERATURA, foraDaFaixa.size.toString(),
                        "equipamentos fora da faixa", GravidadeDoAlerta.CRITICA
                    )
                )
            }

            val deHoje = lotesQueVencemHoje(lotesAtivos, agora).size
            if (deHoje > 0) add(
                AlertaDoPainel(
                    TipoDeAlerta.LOTES_DE_HOJE, deHoje.toString(),
                    if (deHoje == 1) "lote vence hoje" else "lotes vencem hoje",
                    GravidadeDoAlerta.ATENCAO
                )
            )

            val emVigor = vigentes(documentos)
            documentoMaisProximo(emVigor, agora)?.let { (documento, dias) ->
                val outros = emVigor.count { doc ->
                    doc.diasParaVencer(hoje)?.let { it <= DIAS_PARA_DOCUMENTO } == true
                } - 1
                val mais = if (outros > 0) " e mais $outros" else ""
                add(
                    when {
                        dias < 0 -> AlertaDoPainel(
                            TipoDeAlerta.DOCUMENTOS, "vencido", "${documento.titulo}$mais", GravidadeDoAlerta.CRITICA
                        )
                        dias == 0L -> AlertaDoPainel(
                            TipoDeAlerta.DOCUMENTOS, "hoje", "vence: ${documento.titulo}$mais", GravidadeDoAlerta.ATENCAO
                        )
                        else -> AlertaDoPainel(
                            TipoDeAlerta.DOCUMENTOS, "$dias d", "para vencer: ${documento.titulo}$mais",
                            GravidadeDoAlerta.INFORMATIVA
                        )
                    }
                )
            }
        }
    }

    /** Última leitura de cada equipamento. */
    fun ultimasLeituras(medicoes: List<MedicaoDeTemperatura>): List<MedicaoDeTemperatura> =
        medicoes.groupBy { it.equipamentoId }.values.mapNotNull { leituras -> leituras.maxByOrNull { it.autoria.em } }

    /** Lotes ativos cuja validade cai no dia de hoje, do que vence primeiro ao último. */
    fun lotesQueVencemHoje(lotes: List<Lote>, agora: LocalDateTime): List<Lote> =
        lotes.filter { it.ativo && it.validade.venceEm.toLocalDate() == agora.toLocalDate() }
            .sortedBy { it.validade.venceEm }

    /** Ações abertas com prazo vencido — o número do selo da aba «Ações». */
    fun acoesAtrasadas(naoConformidadesAbertas: List<NaoConformidade>, agora: LocalDateTime): Int =
        naoConformidadesAbertas.count { it.atrasada(agora.toLocalDate()) }

    /** Versão substituída por outra não vence mais: quem vale é a nova. */
    fun vigentes(documentos: List<Documento>): List<Documento> {
        val substituidos = documentos.mapNotNull { it.substituiVersao }.toSet()
        return documentos.filter { it.id !in substituidos }
    }

    private fun documentoMaisProximo(documentos: List<Documento>, agora: LocalDateTime): Pair<Documento, Long>? =
        documentos
            .mapNotNull { doc -> doc.diasParaVencer(agora.toLocalDate())?.let { doc to it } }
            .filter { (_, dias) -> dias <= DIAS_PARA_DOCUMENTO }
            .minByOrNull { (_, dias) -> dias }
}
