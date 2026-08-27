package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.documento.DocumentoNaLista
import br.com.saniflow.core.documento.SituacaoDoDocumento
import br.com.saniflow.core.relatorio.DossieDeInspecao
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CartaoDeMetrica
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDate

/**
 * Documentos da unidade.
 *
 * POP, manual de boas práticas, laudo de água, controle de pragas, alvará. É o
 * achado mais barato que um fiscal encontra: não exige medir nada, não exige
 * testemunha, e derruba a unidade sozinho.
 *
 * A tela abre pelo que está vencendo, não pelo alfabeto. Quem entra aqui quer
 * saber o que precisa renovar — para encontrar um documento específico existe a
 * busca do painel.
 */
class ModeloDeDocumentos(private val aplicacao: SaniflowApp) : ViewModel() {

    data class Estado(
        val documentos: List<DocumentoNaLista> = emptyList(),
        val dossie: DossieDeInspecao? = null,
        val gerando: Boolean = false
    )

    @OptIn(ExperimentalCoroutinesApi::class)
    val documentos: StateFlow<List<DocumentoNaLista>> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeCadastro.pastaDeDocumentos(it) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    /**
     * Monta o dossiê dos últimos seis meses.
     *
     * Seis meses porque é o período que a fiscalização costuma pedir, e porque é
     * o que o site mostra no depoimento. Fica explícito na tela para ninguém
     * achar que exportou o histórico inteiro.
     */
    fun gerarDossie() {
        if (interno.value.gerando) return
        interno.value = interno.value.copy(gerando = true)
        viewModelScope.launch {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual
            if (unidade == null) {
                interno.value = interno.value.copy(gerando = false)
                return@launch
            }
            val hoje = LocalDate.now()
            interno.value = Estado(
                dossie = aplicacao.repositorioDeCadastro.dossie(
                    unidadeId = unidade,
                    nomeDaUnidade = sessao.nomeDaUnidadeAtual,
                    de = hoje.minusMonths(MESES_DO_DOSSIE),
                    ate = hoje,
                    geradoPor = sessao.nome.ifBlank { "Equipe" }
                ),
                gerando = false
            )
        }
    }

    private companion object {
        const val MESES_DO_DOSSIE = 6L
    }
}

@Composable
fun TelaDocumentos(aoVoltar: () -> Unit) {
    val modelo: ModeloDeDocumentos = lembrarModelo { ModeloDeDocumentos(it) }
    val documentos by modelo.documentos.collectAsStateWithLifecycle()
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current

    val pendentes = documentos.count { it.situacao.exigeAcao }
    val vencidos = documentos.count { it.situacao == SituacaoDoDocumento.VENCIDO }

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Documentos",
            subtitulo = "POP, laudos e alvará, com controle de vencimento",
            aoVoltar = aoVoltar,
            acessorio = {
                if (pendentes > 0) {
                    Selo(
                        texto = "$pendentes a renovar",
                        tom = if (vencidos > 0) TomDeSelo.CRITICO else TomDeSelo.ATENCAO
                    )
                }
            }
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
                    horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    CartaoDeMetrica(
                        rotulo = "Vigentes",
                        valor = documentos.size.toString(),
                        modifier = Modifier.weight(1f)
                    )
                    CartaoDeMetrica(
                        rotulo = "Vencidos",
                        valor = vencidos.toString(),
                        modifier = Modifier.weight(1f),
                        corDoValor = if (vencidos > 0) cores.critico else null
                    )
                    CartaoDeMetrica(
                        rotulo = "Renovar",
                        valor = (pendentes - vencidos).coerceAtLeast(0).toString(),
                        modifier = Modifier.weight(1f),
                        corDoValor = if (pendentes > vencidos) cores.atencao else null
                    )
                }
                Regua(forte = true)
            }

            if (documentos.isEmpty()) {
                item {
                    EstadoVazio(
                        titulo = "Nenhum documento nesta unidade",
                        detalhe = "Os documentos chegam pela sincronização. " +
                            "Enquanto não houver nenhum, o dossiê sai com a lacuna declarada."
                    )
                }
            } else {
                item {
                    RotuloMono("Pasta da unidade", Modifier.padding(Medidas.margem, Medidas.espaco))
                }
                items(documentos, key = { it.documento.id.valor }) { linha ->
                    LinhaDeDocumento(linha)
                    Regua()
                }
            }

            item { BlocoDoDossie(estado, modelo::gerarDossie) }
        }
    }
}

