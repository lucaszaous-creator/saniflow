package br.com.saniflow.dados.repositorio

import androidx.room.withTransaction
import br.com.saniflow.core.cadastro.RascunhoDeRoteiro
import br.com.saniflow.core.cadastro.ValidacaoDeRoteiro
import br.com.saniflow.core.checklist.ModelosDeVisita
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.RoteiroJson
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.local.paraEntidade
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant

/**
 * Regras de gravação de modelo, sem banco: a tela e os testes usam as mesmas.
 *
 * Repetem o que o servidor confere (`ROTEIRO_PUBLICADO_IMUTAVEL`,
 * `ROTEIRO_VERSAO_INVALIDA`) para que o aparelho não enfileire uma alteração
 * que vai voltar recusada dias depois, quando ninguém lembra mais dela.
 */
object RegrasDeModelo {

    /** Devolve a frase da recusa, ou `null` quando a gravação pode seguir. */
    fun conferirGravacao(rascunho: RascunhoDeRoteiro, anterior: Roteiro?, todos: List<Roteiro>): String? {
        if (anterior != null) {
            if (anterior.doSistema) return "O modelo do sistema não pode ser alterado. Use Duplicar para partir dele."
            if (!ModelosDeVisita.podeEditarItens(anterior)) {
                return "Modelo publicado não muda. Crie uma nova versão para alterar os itens."
            }
            if (anterior.versao != rascunho.versao || anterior.substituiVersao != rascunho.substituiVersao) {
                return "A versão do rascunho não corresponde à gravada. Abra o modelo novamente."
            }
            return null
        }
        val substitui = rascunho.substituiVersao ?: return if (rascunho.versao == 1) null
            else "Uma nova versão precisa apontar para o modelo que está substituindo."
        val origem = todos.firstOrNull { it.id == substitui }
            ?: return "A versão anterior não está disponível neste aparelho. Sincronize e tente novamente."
        if (origem.versao + 1 != rascunho.versao) return "A versão anterior não corresponde à revisão informada."
        if (!ModelosDeVisita.podeCriarNovaVersao(origem, todos)) {
            return "Só a versão publicada mais recente do modelo pode ganhar uma nova versão."
        }
        return null
    }

    fun conferirMudanca(roteiro: Roteiro, para: SituacaoDoRoteiro): String? = when {
        roteiro.doSistema -> "O modelo do sistema não pode ser alterado."
        ModelosDeVisita.podeMudar(roteiro, para) -> null
        else -> "Um modelo ${roteiro.situacao.rotulo.lowercase()} não pode passar para ${para.rotulo.lowercase()}."
    }
}

/**
 * Modelos de visita técnica.
 *
 * O modelo vale para a organização inteira, então não pede módulo de unidade:
 * pede o perfil técnico, a mesma regra das fichas. Gravar entra na trilha e na
 * fila de saída com o corpo do contrato, igual ao que o portal manda.
 */
