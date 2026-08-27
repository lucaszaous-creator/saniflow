package br.com.saniflow.core.relatorio

import br.com.saniflow.core.checklist.ScoreDeConformidade
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.temperatura.RotinaDeMedicao
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.formatarTemperatura
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.validade.ResumoDeValidades
import br.com.saniflow.core.validade.SituacaoDeValidade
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
                                // Onde ele está, e não há quanto venceu: o
                                // «há quanto» agora é a coluna da direita, e
                                // repetir os dois gastava a linha inteira sem
                                // dizer em que câmara procurar.
                                detalhe = listOfNotNull(it.codigo, it.nomeDoLocal)
                                    .joinToString(" · "),
                                referencia = it.id,
                                urgente = true,
                                prazo = it.rotuloDePrazo(agora)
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
                            titulo = "Ação corretiva em " + it.nomeDoEquipamento,
                            // A faixa esperada, e não «fora da faixa»: quem lê
                            // precisa comparar a leitura da direita com o limite,
                            // e «fora da faixa» já está dito pela cor.
                            detalhe = "faixa " + it.faixa.rotulo(),
                            referencia = it.id,
                            urgente = true,
                            prazo = formatarTemperatura(it.leitura, casas = 1)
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
                                urgente = true,
                                prazo = rotuloDeDias(it.diasParaOPrazo(agora.toLocalDate()))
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
                                // «vence em breve» virou o número exato na
                                // direita; aqui fica qual versão está no dossiê.
                                detalhe = "${it.versao}ª versão · renovar",
                                referencia = it.id,
                                urgente = it.vencido(agora.toLocalDate()),
                                prazo = rotuloDeDias(it.diasParaVencer(agora.toLocalDate()) ?: 0)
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

/*
 * `rotulo` é o subtítulo do cabeçalho; `selo` é o texto curto do canto.
 *
 * Os dois moram aqui, e não na tela, pelo mesmo motivo: as duas plataformas os
 * escreviam palavra por palavra, e frase repetida em quatro arquivos é frase que
 * diverge na primeira correção de português.
 */
enum class SituacaoDaUnidade(val rotulo: String, val selo: String) {
    NO_PRAZO("no prazo", "ok"),
    ATENCAO("atenção", "atenção"),
    ATENCAO_IMEDIATA("ação imediata", "urgente")
}

data class AcaoPendente(
    val tipo: TipoDeAcao,
    val titulo: String,
    val detalhe: String,
    val referencia: Id,
    val urgente: Boolean,
    /**
     * O número que decide, em mono, na direita da linha.
     *
     * `−1d` para o lote vencido, `−17,1 °C` para o desvio, `21d` para o
     * documento. É o que responde «preciso levantar agora?» sem ler a linha
     * inteira, e por isso ocupa o lugar que era do selo do tipo de ação — o tipo
     * continua legível pela cor da barra lateral.
     *
     * Nulo quando não existe número: medir no turno da manhã é o turno inteiro,
     * e inventar um prazo ali seria precisão falsa.
     */
    val prazo: String? = null
) {
    val horizonte: HorizonteDaAcao
        get() = if (urgente) HorizonteDaAcao.AGORA else HorizonteDaAcao.ESTA_SEMANA
}

/**
 * O corte da fila de ações.
 *
 * Uma lista de dez pendências sem corte lê-se de cima a baixo antes de a pessoa
 * saber se alguma exige levantar da cadeira agora. O corte responde isso na
 * primeira linha; a ordem dentro de cada grupo continua sendo a de urgência.
 */
enum class HorizonteDaAcao(val rotulo: String) {
    AGORA("Agora"),
    ESTA_SEMANA("Esta semana")
}

/**
 * `−1d`, `hoje`, `21d` — o prazo em dias, do jeito que a lista de validades já
 * escreve.
 *
 * Mesmo vocabulário de `Lote.rotuloDePrazo`, de propósito: a fila de ações e a
 * lista de validades ficam lado a lado no uso, e duas grafias para «venceu
 * ontem» fariam a pessoa parar para traduzir.
 */
fun rotuloDeDias(dias: Long): String = when {
    dias < 0 -> "−${-dias}d"
    dias == 0L -> "hoje"
    else -> "${dias}d"
}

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
