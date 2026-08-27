package br.com.saniflow.core.modelo

import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * Valor monetário em centavos.
 *
 * Custo de ficha técnica é somado dezenas de vezes por preparação e comparado
 * mês a mês. Guardar em ponto flutuante acumula erro e faz a folha de produção
 * discordar do relatório de custo, então tudo trafega em centavos inteiros e o
 * arredondamento acontece uma única vez, na fronteira.
 */
@JvmInline
value class Dinheiro(val centavos: Long) : Comparable<Dinheiro> {

    operator fun plus(outro: Dinheiro) = Dinheiro(centavos + outro.centavos)
    operator fun minus(outro: Dinheiro) = Dinheiro(centavos - outro.centavos)
    operator fun times(fator: Double) = de(centavos * fator)
    operator fun div(divisor: Int): Dinheiro {
        require(divisor != 0) { "Divisão de valor por zero" }
        return de(centavos.toDouble() / divisor)
    }

    override fun compareTo(other: Dinheiro): Int = centavos.compareTo(other.centavos)

    /** `R$ 49,52` */
    fun formatado(comSimbolo: Boolean = true): String {
        val negativo = centavos < 0
        val absoluto = abs(centavos)
        val inteiros = absoluto / 100
        val decimais = absoluto % 100
        val corpo = agrupaMilhar(inteiros) + "," + "%02d".format(decimais)
        val sinal = if (negativo) "-" else ""
        return if (comSimbolo) sinal + "R$ " + corpo else sinal + corpo
    }

    private fun agrupaMilhar(valor: Long): String = agrupaMilharDe(valor)

    companion object {
        val ZERO = Dinheiro(0)

        /** Arredondamento comercial: meio para cima. */
        fun de(valorEmCentavos: Double) = Dinheiro(valorEmCentavos.roundToLong())

        fun deReais(reais: Double) = de(reais * 100)

        fun soma(valores: Iterable<Dinheiro>): Dinheiro =
            Dinheiro(valores.sumOf { it.centavos })
    }
}

/** Separador de milhar brasileiro, sem depender de `Locale` do aparelho. */
internal fun agrupaMilharDe(valor: Long): String {
    val texto = valor.toString()
    if (texto.length <= 3) return texto
    val construtor = StringBuilder()
    var contador = 0
    for (i in texto.indices.reversed()) {
        construtor.append(texto[i])
        contador++
        if (contador % 3 == 0 && i != 0) construtor.append('.')
    }
    return construtor.reverse().toString()
}

/** Unidade de medida usada em insumo, ingrediente e porção. */
enum class UnidadeDeMedida(val sigla: String, val base: UnidadeBase, val emBase: Double) {
    GRAMA("g", UnidadeBase.MASSA, 1.0),
    QUILO("kg", UnidadeBase.MASSA, 1000.0),
    MILILITRO("ml", UnidadeBase.VOLUME, 1.0),
    LITRO("L", UnidadeBase.VOLUME, 1000.0),
    UNIDADE("un.", UnidadeBase.CONTAGEM, 1.0);

    fun paraBase(quantidade: Double): Double = quantidade * emBase

    fun deBase(quantidadeNaBase: Double): Double = quantidadeNaBase / emBase
}

enum class UnidadeBase { MASSA, VOLUME, CONTAGEM }

/** Quantidade com unidade, convertível para a base sem perder a unidade de origem. */
data class Quantidade(val valor: Double, val unidade: UnidadeDeMedida) {

    val naBase: Double get() = unidade.paraBase(valor)

    /**
     * `6,300 kg`, `1,2 L`, `40 un.`
     *
     * A formatação fica no domínio porque a mesma quantidade aparece na folha de
     * produção, na etiqueta impressa e nas duas telas — e número com vírgula
     * decimal escrito em quatro lugares vira quatro formatos na terceira
     * revisão. Três casas no máximo: grama é a menor unidade que a cozinha pesa,
     * e casas além disso são ruído de ponto flutuante.
     */
    fun rotulo(): String {
        val arredondado = kotlin.math.round(valor * 1000.0) / 1000.0
        val texto = if (arredondado == kotlin.math.floor(arredondado)) {
            arredondado.toLong().toString()
        } else {
            arredondado.toString().trimEnd('0').trimEnd('.').replace('.', ',')
        }
        return "$texto ${unidade.sigla}"
    }

    /**
     * Converte entre unidades. Massa e volume só se atravessam com a densidade
     * do insumo declarada — leite não é água, e assumir que é distorce o custo.
     */
    fun convertidaPara(destino: UnidadeDeMedida, densidade: Double = 1.0): Quantidade {
        if (destino == unidade) return this
        val emBase = when {
            destino.base == unidade.base -> naBase
            unidade.base == UnidadeBase.VOLUME && destino.base == UnidadeBase.MASSA -> naBase * densidade
            unidade.base == UnidadeBase.MASSA && destino.base == UnidadeBase.VOLUME -> naBase / densidade
            else -> error("Conversão não suportada de ${unidade.sigla} para ${destino.sigla}")
        }
        return Quantidade(destino.deBase(emBase), destino)
    }

    /** `6.000 g`, `1.200 ml` — com separador de milhar e sem decimal desnecessário. */
    fun formatada(casas: Int = 0): String {
        val texto = if (casas == 0 || valor == valor.toLong().toDouble()) {
            agrupaMilharDe(valor.toLong())
        } else {
            val inteiros = valor.toLong()
            val fracao = String.format(Locale.US, "%.${casas}f", abs(valor) - abs(inteiros.toDouble()))
                .removePrefix("0.")
            agrupaMilharDe(inteiros) + "," + fracao
        }
        return texto + " " + unidade.sigla
    }

    operator fun plus(outra: Quantidade): Quantidade {
        require(outra.unidade.base == unidade.base) { "Soma entre bases diferentes" }
        return Quantidade(unidade.deBase(naBase + outra.naBase), unidade)
    }

    operator fun times(fator: Double) = copy(valor = valor * fator)
}

/** Preço de compra do insumo: valor por uma quantidade declarada. `R$ 4,50 / kg`. */
data class Preco(
    val valor: Dinheiro,
    val por: Quantidade
) {
    init { require(por.valor > 0) { "Preço com quantidade zero" } }

    /** Custo de uma quantidade qualquer do mesmo insumo. */
    fun custoDe(quantidade: Quantidade, densidade: Double = 1.0): Dinheiro {
        val convertida = quantidade.convertidaPara(por.unidade, densidade)
        return Dinheiro.de(valor.centavos * (convertida.valor / por.valor))
    }

    /** `R$ 4,50/kg` */
    fun rotulo(): String = valor.formatado() + "/" + por.unidade.sigla
}
