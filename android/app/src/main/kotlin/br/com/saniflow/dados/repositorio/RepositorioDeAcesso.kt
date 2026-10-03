package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.acesso.ErroDeEntrada
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.core.acesso.ValidacaoDeEntrada
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.dados.CofreDeCredencial
import br.com.saniflow.dados.Sessao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.local.ImportadorDeSnapshot
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.rede.ApiSaniflow
import java.io.IOException
import java.time.Instant
import kotlinx.coroutines.withTimeoutOrNull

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
    private val prepararFaixas: () -> Unit = {}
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
        runCatching {
            sessao.entrar(
                profissionalId = Id(entrada.credencial.profissionalId),
                nome = entrada.nome,
                registroProfissional = entrada.registroProfissional,
                perfil = perfilDe(entrada.perfilBruto)
            )
        }.onFailure {
            cofre.limpar()
            return Resultado.Recusado(listOf(ErroDeEntrada.SERVIDOR_INDISPONIVEL))
        }
        // Login continua válido se a rede cair depois da autenticação; nesse
        // caso o banco isolado desta conta mantém o último estado offline.
        api.baixarSnapshot(entrada.credencial).getOrNull()?.let { snapshot ->
            runCatching {
                ImportadorDeSnapshot.aplicar(
                    banco = bancoAtual(),
                    snapshot = snapshot,
                    profissionalId = entrada.credencial.profissionalId,
                    nome = entrada.nome,
                    email = pedido.email.trim().lowercase(),
                    perfil = perfilDe(entrada.perfilBruto),
                    registroProfissional = entrada.registroProfissional
                )
            }
        }
        prepararFaixas()
        return Resultado.Entrou
    }

    /**
     * Entrada de demonstração.
     *
     * Existe porque o servidor de produção ainda não existe, e sem ela não há
     * como percorrer o aplicativo. É deliberadamente explícita: um caminho
     * separado, rotulado na tela, e sem credencial no cofre — não há token de
     * mentira, e por isso a sincronização não tenta subir nada e falhar em
     * silêncio.
     *
     * Sai quando a autenticação de produção entrar. Está listada como pendência
     * no `README.md`.
     */
    suspend fun entrarEmDemonstracao(): Resultado {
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
