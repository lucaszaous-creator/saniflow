package br.com.saniflow.core.ficha

import br.com.saniflow.core.modelo.Quantidade

/**
 * Folha de produção — a ficha técnica como a cozinha usa.
 *
 * O site promete "folha de produção para a cozinha", e ela é outra coisa que a
 * ficha técnica: a ficha existe para custear e padronizar, com custo por
 * ingrediente e fator de correção; a folha existe para ser seguida com as mãos
 * ocupadas.
 *
 * Três diferenças que não são estéticas:
 *
 * 1. **Sem custo.** Preço de insumo não é informação de quem cozinha, e uma
 *    folha impressa fica na bancada onde qualquer pessoa lê.
 * 2. **Quantidade bruta.** A ficha guarda o líquido; quem separa precisa do
 *    bruto, que é o que sai do estoque antes de descascar.
 * 3. **Ponto crítico em destaque.** Os passos que definem segurança do alimento
 *    são os únicos que não podem ser pulados quando a produção atrasa.
 */
data class FolhaDeProducao(
    val nomeDaPreparacao: String,
    val versao: Int,
    val porcoes: Int,
    val rendimento: Quantidade,
    val pesoPorPorcao: Quantidade,
    val tempoDePreparoEmMinutos: Int?,
    val itens: List<ItemDaFolha>,
    val passos: List<PassoDaFolha>,
    val alergenicos: List<String>
) {
    val temPontoCritico: Boolean get() = passos.any { it.pontoCritico }

    /** `Purê de batata rústico · v3 · 40 porções de 200 g`. */
    fun cabecalho(): String = buildString {
        append(nomeDaPreparacao)
        append(" · v").append(versao)
        append(" · ").append(porcoes).append(" porções de ").append(pesoPorPorcao.rotulo())
    }

    companion object {
        /**
         * Deriva a folha da ficha já calculada.
         *
         * Recebe a `FichaCalculada` e não a `FichaTecnica` porque o peso bruto
         * vem do fator de correção, que é justamente o que o cálculo resolve. A
         * cozinha que separa 6 kg de batata quando precisava de 6 kg descascada
         * produz menos do que a ficha promete.
         */
        fun de(calculada: FichaCalculada): FolhaDeProducao = FolhaDeProducao(
            nomeDaPreparacao = calculada.ficha.nome,
            versao = calculada.ficha.versao,
            porcoes = calculada.ficha.porcoes,
            rendimento = calculada.ficha.rendimento,
            pesoPorPorcao = calculada.ficha.pesoDaPorcao,
            tempoDePreparoEmMinutos = calculada.ficha.tempoDePreparoEmMinutos,
            itens = calculada.linhas.map { linha ->
                ItemDaFolha(
                    nome = linha.ingrediente.nome,
                    quantidadeBruta = linha.ingrediente.quantidadeBruta,
                    quantidadeLiquida = linha.ingrediente.quantidadeLiquida,
                    observacao = linha.ingrediente.observacao
                )
            },
            passos = calculada.ficha.modoDePreparo
                .sortedBy { it.ordem }
                .map { PassoDaFolha(it.ordem, it.descricao, it.pontoCritico) },
            alergenicos = calculada.alergenicos.map { it.rotulo }.sorted()
        )
    }
}

/**
 * Uma linha da separação.
 *
 * Os dois pesos aparecem juntos de propósito: o bruto é o que se pega no
 * estoque, o líquido é o que entra na panela, e a diferença entre eles é o que a
 * cozinha costuma descobrir tarde demais.
 */
data class ItemDaFolha(
    val nome: String,
    val quantidadeBruta: Quantidade,
    val quantidadeLiquida: Quantidade,
    val observacao: String? = null
) {
    val temPerdaNaLimpeza: Boolean
        get() = quantidadeBruta.naBase > quantidadeLiquida.naBase

    /** `6,300 kg (líquido 6,000 kg)` — o segundo peso só aparece quando difere. */
    fun rotuloDeQuantidade(): String =
        if (temPerdaNaLimpeza) {
            "${quantidadeBruta.rotulo()} (líquido ${quantidadeLiquida.rotulo()})"
        } else {
            quantidadeBruta.rotulo()
        }
}

data class PassoDaFolha(val ordem: Int, val descricao: String, val pontoCritico: Boolean)
