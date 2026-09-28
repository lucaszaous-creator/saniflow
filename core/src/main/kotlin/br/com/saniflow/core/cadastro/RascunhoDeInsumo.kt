package br.com.saniflow.core.cadastro

import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.ComposicaoNutricional
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.ficha.OrigemDaComposicao
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.UnidadeDeMedida

/** Valores ainda em edição; campos de formulário permanecem texto até a validação. */
data class RascunhoDeInsumo(
    val id: Id? = null,
    val unidadeId: Id,
    val nome: String = "",
    val precoEmReais: String = "",
    val quantidadeDeCompra: String = "1",
    val unidadeDeCompra: UnidadeDeMedida = UnidadeDeMedida.QUILO,
    val densidade: String = "1",
    val composicao: Map<String, String> = CAMPOS_NUTRICIONAIS.associate { it.first to "" },
    val alergenicos: Set<Alergenico> = emptySet(),
    val podeConter: Set<Alergenico> = emptySet(),
    val origem: OrigemDaComposicao = OrigemDaComposicao.ROTULO_DO_FORNECEDOR,
    val referencia: String = "",
    val transgenico: Boolean = false
) {
    val edicao: Boolean get() = id != null

    companion object {
        val CAMPOS_NUTRICIONAIS = listOf(
            "kcal" to "Energia (kcal)",
            "carboidratos" to "Carboidratos (g)",
            "acucaresTotais" to "Açúcares totais (g)",
            "acucaresAdicionados" to "Açúcares adicionados (g)",
            "proteinas" to "Proteínas (g)",
            "gordurasTotais" to "Gorduras totais (g)",
            "gordurasSaturadas" to "Gorduras saturadas (g)",
            "gordurasTrans" to "Gorduras trans (g)",
            "fibra" to "Fibra alimentar (g)",
            "sodio" to "Sódio (mg)"
        )

        fun novo(unidadeId: Id) = RascunhoDeInsumo(unidadeId = unidadeId)

        fun de(insumo: Insumo, unidadeId: Id) = RascunhoDeInsumo(
            id = insumo.id,
            unidadeId = unidadeId,
            nome = insumo.nome,
            precoEmReais = (insumo.preco.valor.centavos / 100.0).toString().replace('.', ','),
            quantidadeDeCompra = insumo.preco.por.valor.toString().replace('.', ','),
            unidadeDeCompra = insumo.preco.por.unidade,
            densidade = insumo.densidade.toString().replace('.', ','),
            composicao = mapOf(
                "kcal" to insumo.composicaoPor100.valorEnergeticoKcal,
                "carboidratos" to insumo.composicaoPor100.carboidratosTotaisG,
                "acucaresTotais" to insumo.composicaoPor100.acucaresTotaisG,
                "acucaresAdicionados" to insumo.composicaoPor100.acucaresAdicionadosG,
                "proteinas" to insumo.composicaoPor100.proteinasG,
                "gordurasTotais" to insumo.composicaoPor100.gordurasTotaisG,
                "gordurasSaturadas" to insumo.composicaoPor100.gordurasSaturadasG,
                "gordurasTrans" to insumo.composicaoPor100.gordurasTransG,
                "fibra" to insumo.composicaoPor100.fibraAlimentarG,
                "sodio" to insumo.composicaoPor100.sodioMg
            ).mapValues { (_, valor) -> valor.toString().replace('.', ',') },
            alergenicos = insumo.alergenicos,
            podeConter = insumo.podeConter,
            origem = insumo.origemDaComposicao,
            referencia = insumo.referenciaDaComposicao.orEmpty(),
            transgenico = insumo.transgenico
        )
    }
}

data class ErroDeInsumo(val campo: String, val mensagem: String)

/** Validação compartilhada para qualquer entrada que grave um insumo. */
object ValidacaoDeInsumo {
    private val limitesDeComposicao = 1_000_000_000.0

