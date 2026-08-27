package br.com.saniflow.core.cadastro

import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo

/**
 * Produto sendo criado ou editado na tela de cadastro.
 *
 * Rascunho e produto são tipos diferentes de propósito. `Produto` é o que já
 * está no banco e tem regra válida; o rascunho é o que está na tela, meio
 * preenchido, com campo em branco e prazo digitado errado. Misturar os dois
 * obrigaria `Produto` a aceitar estado impossível — um produto sem nenhuma
 * conservação, por exemplo — e esse estado acabaria vazando para a etiqueta.
 */
data class RascunhoDeProduto(
    val id: Id? = null,
    val unidadeId: Id,
    val nome: String = "",
    val categoria: String = "",
    val regras: Map<Conservacao, RascunhoDeRegra> = emptyMap(),
    val ativo: Boolean = true
) {
    val edicao: Boolean get() = id != null

    fun comConservacao(conservacao: Conservacao, ligada: Boolean): RascunhoDeProduto =
        if (ligada) {
            copy(regras = regras + (conservacao to (regras[conservacao] ?: RascunhoDeRegra.sugerida(conservacao))))
        } else {
            copy(regras = regras - conservacao)
        }

    fun comRegra(conservacao: Conservacao, regra: RascunhoDeRegra): RascunhoDeProduto =
        copy(regras = regras + (conservacao to regra))

    companion object {
        /** Abre a tela já com a conservação mais comum ligada, para o caso de uso frequente custar menos toque. */
        fun novo(unidadeId: Id): RascunhoDeProduto = RascunhoDeProduto(
            unidadeId = unidadeId,
            regras = mapOf(Conservacao.RESFRIADO to RascunhoDeRegra.sugerida(Conservacao.RESFRIADO))
        )

        fun de(produto: Produto): RascunhoDeProduto = RascunhoDeProduto(
            id = produto.id,
            unidadeId = produto.unidadeId,
            nome = produto.nome,
            categoria = produto.categoria.orEmpty(),
            regras = produto.regras.mapValues { (_, regra) ->
                RascunhoDeRegra(
                    quantidade = regra.quantidade.toString(),
                    unidade = regra.unidade,
                    observacao = regra.observacao.orEmpty()
                )
            },
            ativo = produto.ativo
        )
    }
}

/**
 * Prazo digitado, ainda como texto.
 *
 * A quantidade fica `String` porque é isso que o campo devolve, e porque
 * "quantos dias" vazio precisa ser distinguível de zero dias. Converter cedo
 * demais transformaria campo em branco em `0`, e `0` em uma validade que vence
 * no instante da impressão.
 */
data class RascunhoDeRegra(
    val quantidade: String = "",
    val unidade: UnidadeDePrazo = UnidadeDePrazo.DIAS,
    val observacao: String = ""
) {
    val quantidadeNumerica: Int? get() = quantidade.trim().toIntOrNull()

    companion object {
        /**
         * Sugestão de prazo por conservação.
         *
         * **Não é opinião técnica.** São os valores de partida do documento de
         * regras, para a tela não abrir vazia. Quem responde tecnicamente pela
         * unidade altera antes de salvar, e a alteração é o que vale. A lista de
         * pontos que dependem de validação profissional está em
         * `docs/regras-de-dominio.md`.
         */
        fun sugerida(conservacao: Conservacao): RascunhoDeRegra = when (conservacao) {
            Conservacao.CONGELADO -> RascunhoDeRegra("90", UnidadeDePrazo.DIAS)
            Conservacao.RESFRIADO -> RascunhoDeRegra("5", UnidadeDePrazo.DIAS)
            Conservacao.AMBIENTE -> RascunhoDeRegra("24", UnidadeDePrazo.HORAS)
            Conservacao.DESCONGELAMENTO -> RascunhoDeRegra("72", UnidadeDePrazo.HORAS)
        }
    }
}

/** O que impede o produto de ser salvo. `conservacao` é nula quando o erro é do produto inteiro. */
data class ErroDeProduto(
    val mensagem: String,
    val conservacao: Conservacao? = null
)

/**
 * Validação do rascunho.
 *
 * Os limites máximos não são burocracia: um prazo de 400 dias para um resfriado
 * é erro de digitação em toda cozinha que existe, e uma etiqueta impressa com
 * ele é uma etiqueta que a fiscalização lê.
 */
object ValidacaoDeProduto {

    const val TAMANHO_MINIMO_DO_NOME = 3
    const val TAMANHO_MAXIMO_DO_NOME = 80

    /** Teto por unidade de prazo. Acima disso é digitação, não decisão. */
    val TETO_EM_DIAS = 365
    val TETO_EM_HORAS = 720

    fun validar(rascunho: RascunhoDeProduto): List<ErroDeProduto> {
        val erros = mutableListOf<ErroDeProduto>()
        val nome = rascunho.nome.trim()

        when {
            nome.isEmpty() ->
                erros += ErroDeProduto("Informe o nome do produto como ele aparece na etiqueta.")
            nome.length < TAMANHO_MINIMO_DO_NOME ->
                erros += ErroDeProduto("O nome precisa de pelo menos $TAMANHO_MINIMO_DO_NOME caracteres.")
            nome.length > TAMANHO_MAXIMO_DO_NOME ->
                erros += ErroDeProduto("O nome passa de $TAMANHO_MAXIMO_DO_NOME caracteres e não cabe na etiqueta.")
        }

        if (rascunho.regras.isEmpty()) {
            erros += ErroDeProduto("Escolha pelo menos uma forma de conservação. É ela que define o prazo da etiqueta.")
        }

        rascunho.regras.forEach { (conservacao, regra) ->
            val quantidade = regra.quantidadeNumerica
            val teto = if (regra.unidade == UnidadeDePrazo.DIAS) TETO_EM_DIAS else TETO_EM_HORAS
            when {
                regra.quantidade.isBlank() ->
                    erros += ErroDeProduto("Informe o prazo para ${conservacao.rotulo.lowercase()}.", conservacao)
                quantidade == null ->
                    erros += ErroDeProduto("O prazo de ${conservacao.rotulo.lowercase()} precisa ser um número inteiro.", conservacao)
                quantidade <= 0 ->
                    erros += ErroDeProduto("O prazo de ${conservacao.rotulo.lowercase()} precisa ser maior que zero.", conservacao)
                quantidade > teto ->
                    erros += ErroDeProduto(
                        "Prazo de ${conservacao.rotulo.lowercase()} acima de $teto ${regra.unidade.rotulo}. Confira se não faltou trocar a unidade.",
                        conservacao
                    )
            }
        }

        return erros
    }

    /**
     * Converte o rascunho no produto. Devolve nulo quando há erro.
     *
     * Devolver nulo em vez de lançar é deliberado: a tela já tem a lista de erros
     * de `validar` e precisa exibi-la campo a campo. Exceção aqui obrigaria a
     * chamar a validação duas vezes ou a capturar para reconstruir a mesma lista.
     */
    fun converter(rascunho: RascunhoDeProduto): Produto? {
        if (validar(rascunho).isNotEmpty()) return null
        return Produto(
            id = rascunho.id ?: Id.novo(),
            unidadeId = rascunho.unidadeId,
            nome = rascunho.nome.trim(),
            categoria = rascunho.categoria.trim().ifBlank { null },
            regras = rascunho.regras.mapValues { (_, regra) ->
                RegraDeValidade(
                    quantidade = requireNotNull(regra.quantidadeNumerica),
                    unidade = regra.unidade,
                    observacao = regra.observacao.trim().ifBlank { null }
                )
            },
            ativo = rascunho.ativo
        )
    }
}
