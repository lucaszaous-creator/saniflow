package br.com.saniflow.dados.local

import androidx.room.Entity
import androidx.room.ColumnInfo
import androidx.room.Index
import androidx.room.PrimaryKey
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime

/** Versão confirmada do corpo que foi importado, compartilhada por todos os módulos. */
@Entity(tableName = "versao_de_registro", primaryKeys = ["entidade", "registroId"])
data class VersaoDeRegistroEntidade(val entidade: String, val registroId: String, val versao: Long)

/** Cópia imutável do PDF emitido; permanece local mesmo após importar snapshots. */
@Entity(tableName = "relatorio_arquivado")
data class RelatorioArquivadoEntidade(
    @PrimaryKey val visitaId: String,
    val unidadeId: String,
    val profissionalId: String,
    val caminho: String,
    val sha256: String
)

/**
 * Tabelas do banco local.
 *
 * O banco do aparelho não é cache: é a fonte da verdade enquanto não há sinal.
 * Tudo o que a equipe registra em campo nasce aqui, com id gerado no aparelho, e
 * sobe depois. Por isso nenhuma tabela depende de id atribuído pelo servidor —
 * a chave é a mesma nos dois lados.
 *
 * Toda tabela de registro guarda `atualizadoEm` e `pendente`: a primeira resolve
 * ordem, a segunda diz o que ainda não subiu. Sem esse par a tela não consegue
 * mostrar honestamente o que está e o que não está no servidor.
 */

@Entity(tableName = "unidade")
data class UnidadeEntidade(
    @PrimaryKey val id: String,
    val nome: String,
    val segmento: String,
    val cnpj: String?,
    val endereco: String?,
    val municipio: String?,
    val uf: String?,
    val responsavelLocal: String?,
    val ativa: Boolean = true,
    val atualizadoEm: Instant,
    @ColumnInfo(defaultValue = "'America/Sao_Paulo'") val timeZone: String = "America/Sao_Paulo"
)

@Entity(tableName = "profissional")
data class ProfissionalEntidade(
    @PrimaryKey val id: String,
    val nome: String,
    val email: String,
    val perfil: String,
    val registroProfissional: String?,
    val unidades: List<String>,
    val modulos: List<String>,
    @androidx.room.ColumnInfo(defaultValue = "'{}'") val modulosPorUnidade: String = "{}",
    val ativo: Boolean = true,
    val atualizadoEm: Instant
)

@Entity(
    tableName = "produto",
    indices = [Index("unidadeId")]
)
data class ProdutoEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val nome: String,
    val categoria: String?,
    /** Regras de validade por conservação, serializadas em JSON. */
    val regrasJson: String,
    val fichaTecnicaId: String?,
    val ativo: Boolean = true,
    val atualizadoEm: Instant,
    val pendente: Boolean = false
)

@Entity(
    tableName = "equipamento",
    indices = [Index("unidadeId")]
)
data class EquipamentoEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val nome: String,
    val minimo: Double?,
    val maximo: Double?,
    val turnos: List<String>,
    val ativo: Boolean = true,
    val atualizadoEm: Instant
)

@Entity(
    tableName = "local_armazenamento",
    indices = [Index("unidadeId")]
)
data class LocalEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val nome: String,
    val equipamentoId: String?,
    val prateleira: String?
)

@Entity(
    tableName = "lote",
    indices = [Index("unidadeId"), Index("venceEm"), Index("produtoId")]
)
data class LoteEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val produtoId: String,
    val nomeDoProduto: String,
    val codigo: String,
    val manipuladoEm: LocalDateTime,
    val venceEm: LocalDateTime,
    val conservacao: String,
    /** Regra aplicada no momento da etiquetagem, guardada para o lote seguir explicável. */
    val regraJson: String,
    val regraSugerida: Boolean,
    val quantidade: Double,
    val unidadeDeMedida: String,
    val localId: String?,
    val nomeDoLocal: String?,
    val autorId: String,
    val autorNome: String,
    val autorRegistro: String?,
    val criadoEm: Instant,
    val etiquetasImpressas: Int = 0,
    val baixaMotivo: String? = null,
    val baixaQuantidade: Double? = null,
    val baixaObservacao: String? = null,
    val baixaCustoEstimado: Long? = null,
    val baixaEm: Instant? = null,
    val baixaAutorId: String? = null,
    val baixaAutorNome: String? = null,
    val baixaAutorRegistro: String? = null,
    /** Degraus de alerta já disparados: evita repetir o aviso a cada abertura. */
    val alertasEnviados: List<String> = emptyList(),
    val pendente: Boolean = true,
    val reservaId: String? = null,
    val timeZone: String? = null
)

