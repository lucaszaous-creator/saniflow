package br.com.saniflow.core.cadastro

import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.ficha.PassoDePreparo
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.core.modelo.UnidadeBase

/** Entrada ainda editável para montar uma ficha e a folha de produção. */
data class RascunhoDeFichaTecnica(
    val unidadeId: Id,
    val nome: String = "",
    val tipo: String = "",
    val produtoId: Id? = null,
    val versao: Int = 1,
    val substituiVersao: Id? = null,
    val porcoes: String = "1",
    val rendimento: String = "",
    val unidadeDoRendimento: UnidadeDeMedida = UnidadeDeMedida.GRAMA,
    val tempoDePreparoEmMinutos: String = "",
    val conservacao: Conservacao = Conservacao.RESFRIADO,
    val validadeEmDias: String = "",
    val ingredientes: List<RascunhoDeIngrediente> = listOf(RascunhoDeIngrediente()),
    val modoDePreparo: String = "",
    val utensilios: String = ""
) {
    companion object {
        fun novo(unidadeId: Id) = RascunhoDeFichaTecnica(unidadeId)

        fun novaVersao(ficha: FichaTecnica) = RascunhoDeFichaTecnica(
            unidadeId = ficha.unidadeId,
            nome = ficha.nome,
            tipo = ficha.tipo.orEmpty(),
            produtoId = ficha.produtoId,
            versao = ficha.versao + 1,
            substituiVersao = ficha.id,
            porcoes = ficha.porcoes.toString(),
            rendimento = ficha.rendimento.valor.toString().replace('.', ','),
            unidadeDoRendimento = ficha.rendimento.unidade,
            tempoDePreparoEmMinutos = ficha.tempoDePreparoEmMinutos?.toString().orEmpty(),
            conservacao = ficha.conservacao,
            validadeEmDias = ficha.validadeEmDias?.toString().orEmpty(),
            ingredientes = ficha.ingredientes.map { ingrediente ->
                RascunhoDeIngrediente(
                    insumoId = ingrediente.insumoId,
                    quantidade = ingrediente.quantidadeBruta.valor.toString().replace('.', ','),
                    unidade = ingrediente.quantidadeBruta.unidade,
                    fatorDeCorrecao = ingrediente.fatorDeCorrecao.toString().replace('.', ','),
                    observacao = ingrediente.observacao.orEmpty()
                )
            }.ifEmpty { listOf(RascunhoDeIngrediente()) },
            modoDePreparo = ficha.modoDePreparo.sortedBy { it.ordem }.joinToString("\n") {
                if (it.pontoCritico) "[CRÍTICO] ${it.descricao}" else it.descricao
            },
            utensilios = ficha.utensilios.joinToString(", ")
        )
    }
}

data class RascunhoDeIngrediente(
    val insumoId: Id? = null,
    val quantidade: String = "",
    val unidade: UnidadeDeMedida = UnidadeDeMedida.GRAMA,
    val fatorDeCorrecao: String = "1",
    val observacao: String = ""
)

data class ErroDeFichaTecnica(val campo: String, val mensagem: String)

object ValidacaoDeFichaTecnica {
    private const val MAXIMO = 1_000_000_000.0

