package br.com.saniflow.impressao

import br.com.saniflow.core.etiqueta.ConferenciaDeEtiqueta
import br.com.saniflow.core.etiqueta.Dialeto
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.etiqueta.FormatoDeEtiqueta
import br.com.saniflow.core.etiqueta.LayoutPadrao
import br.com.saniflow.core.etiqueta.ModeloDeImpressora
import br.com.saniflow.core.etiqueta.MotivoDeReimpressao
import br.com.saniflow.core.etiqueta.PrazoDaEtiqueta
import br.com.saniflow.core.etiqueta.Renderizador
import br.com.saniflow.core.etiqueta.Transporte
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.TrabalhoDeImpressao
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.ImpressaoDao
import br.com.saniflow.dados.local.ImpressoraEntidade
import br.com.saniflow.dados.local.ItemDeImpressaoEntidade
import br.com.saniflow.dados.local.TrabalhoDeImpressaoEntidade
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.repositorio.PermissaoDeEscrita
import br.com.saniflow.dados.repositorio.RepositorioDeLotes
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import java.time.Instant
import java.time.LocalDateTime

/**
 * Impressão direta na térmica (etapa 2 da impressão de etiquetas).
 *
 * O lote de produção é a unidade de trabalho: "quarenta etiquetas da manhã", não
 * quarenta pedidos avulsos. Isso importa porque a impressora falha no meio, e
 * retomar do décimo terceiro item só é possível se o décimo terceiro item existir
 * como registro. Cada cozinha usa a impressora que tem: a linguagem (ZPL, EPL/PPLB,
 * ESC/POS ou CPCL) fica guardada com a impressora, e o núcleo traduz a mesma
 * etiqueta para ela.
 */
