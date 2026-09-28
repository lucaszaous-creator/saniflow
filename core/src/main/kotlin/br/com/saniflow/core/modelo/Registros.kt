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
    NAO_SE_APLICA("N/A")
}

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
    val permiteNaoSeAplica: Boolean = true
)

/** Roteiro configurável por tipo de estabelecimento. */
data class Roteiro(
    val id: Id = Id.novo(),
    val nome: String,
    val segmento: Segmento?,
    val versao: Int = 1,
    val itens: List<ItemDeRoteiro>
) {
    val blocos: List<String> get() = itens.map { it.bloco }.distinct()
    fun itensDoBloco(bloco: String): List<ItemDeRoteiro> =
        itens.filter { it.bloco == bloco }.sortedBy { it.ordem }
}

/** Resposta dada a um item, com evidência. */
data class RespostaDeVisita(
    val itemId: Id,
    val resposta: RespostaDeItem,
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
    val verificacaoEm: Instant? = null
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
    val scoreAnterior: Int? = null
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