@Entity(
    tableName = "movimento_de_lote",
    indices = [Index("loteId")]
)
data class MovimentoEntidade(
    @PrimaryKey val id: String,
    val loteId: String,
    val tipo: String,
    val detalhe: String?,
    val temperatura: Double?,
    val autorId: String,
    val autorNome: String,
    val em: Instant,
    val latitude: Double?,
    val longitude: Double?,
    val pendente: Boolean = true
)

@Entity(
    tableName = "medicao",
    indices = [Index("unidadeId"), Index("equipamentoId"), Index("em")]
)
data class MedicaoEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val equipamentoId: String,
    val nomeDoEquipamento: String,
    val minimo: Double?,
    val maximo: Double?,
    val leitura: Double,
    val turno: String,
    val autorId: String,
    val autorNome: String,
    val autorRegistro: String?,
    val em: Instant,
    val acaoCorretiva: String? = null,
    val acaoCorretivaEm: Instant? = null,
    val acaoAutorId: String? = null,
    val acaoAutorNome: String? = null,
    val acaoAutorRegistro: String? = null,
    val pendente: Boolean = true
)

@Entity(
    tableName = "resfriamento",
    indices = [Index("unidadeId")]
)
data class ResfriamentoEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val loteId: String?,
    val nomeDoProduto: String,
    val codigoDoLote: String?,
    val iniciadoEm: Instant,
    val temperaturaInicial: Double,
    val temperaturaAlvo: Double,
    val limiteEmHoras: Int,
    /** Leituras em JSON: a sequência é o dado e nunca é colapsada. */
    val leiturasJson: String,
    val concluidoEm: Instant?,
    val autorId: String,
    val autorNome: String,
    val pendente: Boolean = true
)

@Entity(
    tableName = "roteiro"
)
data class RoteiroEntidade(
    @PrimaryKey val id: String,
    val nome: String,
    val segmento: String?,
    val versao: Int,
    /** Itens no formato do contrato (`tipo`, `faixa`, `opcoes`), o mesmo do envio. */
    val itensJson: String,
    val atualizadoEm: Instant,
    /** Código do contrato: `rascunho`, `publicado` ou `arquivado`. */
    @ColumnInfo(defaultValue = "'publicado'") val situacao: String = "publicado",
    val substituiVersao: String? = null,
    val origemId: String? = null,
    @ColumnInfo(defaultValue = "0") val doSistema: Boolean = false,
    @ColumnInfo(defaultValue = "0") val pendente: Boolean = false,
    val versaoNoServidor: Long? = null
)

@Entity(
    tableName = "visita",
    indices = [Index("unidadeId"), Index("iniciadaEm")]
)
data class VisitaEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val nomeDaUnidade: String,
    val roteiroId: String,
    val nomeDoRoteiro: String,
    /** Dono da visita: quem abre é dono até encerrar. */
    val donoId: String,
    val iniciadaEm: Instant,
    val encerradaEm: Instant?,
    val situacao: String,
    val scoreAnterior: Int?,
    val assinaturaNome: String? = null,
    val assinaturaCargo: String? = null,
    val assinaturaArquivo: String? = null,
    val assinaturaEm: Instant? = null,
    val pendente: Boolean = true,
    /** Versão do modelo usada, só para exibição: o id já aponta a versão exata. */
    @ColumnInfo(defaultValue = "1") val roteiroVersao: Int = 1,
    /** Itens extras da visita, no mesmo formato JSON dos itens de modelo. */
    @ColumnInfo(defaultValue = "'[]'") val itensExtrasJson: String = "[]"
)

