package br.com.saniflow.core.ficha

import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.UnidadeDeMedida
import java.time.Instant

/**
 * Ingrediente dentro da preparação.
 *
 * A quantidade declarada é a **quantidade bruta**: o que sai do estoque e é
 * pesado. O custo incide sobre ela, porque é ela que se compra. A parte
 * comestível sai do fator de correção — casca de batata custa dinheiro e não
 * vira nutriente, e essa diferença é justamente o que a ficha técnica existe
 * para tornar visível.
 */
data class IngredienteDaFicha(
    val insumoId: Id,
    val nome: String,
    val quantidadeBruta: Quantidade,
    /** Peso bruto dividido pelo peso líquido. 1,0 quando não há perda de limpeza. */
    val fatorDeCorrecao: Double = 1.0,
    val observacao: String? = null
) {
    init { require(fatorDeCorrecao >= 1.0) { "Fator de correção menor que 1" } }

    /** Parte comestível, que é o que entra no cálculo nutricional. */
    val quantidadeLiquida: Quantidade
        get() = quantidadeBruta * (1.0 / fatorDeCorrecao)

    fun custo(insumo: Insumo): Dinheiro =
        insumo.preco.custoDe(quantidadeBruta, insumo.densidade)

    /** Contribuição nutricional da parte comestível deste ingrediente. */
    fun composicao(insumo: Insumo): ComposicaoNutricional {
        val emCentoDaBase = when (insumo.preco.por.unidade.base) {
            br.com.saniflow.core.modelo.UnidadeBase.MASSA ->
                quantidadeLiquida.convertidaPara(UnidadeDeMedida.GRAMA, insumo.densidade).valor
            br.com.saniflow.core.modelo.UnidadeBase.VOLUME ->
                quantidadeLiquida.convertidaPara(UnidadeDeMedida.MILILITRO, insumo.densidade).valor
            br.com.saniflow.core.modelo.UnidadeBase.CONTAGEM -> quantidadeLiquida.valor * 100.0
        }
        return insumo.composicaoPor100 * (emCentoDaBase / 100.0)
    }
}

/** Passo do modo de preparo, entregue à cozinha na folha de produção. */
data class PassoDePreparo(val ordem: Int, val descricao: String, val pontoCritico: Boolean = false)

/**
 * Ficha técnica de preparação.
 *
 * Versionada: alterar ingrediente não sobrescreve a ficha, cria a versão
 * seguinte. Relatórios antigos continuam apontando para a versão que estava
 * vigente quando a produção aconteceu.
 */
data class FichaTecnica(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val nome: String,
    val tipo: String? = null,
    val versao: Int = 1,
    val porcoes: Int,
    /** Rendimento final da preparação, depois da cocção. */
    val rendimento: Quantidade,
    val tempoDePreparoEmMinutos: Int? = null,
    val conservacao: Conservacao = Conservacao.RESFRIADO,
    val validadeEmDias: Int? = null,
    val ingredientes: List<IngredienteDaFicha> = emptyList(),
    val modoDePreparo: List<PassoDePreparo> = emptyList(),
    val utensilios: List<String> = emptyList(),
    val atualizadaEm: Instant? = null,
    val substituiVersao: Id? = null,
    /** Produto de catálogo atendido por esta preparação, quando houver vínculo. */
    val produtoId: Id? = null
) {
    init {
        require(porcoes > 0) { "Ficha técnica sem porções" }
        require(rendimento.valor > 0) { "Ficha técnica sem rendimento" }
    }

    /** Peso de uma porção, derivado do rendimento — não é digitado à mão. */
    val pesoDaPorcao: Quantidade
        get() = Quantidade(rendimento.valor / porcoes, rendimento.unidade)
}

