package br.com.saniflow.core.checklist

import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.TipoDeItem
import br.com.saniflow.core.modelo.Visita

/**
 * Score de conformidade da visita.
 *
 * Itens marcados como N/A saem do denominador: uma cozinha sem forno não pode
 * ser penalizada por não ter registro de forno. O score é conformes sobre
 * conformes mais não conformes, arredondado ao inteiro mais próximo.
 */
data class ScoreDeConformidade(
    val conformes: Int,
    val naoConformes: Int,
    val naoSeAplica: Int,
    val naoRespondidos: Int,
    /** Itens informativos respondidos (texto, foto): feitos, mas fora da nota. */
    val registrados: Int = 0,
    /** Soma dos pesos dos itens conformes. Sem peso no modelo, é o próprio número de conformes. */
    val pontosConformes: Int = conformes,
    /** Soma dos pesos dos itens não conformes. */
    val pontosNaoConformes: Int = naoConformes,
    /** Itens críticos respondidos como não conformes: cada um reprova a visita. */
    val itensCriticosReprovados: List<ItemDeRoteiro> = emptyList(),
    /** Sub-itens que nenhuma regra abriu: fora da nota e do total, como se não existissem. */
    val ocultos: Int = 0
) {
    /** Itens que entram na conta. */
    val avaliados: Int get() = conformes + naoConformes

    val total: Int get() = conformes + naoConformes + naoSeAplica + naoRespondidos + registrados

    /** Itens já respondidos, de qualquer forma — o `34 de 48` da tela de checklist. */
    val respondidos: Int get() = conformes + naoConformes + naoSeAplica + registrados

    val completo: Boolean get() = naoRespondidos == 0

    /**
     * Percentual inteiro de 0 a 100, ponderado pelo peso de cada item. Com todos
     * os pesos em 1 é conformes sobre avaliados, a conta de sempre. Roteiro sem
     * item avaliável devolve 100.
     */
    val percentual: Int
        get() {
            val pontos = pontosConformes + pontosNaoConformes
            return if (avaliados == 0 || pontos == 0) 100 else kotlin.math.round(pontosConformes * 100.0 / pontos).toInt()
        }

    /** Algum item avaliado tem peso diferente de 1: a tela diz que a nota é ponderada. */
    val ponderado: Boolean get() = pontosConformes != conformes || pontosNaoConformes != naoConformes

    val reprovadaPorItemCritico: Boolean get() = itensCriticosReprovados.isNotEmpty()

    /** Item crítico não conforme leva a faixa a Crítica, qualquer que seja o percentual. */
    val faixa: FaixaDeConformidade
        get() = if (reprovadaPorItemCritico) FaixaDeConformidade.CRITICA else FaixaDeConformidade.de(percentual)

    /** `Reprovada por item crítico: Potabilidade da água, Temperatura de conservação`. */
    fun motivoDaReprovacao(): String? =
        if (!reprovadaPorItemCritico) null
        else "Reprovada por item crítico: " + itensCriticosReprovados.joinToString(", ") { it.titulo }

    /** Diferença em pontos contra a visita anterior: `+14 pontos`. */
    fun variacaoContra(scoreAnterior: Int?): Int? = scoreAnterior?.let { percentual - it }

    companion object {
        fun de(visita: Visita, roteiro: Roteiro): ScoreDeConformidade =
            de(roteiro.itens, visita.respostas.mapValues { it.value.resposta })

        /**
         * Nota com peso, item crítico e regras. Sub-item oculto sai da conta; o
         * resto segue a regra de sempre (N/A fora do denominador, informativo
         * fora da nota).
         */
        fun de(itens: List<ItemDeRoteiro>, respostas: Map<Id, RespostaDeItem>): ScoreDeConformidade =
            de(itens, respostas, CondicoesDoRoteiro.avaliar(itens, respostas))

        /** Para um recorte do modelo (um bloco), com a avaliação feita sobre o modelo inteiro. */
        fun de(
            itens: List<ItemDeRoteiro>,
            respostas: Map<Id, RespostaDeItem>,
            avaliacao: CondicoesDoRoteiro.Avaliacao
        ): ScoreDeConformidade {
            var conformes = 0
            var naoConformes = 0
            var naoSeAplica = 0
            var naoRespondidos = 0
            var registrados = 0
            var pontosConformes = 0
            var pontosNaoConformes = 0
            var ocultos = 0
            val criticos = mutableListOf<ItemDeRoteiro>()
            for (item in itens.sortedBy { it.ordem }) {
                if (!avaliacao.visivel(item.id)) { ocultos++; continue }
                val peso = item.peso.coerceIn(CondicoesDoRoteiro.PESO_MINIMO, CondicoesDoRoteiro.PESO_MAXIMO)
                when (respostas[item.id]) {
                    RespostaDeItem.CONFORME -> { conformes++; pontosConformes += peso }
                    RespostaDeItem.NAO_CONFORME -> {
                        naoConformes++; pontosNaoConformes += peso
                        if (item.critico) criticos += item
                    }
                    RespostaDeItem.NAO_SE_APLICA -> naoSeAplica++
                    RespostaDeItem.REGISTRADO -> registrados++
                    null -> naoRespondidos++
                }
            }
            return ScoreDeConformidade(
                conformes, naoConformes, naoSeAplica, naoRespondidos, registrados,
                pontosConformes, pontosNaoConformes, criticos, ocultos
            )
        }

        fun de(respostas: Collection<RespostaDeItem?>): ScoreDeConformidade {
            var conformes = 0
            var naoConformes = 0
            var naoSeAplica = 0
            var naoRespondidos = 0
            var registrados = 0
            for (r in respostas) when (r) {
                RespostaDeItem.CONFORME -> conformes++
                RespostaDeItem.NAO_CONFORME -> naoConformes++
                RespostaDeItem.NAO_SE_APLICA -> naoSeAplica++
                RespostaDeItem.REGISTRADO -> registrados++
                null -> naoRespondidos++
            }
            return ScoreDeConformidade(conformes, naoConformes, naoSeAplica, naoRespondidos, registrados)
        }
    }
}