@Entity(
    tableName = "resposta_de_visita",
    primaryKeys = ["visitaId", "itemId"],
    indices = [Index("visitaId")]
)
data class RespostaEntidade(
    val visitaId: String,
    val itemId: String,
    val resposta: String,
    val comentario: String?,
    val anexos: List<String>,
    val respondidoEm: Instant,
    val pendente: Boolean = true,
    /** Valor bruto de item tipado: `sim`, `4.5`, a opção marcada, o texto. */
    val valor: String? = null
)

@Entity(
    tableName = "nao_conformidade",
    indices = [Index("visitaId"), Index("prazo")]
)
data class NaoConformidadeEntidade(
    @PrimaryKey val id: String,
    val visitaId: String,
    val unidadeId: String,
    val itemId: String?,
    val descricao: String,
    val gravidade: String,
    val prazo: LocalDate,
    val responsavel: String,
    val anexos: List<String>,
    val abertaEm: Instant,
    val fechadaEm: Instant?,
    val pendente: Boolean = true,
    val acaoCorretiva: String? = null,
    val situacaoAcao: String? = null,
    val execucaoDescricao: String? = null,
    val execucaoEm: Instant? = null,
    val resultadoEficacia: String? = null,
    val verificacaoDescricao: String? = null,
    val verificacaoEm: Instant? = null,
    /** Última versão confirmada pelo servidor para detectar edição concorrente. */
    val versaoNoServidor: Long? = null,
    /** 5W2H do plano de ação (G17), opcionais; migração 16 → 17. */
    val porQue: String? = null,
    val onde: String? = null,
    val como: String? = null,
    val custoEstimadoCentavos: Long? = null
)

@Entity(
    tableName = "anexo",
    indices = [Index("enviado")]
)
data class AnexoEntidade(
    @PrimaryKey val id: String,
    val caminhoLocal: String,
    val tipo: String,
    val capturadoEm: Instant,
    val latitude: Double?,
    val longitude: Double?,
    val precisao: Double?,
    val enviado: Boolean = false,
    val urlRemota: String? = null,
    val unidadeId: String? = null,
    val visitaId: String? = null,
    val sha256: String? = null
)

@Entity(
    tableName = "documento",
    indices = [Index("unidadeId"), Index("venceEm")]
)
data class DocumentoEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val titulo: String,
    val tipo: String,
    val versao: Int,
    val emitidoEm: LocalDate,
    val venceEm: LocalDate?,
    val anexoId: String?,
    val substituiVersao: String?,
    val atualizadoEm: Instant,
    val arquivoCaminho: String? = null
)

@Entity(
    tableName = "compromisso",
    indices = [Index("quando"), Index("profissionalId")]
)
data class CompromissoEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val nomeDaUnidade: String,
    val profissionalId: String,
    val quando: LocalDateTime,
    val duracaoEmMinutos: Int,
    val tipo: String,
    val situacao: String,
    val observacao: String?,
    val atualizadoEm: Instant,
    @androidx.room.ColumnInfo(defaultValue = "0") val pendente: Boolean = false,
    val versaoNoServidor: Long? = null
)

@Entity(tableName = "insumo")
data class InsumoEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val nome: String,
    val precoCentavos: Long,
    val precoPorQuantidade: Double,
    val precoPorUnidade: String,
    val composicaoJson: String,
    val densidade: Double,
    val alergenicos: List<String>,
    val podeConter: List<String>,
    val origemDaComposicao: String,
    val referenciaDaComposicao: String?,
    val transgenico: Boolean,
    val atualizadoEm: Instant,
    val pendente: Boolean = false,
    val versaoNoServidor: Long? = null,
    /** Arquivado some das listas de escolha, mas continua legível onde foi usado. */
    @ColumnInfo(defaultValue = "0") val arquivado: Boolean = false
)

