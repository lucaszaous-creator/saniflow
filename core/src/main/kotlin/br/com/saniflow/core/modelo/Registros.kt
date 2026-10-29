package br.com.saniflow.core.modelo

import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.SituacaoDeValidade
import br.com.saniflow.core.validade.ValidadeCalculada
import java.time.Instant
import java.time.LocalDateTime

/**
 * Lote etiquetado. É o registro central do produto: nasce na impressão da
 * etiqueta, entra sozinho no controle de validade e acumula movimentações até a
 * baixa. O QR impresso aponta para o id deste registro.
 */
data class Lote(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val produtoId: Id,
    val nomeDoProduto: String,
    val codigo: String,
    val validade: ValidadeCalculada,
    val quantidade: Double,
    val unidadeDeMedida: String = "un.",
    val localId: Id? = null,
    val nomeDoLocal: String? = null,
    val autoria: Autoria,
    val baixa: BaixaDeLote? = null,
    val etiquetasImpressas: Int = 0
) {
    val ativo: Boolean get() = baixa == null

    fun situacao(agora: LocalDateTime): SituacaoDeValidade =
        SituacaoDeValidade.de(validade.venceEm, agora)

    /** `−1d`, `hoje`, `26d` — o texto do canto direito na lista de validades. */
    fun rotuloDePrazo(agora: LocalDateTime): String {
        val dias = java.time.temporal.ChronoUnit.DAYS.between(
            agora.toLocalDate(),
            validade.venceEm.toLocalDate()
        )
        return when {
            dias < 0 -> "−${-dias}d"
            dias == 0L -> "hoje"
            dias == 1L -> "1d"
            else -> "${dias}d"
        }
    }
}

/** Baixa do lote. Sempre com motivo — é isso que alimenta o relatório de perdas. */
data class BaixaDeLote(
    val motivo: MotivoDeBaixa,
    val quantidade: Double,
    val observacao: String? = null,
    val autoria: Autoria,
    val custoEstimado: Long? = null
)

/** Evento na vida do lote, mostrado na tela de rastreio ao ler o QR. */
data class MovimentoDeLote(
    val id: Id = Id.novo(),
    val loteId: Id,
    val tipo: TipoDeMovimento,
    val detalhe: String? = null,
    val temperatura: Double? = null,
    val autoria: Autoria
)

enum class TipoDeMovimento(val rotulo: String) {
    ETIQUETA_EMITIDA("Etiqueta emitida"),
    ARMAZENADO("Armazenado"),
    TEMPERATURA_CONFERIDA("Temperatura conferida"),
    TRANSFERIDO("Transferido"),
    DESCONGELAMENTO_INICIADO("Descongelamento iniciado"),
    DESCONGELAMENTO_CONCLUIDO("Descongelamento concluído"),
    RESFRIAMENTO_INICIADO("Resfriamento iniciado"),
    RESFRIAMENTO_CONCLUIDO("Resfriamento concluído"),
    REIMPRESSAO("Etiqueta reimpressa"),
    BAIXA("Baixa")
}

/** Uma medição avulsa de equipamento. */
data class MedicaoDeTemperatura(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val equipamentoId: Id,
    val nomeDoEquipamento: String,
    val faixa: FaixaTemperatura,
    val leitura: Double,
    val turno: Turno,
    val autoria: Autoria,
    val acaoCorretiva: AcaoCorretiva? = null
) {
    val dentroDaFaixa: Boolean get() = faixa.contem(leitura)
    val desvio: Boolean get() = !dentroDaFaixa

    /** Um desvio sem ação corretiva registrada é uma pendência aberta da unidade. */
    val pendente: Boolean get() = desvio && acaoCorretiva == null
}

/** O que foi feito diante do desvio. Sem isso o registro do desvio não fecha. */
data class AcaoCorretiva(
    val descricao: String,
    val autoria: Autoria,
    val anexos: List<Anexo> = emptyList()
)

/** Item do roteiro respondido em campo. */
enum class RespostaDeItem(val rotulo: String) {
    CONFORME("Conforme"),
    NAO_CONFORME("Não conforme"),
    NAO_SE_APLICA("N/A"),

    /** Item informativo (texto, foto) respondido: conta como feito, fica fora da nota. */
    REGISTRADO("Registrado")
}

/**
 * Como o item é respondido em campo.
 *
 * Todo tipo termina numa [RespostaDeItem]: o número dentro da faixa vira
 * conforme, a opção marcada carrega se é conforme. Assim a nota, o comparativo e
 * o relatório continuam lendo uma coisa só, qualquer que seja a pergunta.
 */
