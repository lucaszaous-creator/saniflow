package br.com.saniflow.core.relatorio

import br.com.saniflow.core.checklist.CondicoesDoRoteiro
import br.com.saniflow.core.checklist.RespostaTipada
import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Assinatura
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.core.sync.EventoDeTrilha
import java.time.Instant
import java.time.LocalDate

/**
 * Relatório de visita, no formato que vai para o PDF.
 *
 * A montagem do relatório é domínio, não desenho: as duas plataformas geram o
 * mesmo documento a partir daqui, e o desenho — PdfDocument no Android,
 * UIGraphicsPDFRenderer no iOS — só escreve o que este objeto já decidiu.
 */
data class RelatorioDeVisita(
    val visitaId: Id,
    val nomeDaUnidade: String,
    val nomeDoRoteiro: String,
    val realizadaEm: Instant,
    val profissional: String,
    val registroProfissional: String?,
    val score: ScoreDeConformidade,
    val scoreAnterior: Int?,
    val blocos: List<BlocoDoRelatorio>,
    val naoConformidades: List<NaoConformidade>,
    val assinatura: Assinatura?
) {
    /** `+14 pontos` / `−3 pontos` / `sem comparação` */
    fun variacao(): String {
        val delta = score.variacaoContra(scoreAnterior) ?: return "primeira visita"
        return when {
            delta > 0 -> "+$delta pontos"
            delta < 0 -> "−${-delta} pontos"
            else -> "estável"
        }
    }

    val naoConformidadesAbertas: List<NaoConformidade> get() = naoConformidades.filter { it.aberta }

    fun porGravidade(): Map<Gravidade, List<NaoConformidade>> =
        naoConformidadesAbertas.groupBy { it.gravidade }
            .toSortedMap(compareByDescending<Gravidade> { it.ordinal })

    companion object {
        fun montar(
            visita: Visita,
            roteiro: Roteiro,
            profissional: String,
            registroProfissional: String?
        ): RelatorioDeVisita {
            fun linha(item: ItemDeRoteiro): LinhaDoRelatorio {
                val resposta = visita.respostas[item.id]
                return LinhaDoRelatorio(
                    titulo = item.titulo,
                    texto = item.texto,
                    resposta = resposta?.resposta,
                    comentario = resposta?.comentario,
                    anexos = resposta?.anexos?.size ?: 0,
                    normaReferencia = item.normaReferencia,
                    valor = RespostaTipada.rotuloDoValor(item, resposta?.valor),
                    faixa = item.faixa?.rotulo()?.takeIf { it.isNotEmpty() },
                    critico = item.critico
                )
            }

            // Sub-item que nenhuma regra abriu fica fora do relatório, como fica da visita.
            val respostas = visita.respostas.mapValues { it.value.resposta }
            val avaliacao = CondicoesDoRoteiro.avaliar(roteiro.itens, respostas)
            val blocos = roteiro.blocos.mapNotNull { nome ->
                val doBloco = roteiro.itensDoBloco(nome).filter { avaliacao.visivel(it.id) }
                if (doBloco.isEmpty()) return@mapNotNull null
                BlocoDoRelatorio(
                    nome = nome,
                    itens = doBloco.map(::linha),
                    score = ScoreDeConformidade.de(doBloco, respostas, avaliacao)
                )
            }
            // Itens extras fecham o relatório num bloco próprio, fora da nota geral.
            val extras = visita.itensExtras.sortedBy { it.ordem }.map(::linha)
                .takeIf { it.isNotEmpty() }
                ?.let { listOf(BlocoDoRelatorio(BLOCO_DE_EXTRAS, it, ScoreDeConformidade.de(it.map { l -> l.resposta }), extra = true)) }
                .orEmpty()

            return RelatorioDeVisita(
                visitaId = visita.id,
                nomeDaUnidade = visita.nomeDaUnidade,
                nomeDoRoteiro = visita.nomeDoRoteiro,
                realizadaEm = visita.encerradaEm ?: visita.iniciadaEm,
                profissional = profissional,
                registroProfissional = registroProfissional,
                score = ScoreDeConformidade.de(visita, roteiro),
                scoreAnterior = visita.scoreAnterior,
                blocos = blocos + extras,
                naoConformidades = visita.naoConformidades,
                assinatura = visita.assinatura
            )
        }
    }
}

data class BlocoDoRelatorio(
    val nome: String,
    val itens: List<LinhaDoRelatorio>,
    val score: ScoreDeConformidade,
    /** Bloco de itens extras: mostra o percentual dele, mas não conta na nota. */
    val extra: Boolean = false
)

const val BLOCO_DE_EXTRAS = "Itens extras"

data class LinhaDoRelatorio(
    val titulo: String,
    val texto: String,
    val resposta: RespostaDeItem?,
    val comentario: String?,
    val anexos: Int,
    val normaReferencia: String?,
    /** Valor de item tipado, pronto para ler: `4,5 °C`, `Sim`. */
    val valor: String? = null,
    /** Faixa aceita em item numérico: `até 5 °C`. */
    val faixa: String? = null,
    /** Item crítico do modelo: não conforme reprova a visita. */
    val critico: Boolean = false
)

/**
 * Dossiê de inspeção — o documento que sai em um clique quando a vigilância
 * chega sem aviso.
 *
 * Reúne, para um período e uma unidade, tudo o que a fiscalização costuma pedir:
 * relatórios de visita, registros de temperatura, etiquetas emitidas, baixas com
 * motivo, documentos vigentes e a trilha de auditoria completa.
 */
data class DossieDeInspecao(
    val unidadeId: Id,
    val nomeDaUnidade: String,
    val de: LocalDate,
    val ate: LocalDate,
    val geradoEm: Instant,
    val geradoPor: String,
    val secoes: List<SecaoDoDossie>,
    val trilha: List<EventoDeTrilha>
) {
    /** `Dossiê de conformidade · Vila Nova · 01/03/2026 a 26/08/2026` */
    fun titulo(): String {
        fun d(data: LocalDate) = "%02d/%02d/%04d".format(data.dayOfMonth, data.monthValue, data.year)
        return "Dossiê de conformidade · $nomeDaUnidade · ${d(de)} a ${d(ate)}"
    }

    val totalDeRegistros: Int get() = secoes.sumOf { it.quantidade }

    /**
     * Aviso de cobertura.
     *
     * Um dossiê com lacuna é pior que um dossiê curto: a lacuna aparece na
     * inspeção. Quando um mês do período não tem registro de temperatura ou de
     * visita, o documento diz isso na capa em vez de deixar a fiscalização
     * descobrir na página quarenta.
     */
    val lacunas: List<String> get() = secoes.filter { it.quantidade == 0 }.map { it.nome }
}

data class SecaoDoDossie(
    val nome: String,
    val quantidade: Int,
    val observacao: String? = null
)
