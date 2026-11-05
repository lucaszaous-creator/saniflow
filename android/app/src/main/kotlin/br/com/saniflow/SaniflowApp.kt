package br.com.saniflow

import android.app.Application
import android.util.Log
import br.com.bopra.BuildConfig
import br.com.saniflow.captura.CapturaComCarimbo
import br.com.saniflow.core.acesso.Credencial
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.dados.CofreDeCredencial
import br.com.saniflow.dados.EntradaDeDemonstracao
import br.com.saniflow.dados.Semente
import br.com.saniflow.dados.Sessao
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.dados.rede.ApiSaniflow
import br.com.saniflow.dados.rede.reservarFaixa
import br.com.saniflow.dados.repositorio.Auditoria
import br.com.saniflow.dados.repositorio.RepositorioDeAcesso
import br.com.saniflow.dados.repositorio.RepositorioDeCadastro
import br.com.saniflow.dados.repositorio.RepositorioDeLotes
import br.com.saniflow.dados.repositorio.RepositorioDeTemperaturas
import br.com.saniflow.dados.repositorio.RepositorioDeVisitas
import br.com.saniflow.dados.repositorio.PermissaoDeEscrita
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
import java.time.Duration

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

    /** Resolve o banco após cada troca de sessão: demo e contas reais nunca compartilham Room. */
    val banco: BancoLocal get() = BancoLocal.obter(this, sessao.escopoDoBanco)
    val sessao: Sessao by lazy { Sessao(this) }
    private val permissaoDeEscrita: PermissaoDeEscrita by lazy { PermissaoDeEscrita(sessao) { banco } }

    val api: ApiSaniflow by lazy {
        ApiSaniflow(base = BuildConfig.API_BASE)
    }

    private val auditoria: Auditoria get() = Auditoria(banco.sincronizacaoDao(), permissaoDeEscrita)

    val cofre: CofreDeCredencial by lazy { CofreDeCredencial(this) }
    private val identidadeDoAparelho by lazy { br.com.saniflow.dados.IdentidadeDoAparelho(this) }

    suspend fun prepararFaixa(unidadeId: String, data: java.time.LocalDate) {
        val estado = estadoDaSessao()
        if (estado.emDemonstracao) return
        permissaoDeEscrita.exigirModulo(br.com.saniflow.core.modelo.Id(unidadeId), "validades")
        val conta = requireNotNull(estado.profissionalId).valor
        val bancoDaConta = BancoLocal.obter(this, conta)
        val dao = bancoDaConta.sincronizacaoDao()
        br.com.saniflow.dados.repositorio.ReservadorDeFaixas(
            identidadeDoAparelho::obter, dao::faixa, dao::salvarFaixa,
            reservar = { pedido ->
                val credencial = requireNotNull(credencialDeSincronizacao()) {
                    "Conecte-se para reservar códigos antes de registrar um lote."
                }
                check(credencial.profissionalId == conta)
                api.reservarFaixa(pedido, credencial)
            },
            exigirContaAtiva = {
                val atual = estadoDaSessao()
                check(!atual.emDemonstracao && atual.profissionalId?.valor == conta && banco === bancoDaConta) {
                    "A conta mudou durante a reserva. Tente novamente."
                }
            }
        ).garantir(unidadeId, data)
    }

    suspend fun prepararFaixasDeHoje() {
        val estado = estadoDaSessao()
        if (!estado.autenticado || estado.emDemonstracao || estado.perfil.somenteLeitura) return
        val pessoa = banco.cadastroDao().profissional(estado.profissionalId!!.valor) ?: return
        for (unidade in pessoa.unidades) {
            try {
                val fuso = banco.cadastroDao().unidade(unidade)?.timeZone ?: continue
                prepararFaixa(unidade, br.com.saniflow.dados.rede.dataDaUnidade(Instant.now(), fuso))
            }
            catch (cancelada: kotlinx.coroutines.CancellationException) { throw cancelada }
            catch (_: Exception) { /* A tela exige a reserva quando não há faixa disponível. */ }
        }
    }

    suspend fun fusoDoLote(unidadeId: String, instante: Instant = Instant.now()): java.time.ZoneId {
        val aparelho = identidadeDoAparelho.obter()
        val aprovada = banco.sincronizacaoDao().faixasDaUnidade(unidadeId).firstOrNull {
            it.deviceId == aparelho && it.reservaId != null && it.timeZone != null && it.proximo in it.inicio..it.fim &&
                it.data == br.com.saniflow.dados.rede.dataDaUnidade(instante, it.timeZone)
        }
        return java.time.ZoneId.of(aprovada?.timeZone ?: banco.cadastroDao().unidade(unidadeId)?.timeZone ?: "America/Sao_Paulo")
    }

    val repositorioDeAcesso: RepositorioDeAcesso get() =
        RepositorioDeAcesso(
            api = api,
            cofre = cofre,
            sessao = sessao,
            bancoAtual = { banco },
            prepararFaixas = { escopo.launch { prepararFaixasDeHoje() } },
            guardarIdentidade = { recebida, credencial -> identidadeLocal.atualizar(recebida) { api.baixarLogo(credencial).getOrNull() } }
        )

    /** Aparelho da cozinha e troca de pessoa por PIN (item 9). */
    val aparelhoDaCozinha: br.com.saniflow.dados.repositorio.RepositorioDoAparelhoDaCozinha by lazy {
        br.com.saniflow.dados.repositorio.RepositorioDoAparelhoDaCozinha(api, cofre, sessao, { repositorioDeAcesso },
            { banco.sincronizacaoDao().pendentes().size })
    }

    /** Última lista de fornecedores, por conta, para consultar sem sinal. */
    val fornecedoresLocal: br.com.saniflow.dados.FornecedoresLocal by lazy {
        br.com.saniflow.dados.FornecedoresLocal(this) { sessao.escopoDoBanco }
    }

    /** Último mural baixado, por conta, para ler sem sinal. */
    val muralLocal: br.com.saniflow.dados.MuralLocal by lazy {
        br.com.saniflow.dados.MuralLocal(this) { sessao.escopoDoBanco }
    }

    /** Identidade da consultoria para os PDFs, por conta, como o banco local. */
    val identidadeLocal: br.com.saniflow.dados.IdentidadeLocal by lazy {
        br.com.saniflow.dados.IdentidadeLocal(this) { sessao.escopoDoBanco }
    }

    /** Impressão direta na térmica (etapa 2): impressoras guardadas, fila e registro de cada etiqueta. */
    val repositorioDeImpressao: br.com.saniflow.impressao.RepositorioDeImpressao get() =
        br.com.saniflow.impressao.RepositorioDeImpressao(
            dao = banco.impressaoDao(),
            cadastro = banco.cadastroDao(),
            lotes = repositorioDeLotes,
            permissaoDeEscrita = permissaoDeEscrita
        )

    val repositorioDeLotes: RepositorioDeLotes get() =
        RepositorioDeLotes(
            banco = banco,
            loteDao = banco.loteDao(),
            cadastroDao = banco.cadastroDao(),
            sincronizacaoDao = banco.sincronizacaoDao(),
            auditoria = auditoria,
            permissaoDeEscrita = permissaoDeEscrita,
            emDemonstracao = { estadoDaSessao().emDemonstracao },
            prepararFaixa = ::prepararFaixa
        )

    val repositorioDeVisitas: RepositorioDeVisitas get() =
        RepositorioDeVisitas(
            banco = banco,
            visitaDao = banco.visitaDao(),
            cadastroDao = banco.cadastroDao(),
            anexoDao = banco.anexoDao(),
            auditoria = auditoria,
            permissaoDeEscrita = permissaoDeEscrita
        )

    val repositorioDeTemperaturas: RepositorioDeTemperaturas get() =
        RepositorioDeTemperaturas(
            banco = banco,
            temperaturaDao = banco.temperaturaDao(),
            cadastroDao = banco.cadastroDao(),
            auditoria = auditoria,
            permissaoDeEscrita = permissaoDeEscrita
        )

    val repositorioDeCadastro: RepositorioDeCadastro get() =
        RepositorioDeCadastro(
            banco = banco,
            cadastroDao = banco.cadastroDao(),
            loteDao = banco.loteDao(),
            temperaturaDao = banco.temperaturaDao(),
            visitaDao = banco.visitaDao(),
            anexoDao = banco.anexoDao(),
            sincronizacaoDao = banco.sincronizacaoDao(),
            auditoria = auditoria,
            permissaoDeEscrita = permissaoDeEscrita
        )

    val repositorioDeModelos: br.com.saniflow.dados.repositorio.RepositorioDeModelos get() =
        br.com.saniflow.dados.repositorio.RepositorioDeModelos(
            banco = banco,
            cadastroDao = banco.cadastroDao(),
            auditoria = auditoria,
            permissaoDeEscrita = permissaoDeEscrita
        )

    val repositorioDeGestao: br.com.saniflow.dados.repositorio.RepositorioDeGestao get() =
        br.com.saniflow.dados.repositorio.RepositorioDeGestao(
            banco = banco,
            cadastroDao = banco.cadastroDao(),
            loteDao = banco.loteDao(),
            temperaturaDao = banco.temperaturaDao(),
            auditoria = auditoria,
            permissaoDeEscrita = permissaoDeEscrita,
            pastaDeDocumentosPendentes = pastaDeDocumentosPendentes(sessao.escopoDoBanco)
        )

    /** Ocorrências e reclamações (G8): registro sem sinal pela equipe, investigação pela gestão. */
    val repositorioDeOcorrencias: br.com.saniflow.dados.repositorio.RepositorioDeOcorrencias get() =
        br.com.saniflow.dados.repositorio.RepositorioDeOcorrencias(
            banco = banco,
            dao = banco.ocorrenciaDao(),
            cadastroDao = banco.cadastroDao(),
            auditoria = auditoria,
            permissaoDeEscrita = permissaoDeEscrita
        )

    /** Leitura do Início e da tela Mais: não grava, só reúne o banco local. */
    val repositorioDoPainel: br.com.saniflow.dados.repositorio.RepositorioDoPainel get() =
        br.com.saniflow.dados.repositorio.RepositorioDoPainel(
            cadastroDao = banco.cadastroDao(),
            loteDao = banco.loteDao(),
            temperaturaDao = banco.temperaturaDao(),
            visitaDao = banco.visitaDao(),
            repositorioDeCadastro = repositorioDeCadastro,
            ocorrenciaDao = banco.ocorrenciaDao()
        )

    /** PDFs de documento à espera de envio, separados por conta como o banco. */
    fun pastaDeDocumentosPendentes(escopo: String): java.io.File =
        java.io.File(filesDir, "documentos-pendentes/${br.com.saniflow.dados.rede.hashDeAnexo(escopo.toByteArray())}")

    val captura: CapturaComCarimbo by lazy { CapturaComCarimbo(this) }

    /** Trabalho curto que não pode morrer com a tela (check-in da visita, G7). */
    fun emSegundoPlano(bloco: suspend () -> Unit) { escopo.launch { runCatching { bloco() } } }
    val relatorioEmPdf: RelatorioEmPdf by lazy { RelatorioEmPdf(this) }

    override fun onCreate() {
        super.onCreate()

        Notificacoes.criarCanais(this)
        TrabalhoDeSincronizacao.agendar(this)
        TrabalhoDeAlertas.agendar(this)

        escopo.launch {
            sessao.reconciliarEscopoDoBanco()
            // A versão da loja não tem demonstração: uma sessão aberta pela versão
            // anterior volta para a entrada, e o banco de exemplo não é plantado.
            if (EntradaDeDemonstracao.encerrarSessaoAntiga(estadoDaSessao().emDemonstracao)) sessao.sair()
            if (EntradaDeDemonstracao.disponivel) plantarDemonstracaoSePreciso()
            retomarProcessosEmAndamento()
        }
    }

    suspend fun estadoDaSessao(): Sessao.Estado = sessao.estado.first()

    suspend fun marcarSincronizado(em: Instant) = sessao.registrarSincronizacao(em)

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
        val bancoDemo = BancoLocal.obter(this, "demo")
        runCatching {
            if (bancoDemo.cadastroDao().unidadesAgora().isNotEmpty()) return
            Semente.plantar(bancoDemo)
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
        val guardada=cofre.ler()?.takeIf {
            it.token.isNotBlank() && it.profissionalId == profissionalAtual
        } ?: return null
        val agora=Instant.now()
        if (!guardada.precisaRenovar(agora, Duration.ofMinutes(5))) return guardada

        val renovada=api.renovar(guardada).getOrNull()
        if (renovada!=null && renovada.profissionalId==profissionalAtual && renovada.valida(agora)) {
            cofre.guardar(renovada)
            return renovada
        }
        // Uma falha de rede poucos minutos antes da expiração não impede esta
        // tentativa de sync; se a sessão venceu, exige nova entrada.
        return guardada.takeIf { it.valida(agora) }
    }

    private companion object {
        const val ETIQUETA = "Bopra"
    }
}
