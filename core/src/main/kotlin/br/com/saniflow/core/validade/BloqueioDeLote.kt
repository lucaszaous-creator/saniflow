package br.com.saniflow.core.validade

import br.com.saniflow.core.modelo.Lote
import java.time.LocalDateTime

/**
 * O que um lote vencido ainda pode fazer.
 *
 * O site promete "bloqueio de lote vencido", e a promessa precisa de limite
 * escrito: bloquear tudo transformaria um alimento vencido em um registro
 * invisível, e o que a fiscalização cobra é justamente o registro da baixa.
 *
 * A regra é: **vencido não circula, mas vencido se resolve.** Reimprimir a
 * etiqueta de um lote vencido colocaria no pote um papel dizendo que ele está
 * bom; registrar a baixa dele é a única coisa que a cozinha deveria estar
 * fazendo com ele.
 *
 * Bloqueio é do domínio e não da tela porque as duas plataformas precisam
 * recusar as mesmas ações, e porque a mesma verificação vale para o que chega
 * pela sincronização — uma tela futura, uma importação, um erro de servidor.
 */
enum class AcaoSobreLote(val rotulo: String) {
    IMPRIMIR_ETIQUETA("Imprimir etiqueta"),
    REIMPRIMIR_ETIQUETA("Reimprimir etiqueta"),
    MOVIMENTAR("Registrar movimentação"),
    CONSUMIR("Registrar consumo"),
    REGISTRAR_TEMPERATURA("Registrar temperatura"),
    DAR_BAIXA("Dar baixa"),
    CONSULTAR("Consultar")
}

/** Resultado da verificação. `motivo` é o que a tela mostra quando recusa. */
sealed interface Permissao {
    data object Liberada : Permissao
    data class Recusada(val motivo: String) : Permissao

    val liberada: Boolean get() = this is Liberada
}

object BloqueioDeLote {

    /**
     * Ações que continuam valendo depois do vencimento.
     *
     * Consultar e registrar temperatura ficam liberados porque são leitura e
     * evidência: saber a que temperatura o lote vencido estava é exatamente o
     * que uma investigação de surto pergunta.
     */
    private val PERMITIDAS_APOS_VENCER = setOf(
        AcaoSobreLote.DAR_BAIXA,
        AcaoSobreLote.CONSULTAR,
        AcaoSobreLote.REGISTRAR_TEMPERATURA
    )

    fun verificar(lote: Lote, acao: AcaoSobreLote, agora: LocalDateTime): Permissao {
        if (lote.baixa != null) {
            return if (acao == AcaoSobreLote.CONSULTAR) {
                Permissao.Liberada
            } else {
                Permissao.Recusada(
                    "Este lote já recebeu baixa por ${lote.baixa!!.motivo.rotulo.lowercase()}. " +
                        "Só a consulta continua disponível."
                )
            }
        }

        val situacao = lote.situacao(agora)
        if (situacao != SituacaoDeValidade.VENCIDO) return Permissao.Liberada

        return if (acao in PERMITIDAS_APOS_VENCER) {
            Permissao.Liberada
        } else {
            Permissao.Recusada(
                "Lote vencido em ${lote.validade.venceEm.toLocalDate().let(::formatar)}. " +
                    "Registre a baixa: ${acao.rotulo.lowercase()} colocaria de volta em uso " +
                    "um alimento fora do prazo."
            )
        }
    }

    /** Atalho para a tela: pode ou não pode. */
    fun pode(lote: Lote, acao: AcaoSobreLote, agora: LocalDateTime): Boolean =
        verificar(lote, acao, agora).liberada

    private fun formatar(dia: java.time.LocalDate): String =
        "%02d/%02d/%04d".format(dia.dayOfMonth, dia.monthValue, dia.year)
}