enum class TipoDeItem(val codigo: String, val rotulo: String) {
    CONFORMIDADE("conformidade", "Conforme / não conforme"),
    SIM_NAO("sim_nao", "Sim / não"),
    NUMERO("numero", "Número com faixa"),
    TEXTO("texto", "Texto"),
    MULTIPLA_ESCOLHA("multipla_escolha", "Múltipla escolha"),
    FOTO("foto", "Foto obrigatória");

    /** Texto e foto registram evidência, mas não entram na nota. */
    val informativo: Boolean get() = this == TEXTO || this == FOTO

    companion object {
        /** Tipo ausente ou desconhecido é lido como conformidade: dado antigo segue válido. */
        fun deCodigo(codigo: String?): TipoDeItem =
            entries.firstOrNull { it.codigo == codigo } ?: CONFORMIDADE
    }
}

/** Limites de um item numérico. Os dois limites entram na faixa. */
data class FaixaNumerica(
    val minimo: Double? = null,
    val maximo: Double? = null,
    val unidade: String? = null
) {
    fun contem(valor: Double): Boolean =
        (minimo == null || valor >= minimo) && (maximo == null || valor <= maximo)

    /** `0 a 5 °C`, `até 5 °C`, `a partir de 74 °C`. */
    fun rotulo(): String {
        fun n(v: Double) = if (v % 1.0 == 0.0) v.toLong().toString() else v.toString().replace('.', ',')
        val sufixo = unidade?.takeIf { it.isNotBlank() }?.let { " $it" }.orEmpty()
        return when {
            minimo != null && maximo != null -> "${n(minimo)} a ${n(maximo)}$sufixo"
            maximo != null -> "até ${n(maximo)}$sufixo"
            minimo != null -> "a partir de ${n(minimo)}$sufixo"
            else -> ""
        }
    }
}

data class OpcaoDeEscolha(val rotulo: String, val conforme: Boolean)

enum class Gravidade(val rotulo: String, val prazoSugeridoEmDias: Int) {
    BAIXA("Baixa", 30),
    MEDIA("Média", 15),
    ALTA("Alta", 3)
}

/** Item de um roteiro de visita. O texto é o que a profissional lê na tela. */
data class ItemDeRoteiro(
    val id: Id = Id.novo(),
    val ordem: Int,
    val bloco: String,
    /** Rótulo curto, o que aparece na lista de itens do checklist. */
    val titulo: String,
    /** Texto normativo completo, lido na tela de item do roteiro. */
    val texto: String,
    val exigeFotoQuandoNaoConforme: Boolean = true,
    val gravidadePadrao: Gravidade = Gravidade.MEDIA,
    val normaReferencia: String? = null,
    val permiteNaoSeAplica: Boolean = true,
    val tipo: TipoDeItem = TipoDeItem.CONFORMIDADE,
    /** Só em [TipoDeItem.SIM_NAO]: `true` quando "sim" é a resposta não conforme. */
    val naoConformeQuandoSim: Boolean = false,
    /** Só em [TipoDeItem.NUMERO]. */
    val faixa: FaixaNumerica? = null,
    /** Só em [TipoDeItem.MULTIPLA_ESCOLHA]. */
    val opcoes: List<OpcaoDeEscolha> = emptyList(),
    /**
     * Peso na nota, de 1 a 5. Modelo sem peso (todas as versões antigas e a
     * RDC 216) vale 1 em todos os itens, e a nota continua a mesma de antes.
     */
    val peso: Int = 1,
    /** Item crítico: não conforme reprova a visita, qualquer que seja o percentual. */
    val critico: Boolean = false,
    /** Regras do item (docs/contrato-modelos-de-visita.md): evidência exigida e sub-itens. */
    val condicoes: List<CondicaoDoItem> = emptyList(),
    /**
     * Orientação para quem responde (G15): como avaliar o item, em texto curto
     * (até [LIMITE_DA_REFERENCIA] caracteres). Opcional; a RDC 216 não tem.
     */
    val referencia: String? = null
) {
    companion object {
        const val LIMITE_DA_REFERENCIA = 500
    }
}

/**
 * Regra declarativa de um item do modelo.
 *
 * Quando a resposta do item for [quando] (conforme ou não conforme), a visita
 * passa a exigir a evidência marcada e mostra os itens de [mostrarItens], que
 * ficam ocultos enquanto nenhuma regra os abre. Item oculto sai da nota como o
 * N/A. Quem avalia é [br.com.saniflow.core.checklist.CondicoesDoRoteiro].
 */
