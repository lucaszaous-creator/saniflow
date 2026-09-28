package br.com.saniflow.dados

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import java.time.Instant

private val Context.armazenamentoDeSessao: DataStore<Preferences> by preferencesDataStore("sessao")

/**
 * Sessão do aparelho.
 *
 * Guarda quem está usando, em qual unidade e quando foi a última sincronização.
 * O token de acesso não fica aqui: credencial vai para o Keystore do Android
 * através de [Credenciais], porque DataStore é texto em disco e um celular de
 * cozinha é perdido, emprestado e roubado com frequência.
 */
class Sessao(private val contexto: Context) {

    private object Chaves {
        val profissionalId = stringPreferencesKey("profissional_id")
        val profissionalNome = stringPreferencesKey("profissional_nome")
        val profissionalRegistro = stringPreferencesKey("profissional_registro")
        val perfil = stringPreferencesKey("perfil")
        val unidadeAtual = stringPreferencesKey("unidade_atual")
        val nomeDaUnidadeAtual = stringPreferencesKey("unidade_atual_nome")
        val ultimaSincronizacao = longPreferencesKey("ultima_sincronizacao")
        val impressoraPadrao = stringPreferencesKey("impressora_padrao")
        val dadosDeDemonstracao = booleanPreferencesKey("dados_de_demonstracao")
        val sessaoDeDemonstracao = booleanPreferencesKey("sessao_de_demonstracao")
        val preparoConcluido = booleanPreferencesKey("preparo_concluido")
    }

    data class Estado(
        val profissionalId: Id?,
        val nome: String,
        val registroProfissional: String?,
        val perfil: Perfil,
        val unidadeAtual: Id?,
        val nomeDaUnidadeAtual: String,
        val ultimaSincronizacao: Instant?,
        val impressoraPadrao: String?,
        val dadosDeDemonstracao: Boolean,
        val emDemonstracao: Boolean,
        val preparoConcluido: Boolean
    ) {
        val autenticado: Boolean get() = profissionalId != null
        val temUnidade: Boolean get() = unidadeAtual != null
    }

    val estado: Flow<Estado> = contexto.armazenamentoDeSessao.data.map { p ->
        Estado(
            profissionalId = p[Chaves.profissionalId]?.let(::Id),
            nome = p[Chaves.profissionalNome].orEmpty(),
            registroProfissional = p[Chaves.profissionalRegistro],
            perfil = p[Chaves.perfil]?.let { runCatching { Perfil.valueOf(it) }.getOrNull() }
                ?: Perfil.EQUIPE_COZINHA,
            unidadeAtual = p[Chaves.unidadeAtual]?.let(::Id),
            nomeDaUnidadeAtual = p[Chaves.nomeDaUnidadeAtual].orEmpty(),
            ultimaSincronizacao = p[Chaves.ultimaSincronizacao]?.let(Instant::ofEpochMilli),
            impressoraPadrao = p[Chaves.impressoraPadrao],
            dadosDeDemonstracao = p[Chaves.dadosDeDemonstracao] ?: false,
            emDemonstracao = p[Chaves.sessaoDeDemonstracao] ?: false,
            preparoConcluido = p[Chaves.preparoConcluido] ?: false
        )
    }

    suspend fun entrar(
        profissionalId: Id,
        nome: String,
        registroProfissional: String?,
        perfil: Perfil,
        emDemonstracao: Boolean = false
    ) {
        contexto.armazenamentoDeSessao.edit { p ->
            p[Chaves.profissionalId] = profissionalId.valor
            p[Chaves.profissionalNome] = nome
            registroProfissional?.let { p[Chaves.profissionalRegistro] = it }
            p[Chaves.perfil] = perfil.name
            p[Chaves.sessaoDeDemonstracao] = emDemonstracao
        }
    }

    /**
     * Marca que a tela de preparo já foi mostrada.
     *
     * Fica em disco e não em memória: insistir na permissão a cada abertura é
     * como um aplicativo ensina a pessoa a tocar em "negar" sem ler. Quem
     * recusou revê o pedido nos ajustes, quando quiser.
     */
    suspend fun concluirPreparo() {
        contexto.armazenamentoDeSessao.edit { it[Chaves.preparoConcluido] = true }
    }

    suspend fun escolherUnidade(unidadeId: Id, nome: String) {
        contexto.armazenamentoDeSessao.edit { p ->
            p[Chaves.unidadeAtual] = unidadeId.valor
            p[Chaves.nomeDaUnidadeAtual] = nome
        }
    }

    suspend fun registrarSincronizacao(em: Instant) {
        contexto.armazenamentoDeSessao.edit { it[Chaves.ultimaSincronizacao] = em.toEpochMilli() }
    }

    suspend fun definirImpressoraPadrao(endereco: String?) {
        contexto.armazenamentoDeSessao.edit { p ->
            if (endereco == null) p.remove(Chaves.impressoraPadrao)
            else p[Chaves.impressoraPadrao] = endereco
        }
    }

    suspend fun marcarDadosDeDemonstracao() {
        contexto.armazenamentoDeSessao.edit { it[Chaves.dadosDeDemonstracao] = true }
    }

    /**
     * Sair não apaga o banco local.
     *
     * Se houver registro de campo ainda não sincronizado, apagar seria destruir
     * evidência que ninguém mais tem. A sessão é limpa, os dados ficam, e a
     * próxima entrada do mesmo profissional reencontra a fila onde parou.
     */
    suspend fun sair() {
        contexto.armazenamentoDeSessao.edit { p ->
            p.remove(Chaves.profissionalId)
            p.remove(Chaves.profissionalNome)
            p.remove(Chaves.profissionalRegistro)
            p.remove(Chaves.perfil)
            p.remove(Chaves.sessaoDeDemonstracao)
            p.remove(Chaves.unidadeAtual)
            p.remove(Chaves.nomeDaUnidadeAtual)
        }
    }
}
