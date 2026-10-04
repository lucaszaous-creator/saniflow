package br.com.saniflow.telas

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.captura.Qr
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MovimentoDeLote
import br.com.saniflow.core.modelo.formatoBr
import br.com.saniflow.core.modelo.formatoCompletoBr
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.SituacaoDeValidade
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeLeitura
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * Rastreio do lote — o que a leitura do QR abre.
 *
 * Mostra o histórico completo: quem etiquetou, onde guardou, quem conferiu a
 * temperatura e o que aconteceu depois. É esta tela que transforma uma etiqueta
 * colada num pote em rastreabilidade defensável.
 */
class ModeloDeRastreio(
    private val aplicacao: SaniflowApp,
    private val loteId: Id
) : ViewModel() {

    private val falha = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
    val erro: StateFlow<String?> = falha

    val lote: StateFlow<Lote?> = aplicacao.repositorioDeLotes.observar(loteId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    val movimentos: StateFlow<List<MovimentoDeLote>> =
        aplicacao.repositorioDeLotes.movimentos(loteId)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun darBaixa(motivo: MotivoDeBaixa, observacao: String?) {
        viewModelScope.launch {
            falha.value = null
            try {
            val atual = lote.value ?: return@launch
            val sessao = aplicacao.estadoDaSessao()
            aplicacao.repositorioDeLotes.darBaixa(
                loteId = loteId,
                motivo = motivo,
                quantidade = atual.quantidade,
                observacao = observacao,
                custoEstimado = custoEstimado(atual),
                autoria = sessao.autoria()
            )
            br.com.saniflow.sync.TrabalhoDeSincronizacao.agora(aplicacao)
            } catch (cancelamento: kotlinx.coroutines.CancellationException) {
                throw cancelamento
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível salvar a baixa. Tente novamente."
            }
        }
    }

    /**
     * Custo da perda.
     *
     * Sai da ficha técnica quando o produto tem uma. Sem ficha, o custo fica em
     * branco em vez de ser estimado: número inventado num relatório de perdas
     * contamina a única métrica que faz a cozinha mudar de comportamento.
     */
    private suspend fun custoEstimado(lote: Lote): Long? {
        val sessao = aplicacao.estadoDaSessao()
        if (!sessao.perfil.veCusto) return null
        val unidade = sessao.unidadeAtual ?: return null
        val produto = aplicacao.banco.cadastroDao().produto(lote.produtoId.valor) ?: return null
        val fichaId = produto.fichaTecnicaId?.let(::Id) ?: return null
        val ficha = aplicacao.repositorioDeCadastro.fichaCalculadaAgora(fichaId, unidade) ?: return null
        return br.com.saniflow.core.ficha.CustoDoLote.estimar(ficha, lote.quantidade, lote.unidadeDeMedida)
    }

    suspend fun etiqueta(): EtiquetaDeManipulado? {
        val atual = lote.value ?: return null
        val sessao = aplicacao.estadoDaSessao()
        // Reimpressão sai igual à primeira: a norma estadual vem da unidade.
        return EtiquetaDeManipulado.de(
            atual,
            sessao.nomeDaUnidadeAtual,
            normas = aplicacao.repositorioDeLotes.normasDaUnidade(atual.unidadeId)
        )
    }
}

@Composable
fun TelaRastreio(loteId: Id, aoVoltar: () -> Unit) {
    val modelo: ModeloDeRastreio = lembrarModelo { ModeloDeRastreio(it, loteId) }
    val erro by modelo.erro.collectAsStateWithLifecycle()
    val lote by modelo.lote.collectAsStateWithLifecycle()
    val movimentos by modelo.movimentos.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    var escolhendoMotivo by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Rastreio do lote",
            subtitulo = lote?.codigo,
            aoVoltar = aoVoltar,
            acessorio = {
                lote?.let {
                    val situacao = it.situacao(LocalDateTime.now())
                    Selo(
                        texto = if (it.ativo) it.rotuloDePrazo(LocalDateTime.now()) else "baixado",
                        tom = when {
                            !it.ativo -> TomDeSelo.NEUTRO
                            situacao == SituacaoDeValidade.VENCIDO -> TomDeSelo.CRITICO
                            situacao == SituacaoDeValidade.VENCE_EM_48H -> TomDeSelo.ATENCAO
                            else -> TomDeSelo.OK
                        }
                    )
                }
            }
        )

        val atual = lote ?: return@Column

        LazyColumn(Modifier.fillMaxSize()) {
            item { ResumoDeArea("Histórico deste lote", "Confira origem, validade e eventos. As movimentações mantêm a autoria e a data do registro.") }
            erro?.let { mensagem -> item { Text(mensagem, Modifier.padding(Medidas.margem), color = cores.critico) } }
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(Medidas.margem),
                    verticalAlignment = Alignment.Top
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            atual.nomeDoProduto,
                            style = MaterialTheme.typography.headlineSmall,
                            color = cores.tinta
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            atual.codigo,
                            style = MaterialTheme.typography.titleMedium.copy(fontFamily = Monoespacada),
                            color = cores.acento
                        )
                    }
                    Spacer(Modifier.width(Medidas.espaco))
                    Box(
                        Modifier
                            .size(88.dp)
                            .clip(RoundedCornerShape(Medidas.raio2))
                            .background(Color.White)
                            .padding(4.dp)
                    ) {
                        val imagem = remember(atual.id) {
                            Qr.imagem(EtiquetaDeManipulado.BASE_DO_QR + atual.id.valor, 240)
                        }
                        Image(
                            bitmap = imagem,
                            contentDescription = "QR de rastreio do lote ${atual.codigo}",
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
                Regua(forte = true)
            }

            item {
                Column(Modifier.padding(horizontal = Medidas.margem)) {
                    CampoDeLeitura(
                        "Manipulação",
                        atual.validade.manipuladoEm.formatoCompletoBr(),
                        mono = true
                    )
                    Regua()
                    CampoDeLeitura(
                        "Validade",
                        atual.validade.venceEm.toLocalDate().formatoBr(),
                        mono = true,
                        corDoValor = if (atual.situacao(LocalDateTime.now()) == SituacaoDeValidade.VENCIDO) {
                            cores.critico
                        } else {
                            cores.tinta
                        }
                    )
                    Regua()
                    CampoDeLeitura("Conservação", atual.validade.conservacao.descricaoEtiqueta)
                    Regua()
                    CampoDeLeitura(
                        "Quantidade",
                        formatarQuantidade(atual.quantidade, atual.unidadeDeMedida),
                        mono = true
                    )
                    Regua()
                    CampoDeLeitura("Responsável", atual.autoria.rotuloEtiqueta())
                    atual.nomeDoLocal?.let {
                        Regua()
                        CampoDeLeitura("Local", it)
                    }
                    atual.baixa?.let { baixa ->
                        Regua()
                        CampoDeLeitura(
                            "Baixa",
                            listOfNotNull(baixa.motivo.rotulo, baixa.observacao).joinToString(" · "),
                            corDoValor = cores.critico
                        )
                    }
                }
                Regua(forte = true)
            }

            item {
                RotuloMono(
                    "Histórico",
                    Modifier.padding(Medidas.margem, Medidas.espaco)
                )
            }

            items(movimentos, key = { it.id.valor }) { movimento ->
                LinhaDoHistorico(movimento)
                Regua()
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(
                    Modifier.padding(horizontal = Medidas.margem),
                    verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    if (atual.ativo) {
                        if (escolhendoMotivo) {
                            RotuloMono("Motivo da baixa")
                            MotivoDeBaixa.entries.forEach { motivo ->
                                BotaoSecundario(motivo.rotulo) {
                                    modelo.darBaixa(motivo, null)
                                    escolhendoMotivo = false
                                }
                            }
                            Text(
                                "A baixa exige motivo e fica registrada com autor, data e hora.",
                                style = MaterialTheme.typography.bodySmall,
                                color = cores.tinta3
                            )
                        } else {
                            BotaoPrimario("Registrar baixa") { escolhendoMotivo = true }
                        }
                    } else {
                        Text(
                            "Este lote já recebeu baixa. O registro permanece consultável e não " +
                                "pode ser apagado.",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3
                        )
                    }
                    BotaoSecundario("Voltar", aoTocar = aoVoltar)
                }
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

@Composable
private fun LinhaDoHistorico(movimento: MovimentoDeLote) {
    val cores = LocalCores.current
    val quando = movimento.autoria.em.atZone(ZoneId.systemDefault()).toLocalDateTime()

    Row(
        Modifier
            .fillMaxWidth()
            .clickable(enabled = false) {}
            .padding(horizontal = Medidas.margem, vertical = 12.dp)
    ) {
        Box(
            Modifier
                .padding(top = 6.dp)
                .size(7.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(cores.acento)
        )
        Spacer(Modifier.width(Medidas.espaco))
        Column(Modifier.weight(1f)) {
            Text(
                movimento.tipo.rotulo,
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta
            )
            movimento.detalhe?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
            }
            Text(
                buildString {
                    append(quando.formatoCompletoBr())
                    append(" · ")
                    append(movimento.autoria.nome)
                    movimento.temperatura?.let {
                        append(" · ")
                        append(formatarTemperatura(it))
                    }
                    movimento.autoria.onde?.let {
                        append(" · ")
                        append(it.rotulo())
                    }
                },
                style = MaterialTheme.typography.labelSmall,
                color = cores.tinta3
            )
        }
    }
}