data class CondicaoDoItem(
    val quando: RespostaDeItem,
    val exigirFoto: Boolean = false,
    val exigirComentario: Boolean = false,
    /** Exige um apontamento (não conformidade com responsável e prazo) ligado ao item. */
    val exigirAcao: Boolean = false,
    val mostrarItens: List<Id> = emptyList()
)

enum class SituacaoDoRoteiro(val codigo: String, val rotulo: String) {
    RASCUNHO("rascunho", "Rascunho"),
    PUBLICADO("publicado", "Publicado"),
    ARQUIVADO("arquivado", "Arquivado");

    companion object {
        /** Roteiro antigo, sem situação gravada, já estava em uso: publicado. */
        fun deCodigo(codigo: String?): SituacaoDoRoteiro =
            entries.firstOrNull { it.codigo == codigo } ?: PUBLICADO
    }
}

/**
 * Modelo de visita técnica.
 *
 * Publicado, o modelo não muda: editar cria outra versão, com outro id, que
 * aponta para a anterior em [substituiVersao]. A visita guarda o id da versão que
 * usou, então a nota e o relatório de uma visita antiga não mudam quando o
 * modelo evolui.
 */
data class Roteiro(
    val id: Id = Id.novo(),
    val nome: String,
    val segmento: Segmento?,
    val versao: Int = 1,
    val itens: List<ItemDeRoteiro>,
    val substituiVersao: Id? = null,
    /** Modelo de onde este foi duplicado. Não é versão: a cópia começa nova linhagem. */
    val origemId: Id? = null,
    val situacao: SituacaoDoRoteiro = SituacaoDoRoteiro.PUBLICADO,
    /** Modelo que vem com o produto, como a RDC 216. Ninguém edita. */
    val doSistema: Boolean = false
) {
    val blocos: List<String> get() = itens.sortedBy { it.ordem }.map { it.bloco }.distinct()
    fun itensDoBloco(bloco: String): List<ItemDeRoteiro> =
        itens.filter { it.bloco == bloco }.sortedBy { it.ordem }

    /** Itens que entram na nota: os informativos ficam de fora. */
    val itensAvaliaveis: List<ItemDeRoteiro> get() = itens.filter { !it.tipo.informativo }
}

/** Resposta dada a um item, com evidência. */
data class RespostaDeVisita(
    val itemId: Id,
    val resposta: RespostaDeItem,
    /** Valor bruto dos itens tipados: `sim`, `4.5`, a opção marcada, o texto. */
    val valor: String? = null,
    val comentario: String? = null,
    val anexos: List<Anexo> = emptyList(),
    val respondidoEm: Instant
)

/** Apontamento de não conformidade, com prazo e responsável. */
enum class SituacaoDaAcaoCorretiva(val rotulo: String) {
    PENDENTE("Pendente"),
    EM_ANDAMENTO("Em andamento"),
    EM_VERIFICACAO("Aguardando verificação"),
    CONCLUIDA("Concluída")
}

enum class ResultadoDaEficacia(val rotulo: String) {
    EFICAZ("Eficaz"),
    NAO_EFICAZ("Não eficaz")
}

data class NaoConformidade(
    val id: Id = Id.novo(),
    val visitaId: Id,
    val itemId: Id?,
    val descricao: String,
    val gravidade: Gravidade,
    val prazo: java.time.LocalDate,
    val responsavel: String,
    val anexos: List<Anexo> = emptyList(),
    val abertaEm: Instant,
    val fechadaEm: Instant? = null,
    val evidenciaDeFechamento: List<Anexo> = emptyList(),
    val acaoCorretiva: String? = null,
    val situacaoAcao: SituacaoDaAcaoCorretiva = SituacaoDaAcaoCorretiva.PENDENTE,
    val execucaoDescricao: String? = null,
    val execucaoEm: Instant? = null,
    val resultadoEficacia: ResultadoDaEficacia? = null,
    val verificacaoDescricao: String? = null,
    val verificacaoEm: Instant? = null,
    /**
     * 5W2H do plano de ação (G17), todos opcionais. O quê, quem e quando já são
     * [acaoCorretiva], [responsavel] e [prazo]. Limites e frases em
     * [br.com.saniflow.core.relatorio.Acao5W2H].
     */
    val porQue: String? = null,
    val onde: String? = null,
    val como: String? = null,
    val custoEstimadoCentavos: Long? = null
) {
    val aberta: Boolean get() = fechadaEm == null

    fun atrasada(hoje: java.time.LocalDate): Boolean = aberta && prazo.isBefore(hoje)

    /** Dias até o prazo; negativo quando já passou. */
    fun diasParaOPrazo(hoje: java.time.LocalDate): Long =
        java.time.temporal.ChronoUnit.DAYS.between(hoje, prazo)

    /** `3d`, `7d`, `15d` — a idade do apontamento, como no relatório de visita. */
    fun idadeEmDias(hoje: java.time.LocalDate): Long =
        java.time.temporal.ChronoUnit.DAYS.between(
            abertaEm.atZone(java.time.ZoneId.systemDefault()).toLocalDate(),
            hoje
        )
}

