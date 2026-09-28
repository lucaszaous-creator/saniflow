package br.com.saniflow.core.ficha

import br.com.saniflow.core.modelo.UnidadeDeMedida
import java.math.BigDecimal
import java.math.MathContext
import java.math.RoundingMode
import java.util.Locale

/** Custo proporcional ao rendimento pronto. Não presume densidade ou tamanho de embalagem. */
object CustoDoLote {
    fun estimar(ficha: FichaCalculada, quantidade: Double, medida: String): Long? {
        if (!quantidade.isFinite() || quantidade <= 0 || ficha.linhas.isEmpty() ||
            ficha.ingredientesSemInsumo.isNotEmpty() || ficha.custoTotal.centavos < 0) return null
        val unidade = medida.trim().lowercase(Locale.ROOT)
        val total = BigDecimal.valueOf(ficha.custoTotal.centavos)
        val valor = BigDecimal.valueOf(quantidade)
        val estimativa = if (unidade in setOf("porção", "porções", "porcao", "porcoes")) {
            if (ficha.ficha.porcoes <= 0) return null
            total.multiply(valor).divide(BigDecimal.valueOf(ficha.ficha.porcoes.toLong()), MathContext.DECIMAL128)
        } else {
            val origem = when (unidade) {
                "g", "grama", "gramas" -> UnidadeDeMedida.GRAMA
                "kg", "quilo", "quilos" -> UnidadeDeMedida.QUILO
                "ml", "mililitro", "mililitros" -> UnidadeDeMedida.MILILITRO
                "l", "litro", "litros" -> UnidadeDeMedida.LITRO
                "un", "un.", "unidade", "unidades" -> UnidadeDeMedida.UNIDADE
                else -> return null
            }
            val rendimento = ficha.ficha.rendimento
            if (origem.base != rendimento.unidade.base || !rendimento.valor.isFinite() || rendimento.valor <= 0) return null
            total.multiply(valor).multiply(BigDecimal.valueOf(origem.emBase))
                .divide(BigDecimal.valueOf(rendimento.valor).multiply(BigDecimal.valueOf(rendimento.unidade.emBase)), MathContext.DECIMAL128)
        }
        return try { estimativa.setScale(0, RoundingMode.HALF_UP).longValueExact() }
        catch (_: ArithmeticException) { null }
    }
}