/** Ficha com os insumos já resolvidos: é o que a tela e o relatório consomem. */
class FichaCalculada(
    val ficha: FichaTecnica,
    private val insumos: Map<Id, Insumo>
) {
    data class LinhaDeIngrediente(
        val ingrediente: IngredienteDaFicha,
        val insumo: Insumo?,
        val custo: Dinheiro,
        val composicao: ComposicaoNutricional
    ) {
        /** Insumo apagado do cadastro depois de a ficha ter sido escrita. */
        val insumoAusente: Boolean get() = insumo == null
    }

    val linhas: List<LinhaDeIngrediente> = ficha.ingredientes.map { ingrediente ->
        val insumo = insumos[ingrediente.insumoId]
        LinhaDeIngrediente(
            ingrediente = ingrediente,
            insumo = insumo,
            custo = insumo?.let { ingrediente.custo(it) } ?: Dinheiro.ZERO,
            composicao = insumo?.let { ingrediente.composicao(it) } ?: ComposicaoNutricional.ZERO
        )
    }

    /** Ingredientes cujo insumo sumiu do cadastro: o custo mostrado está incompleto. */
    val ingredientesSemInsumo: List<LinhaDeIngrediente> = linhas.filter { it.insumoAusente }

    val custoTotal: Dinheiro = Dinheiro.soma(linhas.map { it.custo })

    val custoPorPorcao: Dinheiro = custoTotal / ficha.porcoes

    /** Fator de correção médio ponderado pelo peso bruto de cada ingrediente. */
    val fatorDeCorrecaoMedio: Double = run {
        val bruto = ficha.ingredientes.sumOf { it.quantidadeBruta.naBase }
        val liquido = ficha.ingredientes.sumOf { it.quantidadeLiquida.naBase }
        if (liquido <= 0.0) 1.0 else bruto / liquido
    }

    /** Preço de venda sugerido pelo índice de custo desejado (CMV). */
    fun precoSugerido(cmvAlvo: Double = 0.30): Dinheiro {
        require(cmvAlvo > 0.0 && cmvAlvo < 1.0) { "CMV alvo fora de 0 a 1" }
        return custoPorPorcao * (1.0 / cmvAlvo)
    }

    /** Soma nutricional de toda a preparação, na parte comestível. */
    val composicaoTotal: ComposicaoNutricional =
        ComposicaoNutricional.soma(linhas.map { it.composicao })

    /**
     * Composição por 100 g do produto pronto.
     *
     * Divide pelo rendimento final, não pela soma dos ingredientes: a água que
     * evapora na cocção concentra o alimento, e ignorar isso subdeclara o rótulo.
     */
    val composicaoPor100: ComposicaoNutricional = run {
        val rendimentoEmBase = ficha.rendimento.naBase
        if (rendimentoEmBase <= 0.0) ComposicaoNutricional.ZERO
        else composicaoTotal * (100.0 / rendimentoEmBase)
    }

    val composicaoPorPorcao: ComposicaoNutricional =
        composicaoPor100 * (ficha.pesoDaPorcao.naBase / 100.0)

    /** Alergênicos presentes, reunidos de todos os insumos. */
    val alergenicos: Set<Alergenico> =
        linhas.mapNotNull { it.insumo }.flatMap { it.alergenicos }.toSet()

    val podeConter: Set<Alergenico> =
        linhas.mapNotNull { it.insumo }.flatMap { it.podeConter }.toSet() - alergenicos

    val contemTransgenico: Boolean = linhas.mapNotNull { it.insumo }.any { it.transgenico }

    /** Insumos cuja energia declarada destoa dos macronutrientes. */
    val insumosParaRevisar: List<Insumo> =
        linhas.mapNotNull { it.insumo }.filterNot { it.composicaoPor100.energiaConsistente() }

    /** Perda ou ganho de peso entre a soma do que entra e o que rende. */
    val fatorDeCoccao: Double = run {
        val liquido = ficha.ingredientes.sumOf { it.quantidadeLiquida.naBase }
        if (liquido <= 0.0) 1.0 else ficha.rendimento.naBase / liquido
    }
}
