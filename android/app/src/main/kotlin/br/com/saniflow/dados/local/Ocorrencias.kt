package br.com.saniflow.dados.local

import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/**
 * Ocorrência ou reclamação (G8), guardada no aparelho para registrar sem sinal.
 *
 * As datas ficam em milissegundos, como no corpo que sobe e no snapshot. Lotes e
 * notas ficam em JSON: a linha do tempo é montada pelo servidor (com autoria da
 * sessão) e o aparelho só acrescenta a nota pendente até a próxima leitura.
 */
@Entity(tableName = "ocorrencia", indices = [Index("unidadeId")])
data class OcorrenciaEntidade(
    @PrimaryKey val id: String,
    val unidadeId: String,
    val categoria: String,
    val descricao: String,
    val ocorridoEmMillis: Long,
    val registradoEmMillis: Long,
    val autorId: String?,
    val autorNome: String?,
    val situacao: String,
    @ColumnInfo(defaultValue = "[]") val lotesJson: String = "[]",
    @ColumnInfo(defaultValue = "[]") val notasJson: String = "[]",
    val conclusao: String? = null,
    val acaoCorretiva: String? = null,
    val acaoPrazoIso: String? = null,
    val encerradaPorNome: String? = null,
    val encerradaEmMillis: Long? = null,
    @ColumnInfo(defaultValue = "0") val pendente: Boolean = false,
    val versaoNoServidor: Long? = null
)

@Dao
interface OcorrenciaDao {
    @Upsert suspend fun salvar(ocorrencia: OcorrenciaEntidade)

    @Query("SELECT * FROM ocorrencia WHERE unidadeId = :unidadeId ORDER BY ocorridoEmMillis DESC")
    fun daUnidade(unidadeId: String): Flow<List<OcorrenciaEntidade>>

    @Query("SELECT * FROM ocorrencia WHERE id = :id")
    suspend fun buscar(id: String): OcorrenciaEntidade?

    /** Categorias das que ainda não foram encerradas: o «Precisa de atenção» do Início. */
    @Query("SELECT categoria FROM ocorrencia WHERE unidadeId = :unidadeId AND situacao <> 'ENCERRADA'")
    suspend fun categoriasSemEncerramento(unidadeId: String): List<String>

    /** O snapshot é completo: some o que o servidor não manda mais, menos o que ainda vai subir. */
    @Query("DELETE FROM ocorrencia WHERE pendente = 0 AND NOT EXISTS (SELECT 1 FROM alteracao_pendente a WHERE a.entidade = 'OCORRENCIA' AND a.registroId = ocorrencia.id)")
    suspend fun limparConfirmadas()
}