/** Faixa de risco da unidade, usada para ordenar a lista "unidades que exigem atenção". */
enum class FaixaDeConformidade(val rotulo: String) {
    CRITICA("Crítica"),
    ATENCAO("Atenção"),
    ADEQUADA("Adequada"),
    EXCELENTE("Excelente");

    companion object {
        fun de(percentual: Int): FaixaDeConformidade = when {
            percentual < 70 -> CRITICA
            percentual < 85 -> ATENCAO
            percentual < 95 -> ADEQUADA
            else -> EXCELENTE
        }
    }
}

/**
 * Regra de bloqueio de encerramento.
 *
 * Encerrar a visita gera o PDF que vai para o cliente. Deixar item sem resposta
 * ou não conformidade sem prazo transformaria o relatório em documento frágil,
 * então o encerramento é barrado até que o essencial esteja preenchido.
 */
object EncerramentoDaVisita {

    data class Pendencia(val itemId: Id?, val descricao: String)

    fun pendenciasPara(visita: Visita, roteiro: Roteiro): List<Pendencia> {
        val pendencias = mutableListOf<Pendencia>()
        // Sub-item que nenhuma regra abriu não aparece na visita nem pede resposta.
        val avaliacao = CondicoesDoRoteiro.avaliar(roteiro.itens, visita.respostas.mapValues { it.value.resposta })
        val itens = roteiro.itens.filter { avaliacao.visivel(it.id) } + visita.itensExtras

        itens
            .filter { visita.respostas[it.id] == null }
            .forEach { pendencias += Pendencia(it.id, "Item sem resposta: ${it.texto.take(60)}") }

        itens.forEach { item ->
            val resposta = visita.respostas[item.id] ?: return@forEach
            var semFoto = false
            if (resposta.resposta == RespostaDeItem.NAO_CONFORME &&
                item.exigeFotoQuandoNaoConforme &&
                resposta.anexos.isEmpty()
            ) {
                semFoto = true
                pendencias += Pendencia(item.id, "Não conformidade sem foto: ${item.texto.take(60)}")
            }
            if (item.tipo == TipoDeItem.FOTO &&
                resposta.resposta == RespostaDeItem.REGISTRADO &&
                resposta.anexos.isEmpty()
            ) {
                pendencias += Pendencia(item.id, "Item de foto sem foto: ${item.texto.take(60)}")
            }
            // Evidência pedida pelas regras do modelo para a resposta dada.
            val exige = avaliacao.exigenciasDe(item.id)
            if (exige.foto && !semFoto && resposta.anexos.isEmpty()) {
                pendencias += Pendencia(item.id, "Foto exigida pela regra do item: ${item.titulo.take(60)}")
            }
            if (exige.comentario && resposta.comentario.isNullOrBlank()) {
                pendencias += Pendencia(item.id, "Comentário exigido pela regra do item: ${item.titulo.take(60)}")
            }
            if (exige.acao && visita.naoConformidades.none { it.itemId == item.id }) {
                pendencias += Pendencia(item.id, "Apontamento exigido pela regra do item: ${item.titulo.take(60)}")
            }
        }

        visita.naoConformidades
            .filter { it.responsavel.isBlank() }
            .forEach { pendencias += Pendencia(it.itemId, "Apontamento sem responsável: ${it.descricao.take(60)}") }

        if (visita.assinatura == null) {
            pendencias += Pendencia(null, "Assinatura do responsável do estabelecimento não coletada")
        }

        return pendencias
    }

    fun podeEncerrar(visita: Visita, roteiro: Roteiro): Boolean =
        pendenciasPara(visita, roteiro).isEmpty()

    /** Prazo sugerido para o apontamento, a partir da gravidade escolhida. */
    fun prazoSugerido(gravidade: Gravidade, hoje: java.time.LocalDate): java.time.LocalDate =
        hoje.plusDays(gravidade.prazoSugeridoEmDias.toLong())
}
