package br.com.saniflow.impressao

import br.com.saniflow.core.etiqueta.ConferenciaDeEtiqueta
import br.com.saniflow.core.etiqueta.Dialeto
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.etiqueta.LayoutPadrao
import br.com.saniflow.core.etiqueta.ModeloDeImpressora
import br.com.saniflow.core.etiqueta.Renderizador
import br.com.saniflow.core.etiqueta.Transporte
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.TrabalhoDeImpressao
import br.com.saniflow.dados.local.ImpressaoDao
import br.com.saniflow.dados.local.ImpressoraEntidade
import br.com.saniflow.dados.local.ItemDeImpressaoEntidade
import br.com.saniflow.dados.local.TrabalhoDeImpressaoEntidade
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.repositorio.RepositorioDeLotes
import br.com.saniflow.dados.repositorio.PermissaoDeEscrita
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import java.time.Instant

/**
 * Fila de impressão.
 *
 * O lote de produção é a unidade de trabalho: "quarenta etiquetas da manhã", não
 * quarenta pedidos avulsos. Isso importa porque a impressora falha no meio, e
 * retomar do décimo terceiro item só é possível se o décimo terceiro item existir
 * como registro.
 */
class RepositorioDeImpressao(
    private val dao: ImpressaoDao,
    private val lotes: RepositorioDeLotes,
    private val permissaoDeEscrita: PermissaoDeEscrita
) {

    data class Pedido(
        val loteId: Id,
        val etiqueta: EtiquetaDeManipulado,
        val copias: Int
    )

    fun trabalho(id: Id): Flow<TrabalhoDeImpressao?> = combine(
        dao.trabalho(id.valor),
        dao.itens(id.valor)
    ) { cabecalho, itens -> cabecalho?.paraDominio(itens) }

    fun trabalhosAbertos(): Flow<List<TrabalhoDeImpressaoEntidade>> = dao.trabalhosAbertos()

    fun impressoras(): Flow<List<ImpressoraEntidade>> = dao.impressoras()

    suspend fun impressoraPadrao(): ImpressoraEntidade? = dao.impressoraPadrao()

    suspend fun registrarImpressora(pareada: ImpressoraPareada, comoPadrao: Boolean) {
        permissaoDeEscrita.exigir()
        dao.salvarImpressora(
            ImpressoraEntidade(
                endereco = pareada.endereco,
                nome = pareada.nome,
                fabricante = pareada.modelo.fabricante,
                modelo = pareada.modelo.modelo,
                dialeto = pareada.modelo.dialeto.name,
                pontosPorMilimetro = pareada.modelo.pontosPorMilimetro,
                larguraMaximaEmMm = pareada.modelo.larguraMaximaEmMm,
                transporte = pareada.transporte.name,
                padrao = comoPadrao,
                ultimoUsoEm = null
            )
        )
        if (comoPadrao) dao.definirPadrao(pareada.endereco)
    }

    /**
     * Enfileira um lote de produção.
     *
     * A conferência dos campos obrigatórios acontece aqui, antes de a fila
     * existir. Deixar a validação para o momento do envio produziria uma fila com
     * itens que nunca vão imprimir, e a tela mostrando progresso que não anda.
     */
    suspend fun enfileirar(
        unidadeId: Id,
        nome: String,
        impressora: ImpressoraEntidade,
        pedidos: List<Pedido>,
        em: Instant = Instant.now()
    ): Result<Id> {
        if (permissaoDeEscrita.bloqueiaEscrita()) {
            return Result.failure(SecurityException("Entre com uma conta autorizada para registrar operações."))
        }
        val invalidos = pedidos.filterNot { ConferenciaDeEtiqueta.podeImprimir(it.etiqueta) }
        if (invalidos.isNotEmpty()) {
            val faltas = invalidos.flatMap { ConferenciaDeEtiqueta.faltas(it.etiqueta) }
                .map { it.motivo }
                .distinct()
            return Result.failure(IllegalStateException(faltas.joinToString("; ")))
        }
        if (pedidos.isEmpty()) return Result.failure(IllegalStateException("Nada a imprimir"))
        if (pedidos.any { it.copias !in 1..999 }) {
            return Result.failure(IllegalArgumentException("Informe de 1 a 999 cópias por etiqueta."))
        }

        val trabalhoId = Id.novo()
        dao.salvarFila(
            TrabalhoDeImpressaoEntidade(
                id = trabalhoId.valor,
                unidadeId = unidadeId.valor,
                nome = nome,
                impressora = impressora.nome,
                criadoEm = em
            ),
            pedidos.mapIndexed { indice, pedido ->
                ItemDeImpressaoEntidade(
                    id = Id.novo().valor,
                    trabalhoId = trabalhoId.valor,
                    loteId = pedido.loteId.valor,
                    descricao = "${pedido.etiqueta.nomeDoProduto} · ${pedido.copias} un.",
                    quantidade = pedido.copias,
                    emitidas = 0,
                    ordem = indice
                )
            }
        )
        return Result.success(trabalhoId)
    }

    /**
     * Executa a fila.
     *
     * Cada item é impresso e contabilizado antes do próximo. Se o canal cair no
     * meio, o que já saiu está registrado e a retomada continua de onde parou, em
     * vez de reimprimir tudo — reimpressão silenciosa é como aparecem três
     * etiquetas do mesmo lote em câmaras diferentes.
     */
    suspend fun executar(
        trabalhoId: Id,
        canal: CanalDeImpressora,
        modelo: ModeloDeImpressora,
        etiquetaDe: suspend (Id) -> EtiquetaDeManipulado?,
        autoria: Autoria,
        aoProgredir: suspend (TrabalhoDeImpressao) -> Unit
    ): Result<Unit> {
        val renderizador = Renderizador.para(modelo)

        return runCatching {
            permissaoDeEscrita.exigir()
            if (!canal.conectado) canal.conectar()

            for (item in dao.itensAgora(trabalhoId.valor)) {
                if (dao.trabalhoAgora(trabalhoId.valor)?.pausado == true) break
                if (item.emitidas >= item.quantidade) continue

                val etiqueta = etiquetaDe(Id(item.loteId))
                if (etiqueta == null) {
                    dao.atualizarItem(item.copy(erro = "Lote não encontrado no aparelho"))
                    continue
                }

                val faltando = item.quantidade - item.emitidas
                val bytes = renderizador.renderizar(
                    LayoutPadrao.manipulado(etiqueta),
                    modelo,
                    copias = faltando
                )

                runCatching { canal.enviar(bytes) }
                    .onSuccess {
                        dao.atualizarItem(item.copy(emitidas = item.quantidade, erro = null))
                        lotes.contarEtiquetasImpressas(Id(item.loteId), faltando, autoria)
                    }
                    .onFailure { erro ->
                        dao.atualizarItem(item.copy(erro = erro.message ?: "Falha ao enviar"))
                        throw erro
                    }

                estadoAtual(trabalhoId)?.let { aoProgredir(it) }
            }

            estadoAtual(trabalhoId)?.let { atual ->
                if (atual.concluido) dao.concluir(trabalhoId.valor, Instant.now())
                aoProgredir(atual)
            }
        }
    }

    suspend fun estadoAtual(trabalhoId: Id): TrabalhoDeImpressao? {
        val cabecalho = dao.trabalhoAgora(trabalhoId.valor) ?: return null
        return cabecalho.paraDominio(dao.itensAgora(trabalhoId.valor))
    }

    suspend fun pausar(trabalhoId: Id, pausado: Boolean) {
        permissaoDeEscrita.exigir()
        dao.pausar(trabalhoId.valor, pausado)
    }

    /** Abre o canal correto para a impressora guardada. */
    fun canalPara(contexto: android.content.Context, impressora: ImpressoraEntidade): CanalDeImpressora =
        when (runCatching { Transporte.valueOf(impressora.transporte) }.getOrNull()) {
            Transporte.WIFI -> CanalDeRede(impressora.endereco, descricao = impressora.nome)
            else -> CanalBluetooth(contexto, impressora.endereco, impressora.nome)
        }

    fun modeloDe(impressora: ImpressoraEntidade) = ModeloDeImpressora(
        fabricante = impressora.fabricante,
        modelo = impressora.modelo,
        dialeto = runCatching { Dialeto.valueOf(impressora.dialeto) }.getOrDefault(Dialeto.ESC_POS),
        pontosPorMilimetro = impressora.pontosPorMilimetro,
        larguraMaximaEmMm = impressora.larguraMaximaEmMm,
        transportes = setOf(
            runCatching { Transporte.valueOf(impressora.transporte) }
                .getOrDefault(Transporte.BLUETOOTH_CLASSICO)
        )
    )

    /** Pré-visualização em texto do que será enviado, para a tela de diagnóstico. */
    fun previsualizar(etiqueta: EtiquetaDeManipulado, modelo: ModeloDeImpressora): String {
        val bytes = Renderizador.para(modelo).renderizar(LayoutPadrao.manipulado(etiqueta), modelo)
        return String(bytes, if (modelo.dialeto.aceitaUtf8) Charsets.UTF_8 else Charsets.US_ASCII)
    }

    suspend fun etiquetaDoLote(loteId: Id, nomeDaUnidade: String): EtiquetaDeManipulado? {
        val lote: Lote = lotes.buscar(loteId) ?: return null
        // A norma estadual vem da unidade do lote: é esta etiqueta que chega à
        // impressora, e ela precisa dizer o mesmo que a prévia conferida.
        return EtiquetaDeManipulado.de(
            lote, nomeDaUnidade, normas = lotes.normasDaUnidade(lote.unidadeId)
        )
    }
}
