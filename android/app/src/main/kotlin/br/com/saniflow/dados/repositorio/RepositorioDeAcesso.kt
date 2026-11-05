package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.acesso.ErroDeEntrada
import br.com.saniflow.core.acesso.ErroDeRecuperacao
import br.com.saniflow.core.acesso.ValidacaoDeRecuperacao
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.core.acesso.ValidacaoDeEntrada
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.dados.CofreDeCredencial
import br.com.saniflow.dados.EntradaDeDemonstracao
import br.com.saniflow.dados.Sessao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.ImportadorDeSnapshot
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.rede.ApiSaniflow
import java.io.IOException
import java.time.Instant
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first

/**
 * Entrada e saída do aplicativo.
 *
 * Junta as três peças que a entrada precisa: o servidor, que confere a senha; o
 * cofre, que guarda a credencial; e a sessão, que diz quem está usando o
 * aparelho. Cada uma sabe fazer só a sua parte, e a ordem entre elas importa —
 * gravar a sessão antes de guardar a credencial deixaria o aplicativo aberto sem
 * ter como sincronizar.
 */
class RepositorioDeAcesso(
    private val api: ApiSaniflow,
    private val cofre: CofreDeCredencial,
    private val sessao: Sessao,
    private val bancoAtual: () -> BancoLocal,
    private val prepararFaixas: () -> Unit = {},
    private val guardarIdentidade: suspend (ApiSaniflow.IdentidadeJson?, Credencial) -> Unit = { _, _ -> }
) {

    /** O que a tela de entrada recebe de volta. */
    sealed interface Resultado {
        data object Entrou : Resultado
        data class Recusado(val erros: List<ErroDeEntrada>) : Resultado
    }

    /**
     * Entra com e-mail e senha.
     *
     * A validação local vem antes da rede: recusar uma senha de seis caracteres
     * sem sair do aparelho é mais rápido e não expõe o servidor a tentativa que
     * já se sabe inválida.
     */
    suspend fun entrar(pedido: PedidoDeEntrada): Resultado {
        val errosLocais = ValidacaoDeEntrada.validar(pedido)
        if (errosLocais.isNotEmpty()) return Resultado.Recusado(errosLocais)

        val entrada = api.entrar(pedido).getOrElse { falha ->
            return Resultado.Recusado(listOf(motivoDe(falha)))
        }

        cofre.guardar(entrada.credencial)
        sessao.definirCarteiraEmAtualizacao(true)
        runCatching {
            sessao.entrar(
                profissionalId = Id(entrada.credencial.profissionalId),
                nome = entrada.nome,
                registroProfissional = entrada.registroProfissional,
                perfil = perfilDe(entrada.perfilBruto)
            )
        }.onFailure {
            sessao.definirCarteiraEmAtualizacao(false)
            if (it is CancellationException) throw it
            cofre.limpar()
            return Resultado.Recusado(listOf(ErroDeEntrada.SERVIDOR_INDISPONIVEL))
        }
        // A autenticação continua válida se a carteira falhar. O aviso persiste
        // na sessão e a seleção de unidade oferece nova tentativa sem outro login.
        if (atualizarCarteira(pedido.email.trim().lowercase()).isFailure) prepararFaixas()
        return Resultado.Entrou
    }

    /** Reutiliza a sessão existente e preserva a cópia offline em qualquer falha. */
    suspend fun atualizarCarteira(): Result<Unit> = atualizarCarteira(null)

    private suspend fun atualizarCarteira(emailDaEntrada: String?): Result<Unit> {
        val credencial = cofre.ler() ?: run {
            sessao.definirCarteiraEmAtualizacao(false)
            return Result.failure(IllegalStateException("Entre novamente para atualizar as unidades."))
        }
        val estado = sessao.estado.first()
        if (estado.emDemonstracao || estado.profissionalId?.valor != credencial.profissionalId) {
            sessao.definirCarteiraEmAtualizacao(false)
            return Result.failure(IllegalStateException("A sessão mudou. Abra a conta novamente."))
        }
        val banco = bancoAtual()
        sessao.definirCarteiraEmAtualizacao(true)
        return try {
            val snapshot = api.baixarSnapshot(credencial).getOrThrow()
            check(sessao.estado.first().profissionalId?.valor == credencial.profissionalId && bancoAtual() === banco) {
                "A sessão mudou durante a atualização."
            }
            val pessoa = snapshot.profissionais.firstOrNull { it.id == credencial.profissionalId }
            val anterior = banco.cadastroDao().profissional(credencial.profissionalId)
            ImportadorDeSnapshot.aplicar(banco, snapshot, credencial.profissionalId,
                estado.nome, pessoa?.email ?: emailDaEntrada ?: anterior?.email.orEmpty(), estado.perfil, estado.registroProfissional)
            sessao.registrarSincronizacao(Instant.now(), credencial.profissionalId)
            prepararFaixas()
            // Cabeçalho dos PDFs; falha aqui não invalida a carteira já importada.
            runCatching { guardarIdentidade(snapshot.identidade, credencial) }.onFailure { if (it is CancellationException) throw it }
            Result.success(Unit)
        } catch (erro: Exception) {
            if (erro is CancellationException) throw erro
            val mensagem = "Não foi possível atualizar as unidades. Sua sessão continua ativa e a cópia local foi preservada. Tente novamente."
            sessao.registrarFalhaDeSincronizacao(credencial.profissionalId, mensagem)
            android.util.Log.w("BopraCarteira", "Falha na atualização: ${erro.javaClass.simpleName}")
            Result.failure(IllegalStateException(mensagem, erro))
        } finally {
            sessao.definirCarteiraEmAtualizacao(false)
        }
    }

    /**
     * Entrada de demonstração, só nas compilações de desenvolvimento e teste.
     *
     * Os testes instrumentados e as capturas das lojas entram por aqui, numa
     * unidade de exemplo guardada no aparelho e sem credencial no cofre: não há
     * token de mentira, e por isso a sincronização não tenta subir nada. A
     * versão da loja recusa o caminho ([EntradaDeDemonstracao]).
     */
    suspend fun entrarEmDemonstracao(): Resultado {
        if (!EntradaDeDemonstracao.disponivel) return Resultado.Recusado(listOf(ErroDeEntrada.SERVIDOR_INDISPONIVEL))
        sessao.prepararDemonstracao()
        val profissional = bancoAtual().cadastroDao().profissionaisAgora().firstOrNull()?.paraDominio()
            ?: return Resultado.Recusado(listOf(ErroDeEntrada.SERVIDOR_INDISPONIVEL))

        cofre.limpar()
        sessao.entrar(
            profissionalId = profissional.id,
            nome = profissional.nome,
            registroProfissional = profissional.registroProfissional,
            perfil = profissional.perfil,
            emDemonstracao = true
        )
        return Resultado.Entrou
    }

    /**
     * Sai.
     *
     * Limpa o cofre e a sessão, e não o banco. O que foi registrado em campo e
     * ainda não subiu continua no aparelho: apagar seria perder etiqueta emitida
     * e foto de não conformidade porque alguém trocou de turno.
     */
    suspend fun sair() {
        // Tenta revogar também no servidor, mas o botão nunca fica preso sem
        // sinal; em qualquer caso a credencial local some do Keystore.
        withTimeoutOrNull(2_500) { cofre.ler()?.let { api.sair(it) } }
        cofre.limpar()
        sessao.sair()
    }

    /** Pede o link de recuperação. Lista vazia é "pedido aceito", com ou sem conta. */
    suspend fun pedirRecuperacao(email: String): List<ErroDeRecuperacao> {
        ValidacaoDeRecuperacao.validarEmail(email).takeIf { it.isNotEmpty() }?.let { return it }
        return api.pedirRecuperacao(email).fold({ emptyList() }, { listOf(motivoDaRecuperacao(it)) })
    }

    /**
     * Cria a nova senha com o token do link.
     *
     * O servidor encerra todas as sessões da conta; se este aparelho estava
     * conectado, a sessão local sai junto em vez de falhar na próxima sincronização.
     */
    suspend fun redefinirSenha(token: String, senha: String, confirmacao: String): List<ErroDeRecuperacao> {
        ValidacaoDeRecuperacao.validarNovaSenha(senha, confirmacao).takeIf { it.isNotEmpty() }?.let { return it }
        api.redefinirSenha(token, senha).onFailure { return listOf(motivoDaRecuperacao(it)) }
        if (cofre.ler() != null) {
            cofre.limpar()
            sessao.sair()
        }
        return emptyList()
    }

    private fun motivoDaRecuperacao(falha: Throwable): ErroDeRecuperacao = when (falha) {
        is ApiSaniflow.FalhaDeRecuperacao -> falha.motivo
        is IOException -> ErroDeRecuperacao.SEM_REDE
        else -> ErroDeRecuperacao.SERVIDOR_INDISPONIVEL
    }

    fun credencial(): Credencial? = cofre.ler()

    fun credencialValida(agora: Instant = Instant.now()): Boolean =
        cofre.ler()?.valida(agora) == true

    private fun motivoDe(falha: Throwable): ErroDeEntrada = when (falha) {
        is ApiSaniflow.FalhaDeEntrada -> falha.motivo
        is IOException -> ErroDeEntrada.SEM_REDE
        else -> ErroDeEntrada.SERVIDOR_INDISPONIVEL
    }

    /**
     * Perfil desconhecido cai no mais restrito.
     *
     * Um perfil novo no servidor não pode virar acesso amplo no aplicativo
     * antigo: quem vê custo de insumo e quem assina laudo é decisão que erra
     * para o lado seguro.
     */
    private fun perfilDe(bruto: String): Perfil =
        Perfil.entries.firstOrNull { it.name.equals(bruto, ignoreCase = true) }
            ?: Perfil.CLIENTE
}