enum class SituacaoDaVisita(val rotulo: String) {
    RASCUNHO("Rascunho"),
    EM_ANDAMENTO("Em andamento"),
    ENCERRADA("Encerrada"),
    SINCRONIZADA("Sincronizada")
}

/**
 * Visita técnica.
 *
 * A visita é travada por profissional: quem abre é dono até encerrar. Isso evita
 * que duas pessoas sem sinal cheguem com versões diferentes da mesma vistoria —
 * o modelo offline-first torna esse conflito possível, e a regra o elimina em
 * vez de tentar mesclar depois.
 */
data class Visita(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val nomeDaUnidade: String,
    val roteiroId: Id,
    val nomeDoRoteiro: String,
    val donoId: Id,
    val iniciadaEm: Instant,
    val encerradaEm: Instant? = null,
    val respostas: Map<Id, RespostaDeVisita> = emptyMap(),
    val naoConformidades: List<NaoConformidade> = emptyList(),
    val assinatura: Assinatura? = null,
    val situacao: SituacaoDaVisita = SituacaoDaVisita.EM_ANDAMENTO,
    val scoreAnterior: Int? = null,
    val roteiroVersao: Int = 1,
    /**
     * Problemas achados fora do roteiro. Aparecem no relatório e podem gerar
     * apontamento, mas não entram na nota: a nota compara visitas do mesmo
     * modelo, e um item que só uma visita tem quebraria a comparação.
     */
    val itensExtras: List<ItemDeRoteiro> = emptyList()
) {
    /** Só o dono escreve. As demais profissionais veem, mas não alteram. */
    fun podeEditar(profissionalId: Id): Boolean =
        situacao != SituacaoDaVisita.ENCERRADA &&
            situacao != SituacaoDaVisita.SINCRONIZADA &&
            donoId == profissionalId
}

/** Etapa longa acompanhada com cronômetro: resfriamento e descongelamento. */
data class Resfriamento(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val loteId: Id?,
    val nomeDoProduto: String,
    val codigoDoLote: String?,
    val iniciadoEm: Instant,
    val temperaturaInicial: Double,
    val temperaturaAlvo: Double = 4.0,
    val limiteEmHoras: Int = 6,
    val leituras: List<LeituraDeResfriamento> = emptyList(),
    val concluidoEm: Instant? = null,
    val autoria: Autoria
)

data class LeituraDeResfriamento(
    val em: Instant,
    val temperatura: Double
)

/** Trabalho de impressão em lote, acompanhado ao vivo na tela e na notificação. */
data class TrabalhoDeImpressao(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val nome: String,
    val impressora: String,
    val itens: List<ItemDeImpressao>,
    val criadoEm: Instant,
    val pausado: Boolean = false,
    val concluidoEm: Instant? = null
) {
    val totalDeEtiquetas: Int get() = itens.sumOf { it.quantidade }
    val emitidas: Int get() = itens.sumOf { it.emitidas }
    val progresso: Float
        get() = if (totalDeEtiquetas == 0) 0f else emitidas.toFloat() / totalDeEtiquetas
    val percentual: Int get() = kotlin.math.round(progresso * 100).toInt()
    val concluido: Boolean get() = emitidas >= totalDeEtiquetas
    val emImpressao: ItemDeImpressao? get() = itens.firstOrNull { it.emitidas in 1..<it.quantidade }
}

data class ItemDeImpressao(
    val id: Id = Id.novo(),
    val loteId: Id,
    val descricao: String,
    val quantidade: Int,
    val emitidas: Int = 0,
    val erro: String? = null
) {
    val situacao: SituacaoDeItemDeImpressao
        get() = when {
            erro != null -> SituacaoDeItemDeImpressao.ERRO
            emitidas >= quantidade -> SituacaoDeItemDeImpressao.CONCLUIDO
            emitidas > 0 -> SituacaoDeItemDeImpressao.IMPRIMINDO
            else -> SituacaoDeItemDeImpressao.NA_FILA
        }
}

enum class SituacaoDeItemDeImpressao(val rotulo: String) {
    NA_FILA("na fila"),
    IMPRIMINDO("imprimindo"),
    CONCLUIDO("concluído"),
    ERRO("erro")
}
