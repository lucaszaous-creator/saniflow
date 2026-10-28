package br.com.saniflow.core.checklist

import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.TipoDeItem

/**
 * Traduz o valor dado em campo na resposta que a nota entende.
 *
 * A regra mora aqui, e não na tela, porque app, iOS e servidor precisam chegar
 * ao mesmo resultado: 5,1 °C numa faixa de até 5 °C é não conforme em qualquer
 * um dos três.
 */
object RespostaTipada {

    sealed interface Resultado {
        data class Valida(val resposta: RespostaDeItem, val valor: String?) : Resultado
        data class Invalida(val mensagem: String) : Resultado
    }

    const val SIM = "sim"
    const val NAO = "nao"

    /**
     * Classifica o valor bruto de um item.
     *
     * Número aceita vírgula ou ponto e é gravado com ponto. Texto vazio, número
     * ilegível e opção que não existe no item são recusados com a frase para a tela.
     */
    fun classificar(item: ItemDeRoteiro, bruto: String?): Resultado {
        val valor = bruto?.trim().orEmpty()
        return when (item.tipo) {
            TipoDeItem.CONFORMIDADE ->
                Resultado.Invalida("Escolha conforme, não conforme ou não se aplica.")

            TipoDeItem.SIM_NAO -> when (valor.lowercase()) {
                SIM -> Resultado.Valida(
                    if (item.naoConformeQuandoSim) RespostaDeItem.NAO_CONFORME else RespostaDeItem.CONFORME, SIM
                )
                NAO -> Resultado.Valida(
                    if (item.naoConformeQuandoSim) RespostaDeItem.CONFORME else RespostaDeItem.NAO_CONFORME, NAO
                )
                else -> Resultado.Invalida("Responda sim ou não.")
            }

            TipoDeItem.NUMERO -> {
                val numero = valor.replace(',', '.').toDoubleOrNull()
                    ?.takeIf { it.isFinite() }
                    ?: return Resultado.Invalida("Informe um número, como 4,5.")
                val faixa = item.faixa
                val dentro = faixa == null || faixa.contem(numero)
                Resultado.Valida(
                    if (dentro) RespostaDeItem.CONFORME else RespostaDeItem.NAO_CONFORME,
                    numeroCanonico(numero)
                )
            }

            TipoDeItem.MULTIPLA_ESCOLHA -> {
                val opcao = item.opcoes.firstOrNull { it.rotulo == valor }
                    ?: return Resultado.Invalida("Escolha uma das opções.")
                Resultado.Valida(
                    if (opcao.conforme) RespostaDeItem.CONFORME else RespostaDeItem.NAO_CONFORME,
                    opcao.rotulo
                )
            }

            TipoDeItem.TEXTO -> when {
                valor.isEmpty() -> Resultado.Invalida("Escreva o registro.")
                valor.length > 2_000 -> Resultado.Invalida("O registro pode ter até 2.000 caracteres.")
                else -> Resultado.Valida(RespostaDeItem.REGISTRADO, valor)
            }

            TipoDeItem.FOTO -> Resultado.Valida(RespostaDeItem.REGISTRADO, null)
        }
    }

    /**
     * Confere se uma resposta gravada bate com o item. É a mesma checagem que o
     * servidor faz ao receber (`RESPOSTA_INCOERENTE`).
     */
    fun coerente(item: ItemDeRoteiro, resposta: RespostaDeItem, valor: String?): Boolean {
        if (resposta == RespostaDeItem.NAO_SE_APLICA) return item.permiteNaoSeAplica && valor == null
        return when (item.tipo) {
            TipoDeItem.CONFORMIDADE -> valor == null && resposta != RespostaDeItem.REGISTRADO
            TipoDeItem.FOTO -> resposta == RespostaDeItem.REGISTRADO
            else -> (classificar(item, valor) as? Resultado.Valida)?.resposta == resposta
        }
    }

    /** `4.5`, `5`, `-18`: sem zeros sobrando, sempre com ponto. */
    fun numeroCanonico(numero: Double): String =
        if (numero % 1.0 == 0.0 && kotlin.math.abs(numero) < 1e15) numero.toLong().toString()
        else numero.toBigDecimal().stripTrailingZeros().toPlainString()

    /** Valor gravado para leitura em tela e no PDF: `4,5 °C`, `Sim`. */
    fun rotuloDoValor(item: ItemDeRoteiro, valor: String?): String? {
        valor ?: return null
        return when (item.tipo) {
            TipoDeItem.SIM_NAO -> if (valor == SIM) "Sim" else "Não"
            TipoDeItem.NUMERO -> buildString {
                append(valor.replace('.', ','))
                item.faixa?.unidade?.takeIf { it.isNotBlank() }?.let { append(' ').append(it) }
            }
            else -> valor
        }
    }
}
