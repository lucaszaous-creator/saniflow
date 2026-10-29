package br.com.saniflow.core.cadastro

import br.com.saniflow.core.checklist.CondicoesDoRoteiro
import br.com.saniflow.core.modelo.CondicaoDoItem
import br.com.saniflow.core.modelo.FaixaNumerica
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.OpcaoDeEscolha
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.modelo.TipoDeItem

/**
 * Modelo de visita em edição.
 *
 * Os campos numéricos ficam como texto, como no rascunho de ficha: o que a
 * pessoa digitou só vira número depois de validado.
 */
data class RascunhoDeRoteiro(
    val id: Id = Id.novo(),
    val nome: String = "",
    val segmento: Segmento? = null,
    val versao: Int = 1,
    val substituiVersao: Id? = null,
    val origemId: Id? = null,
    val itens: List<RascunhoDeItem> = listOf(RascunhoDeItem())
) {
    companion object {
        fun novo() = RascunhoDeRoteiro()

        /** Continua editando um rascunho já salvo: mesmo id, mesma versão. */
        fun editar(roteiro: Roteiro) = deRoteiro(roteiro, roteiro.id, roteiro.versao, roteiro.substituiVersao, roteiro.origemId, manterIds = true)

        /**
         * Próxima versão de um modelo publicado. Itens mantêm o id para que o
         * comparativo continue achando o mesmo item nas duas versões.
         */
        fun novaVersao(roteiro: Roteiro) = deRoteiro(roteiro, Id.novo(), roteiro.versao + 1, roteiro.id, roteiro.origemId, manterIds = true)

        /** Cópia que começa linhagem nova, com ids novos. Serve para partir da RDC 216. */
        fun duplicar(roteiro: Roteiro) = deRoteiro(roteiro, Id.novo(), 1, null, roteiro.id, manterIds = false)
            .let { it.copy(nome = "Cópia de ${roteiro.nome}".take(ValidacaoDeRoteiro.NOME_MAXIMO)) }

        private fun deRoteiro(
            roteiro: Roteiro,
            id: Id,
            versao: Int,
            substitui: Id?,
            origem: Id?,
            manterIds: Boolean
        ): RascunhoDeRoteiro {
            val originais = roteiro.itens.sortedBy { it.ordem }
            val itens = originais.map { RascunhoDeItem.de(it, manterIds) }
            // Na cópia os ids mudam: as regras passam a apontar para os sub-itens novos.
            val novoId = originais.map { it.id }.zip(itens.map { it.id }).toMap()
            return RascunhoDeRoteiro(
                id = id,
                nome = roteiro.nome,
                segmento = roteiro.segmento,
                versao = versao,
                substituiVersao = substitui,
                origemId = origem,
                itens = if (manterIds) itens else itens.map { item ->
                    item.copy(condicoes = item.condicoes.map { c -> c.copy(mostrarItens = c.mostrarItens.map { novoId[it] ?: it }) })
                }
            )
        }
    }
}

data class RascunhoDeItem(
    val id: Id = Id.novo(),
    val bloco: String = "",
    val titulo: String = "",
    val texto: String = "",
    val tipo: TipoDeItem = TipoDeItem.CONFORMIDADE,
    val exigeFotoQuandoNaoConforme: Boolean = true,
    val gravidadePadrao: Gravidade = Gravidade.MEDIA,
    val normaReferencia: String = "",
    val permiteNaoSeAplica: Boolean = true,
    val naoConformeQuandoSim: Boolean = false,
    val minimo: String = "",
    val maximo: String = "",
    val unidade: String = "",
    /** Uma opção por linha; `*` no fim marca a opção não conforme: `Desligado *`. */
    val opcoes: String = "",
    /** Peso, item crítico e regras passam intactos pelo editor do app (o portal os edita). */
    val peso: Int = 1,
    val critico: Boolean = false,
    val condicoes: List<CondicaoDoItem> = emptyList(),
    /** Orientação para quem responde (G15): passa intacta pelo editor do app. */
    val referencia: String? = null
) {
    companion object {
        fun de(item: ItemDeRoteiro, manterId: Boolean) = RascunhoDeItem(
            id = if (manterId) item.id else Id.novo(),
            bloco = item.bloco,
            titulo = item.titulo,
            texto = item.texto,
            tipo = item.tipo,
            exigeFotoQuandoNaoConforme = item.exigeFotoQuandoNaoConforme,
            gravidadePadrao = item.gravidadePadrao,
            normaReferencia = item.normaReferencia.orEmpty(),
            permiteNaoSeAplica = item.permiteNaoSeAplica,
            naoConformeQuandoSim = item.naoConformeQuandoSim,
            minimo = item.faixa?.minimo?.let(::decimal).orEmpty(),
            maximo = item.faixa?.maximo?.let(::decimal).orEmpty(),
            unidade = item.faixa?.unidade.orEmpty(),
            opcoes = item.opcoes.joinToString("\n") { if (it.conforme) it.rotulo else "${it.rotulo} *" },
            peso = item.peso,
            critico = item.critico,
            condicoes = item.condicoes,
            referencia = item.referencia
        )

        private fun decimal(v: Double) =
            if (v % 1.0 == 0.0) v.toLong().toString() else v.toString().replace('.', ',')
    }
}

