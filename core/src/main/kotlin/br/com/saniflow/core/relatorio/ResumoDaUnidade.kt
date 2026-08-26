package br.com.saniflow.core.relatorio

import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.temperatura.RotinaDeMedicao
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.validade.ResumoDeValidades
import br.com.saniflow.core.validade.SituacaoDeValidade
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Resumo que abre o aplicativo.
 *
 * A tela inicial não é um painel: é uma fila de trabalho. Os quatro números
 * existem para dizer se está tudo em ordem, e a lista abaixo deles diz o que
 * fazer agora. Tudo o que aparece aqui é calculado do banco local, para que a
 * tela abra igual com ou sem sinal.
 */
data class ResumoDaUnidade(
    val unidadeId: Id,
    val nomeDaUnidade: String,
    val validades: ResumoDeValidades,
    val conformidade: Int?,
    val equipamentosAtivos: Int,
    val acoes: List<AcaoPendente>
) {
    val lotesAtivos: Int get() = validades.total
    val criticas: Int get() = validades.criticos

    /** `Vila Nova · no prazo` / `Vila Nova · 3 críticas` */
    fun situacao(): SituacaoDaUnidade = when {
        validades.vencidos > 0 -> SituacaoDaUnidade.ATENCAO_IMEDIATA
        validades.vencemEm48h > 0 -> SituacaoDaUnidade.ATENCAO
        acoes.any { it.urgente } -> SituacaoDaUnidade.ATENCAO
        else -> SituacaoDaUnidade.NO_PRAZO
    }

    companion object {
        fun montar(
            unidadeId: Id,
            nomeDaUnidade: String,
            lotes: List<Lote>,
            equipamentos: List<Equipamento>,
            medicoesDeHoje: List<MedicaoDeTemperatura>,
            naoConformidadesAbertas: List<NaoConformidade>,
            documentos: List<Documento>,
            ultimoScore: ScoreDeConformidade?,
            agora: LocalDateTime
        ): ResumoDaUnidade {
            val ativos = lotes.filter { it.ativo }
            val validades = ResumoDeValidades.de(ativos.map { it.validade.venceEm }, agora)
            val turno = Turno.de(agora.hour)

            val acoes = buildList {
                ativos
                    .filter { it.situacao(agora) == SituacaoDeValidade.VENCIDO }
                    .sortedBy { it.validade.venceEm }
                    .forEach {
                        add(
                            AcaoPendente(
                                tipo = TipoDeAcao.DESCARTAR,
                                titulo = "Descartar ${it.nomeDoProduto.lowercase()}",
                                detalhe = "vencido " + it.rotuloDePrazo(agora).removePrefix("−") + " atrás",
                                referencia = it.id,
                                urgente = true
                            )
                        )
                    }

                RotinaDeMedicao.pendencias(equipamentos, medicoesDeHoje, turno).forEach {
                    add(
                        AcaoPendente(
                            tipo = TipoDeAcao.MEDIR,
                            titulo = "Medir ${it.nome.lowercase()}",
                            detalhe = "turno da " + turno.rotulo.lowercase(),
                            referencia = it.equipamentoId,
                            urgente = false
                        )
                    )
                }

                RotinaDeMedicao.desviosEmAberto(medicoesDeHoje).forEach {
                    add(
                        AcaoPendente(
                            tipo = TipoDeAcao.ACAO_CORRETIVA,
                            titulo = "Registrar ação corretiva",
                            detalhe = it.nomeDoEquipamento + " fora da faixa",
                            referencia = it.id,
                            urgente = true
                        )
                    )
                }

                naoConformidadesAbertas
                    .filter { it.atrasada(agora.toLocalDate()) }
                    .forEach {
                        add(
                            AcaoPendente(
                                tipo = TipoDeAcao.PLANO_DE_ACAO,
                                titulo = "Plano de ação vencido",
                                detalhe = it.descricao,
                                referencia = it.id,
                                urgente = true
                            )
                        )
                    }

                documentos
                    .filter { doc -> doc.diasParaVencer(agora.toLocalDate())?.let { it <= 30 } == true }
                    .forEach {
                        add(
                            AcaoPendente(
                                tipo = TipoDeAcao.DOCUMENTO,
                                titulo = "Renovar ${it.titulo.lowercase()}",
                                detalhe = if (it.vencido(agora.toLocalDate())) "vencido" else "vence em breve",
                                referencia = it.id,
                                urgente = it.vencido(agora.toLocalDate())
                            )
                        )
                    }
            }.sortedByDescending { it.urgente }

            return ResumoDaUnidade(
                unidadeId = unidadeId,
                nomeDaUnidade = nomeDaUnidade,
                validades = validades,
                conformidade = ultimoScore?.percentual,
                equipamentosAtivos = equipamentos.count { it.ativo },
                acoes = acoes
            )
        }
    }
}

enum class SituacaoDaUnidade(val rotulo: String) {
    NO_PRAZO("no prazo"),
    ATENCAO("atenção"),
    ATENCAO_IMEDIATA("ação imediata")
}

data class AcaoPendente(
    val tipo: TipoDeAcao,
    val titulo: String,
    val detalhe: String,
    val referencia: Id,
    val urgente: Boolean
)

enum class TipoDeAcao(val rotulo: String) {
    DESCARTAR("Descarte"),
    MEDIR("Medição"),
    ACAO_CORRETIVA("Ação corretiva"),
    IMPRIMIR("Impressão"),
    PLANO_DE_ACAO("Plano de ação"),
    DOCUMENTO("Documento"),
    VISITA("Visita")
}

/**
 * Relatório de perdas.
 *
 * O argumento comercial mais forte do produto — "a perda por vencimento
 * praticamente parou" — só se sustenta se a perda for medida. O custo vem da
 * ficha técnica quando o produto tem uma; sem ficha, a quantidade é contada e o
 * custo fica em branco em vez de ser estimado no chute.
 */
data class RelatorioDePerdas(
    val periodo: String,
    val lotesBaixados: Int,
    val lotesPerdidos: Int,
    val custoPerdido: br.com.saniflow.core.modelo.Dinheiro,
    val custoSemFicha: Int
) {
    /** Índice de descarte: lotes perdidos sobre lotes baixados. */
    val indiceDeDescarte: Double
        get() = if (lotesBaixados == 0) 0.0 else lotesPerdidos.toDouble() / lotesBaixados

    fun indiceFormatado(): String =
        String.format(java.util.Locale.US, "%.1f", indiceDeDescarte * 100).replace('.', ',') + "%"

    companion object {
        fun de(lotes: List<Lote>, periodo: String): RelatorioDePerdas {
            val baixados = lotes.filter { it.baixa != null }
            val perdidos = baixados.filter { it.baixa!!.motivo.contaComoPerda }
            return RelatorioDePerdas(
                periodo = periodo,
                lotesBaixados = baixados.size,
                lotesPerdidos = perdidos.size,
                custoPerdido = br.com.saniflow.core.modelo.Dinheiro(
                    perdidos.sumOf { it.baixa?.custoEstimado ?: 0L }
                ),
                custoSemFicha = perdidos.count { it.baixa?.custoEstimado == null }
            )
        }
    }
}

/** Evolução mensal da conformidade, o gráfico de seis meses do painel. */
data class PontoDeConformidade(val mes: LocalDate, val percentual: Int)
