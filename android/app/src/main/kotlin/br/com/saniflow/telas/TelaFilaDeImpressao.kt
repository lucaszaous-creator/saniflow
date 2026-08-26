package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.item
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeImpressao
import br.com.saniflow.core.modelo.SituacaoDeItemDeImpressao
import br.com.saniflow.core.modelo.TrabalhoDeImpressao
import br.com.saniflow.design.BarraDeProgresso
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.impressao.ServicoDeImpressao
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * Fila de impressão — o lote de produção acompanhado ao vivo.
 *
 * A mesma informação aparece na notificação persistente, para quando o celular
 * estiver no bolso e a impressora do outro lado da bancada. As duas leem o mesmo
 * registro, então não há como uma dizer 13 de 40 e a outra dizer 20 de 40.
 */
class ModeloDeFilaDeImpressao(
    private val aplicacao: SaniflowApp,
    private val trabalhoId: Id
) : ViewModel() {

    val trabalho: StateFlow<TrabalhoDeImpressao?> =
        aplicacao.repositorioDeImpressao.trabalho(trabalhoId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    fun alternarPausa(pausado: Boolean) {
        viewModelScope.launch {
            aplicacao.repositorioDeImpressao.pausar(trabalhoId, pausado)
        }
    }
}

@Composable
fun TelaFilaDeImpressao(trabalhoId: Id, aoVoltar: () -> Unit) {
    val modelo: ModeloDeFilaDeImpressao =
        lembrarModelo { ModeloDeFilaDeImpressao(it, trabalhoId) }
    val trabalho by modelo.trabalho.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = LocalContext.current

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Fila de impressão",
            subtitulo = trabalho?.impressora,
            aoVoltar = aoVoltar,
            acessorio = {
                trabalho?.let {
                    Selo(
                        texto = "${it.percentual}%",
                        tom = if (it.concluido) TomDeSelo.OK else TomDeSelo.INFO
                    )
                }
            }
        )

        val atual = trabalho ?: return@Column

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                Column(Modifier.padding(Medidas.margem)) {
                    RotuloMono(atual.nome)
                    Spacer(Modifier.height(Medidas.espaco))
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(
                            atual.emitidas.toString(),
                            style = MaterialTheme.typography.displaySmall.copy(
                                fontFamily = Monoespacada
                            ),
                            color = cores.tinta
                        )
                        Text(
                            " / ${atual.totalDeEtiquetas}",
                            style = MaterialTheme.typography.headlineSmall.copy(
                                fontFamily = Monoespacada
                            ),
                            color = cores.tinta3
                        )
                    }
                    Text(
                        "etiquetas emitidas",
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta3
                    )
                    Spacer(Modifier.height(Medidas.espaco))
                    BarraDeProgresso(
                        progresso = atual.progresso,
                        cor = if (atual.concluido) cores.ok else cores.acento
                    )
                }
                Regua(forte = true)
            }

            items(atual.itens, key = { it.id.valor }) { item ->
                LinhaDoLote(item)
                Regua()
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(
                    Modifier.padding(horizontal = Medidas.margem),
                    verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    when {
                        atual.concluido -> {
                            Text(
                                "Lote concluído. As etiquetas emitidas já estão no controle de validade.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = cores.tinta2
                            )
                            BotaoPrimario("Voltar", aoTocar = aoVoltar)
                        }
                        atual.pausado -> {
                            BotaoPrimario("Retomar impressão") {
                                modelo.alternarPausa(false)
                                ServicoDeImpressao.iniciar(contexto, atual.id)
                            }
                            BotaoSecundario("Voltar", aoTocar = aoVoltar)
                        }
                        else -> {
                            BotaoSecundario("Pausar") { modelo.alternarPausa(true) }
                            BotaoSecundario("Voltar", aoTocar = aoVoltar)
                        }
                    }

                    val comErro = atual.itens.filter { it.erro != null }
                    if (comErro.isNotEmpty()) {
                        Spacer(Modifier.height(Medidas.espacoCurto))
                        Text(
                            "Falha em ${comErro.size} item(ns). O que já saiu está registrado; " +
                                "retomar continua de onde parou, sem reimprimir o que foi emitido.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.critico
                        )
                    }
                }
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

@Composable
private fun LinhaDoLote(item: ItemDeImpressao) {
    val cores = LocalCores.current
    LinhaDeLista(
        titulo = item.descricao,
        detalhe = item.erro ?: "${item.emitidas} de ${item.quantidade} · ${item.situacao.rotulo}",
        marcador = when (item.situacao) {
            SituacaoDeItemDeImpressao.CONCLUIDO -> cores.ok
            SituacaoDeItemDeImpressao.IMPRIMINDO -> cores.acento
            SituacaoDeItemDeImpressao.ERRO -> cores.critico
            SituacaoDeItemDeImpressao.NA_FILA -> cores.linha
        },
        selo = {
            Text(
                "${item.emitidas}/${item.quantidade}",
                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Medium),
                color = cores.tinta3
            )
        }
    )
}