data class ErroDeRoteiro(val campo: String, val mensagem: String)

object ValidacaoDeRoteiro {
    const val NOME_MAXIMO = 160
    const val ITENS_MAXIMO = 300
    const val OPCOES_MAXIMO = 20

    fun validar(rascunho: RascunhoDeRoteiro): List<ErroDeRoteiro> {
        val erros = mutableListOf<ErroDeRoteiro>()
        if (rascunho.nome.trim().length !in 3..NOME_MAXIMO) {
            erros += ErroDeRoteiro("nome", "O nome do modelo precisa ter de 3 a $NOME_MAXIMO caracteres.")
        }
        if (rascunho.versao < 1 || (rascunho.versao > 1) != (rascunho.substituiVersao != null)) {
            erros += ErroDeRoteiro("versao", "Uma nova versão precisa apontar para o modelo que está substituindo.")
        }
        if (rascunho.itens.size !in 1..ITENS_MAXIMO) {
            erros += ErroDeRoteiro("itens", "Adicione de 1 a $ITENS_MAXIMO itens ao modelo.")
        }
        if (rascunho.itens.map { it.id }.toSet().size != rascunho.itens.size) {
            erros += ErroDeRoteiro("itens", "Há itens repetidos no modelo.")
        }
        val titulosPorBloco = mutableSetOf<Pair<String, String>>()
        rascunho.itens.forEachIndexed { indice, item ->
            val n = indice + 1
            val campo = "item:$indice"
            if (item.bloco.trim().length !in 1..120) {
                erros += ErroDeRoteiro("$campo:bloco", "Informe o bloco do item $n (até 120 caracteres).")
            }
            if (item.titulo.trim().length !in 1..160) {
                erros += ErroDeRoteiro("$campo:titulo", "Informe o título do item $n (até 160 caracteres).")
            } else if (!titulosPorBloco.add(item.bloco.trim().lowercase() to item.titulo.trim().lowercase())) {
                erros += ErroDeRoteiro("$campo:titulo", "O item $n repete um título do mesmo bloco.")
            }
            if (item.texto.trim().length > 2_000) {
                erros += ErroDeRoteiro("$campo:texto", "O texto do item $n pode ter até 2.000 caracteres.")
            }
            if (item.normaReferencia.trim().length > 200) {
                erros += ErroDeRoteiro("$campo:norma", "A norma do item $n pode ter até 200 caracteres.")
            }
            when (item.tipo) {
                TipoDeItem.NUMERO -> {
                    val min = numero(item.minimo)
                    val max = numero(item.maximo)
                    val minInvalido = item.minimo.isNotBlank() && min == null
                    val maxInvalido = item.maximo.isNotBlank() && max == null
                    when {
                        minInvalido || maxInvalido ->
                            erros += ErroDeRoteiro("$campo:faixa", "Os limites do item $n precisam ser números.")
                        min == null && max == null ->
                            erros += ErroDeRoteiro("$campo:faixa", "No item $n, informe o mínimo, o máximo ou os dois.")
                        min != null && max != null && min > max ->
                            erros += ErroDeRoteiro("$campo:faixa", "No item $n, o mínimo não pode passar do máximo.")
                    }
                    if (item.unidade.trim().length > 20) {
                        erros += ErroDeRoteiro("$campo:unidade", "A unidade do item $n pode ter até 20 caracteres.")
                    }
                }
                TipoDeItem.MULTIPLA_ESCOLHA -> {
                    val opcoes = opcoes(item.opcoes)
                    if (opcoes.size !in 2..OPCOES_MAXIMO) {
                        erros += ErroDeRoteiro("$campo:opcoes", "O item $n precisa de 2 a $OPCOES_MAXIMO opções.")
                    } else if (opcoes.map { it.rotulo.lowercase() }.toSet().size != opcoes.size) {
                        erros += ErroDeRoteiro("$campo:opcoes", "As opções do item $n precisam ser diferentes entre si.")
                    } else if (opcoes.any { it.rotulo.length > 80 }) {
                        erros += ErroDeRoteiro("$campo:opcoes", "Cada opção do item $n pode ter até 80 caracteres.")
                    }
                }
                else -> Unit
            }
        }
        // Peso e regras: as mesmas checagens do servidor (item removido, ciclo, peso fora de 1 a 5).
        if (erros.isEmpty()) {
            CondicoesDoRoteiro.problemas(itensDe(rascunho)).forEach { erros += ErroDeRoteiro("regras", it.mensagem) }
        }
        return erros
    }