@Entity(
    tableName = "ficha_tecnica",
    indices = [Index("unidadeId")]
)
data class FichaEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val nome: String,
    val tipo: String?,
    val versao: Int,
    val porcoes: Int,
    val rendimentoValor: Double,
    val rendimentoUnidade: String,
    val tempoDePreparoEmMinutos: Int?,
    val conservacao: String,
    val validadeEmDias: Int?,
    val ingredientesJson: String,
    val modoDePreparoJson: String,
    val utensilios: List<String>,
    val substituiVersao: String?,
    val atualizadaEm: Instant,
    val pendente: Boolean = false,
    val produtoId: String? = null,
    val versaoNoServidor: Long? = null,
    @ColumnInfo(defaultValue = "0") val arquivado: Boolean = false
)

@Entity(tableName = "impressora")
data class ImpressoraEntidade(
    @PrimaryKey val endereco: String,
    val nome: String,
    val fabricante: String,
    val modelo: String,
    val dialeto: String,
    val pontosPorMilimetro: Int,
    val larguraMaximaEmMm: Int,
    val transporte: String,
    val padrao: Boolean = false,
    val ultimoUsoEm: Instant?
)

@Entity(
    tableName = "trabalho_de_impressao",
    indices = [Index("unidadeId")]
)
data class TrabalhoDeImpressaoEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val nome: String,
    val impressora: String,
    val criadoEm: Instant,
    val pausado: Boolean = false,
    val concluidoEm: Instant? = null
)

@Entity(
    tableName = "item_de_impressao",
    indices = [Index("trabalhoId")]
)
data class ItemDeImpressaoEntidade(
    @PrimaryKey val id: String,
    val trabalhoId: String,
    val loteId: String,
    val descricao: String,
    val quantidade: Int,
    val emitidas: Int = 0,
    val ordem: Int,
    val erro: String? = null,
    /** Motivo da reimpressão (MotivoDeReimpressao); nulo na primeira etiqueta do lote. */
    val motivo: String? = null,
    /** Tamanho da etiqueta (FormatoDeEtiqueta); nulo nas filas antigas, que eram 60 × 40. */
    val formato: String? = null
)

/**
 * Fila de saída.
 *
 * Uma linha por alteração, com o corpo já serializado. Guardar o corpo em vez de
 * reler o registro na hora do envio é o que permite subir a sequência real de
 * edições feitas sem sinal, e não só o estado final.
 */
@Entity(
    tableName = "alteracao_pendente",
    indices = [Index("entidade"), Index("criadaEm")]
)
data class AlteracaoPendenteEntidade(
    @PrimaryKey val id: String,
    val entidade: String,
    val registroId: String,
    val tipo: String,
    val corpo: String,
    val criadaEm: Instant,
    val autorId: String,
    val autorNome: String,
    val tentativas: Int = 0,
    val ultimaTentativaEm: Instant? = null,
    val ultimoErro: String? = null,
    val versaoBase: Long? = null
)

/**
 * Trilha de auditoria local.
 *
 * Não existe DAO de exclusão para esta tabela. A ausência é deliberada: uma
 * trilha que pode ser apagada não vale como evidência, e é evidência que o
 * cliente está comprando.
 */
@Entity(
    tableName = "evento_de_trilha",
    indices = [Index("registroId"), Index("registradoEm"), Index("unidadeId")]
)
data class EventoDeTrilhaEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String?,
    val entidade: String,
    val registroId: String,
    val acao: String,
    val descricao: String,
    val autorId: String,
    val autorNome: String,
    val autorRegistro: String?,
    val latitude: Double?,
    val longitude: Double?,
    val valorAnterior: String?,
    val valorNovo: String?,
    val corrigeEvento: String?,
    val registradoEm: Instant,
    val pendente: Boolean = true
)

/** Faixa de sequencial de lote reservada para este aparelho no dia. */
@Entity(tableName = "faixa_de_sequencial")
data class FaixaDeSequencialEntidade(
    @PrimaryKey val chave: String,
    val unidadeId: String,
    val data: LocalDate,
    val inicio: Int,
    val fim: Int,
    val proximo: Int,
    val reservaId: String? = null,
    val requestId: String? = null,
    val deviceId: String? = null,
    val timeZone: String? = null
)