@Composable
private fun LinhaDeDocumento(linha: DocumentoNaLista) {
    val cores = LocalCores.current
    val versao = if (linha.versoesAnteriores > 0) {
        " · ${linha.versoesAnteriores + 1}ª versão"
    } else {
        ""
    }
    LinhaDeLista(
        titulo = linha.documento.titulo,
        detalhe = linha.documento.tipo.rotulo + versao,
        marcador = when (linha.situacao) {
            SituacaoDoDocumento.VENCIDO -> cores.critico
            SituacaoDoDocumento.VENCE_EM_30_DIAS -> cores.atencao
            SituacaoDoDocumento.VENCE_EM_90_DIAS -> cores.info
            else -> cores.ok
        },
        selo = {
            Selo(
                texto = linha.rotuloDePrazo(),
                tom = when (linha.situacao) {
                    SituacaoDoDocumento.VENCIDO -> TomDeSelo.CRITICO
                    SituacaoDoDocumento.VENCE_EM_30_DIAS -> TomDeSelo.ATENCAO
                    SituacaoDoDocumento.VENCE_EM_90_DIAS -> TomDeSelo.INFO
                    else -> TomDeSelo.NEUTRO
                }
            )
        }
    )
}

/**
 * O dossiê exportável.
 *
 * Mostra a contagem por seção e, principalmente, as lacunas. Um dossiê com
 * lacuna é pior que um dossiê curto — a lacuna aparece na inspeção de qualquer
 * jeito, e é melhor descobrir aqui.
 */
@Composable
private fun BlocoDoDossie(estado: ModeloDeDocumentos.Estado, aoGerar: () -> Unit) {
    val cores = LocalCores.current
    val dossie = estado.dossie

    Column(Modifier.padding(Medidas.margem)) {
        RotuloMono("Dossiê de inspeção")
        Spacer(Modifier.height(Medidas.espacoCurto))
        Text(
            "Reúne os últimos seis meses de registro da unidade: etiquetas, baixas, " +
                "temperaturas, visitas e documentos vigentes.",
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3
        )
        Spacer(Modifier.height(Medidas.espaco))

        BotaoPrimario(
            texto = if (estado.gerando) "Reunindo registros…" else "Gerar dossiê da unidade",
            habilitado = !estado.gerando,
            aoTocar = aoGerar
        )

        if (dossie != null) {
            Spacer(Modifier.height(Medidas.espacoLongo))
            Text(
                dossie.titulo(),
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(Medidas.espacoCurto))
            Text(
                "${dossie.totalDeRegistros} registros",
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3
            )
            Spacer(Modifier.height(Medidas.espaco))

            dossie.secoes.forEach { secao ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(vertical = 6.dp),
                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            secao.nome,
                            style = MaterialTheme.typography.bodyMedium,
                            color = cores.tinta,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        secao.observacao?.let {
                            Text(
                                it,
                                style = MaterialTheme.typography.labelSmall,
                                color = cores.tinta3,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                    Spacer(Modifier.width(Medidas.espaco))
                    Selo(
                        texto = secao.quantidade.toString(),
                        tom = if (secao.quantidade == 0) TomDeSelo.ATENCAO else TomDeSelo.NEUTRO
                    )
                }
            }

            if (dossie.lacunas.isNotEmpty()) {
                Spacer(Modifier.height(Medidas.espacoCurto))
                Text(
                    "Sem registro no período: ${dossie.lacunas.joinToString().lowercase()}. " +
                        "A lacuna vai declarada na capa do documento.",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.atencao
                )
            }
        }

        Spacer(Modifier.height(96.dp))
    }
}