    fun validar(
        rascunho: RascunhoDeFichaTecnica,
        insumos: Map<Id, Insumo>? = null
    ): List<ErroDeFichaTecnica> {
        val erros = mutableListOf<ErroDeFichaTecnica>()
        val nome = rascunho.nome.trim()
        if (nome.length !in 3..160) {
            erros += ErroDeFichaTecnica("nome", "O nome da ficha precisa ter de 3 a 160 caracteres.")
        }
        if (rascunho.tipo.trim().length > 80) {
            erros += ErroDeFichaTecnica("tipo", "O tipo da preparação pode ter até 80 caracteres.")
        }
        if (rascunho.versao < 1 || (rascunho.versao > 1 && rascunho.substituiVersao == null)) {
            erros += ErroDeFichaTecnica("versao", "Uma nova versão precisa apontar para a ficha que está substituindo.")
        }

        val porcoes = inteiro(rascunho.porcoes)
        if (porcoes == null || porcoes !in 1..1_000_000_000) {
            erros += ErroDeFichaTecnica("porcoes", "Informe um número inteiro de porções maior que zero.")
        }
        val rendimento = numero(rascunho.rendimento)
        if (rendimento == null || !rendimento.isFinite() || rendimento <= 0.0 || rendimento > MAXIMO) {
            erros += ErroDeFichaTecnica("rendimento", "O rendimento final precisa ser maior que zero.")
        }

        if (rascunho.tempoDePreparoEmMinutos.isNotBlank()) {
            val minutos = inteiro(rascunho.tempoDePreparoEmMinutos)
            if (minutos == null || minutos !in 0..100_000) {
                erros += ErroDeFichaTecnica("tempoDePreparo", "O tempo de preparo precisa ser um número inteiro de minutos.")
            }
        }
        if (rascunho.validadeEmDias.isNotBlank()) {
            val dias = inteiro(rascunho.validadeEmDias)
            if (dias == null || dias !in 1..100_000) {
                erros += ErroDeFichaTecnica("validade", "A validade após o preparo deve ser um número inteiro de dias, maior que zero.")
            }
        }

        if (rascunho.ingredientes.size !in 1..200) {
            erros += ErroDeFichaTecnica("ingredientes", "Adicione de 1 a 200 ingredientes à ficha.")
        }
        rascunho.ingredientes.forEachIndexed { indice, ingrediente ->
            val sufixo = indice + 1
            if (ingrediente.insumoId == null) {
                erros += ErroDeFichaTecnica("ingrediente:$indice:insumo", "Escolha o insumo do ingrediente $sufixo.")
            } else {
                val insumo = insumos?.get(ingrediente.insumoId)
                if (insumos != null && insumo == null) {
                    erros += ErroDeFichaTecnica("ingrediente:$indice:insumo", "O insumo do ingrediente $sufixo não pertence a esta unidade.")
                } else if (insumo != null) {
                    val baseDaReceita = ingrediente.unidade.base
                    val baseDaCompra = insumo.preco.por.unidade.base
                    if (baseDaReceita != baseDaCompra &&
                        (baseDaReceita == UnidadeBase.CONTAGEM || baseDaCompra == UnidadeBase.CONTAGEM)
                    ) {
                        erros += ErroDeFichaTecnica(
                            "ingrediente:$indice:unidade",
                            "A unidade do ingrediente $sufixo não pode ser convertida para a unidade de compra do insumo."
                        )
                    }
                }
            }
            val quantidade = numero(ingrediente.quantidade)
            if (quantidade == null || !quantidade.isFinite() || quantidade <= 0.0 || quantidade > MAXIMO) {
                erros += ErroDeFichaTecnica("ingrediente:$indice:quantidade", "Informe a quantidade bruta do ingrediente $sufixo.")
            }
            val fator = numero(ingrediente.fatorDeCorrecao)
            if (fator == null || !fator.isFinite() || fator < 1.0 || fator > 1_000_000.0) {
                erros += ErroDeFichaTecnica("ingrediente:$indice:fator", "O fator de correção do ingrediente $sufixo deve ser igual ou maior que 1.")
            }
            if (ingrediente.observacao.trim().length > 500) {
                erros += ErroDeFichaTecnica("ingrediente:$indice:observacao", "A observação do ingrediente $sufixo pode ter até 500 caracteres.")
            }
        }

        val passos = rascunho.modoDePreparo.lineSequence().map(String::trim).filter(String::isNotBlank).toList()
        if (passos.size > 50 || passos.any { it.length > 2_000 }) {
            erros += ErroDeFichaTecnica("modoDePreparo", "O modo de preparo aceita até 50 passos, com até 2.000 caracteres cada.")
        }
        if (passos.any { it.equals("[CRÍTICO]", ignoreCase = true) }) {
            erros += ErroDeFichaTecnica("modoDePreparo", "Descreva a ação de cada ponto crítico.")
        }
        if (rascunho.utensilios.split(',', ';', '\n').any { it.trim().length > 120 }) {
            erros += ErroDeFichaTecnica("utensilios", "Cada utensílio pode ter até 120 caracteres.")
        }
        return erros
    }

    fun converter(
        rascunho: RascunhoDeFichaTecnica,
        insumos: Map<Id, Insumo>
    ): FichaTecnica? {
        if (validar(rascunho, insumos).isNotEmpty()) return null
        val ingredientes = rascunho.ingredientes.map { linha ->
            val insumo = insumos[requireNotNull(linha.insumoId)] ?: return null
            IngredienteDaFicha(
                insumoId = insumo.id,
                nome = insumo.nome,
                quantidadeBruta = Quantidade(requireNotNull(numero(linha.quantidade)), linha.unidade),
                fatorDeCorrecao = requireNotNull(numero(linha.fatorDeCorrecao)),
                observacao = linha.observacao.trim().ifBlank { null }
            )
        }
        return FichaTecnica(
            unidadeId = rascunho.unidadeId,
            nome = rascunho.nome.trim(),
            tipo = rascunho.tipo.trim().ifBlank { null },
            versao = rascunho.versao,
            porcoes = requireNotNull(inteiro(rascunho.porcoes)),
            rendimento = Quantidade(requireNotNull(numero(rascunho.rendimento)), rascunho.unidadeDoRendimento),
            tempoDePreparoEmMinutos = rascunho.tempoDePreparoEmMinutos.takeIf(String::isNotBlank)?.let(::inteiro),
            conservacao = rascunho.conservacao,
            validadeEmDias = rascunho.validadeEmDias.takeIf(String::isNotBlank)?.let(::inteiro),
            ingredientes = ingredientes,
            modoDePreparo = rascunho.modoDePreparo.lineSequence().map(String::trim)
                .filter(String::isNotBlank)
                .mapIndexed { index, descricao ->
                    val critico = descricao.startsWith("[CRÍTICO]", ignoreCase = true)
                    PassoDePreparo(index + 1, if (critico) descricao.substring(9).trim() else descricao, critico)
                }
                .toList(),
            utensilios = rascunho.utensilios.split(',', ';', '\n')
                .map(String::trim).filter(String::isNotBlank).distinct(),
            substituiVersao = rascunho.substituiVersao,
            produtoId = rascunho.produtoId
        )
    }

    private fun numero(texto: String): Double? = texto.trim().replace(',', '.').toDoubleOrNull()
    private fun inteiro(texto: String): Int? = texto.trim().toIntOrNull()
}