class RepositorioDeModelos(
    private val banco: BancoLocal,
    private val cadastroDao: CadastroDao,
    private val auditoria: Auditoria,
    private val permissaoDeEscrita: PermissaoDeEscrita
) {

    sealed interface Resultado {
        data class Salvo(val roteiro: Roteiro) : Resultado
        data object SemPermissao : Resultado
        data class Invalido(val mensagens: List<String>) : Resultado
    }

    fun todos(): Flow<List<Roteiro>> = cadastroDao.roteiros().map { linhas -> linhas.mapNotNull { it.paraDominio() } }

    /** Uma linha por modelo, na versão mais recente: a lista de gestão. */
    fun atuais(): Flow<List<Roteiro>> = todos().map { ModelosDeVisita.atuais(it) }

    /** Os modelos que podem abrir uma visita. */
    fun vigentes(): Flow<List<Roteiro>> = todos().map { ModelosDeVisita.vigentes(it) }

    suspend fun todosAgora(): List<Roteiro> = cadastroDao.roteirosAgora().mapNotNull { it.paraDominio() }

    suspend fun modelo(id: Id): Roteiro? = cadastroDao.roteiro(id.valor)?.paraDominio()

    /** Alteração do modelo ainda na fila: a tela avisa em vez de prometer o que o servidor não viu. */
    suspend fun aguardaEnvio(id: Id): Boolean = cadastroDao.roteiro(id.valor)?.pendente == true

    /**
     * Grava um rascunho, novo ou existente, ou publica direto.
     *
     * Rascunho já salvo continua com o mesmo id; nova versão e cópia nascem com
     * id próprio, como pede o contrato.
     */
    suspend fun salvar(
        rascunho: RascunhoDeRoteiro,
        publicar: Boolean,
        autoria: Autoria,
        perfil: Perfil,
        unidadeId: Id?,
        em: Instant = autoria.em
    ): Resultado {
        if (!permissaoDeEscrita.permiteCadastroTecnico() || !perfil.veCusto) return Resultado.SemPermissao
        val erros = ValidacaoDeRoteiro.validar(rascunho)
        if (erros.isNotEmpty()) return Resultado.Invalido(erros.map { it.mensagem })
        val situacao = if (publicar) SituacaoDoRoteiro.PUBLICADO else SituacaoDoRoteiro.RASCUNHO
        val roteiro = ValidacaoDeRoteiro.converter(rascunho, situacao)
            ?: return Resultado.Invalido(listOf("Não foi possível montar o modelo."))

        return banco.withTransaction {
            val linhaAnterior = cadastroDao.roteiro(roteiro.id.valor)
            val anterior = linhaAnterior?.paraDominio()
            if (linhaAnterior != null && anterior == null) {
                return@withTransaction Resultado.Invalido(listOf("O modelo gravado neste aparelho está ilegível. Sincronize antes de editar."))
            }
            RegrasDeModelo.conferirGravacao(rascunho, anterior, todosAgora())?.let {
                return@withTransaction Resultado.Invalido(listOf(it))
            }
            cadastroDao.salvarRoteiros(listOf(roteiro.paraEntidade(em, pendente = true, versaoNoServidor = linhaAnterior?.versaoNoServidor)))
            val criacao = anterior == null
            auditoria.registrar(
                entidade = Entidade.ROTEIRO,
                registroId = roteiro.id,
                tipo = if (criacao) TipoDeAlteracao.CRIACAO else TipoDeAlteracao.ATUALIZACAO,
                acao = if (criacao) AcaoDeTrilha.CRIACAO else AcaoDeTrilha.ALTERACAO,
                descricao = when {
                    roteiro.versao > 1 && criacao -> "Nova versão do modelo de visita: ${roteiro.nome} · versão ${roteiro.versao}"
                    criacao -> "Modelo de visita criado: ${roteiro.nome}"
                    else -> "Modelo de visita alterado: ${roteiro.nome}"
                },
                corpo = corpoParaEnvio(roteiro, unidadeId),
                autoria = autoria,
                unidadeId = unidadeId,
                valorAnterior = anterior?.let(::descrever),
                valorNovo = descrever(roteiro),
                versaoBase = linhaAnterior?.versaoNoServidor ?: if (criacao) 0 else null
            )
            Resultado.Salvo(roteiro)
        }
    }

    /** Publicar, arquivar ou desarquivar. Itens e nome não mudam aqui. */
    suspend fun mudarSituacao(
        id: Id,
        para: SituacaoDoRoteiro,
        autoria: Autoria,
        perfil: Perfil,
        unidadeId: Id?
    ): Resultado {
        if (!permissaoDeEscrita.permiteCadastroTecnico() || !perfil.veCusto) return Resultado.SemPermissao
        return banco.withTransaction {
            val linha = cadastroDao.roteiro(id.valor)
                ?: return@withTransaction Resultado.Invalido(listOf("Este modelo não está mais disponível neste aparelho."))
            val atual = linha.paraDominio()
                ?: return@withTransaction Resultado.Invalido(listOf("O modelo gravado neste aparelho está ilegível. Sincronize antes de alterar."))
            RegrasDeModelo.conferirMudanca(atual, para)?.let { return@withTransaction Resultado.Invalido(listOf(it)) }
            val novo = atual.copy(situacao = para)
            cadastroDao.salvarRoteiros(listOf(novo.paraEntidade(autoria.em, pendente = true, versaoNoServidor = linha.versaoNoServidor)))
            auditoria.registrar(
                entidade = Entidade.ROTEIRO,
                registroId = id,
                tipo = TipoDeAlteracao.ATUALIZACAO,
                acao = AcaoDeTrilha.ALTERACAO,
                descricao = "Modelo de visita ${para.rotulo.lowercase()}: ${atual.nome}",
                corpo = corpoParaEnvio(novo, unidadeId),
                autoria = autoria,
                unidadeId = unidadeId,
                valorAnterior = atual.situacao.codigo,
                valorNovo = para.codigo,
                versaoBase = linha.versaoNoServidor
            )
            Resultado.Salvo(novo)
        }
    }

    private fun descrever(roteiro: Roteiro): String =
        "${roteiro.nome} · versão ${roteiro.versao} · ${roteiro.situacao.rotulo.lowercase()} · ${roteiro.itens.size} itens"

    companion object {
        /**
         * Corpo do contrato mais a unidade em uso. O modelo é da organização e o
         * servidor ignora a unidade; ela vai só para a fila seguir o mesmo formato
         * dos demais cadastros.
         */
        fun corpoParaEnvio(roteiro: Roteiro, unidadeId: Id?): String {
            val corpo = RoteiroJson.corpo(roteiro)
            return (if (unidadeId == null) corpo else JsonObject(corpo + ("unidadeId" to JsonPrimitive(unidadeId.valor)))).toString()
        }
    }
}