    fun validar(rascunho: RascunhoDeInsumo): List<ErroDeInsumo> {
        val erros = mutableListOf<ErroDeInsumo>()
        val nome = rascunho.nome.trim()
        if (nome.isEmpty() || nome.length > 160) {
            erros += ErroDeInsumo("nome", "Informe um nome com até 160 caracteres.")
        }

        val preco = numeroMonetario(rascunho.precoEmReais)
        if (preco == null || !preco.isFinite() || preco < 0.0 || preco > Long.MAX_VALUE / 100.0) {
            erros += ErroDeInsumo("precoEmReais", "Informe um preço válido, igual ou maior que zero.")
        }
        val quantidade = numero(rascunho.quantidadeDeCompra)
        if (quantidade == null || !quantidade.isFinite() || quantidade <= 0.0 || quantidade > limitesDeComposicao) {
            erros += ErroDeInsumo("quantidadeDeCompra", "A quantidade de compra precisa ser maior que zero.")
        }
        val densidade = numero(rascunho.densidade)
        if (densidade == null || !densidade.isFinite() || densidade <= 0.0 || densidade > 1_000_000.0) {
            erros += ErroDeInsumo("densidade", "A densidade precisa ser maior que zero e até 1.000.000 g/ml.")
        }

        val valores = linkedMapOf<String, Double>()
        RascunhoDeInsumo.CAMPOS_NUTRICIONAIS.forEach { (campo, rotulo) ->
            val valor = numero(rascunho.composicao[campo].orEmpty())
            if (valor == null || !valor.isFinite() || valor < 0.0 || valor > limitesDeComposicao) {
                erros += ErroDeInsumo("nutricao:$campo", "$rotulo precisa ser um número de zero a 1.000.000.000.")
            } else {
                valores[campo] = valor
            }
        }

        val acucaresTotais = valores["acucaresTotais"]
        val acucaresAdicionados = valores["acucaresAdicionados"]
        if (acucaresTotais != null && acucaresAdicionados != null && acucaresAdicionados > acucaresTotais) {
            erros += ErroDeInsumo("nutricao:acucaresAdicionados", "Açúcares adicionados não podem superar os açúcares totais.")
        }
        val gorduraTotal = valores["gordurasTotais"]
        val saturadas = valores["gordurasSaturadas"]
        val trans = valores["gordurasTrans"]
        if (gorduraTotal != null && saturadas != null && trans != null && saturadas + trans > gorduraTotal) {
            erros += ErroDeInsumo("nutricao:gordurasTotais", "Gorduras saturadas e trans não podem superar as gorduras totais.")
        }
        if (rascunho.alergenicos.intersect(rascunho.podeConter).isNotEmpty()) {
            erros += ErroDeInsumo("alergenicos", "Um alergênico não pode constar ao mesmo tempo em ‘contém’ e ‘pode conter’.")
        }
        if (rascunho.referencia.trim().length > 500) {
            erros += ErroDeInsumo("referencia", "A referência pode ter até 500 caracteres.")
        }
        return erros
    }

    fun converter(rascunho: RascunhoDeInsumo): Insumo? {
        if (validar(rascunho).isNotEmpty()) return null
        val valores = rascunho.composicao.mapValues { (_, texto) -> requireNotNull(numero(texto)) }
        return Insumo(
            id = rascunho.id ?: Id.novo(),
            nome = rascunho.nome.trim(),
            preco = Preco(
                Dinheiro.deReais(requireNotNull(numeroMonetario(rascunho.precoEmReais))),
                Quantidade(requireNotNull(numero(rascunho.quantidadeDeCompra)), rascunho.unidadeDeCompra)
            ),
            composicaoPor100 = ComposicaoNutricional(
                valorEnergeticoKcal = valores.getValue("kcal"),
                carboidratosTotaisG = valores.getValue("carboidratos"),
                acucaresTotaisG = valores.getValue("acucaresTotais"),
                acucaresAdicionadosG = valores.getValue("acucaresAdicionados"),
                proteinasG = valores.getValue("proteinas"),
                gordurasTotaisG = valores.getValue("gordurasTotais"),
                gordurasSaturadasG = valores.getValue("gordurasSaturadas"),
                gordurasTransG = valores.getValue("gordurasTrans"),
                fibraAlimentarG = valores.getValue("fibra"),
                sodioMg = valores.getValue("sodio")
            ),
            densidade = requireNotNull(numero(rascunho.densidade)),
            alergenicos = rascunho.alergenicos,
            podeConter = rascunho.podeConter,
            origemDaComposicao = rascunho.origem,
            referenciaDaComposicao = rascunho.referencia.trim().ifBlank { null },
            transgenico = rascunho.transgenico
        )
    }

    private fun numero(texto: String): Double? = texto.trim().replace(',', '.').toDoubleOrNull()

    private fun numeroMonetario(texto: String): Double? = texto.trim()
        .replace(" ", "")
        .let { if (it.contains(',')) it.replace(".", "").replace(',', '.') else it }
        .toDoubleOrNull()
}
