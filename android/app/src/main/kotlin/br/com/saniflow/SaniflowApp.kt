package br.com.saniflow

import android.app.Application
import android.util.Log
import br.com.saniflow.captura.CapturaComCarimbo
import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.dados.CofreDeCredencial
import br.com.saniflow.dados.Semente
import br.com.saniflow.dados.Sessao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.repositorio.Auditoria
import br.com.saniflow.dados.repositorio.RepositorioDeAcesso
import br.com.saniflow.dados.repositorio.RepositorioDeCadastro
import br.com.saniflow.dados.repositorio.RepositorioDeLotes
import br.com.saniflow.dados.repositorio.RepositorioDeTemperaturas
import br.com.saniflow.dados.repositorio.RepositorioDeVisitas
import br.com.saniflow.impressao.RepositorioDeImpressao
import br.com.saniflow.notificacao.Notificacoes
import br.com.saniflow.notificacao.ServicoDeResfriamento
import br.com.saniflow.notificacao.TrabalhoDeAlertas
import br.com.saniflow.pdf.RelatorioEmPdf
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * Montagem do aplicativo.
 *
 * Sem injeção de dependência por biblioteca. O grafo é raso — banco, sessão,
 * cinco repositórios — e um construtor explícito diz mais sobre a arquitetura do
 * que anotação espalhada. Se o grafo crescer a ponto de doer, aí sim vale a
 * biblioteca; hoje ela só acrescentaria processamento de anotação ao tempo de
 * compilação.
 */
class SaniflowApp : Application() {

    private val escopo = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val banco: BancoLocal by lazy { BancoLocal.obter(this) }
    val sessao: Sessao by lazy { Sessao(this) }

    val api: ApiSaniflow by lazy {
        ApiSaniflow(base = BuildConfig.API_BASE, token = { credencialDeSincronizacao()?.token })
    }

    private val auditoria: Auditoria by lazy { Auditoria(banco.sincronizacaoDao()) }

    val cofre: CofreDeCredencial by lazy { CofreDeCredencial(this) }

    val repositorioDeAcesso: RepositorioDeAcesso by lazy {
        RepositorioDeAcesso(
            api = api,
            cofre = cofre,
            sessao = sessao,
            cadastroDao = banco.cadastroDao()
        )
    }

    val repositorioDeLotes: RepositorioDeLotes by lazy {
        RepositorioDeLotes(
            loteDao = banco.loteDao(),
            cadastroDao = banco.cadastroDao(),
            sincronizacaoDao = banco.sincronizacaoDao(),
            auditoria = auditoria
        )
    }

    val repositorioDeVisitas: RepositorioDeVisitas by lazy {
        RepositorioDeVisitas(
            visitaDao = banco.visitaDao(),
            cadastroDao = banco.cadastroDao(),
            anexoDao = banco.anexoDao(),
            auditoria = auditoria
        )
    }

    val repositorioDeTemperaturas: RepositorioDeTemperaturas by lazy {
        RepositorioDeTemperaturas(
            temperaturaDao = banco.temperaturaDao(),
            cadastroDao = banco.cadastroDao(),
            auditoria = auditoria
        )
    }

    val repositorioDeCadastro: RepositorioDeCadastro by lazy {
        RepositorioDeCadastro(
            cadastroDao = banco.cadastroDao(),
            loteDao = banco.loteDao(),
            temperaturaDao = banco.temperaturaDao(),
            visitaDao = banco.visitaDao(),
            auditoria = auditoria
        )
    }

    val repositorioDeImpressao: RepositorioDeImpressao by lazy {
        RepositorioDeImpressao(dao = banco.impressaoDao(), lotes = repositorioDeLotes)
    }

    val captura: CapturaComCarimbo by lazy { CapturaComCarimbo(this) }
    val relatorioEmPdf: RelatorioEmPdf by lazy { RelatorioEmPdf(this) }

    override fun onCreate() {
        super.onCreate()

        Notificacoes.criarCanais(this)
        TrabalhoDeSincronizacao.agendar(this)
        TrabalhoDeAlertas.agendar(this)

        escopo.launch {
            plantarDemonstracaoSePreciso()
            retomarProcessosEmAndamento()
        }
    }

    suspend fun estadoDaSessao(): Sessao.Estado = sessao.estado.first()

    suspend fun marcarSincronizado(em: Instant) = sessao.registrarSincronizacao(em)

    /**
     * Falha de impressão.
     *
     * Não interrompe a fila inteira nem apaga o que já saiu: o item fica marcado
     * com o erro e a tela mostra onde parou. Metade de um lote impresso é uma
     * situação real da cozinha e o aplicativo precisa saber descrevê-la.
     */
    fun registrarFalhaDeImpressao(trabalhoId: Id, erro: Throwable) {
        Log.w(ETIQUETA, "Falha na fila de impressão ${trabalhoId.valor}", erro)
    }

    /**
     * Retoma o que ficou em curso.
     *
     * Se o aparelho foi reiniciado no meio de um resfriamento, o processo continua
     * existindo no banco e precisa voltar a aparecer na notificação — a cozinha
     * não vai reabrir o aplicativo para descobrir isso.
     */
    private suspend fun retomarProcessosEmAndamento() {
        if (repositorioDeTemperaturas.todosAtivos().isNotEmpty()) {
            ServicoDeResfriamento.iniciar(this)
        }
    }

    private suspend fun plantarDemonstracaoSePreciso() {
        val estado = estadoDaSessao()
        if (estado.dadosDeDemonstracao) return
        runCatching {
            Semente.plantar(banco)
            sessao.marcarDadosDeDemonstracao()
        }.onFailure { Log.e(ETIQUETA, "Falha ao plantar dados de demonstração", it) }
    }

    /**
     * Credencial válida para a sessão real ativa.
     *
     * A demonstração nunca envia dados. Além de exigir token não vazio e dentro
     * da validade, a identidade do token precisa coincidir com a sessão visível;
     * uma credencial antiga não pode autorizar dados de outra conta.
     */
    suspend fun credencialDeSincronizacao(): Credencial? {
        val sessaoAtual = estadoDaSessao()
        if (sessaoAtual.emDemonstracao) return null
        val profissionalAtual = sessaoAtual.profissionalId?.valor ?: return null
        return cofre.ler()?.takeIf {
            it.token.isNotBlank() &&
                it.profissionalId == profissionalAtual &&
                it.valida(Instant.now())
        }
    }

    private companion object {
        const val ETIQUETA = "Saniflow"
    }
}
