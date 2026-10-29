package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.acesso.RegraDoPin
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.dados.AparelhoDaCozinha
import br.com.saniflow.dados.CofreDeCredencial
import br.com.saniflow.dados.Sessao
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.rede.EstadoDoPinJson
import br.com.saniflow.dados.rede.FalhaDoAparelho
import br.com.saniflow.dados.rede.PessoaDoAparelhoJson
import br.com.saniflow.dados.rede.definirPin
import br.com.saniflow.dados.rede.entrarComPin
import br.com.saniflow.dados.rede.estadoDoPin
import br.com.saniflow.dados.rede.habilitarAparelhoDaCozinha
import br.com.saniflow.dados.rede.pessoasDoAparelho
import br.com.saniflow.dados.rede.revogarAparelhoDaCozinha
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Aparelho da cozinha e troca rápida de pessoa por PIN (item 9).
 *
 * O celular habilitado pela gestão guarda só o segredo do aparelho. Quem assina
 * os registros é sempre a pessoa da sessão aberta: o PIN abre uma sessão comum
 * em nome dela, e o servidor preenche a autoria a partir dessa sessão. Trocar
 * de pessoa encerra a sessão anterior no servidor e no aparelho.
 */
class RepositorioDoAparelhoDaCozinha(
    private val api: ApiSaniflow,
    private val cofre: CofreDeCredencial,
    private val sessao: Sessao,
    private val acesso: () -> RepositorioDeAcesso,
    private val pendentesDaPessoaAtual: suspend () -> Int
) {
    private val aparelhoAtual = MutableStateFlow(cofre.lerAparelho())
    /** O aparelho habilitado neste celular, ou nulo. */
    val aparelho: StateFlow<AparelhoDaCozinha?> = aparelhoAtual.asStateFlow()

    private val troca = MutableStateFlow(false)
    /** "Trocar pessoa" tocado no Início; o portão de acesso mostra o teclado do PIN. */
    val trocaPedida: StateFlow<Boolean> = troca.asStateFlow()
    fun pedirTroca() { if (aparelhoAtual.value != null) troca.value = true }
    fun cancelarTroca() { troca.value = false }

    /** Registros da pessoa atual ainda na fila: ficam guardados e sobem quando ela voltar. */
    suspend fun pendentesDaPessoaAtual(): Int = runCatching { pendentesDaPessoaAtual.invoke() }.getOrDefault(0)

    /** Gestão: habilita este celular para a unidade ativa. */
    suspend fun habilitar(nome: String): Result<AparelhoDaCozinha> {
        val credencial = cofre.ler() ?: return falha("Entre novamente para habilitar o aparelho.")
        val estado = sessao.estado.first()
        val unidade = estado.unidadeAtual ?: return falha("Escolha a unidade da cozinha antes de habilitar o aparelho.")
        val (habilitado, segredo) = api.habilitarAparelhoDaCozinha(credencial, unidade.valor, nome.trim().ifBlank { "Aparelho da cozinha" })
            .getOrElse { return Result.failure(IllegalStateException(mensagemDe(it, "Não foi possível habilitar o aparelho."), it)) }
        val aparelho = AparelhoDaCozinha(habilitado.id, segredo, habilitado.unidadeId, estado.nomeDaUnidadeAtual)
        cofre.guardarAparelho(aparelho)
        aparelhoAtual.value = aparelho
        return Result.success(aparelho)
    }

    /**
     * Gestão: desabilita este celular. Revoga no servidor antes de esquecer o
     * segredo, para não deixar um segredo válido sem dono; sem rede, nada muda.
     */
    suspend fun desabilitar(): Result<Unit> {
        val aparelho = aparelhoAtual.value ?: return Result.success(Unit)
        val credencial = cofre.ler() ?: return falha("Entre com a conta da gestão para desabilitar o aparelho.")
        api.revogarAparelhoDaCozinha(credencial, aparelho.id)
            .onFailure { return Result.failure(IllegalStateException(mensagemDe(it, "Não foi possível desabilitar o aparelho."), it)) }
        esquecer()
        return Result.success(Unit)
    }

    /** Quem pode assinar neste aparelho. Aparelho revogado no servidor é esquecido aqui. */
    suspend fun pessoas(): Result<List<PessoaDoAparelhoJson>> {
        val aparelho = aparelhoAtual.value ?: return falha("Este celular não está habilitado como aparelho da cozinha.")
        return api.pessoasDoAparelho(aparelho.id, aparelho.segredo).recoverCatching { erro ->
            if (erro is FalhaDoAparelho && erro.aparelhoRecusado) esquecer()
            throw IllegalStateException(mensagemDe(erro, "Não foi possível carregar a equipe."), erro)
        }
    }

    sealed interface ResultadoDoPin {
        data object Entrou : ResultadoDoPin
        data class Recusado(val mensagem: String, val bloqueado: Boolean = false) : ResultadoDoPin
    }

    suspend fun entrarComPin(pessoaId: String, pin: String): ResultadoDoPin {
        val aparelho = aparelhoAtual.value ?: return ResultadoDoPin.Recusado("Este celular não está habilitado como aparelho da cozinha.")
        if (pin.length != RegraDoPin.TAMANHO || pin.any { it !in '0'..'9' }) return ResultadoDoPin.Recusado("Digite os 6 números do PIN.")
        val entrada = api.entrarComPin(aparelho.id, aparelho.segredo, pessoaId, pin).getOrElse { erro ->
            if (erro is CancellationException) throw erro
            return ResultadoDoPin.Recusado(mensagemDe(erro, "Não foi possível entrar com o PIN."), bloqueado = (erro as? FalhaDoAparelho)?.bloqueado == true)
        }
        // A sessão da pessoa anterior cai no servidor (o servidor também derruba a
        // sessão por PIN anterior deste aparelho); sem rede, ao menos some daqui.
        cofre.ler()?.let { anterior -> withTimeoutOrNull(2_500) { api.sair(anterior) } }
        cofre.guardar(entrada.credencial)
        sessao.definirCarteiraEmAtualizacao(true)
        runCatching {
            sessao.entrar(
                profissionalId = Id(entrada.credencial.profissionalId),
                nome = entrada.nome,
                registroProfissional = entrada.registroProfissional,
                perfil = Perfil.entries.firstOrNull { it.name.equals(entrada.perfilBruto, ignoreCase = true) } ?: Perfil.CLIENTE
            )
            sessao.escolherUnidade(Id(aparelho.unidadeId), aparelho.nomeDaUnidade)
        }.onFailure {
            sessao.definirCarteiraEmAtualizacao(false)
            if (it is CancellationException) throw it
            cofre.limpar()
            return ResultadoDoPin.Recusado("Não foi possível abrir a sessão neste aparelho. Tente de novo.")
        }
        troca.value = false
        // A carteira falhar não desfaz a entrada: o aviso fica na sessão.
        acesso().atualizarCarteira()
        return ResultadoDoPin.Entrou
    }

    /** PIN da própria pessoa, com a sessão normal dela. */
    suspend fun estadoDoPin(): Result<EstadoDoPinJson> {
        val credencial = cofre.ler() ?: return falha("Entre novamente para ver o seu PIN.")
        return api.estadoDoPin(credencial).recoverCatching { throw IllegalStateException(mensagemDe(it, "Não foi possível ler o seu PIN."), it) }
    }

    suspend fun definirPin(pin: String, confirmacao: String): Result<EstadoDoPinJson> {
        RegraDoPin.validar(pin, confirmacao)?.let { return falha(it.mensagem) }
        val credencial = cofre.ler() ?: return falha("Entre novamente para criar o seu PIN.")
        return api.definirPin(credencial, pin).recoverCatching { throw IllegalStateException(mensagemDe(it, "Não foi possível salvar o PIN."), it) }
    }

    private fun esquecer() {
        cofre.esquecerAparelho()
        aparelhoAtual.value = null
        troca.value = false
    }

    private fun <T> falha(mensagem: String): Result<T> = Result.failure(IllegalStateException(mensagem))

    private fun mensagemDe(erro: Throwable, padrao: String): String = when (erro) {
        is FalhaDoAparelho -> when (erro.status) {
            429 -> "Muitas tentativas seguidas neste aparelho. Espere alguns minutos e tente de novo."
            in 500..599 -> "O servidor não respondeu agora. Tente de novo em instantes."
            else -> erro.mensagem ?: padrao
        }
        is IOException -> "Sem conexão agora. A troca de pessoa e o PIN precisam de rede."
        else -> padrao
    }
}