class RepositorioDeImpressao(
    private val dao: ImpressaoDao,
    private val cadastro: CadastroDao,
    private val lotes: RepositorioDeLotes,
    private val permissaoDeEscrita: PermissaoDeEscrita
) {

    fun trabalho(id: Id): Flow<TrabalhoDeImpressao?> = combine(
        dao.trabalho(id.valor),
        dao.itens(id.valor)
    ) { cabecalho, itens -> cabecalho?.paraDominio(itens) }

    fun impressoras(): Flow<List<ImpressoraEntidade>> = dao.impressoras()

    suspend fun impressoraPadrao(): ImpressoraEntidade? = dao.impressoraPadrao()

    /**
     * Guarda a impressora com a linguagem escolhida e a deixa como padrão. A
     * mesma chamada troca a linguagem de uma impressora já guardada.
     */
    suspend fun guardar(
        endereco: String,
        nome: String,
        modelo: ModeloDeImpressora,
        transporte: Transporte,
        comoPadrao: Boolean = true
    ) {
        permissaoDeEscrita.exigir()
        require(endereco.isNotBlank()) { "Informe o endereço da impressora." }
        if (transporte == Transporte.WIFI) require(enderecoDeRedeValido(endereco)) { "Informe o IP da impressora, como 192.168.0.50." }
        dao.salvarImpressora(
            ImpressoraEntidade(
                endereco = endereco.trim(),
                nome = nome.trim().ifBlank { modelo.nome },
                fabricante = modelo.fabricante,
                modelo = modelo.modelo,
                dialeto = modelo.dialeto.name,
                pontosPorMilimetro = modelo.pontosPorMilimetro,
                larguraMaximaEmMm = modelo.larguraMaximaEmMm,
                transporte = transporte.name,
                padrao = comoPadrao,
                ultimoUsoEm = null
            )
        )
        if (comoPadrao) dao.definirPadrao(endereco.trim())
    }

    suspend fun usarComoPadrao(endereco: String) {
        permissaoDeEscrita.exigir()
        dao.definirPadrao(endereco)
    }

    /**
     * Enfileira as etiquetas de um lote.
     *
     * A conferência dos campos obrigatórios acontece aqui, antes de a fila
     * existir. Deixar a validação para o momento do envio produziria uma fila com
     * itens que nunca vão imprimir, e a tela mostrando progresso que não anda.
     */
    suspend fun enfileirar(
        loteId: Id,
        copias: Int,
        formato: FormatoDeEtiqueta,
        motivo: MotivoDeReimpressao?,
        nomeDaUnidade: String,
        em: Instant = Instant.now()
    ): Result<Id> = enfileirarVarios(listOf(Pedido(loteId, copias, motivo)), formato, nomeDaUnidade, em)

    /** Um lote da fila: quantas etiquetas e, na reimpressão, o motivo. */
    data class Pedido(val loteId: Id, val copias: Int, val motivo: MotivoDeReimpressao?)

    /**
     * Enfileira as etiquetas de vários lotes num trabalho só (Etiquetar e
     * reimpressão em lote, proposta aprovada em 04/11/2026). A conferência dos
     * campos obrigatórios acontece aqui, antes de a fila existir: deixar para o
     * envio produziria uma fila com itens que nunca vão imprimir.
     */
    suspend fun enfileirarVarios(
        pedidos: List<Pedido>,
        formato: FormatoDeEtiqueta,
        nomeDaUnidade: String,
        em: Instant = Instant.now()
    ): Result<Id> = runCatching {
        if (permissaoDeEscrita.bloqueiaEscrita()) throw SecurityException("Entre com uma conta autorizada para registrar operações.")
        require(!formato.emFolhaA4) { "A impressora térmica imprime etiqueta avulsa: 60 × 40 ou 100 × 50 mm." }
        require(pedidos.isNotEmpty()) { "Nada a imprimir." }
        require(pedidos.all { it.copias in 1..200 }) { "Informe de 1 a 200 cópias por lote." }
        val impressora = dao.impressoraPadrao() ?: error("Escolha a impressora em Mais › Impressoras.")
        val itens = pedidos.mapIndexed { ordem, pedido ->
            val lote = lotes.buscar(pedido.loteId) ?: error("Lote indisponível neste aparelho.")
            require(lote.etiquetasImpressas == 0 || pedido.motivo != null) { "Escolha o motivo da reimpressão do lote ${lote.codigo}." }
            val etiqueta = etiquetaDoLote(pedido.loteId, nomeDaUnidade) ?: error("Lote indisponível neste aparelho.")
            val faltas = ConferenciaDeEtiqueta.faltas(etiqueta)
            if (faltas.isNotEmpty()) error("${lote.codigo}: ${faltas.joinToString("; ") { it.motivo }}")
            lote to ItemDeImpressaoEntidade(
                id = Id.novo().valor,
                trabalhoId = "",
                loteId = pedido.loteId.valor,
                descricao = "${lote.nomeDoProduto} · ${if (pedido.copias == 1) "1 etiqueta" else "${pedido.copias} etiquetas"}",
                quantidade = pedido.copias,
                ordem = ordem,
                motivo = pedido.motivo?.name,
                formato = formato.name
            )
        }
        val trabalhoId = Id.novo()
        val primeiro = itens.first().first
        dao.salvarFila(
            TrabalhoDeImpressaoEntidade(
                id = trabalhoId.valor,
                unidadeId = primeiro.unidadeId.valor,
                nome = if (itens.size == 1) "${primeiro.codigo} · ${primeiro.nomeDoProduto}" else "${itens.size} lotes",
                impressora = impressora.nome,
                criadoEm = em
            ),
            itens.map { it.second.copy(trabalhoId = trabalhoId.valor) }
        )
        trabalhoId
    }

    /**
     * Executa a fila.
     *
     * Cada item é impresso e registrado antes do próximo. Se o canal cair no
     * meio, o que já saiu está registrado e a retomada continua de onde parou, em
     * vez de reimprimir tudo: reimpressão silenciosa é como aparecem três
     * etiquetas do mesmo lote em câmaras diferentes.
     */
    suspend fun executar(
        trabalhoId: Id,
        canal: CanalDeImpressora,
        impressora: ImpressoraEntidade,
        nomeDaUnidade: String,
        autoria: Autoria,
        aoProgredir: suspend (TrabalhoDeImpressao) -> Unit
    ): Result<Unit> {
        val modelo = modeloDe(impressora)
        val renderizador = Renderizador.para(modelo)
        return runCatching {
            permissaoDeEscrita.exigir()
            if (!canal.conectado) canal.conectar()

            for (item in dao.itensAgora(trabalhoId.valor)) {
                if (dao.trabalhoAgora(trabalhoId.valor)?.pausado == true) break
                if (item.emitidas >= item.quantidade) continue

                val etiqueta = etiquetaDoLote(Id(item.loteId), nomeDaUnidade)
                if (etiqueta == null) {
                    dao.atualizarItem(item.copy(erro = "Lote não encontrado no aparelho"))
                    continue
                }
                val formato = item.formato?.let { runCatching { FormatoDeEtiqueta.valueOf(it) }.getOrNull() } ?: FormatoDeEtiqueta.ETIQUETA_60X40
                val faltando = item.quantidade - item.emitidas
                val bytes = renderizador.renderizar(
                    LayoutPadrao.manipulado(etiqueta, formato.larguraMm, formato.alturaMm),
                    modelo,
                    copias = faltando
                )

                runCatching { canal.enviar(bytes) }
                    .onSuccess {
                        dao.atualizarItem(item.copy(emitidas = item.quantidade, erro = null))
                        val motivo = item.motivo?.let { runCatching { MotivoDeReimpressao.valueOf(it) }.getOrNull() }
                        lotes.registrarEtiquetaImpressa(Id(item.loteId), faltando, impressora.nome, formato.rotulo, motivo, autoria)
                    }
                    .onFailure { erro ->
                        dao.atualizarItem(item.copy(erro = erro.message ?: "Falha ao enviar"))
                        throw erro
                    }

                estadoAtual(trabalhoId)?.let { aoProgredir(it) }
            }

            dao.salvarImpressora(impressora.copy(ultimoUsoEm = Instant.now()))
            estadoAtual(trabalhoId)?.let { atual ->
                if (atual.concluido) dao.concluir(trabalhoId.valor, Instant.now())
                aoProgredir(atual)
            }
        }
    }

    /**
     * Etiqueta de teste, sem lote e sem registro: confere se a linguagem
     * escolhida é a que a impressora fala. Linguagem errada sai como texto
     * solto ou papel em branco, e é melhor descobrir antes da produção.
     */
    suspend fun imprimirTeste(canal: CanalDeImpressora, impressora: ImpressoraEntidade): Result<Unit> = runCatching {
        permissaoDeEscrita.exigir()
        val modelo = modeloDe(impressora)
        val agora = LocalDateTime.now().withSecond(0).withNano(0)
        val teste = EtiquetaDeManipulado(
            loteId = Id("teste"),
            nomeDaUnidade = "Teste de impressora",
            nomeDoProduto = "Etiqueta de teste",
            manipuladoEm = agora,
            venceEm = agora.plusDays(90),
            conservacao = Conservacao.CONGELADO,
            codigoDoLote = "TESTE",
            responsavel = modelo.dialeto.rotulo,
            normas = "Se você lê este texto, a linguagem está certa.",
            urlDoQr = EtiquetaDeManipulado.BASE_DO_QR + "teste",
            aposDescongelar = PrazoDaEtiqueta(72, "HORAS")
        )
        if (!canal.conectado) canal.conectar()
        canal.enviar(Renderizador.para(modelo).renderizar(LayoutPadrao.manipulado(teste), modelo))
    }

    suspend fun estadoAtual(trabalhoId: Id): TrabalhoDeImpressao? {
        val cabecalho = dao.trabalhoAgora(trabalhoId.valor) ?: return null
        return cabecalho.paraDominio(dao.itensAgora(trabalhoId.valor))
    }

    suspend fun pausar(trabalhoId: Id, pausado: Boolean) {
        permissaoDeEscrita.exigir()
        dao.pausar(trabalhoId.valor, pausado)
    }

    /** Abre o canal certo para a impressora guardada. */
    fun canalPara(contexto: android.content.Context, impressora: ImpressoraEntidade): CanalDeImpressora =
        when (runCatching { Transporte.valueOf(impressora.transporte) }.getOrNull()) {
            Transporte.WIFI -> {
                val (host, porta) = hostEPorta(impressora.endereco)
                CanalDeRede(host, porta, descricao = impressora.nome)
            }
            else -> CanalBluetooth(contexto, impressora.endereco, impressora.nome)
        }

    fun modeloDe(impressora: ImpressoraEntidade) = ModeloDeImpressora(
        fabricante = impressora.fabricante,
        modelo = impressora.modelo,
        dialeto = runCatching { Dialeto.valueOf(impressora.dialeto) }.getOrDefault(Dialeto.ESC_POS),
        pontosPorMilimetro = impressora.pontosPorMilimetro,
        larguraMaximaEmMm = impressora.larguraMaximaEmMm,
        transportes = setOf(runCatching { Transporte.valueOf(impressora.transporte) }.getOrDefault(Transporte.BLUETOOTH_CLASSICO)),
        homologado = ModeloDeImpressora.HOMOLOGADOS.any { it.fabricante == impressora.fabricante && it.modelo == impressora.modelo && it.homologado }
    )

    /**
     * Etiqueta do lote como sai na térmica: a norma estadual vem da unidade e, no
     * congelado, o prazo após descongelar vem da regra do produto (igual ao PDF).
     */
    suspend fun etiquetaDoLote(loteId: Id, nomeDaUnidade: String): EtiquetaDeManipulado? {
        val lote = lotes.buscar(loteId) ?: return null
        val unidade = cadastro.unidade(lote.unidadeId.valor)?.nome ?: nomeDaUnidade
        val aposDescongelar = cadastro.produto(lote.produtoId.valor)?.paraDominio()
            ?.regraPara(Conservacao.DESCONGELAMENTO)
            ?.let { PrazoDaEtiqueta(it.quantidade, it.unidade.name) }
        return EtiquetaDeManipulado.de(lote, unidade, normas = lotes.normasDaUnidade(lote.unidadeId), aposDescongelar = aposDescongelar)
    }

    companion object {
        /** `192.168.0.50` ou `192.168.0.50:9100`; 9100 é o padrão das térmicas de rede. */
        fun hostEPorta(endereco: String): Pair<String, Int> {
            val partes = endereco.trim().split(":")
            val porta = partes.getOrNull(1)?.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100
            return partes.first() to porta
        }

        fun enderecoDeRedeValido(endereco: String): Boolean {
            // Só host e porta: "http://…" ou caminho não é endereço de impressora.
            if ('/' in endereco || endereco.count { it == ':' } > 1) return false
            val (host, _) = hostEPorta(endereco)
            val partes = host.split(".")
            val ipv4 = partes.size == 4 && partes.all { p -> p.toIntOrNull()?.let { it in 0..255 } == true }
            val nome = Regex("^[A-Za-z0-9]([A-Za-z0-9-]{0,62})(\\.[A-Za-z0-9-]{1,63})*$").matches(host) && !host.all { it.isDigit() || it == '.' }
            return ipv4 || nome
        }
    }
}