    /** Converte um rascunho válido. Itens ganham `ordem` contínua na ordem da lista. */
    fun converter(
        rascunho: RascunhoDeRoteiro,
        situacao: SituacaoDoRoteiro = SituacaoDoRoteiro.RASCUNHO
    ): Roteiro? {
        if (validar(rascunho).isNotEmpty()) return null
        return Roteiro(
            id = rascunho.id,
            nome = rascunho.nome.trim(),
            segmento = rascunho.segmento,
            versao = rascunho.versao,
            substituiVersao = rascunho.substituiVersao,
            origemId = rascunho.origemId,
            situacao = situacao,
            itens = itensDe(rascunho)
        )
    }

    private fun itensDe(rascunho: RascunhoDeRoteiro): List<ItemDeRoteiro> =
            rascunho.itens.mapIndexed { indice, item ->
                ItemDeRoteiro(
                    id = item.id,
                    ordem = indice + 1,
                    bloco = item.bloco.trim(),
                    titulo = item.titulo.trim(),
                    texto = item.texto.trim().ifBlank { item.titulo.trim() },
                    exigeFotoQuandoNaoConforme = item.exigeFotoQuandoNaoConforme,
                    gravidadePadrao = item.gravidadePadrao,
                    normaReferencia = item.normaReferencia.trim().ifBlank { null },
                    permiteNaoSeAplica = item.permiteNaoSeAplica,
                    tipo = item.tipo,
                    naoConformeQuandoSim = item.tipo == TipoDeItem.SIM_NAO && item.naoConformeQuandoSim,
                    faixa = if (item.tipo == TipoDeItem.NUMERO) {
                        FaixaNumerica(numero(item.minimo), numero(item.maximo), item.unidade.trim().ifBlank { null })
                    } else null,
                    opcoes = if (item.tipo == TipoDeItem.MULTIPLA_ESCOLHA) opcoes(item.opcoes) else emptyList(),
                    peso = item.peso,
                    critico = item.critico,
                    condicoes = item.condicoes,
                    referencia = item.referencia
                )
            }

    fun opcoes(texto: String): List<OpcaoDeEscolha> = texto.lineSequence()
        .map(String::trim)
        .filter(String::isNotBlank)
        .map { linha ->
            if (linha.endsWith("*")) OpcaoDeEscolha(linha.dropLast(1).trim(), conforme = false)
            else OpcaoDeEscolha(linha, conforme = true)
        }
        .toList()

    private fun numero(texto: String): Double? =
        texto.trim().takeIf(String::isNotEmpty)?.replace(',', '.')?.toDoubleOrNull()?.takeIf { it.isFinite() }
}
