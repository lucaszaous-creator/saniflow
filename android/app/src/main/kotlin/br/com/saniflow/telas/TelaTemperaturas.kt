package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.temperatura.AnaliseDeResfriamento
import br.com.saniflow.dados.repositorio.RepositorioDeTemperaturas
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.ResumoDeArea
import br.com.saniflow.design.CampoDeTextoSimples
import br.com.saniflow.design.LinhaDeEquipamento
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Nota
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.notificacao.ServicoDeResfriamento
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDateTime

/**
 * Temperaturas — rotina por turno, com faixa por equipamento.
 *
 * Cada linha diz três coisas: qual a faixa, qual foi a última leitura e se falta
 * medir neste turno. Um desvio abre a exigência de ação corretiva na mesma tela,
 * porque desvio registrado sem correção registrada é meio registro.
 */
class ModeloDeTemperaturas(private val aplicacao: SaniflowApp) : ViewModel() {
    private val falha = MutableStateFlow<String?>(null)
    val erro = falha.asStateFlow()
    private val gravando = mutableSetOf<Id>()


    @OptIn(ExperimentalCoroutinesApi::class)
    val linhas: StateFlow<List<RepositorioDeTemperaturas.LinhaDeEquipamento>> =
        aplicacao.sessao.estado
            .flatMapLatest { sessao ->
                sessao.unidadeAtual?.let { unidade ->
                    aplicacao.repositorioDeTemperaturas.painelDoTurno(
                        unidade,
                        Turno.de(LocalDateTime.now().hour)
                    )
                } ?: flowOf(emptyList())
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    @OptIn(ExperimentalCoroutinesApi::class)
    val resfriamentos: StateFlow<List<Resfriamento>> = aplicacao.sessao.estado
        .flatMapLatest { sessao ->
            sessao.unidadeAtual
                ?.let { aplicacao.repositorioDeTemperaturas.resfriamentosAtivos(it) }
                ?: flowOf(emptyList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val turno: Turno get() = Turno.de(LocalDateTime.now().hour)

    fun registrar(equipamentoId: Id, leitura: Double) {
        if (!gravando.add(equipamentoId)) return
        falha.value = null
        viewModelScope.launch {
            try {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            val equipamento = linhas.value.firstOrNull { it.equipamento.id == equipamentoId }
                ?.equipamento ?: return@launch

            aplicacao.repositorioDeTemperaturas.registrarMedicao(
                unidadeId = unidade,
                equipamento = equipamento,
                leitura = leitura,
                autoria = sessao.autoria()
            )
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível salvar a medição. Tente novamente."
            } finally {
                gravando.remove(equipamentoId)
            }
        }
    }

    fun registrarAcaoCorretiva(medicaoId: Id, descricao: String) {
        viewModelScope.launch {
            try {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            aplicacao.repositorioDeTemperaturas.registrarAcaoCorretiva(
                medicaoId = medicaoId,
                unidadeId = unidade,
                descricao = descricao,
                autoria = sessao.autoria()
            )
            } catch (cancelado: CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                falha.value = erro.message ?: "Não foi possível registrar a ação corretiva."
            }
        }
    }

    fun iniciarResfriamento(nomeDoProduto: String, temperaturaInicial: Double, aoIniciar: (Id) -> Unit) {
        viewModelScope.launch {
            try {
            val sessao = aplicacao.estadoDaSessao()
            val unidade = sessao.unidadeAtual ?: return@launch
            val resfriamento = aplicacao.repositorioDeTemperaturas.iniciarResfriamento(
                unidadeId = unidade,
                loteId = null,
                nomeDoProduto = nomeDoProduto,
                codigoDoLote = null,
                temperaturaInicial = temperaturaInicial,
                temperaturaAlvo = 4.0,
                limiteEmHoras = 6,
                autoria = sessao.autoria()
            )
            aoIniciar(resfriamento.id)
                    } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                android.widget.Toast.makeText(aplicacao, erro.message ?: "Não foi possível salvar. Tente novamente.", android.widget.Toast.LENGTH_LONG).show()
            }
        }
    }
}

@Composable
fun TelaTemperaturas(aoAbrirResfriamento: (Id) -> Unit) {
    val modelo: ModeloDeTemperaturas = lembrarModelo { ModeloDeTemperaturas(it) }
    val linhas by modelo.linhas.collectAsStateWithLifecycle()
    val erro by modelo.erro.collectAsStateWithLifecycle()
    val resfriamentos by modelo.resfriamentos.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = androidx.compose.ui.platform.LocalContext.current

    var medindo by remember { mutableStateOf<Id?>(null) }
    var leitura by remember { mutableStateOf("") }
    var corrigindo by remember { mutableStateOf<Id?>(null) }
    var correcao by remember { mutableStateOf("") }

    val desvios = linhas.count { it.exigeAcaoCorretiva }

    /*
     * A ordem é a da urgência, e não a do cadastro.
     *
     * Quem abre a tela quer saber o que está fora da faixa e o que falta medir
     * neste turno; ordem de cadastro põe isso no meio de uma lista de doze
     * equipamentos em dia. Desvio primeiro, pendente depois, o resto por nome.
     */
    val porUrgencia = remember(linhas) {
        linhas.sortedWith(
            // O tipo é o do repositório; o `LinhaDeEquipamento` importado de
            // `design` é a peça que desenha a linha, e não o dado dela.
            compareByDescending<RepositorioDeTemperaturas.LinhaDeEquipamento> { it.exigeAcaoCorretiva }
                .thenByDescending { it.pendenteNoTurno }
                .thenBy { it.equipamento.nome }
        )
    }

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Temperaturas",
            subtitulo = "Turno da ${modelo.turno.rotulo.lowercase()}",
            acessorio = {
                if (desvios > 0) Selo("$desvios desvio", TomDeSelo.CRITICO)
                else Selo("em dia", TomDeSelo.OK)
            }
        )

        LazyColumn(Modifier.fillMaxSize()) {
            item {
                val pendentes = linhas.count { it.pendenteNoTurno }
                ResumoDeArea(
                    titulo = if (desvios > 0) "$desvios equipamento(s) precisam de atenção" else "$pendentes medição(ões) pendentes no turno",
                    detalhe = "Toque no equipamento para registrar a leitura. Desvios aparecem primeiro e pedem uma ação corretiva.",
                    tom = if (desvios > 0) TomDeSelo.CRITICO else if (pendentes > 0) TomDeSelo.ATENCAO else TomDeSelo.OK
                )
            }
            erro?.let { mensagem ->
                item { Text(mensagem, modifier = Modifier.padding(Medidas.margem), color = MaterialTheme.colorScheme.error) }
            }
            if (resfriamentos.isNotEmpty()) {
                item {
                    RotuloMono("Processos em andamento", Modifier.padding(Medidas.margem, Medidas.espaco))
                }
                items(resfriamentos, key = { it.id.valor }) { resfriamento ->
                    val estado = AnaliseDeResfriamento.estado(resfriamento, Instant.now())
                    Row(
                        Modifier
                            .fillMaxWidth()
                            // Resfriamento é processo, não desvio. Em branco, no
                            // meio das linhas brancas dos equipamentos, a pessoa
                            // o procurava duas vezes.
                            .background(cores.infoFundo)
                            .clickable { aoAbrirResfriamento(resfriamento.id) }
                            .padding(Medidas.margem, 12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                resfriamento.nomeDoProduto,
                                style = MaterialTheme.typography.titleMedium,
                                color = cores.tinta
                            )
                            Text(
                                "${formatarTemperatura(estado.temperaturaAtual)} · alvo " +
                                    "${formatarTemperatura(estado.temperaturaAlvo)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = cores.tinta3
                            )
                        }
                        Text(
                            estado.rotuloDoRestante(),
                            style = MaterialTheme.typography.headlineSmall.copy(fontFamily = Monoespacada),
                            color = if (estado.situacao == AnaliseDeResfriamento.Situacao.ESTOURADO) {
                                cores.critico
                            } else {
                                cores.acento
                            }
                        )
                    }
                    Regua()
                }
            }

            item {
                RotuloMono("Equipamentos", Modifier.padding(Medidas.margem, Medidas.espaco))
            }

            items(porUrgencia, key = { it.equipamento.id.valor }) { linha ->
                Column {
                    // Três colunas alinhadas, sem selo: o estado sai pela barra
                    // lateral e pelo fundo tonal, o que libera a direita para a
                    // leitura em mono — a coluna que a cozinha varre na vertical.
                    LinhaDeEquipamento(
                        nome = linha.equipamento.nome,
                        faixa = linha.equipamento.faixa.rotulo(),
                        leitura = linha.ultimaLeitura?.let { formatarTemperatura(it.leitura) } ?: "—",
                        tom = when {
                            linha.desvio -> TomDeSelo.CRITICO
                            linha.pendenteNoTurno -> TomDeSelo.ATENCAO
                            linha.ultimaLeitura != null -> TomDeSelo.OK
                            else -> TomDeSelo.NEUTRO
                        },
                        aoTocar = {
                            medindo = if (medindo == linha.equipamento.id) null else linha.equipamento.id
                            leitura = ""
                        }
                    )

                    if (medindo == linha.equipamento.id) {
                        Column(Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco)) {
                            CampoNumerico(
                                valor = leitura,
                                aoMudar = { leitura = it },
                                dica = "Leitura em °C"
                            )
                            Spacer(Modifier.height(Medidas.espacoCurto))
                            BotaoPrimario(
                                texto = "Registrar medição",
                                habilitado = leitura.paraTemperatura() != null
                            ) {
                                leitura.paraTemperatura()?.let {
                                    modelo.registrar(linha.equipamento.id, it)
                                }
                                medindo = null
                                leitura = ""
                            }
                        }
                    }

                    if (linha.exigeAcaoCorretiva) {
                        val medicao = linha.ultimaLeitura!!
                        Column(
                            Modifier
                                .padding(horizontal = Medidas.margem)
                                .padding(bottom = Medidas.espaco)
                        ) {
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(Medidas.raio2))
                                    .background(cores.criticoFundo)
                                    .padding(12.dp)
                            ) {
                                Text(
                                    "Desvio de ${formatarTemperatura(
                                        linha.equipamento.faixa.desvioEmGraus(medicao.leitura), 1
                                    )} fora da faixa. Registre a ação corretiva.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = cores.critico
                                )
                            }
                            Spacer(Modifier.height(Medidas.espacoCurto))
                            Nota(
                                texto = "Ação corretiva exigida em ${linha.equipamento.nome}",
                                tom = TomDeSelo.ATENCAO
                            )
                            Spacer(Modifier.height(Medidas.espacoCurto))
                            if (corrigindo == medicao.id) {
                                CampoDeTextoSimples(
                                    valor = correcao,
                                    aoMudar = { correcao = it },
                                    dica = "O que foi feito diante do desvio",
                                    linhas = 2
                                )
                                Spacer(Modifier.height(Medidas.espacoCurto))
                                BotaoPrimario(
                                    texto = "Salvar ação corretiva",
                                    habilitado = correcao.isNotBlank()
                                ) {
                                    modelo.registrarAcaoCorretiva(medicao.id, correcao)
                                    corrigindo = null
                                    correcao = ""
                                }
                            } else {
                                BotaoSecundario("Registrar ação corretiva") {
                                    corrigindo = medicao.id
                                }
                            }
                        }
                    }
                }
                Regua()
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(
                    Modifier.padding(horizontal = Medidas.margem),
                    verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
                ) {
                    BotaoSecundario("Iniciar resfriamento") {
                        modelo.iniciarResfriamento("Preparação quente", 80.0) { id ->
                            ServicoDeResfriamento.iniciar(contexto)
                            aoAbrirResfriamento(id)
                        }
                    }
                    Text(
                        "O cronômetro continua contando com a tela apagada e aparece na notificação.",
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta3
                    )
                }
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

/** Aceita vírgula e o sinal de menos tipográfico que o teclado brasileiro produz. */
internal fun String.paraTemperatura(): Double? =
    trim().replace(',', '.').replace('−', '-').toDoubleOrNull()

@Composable
internal fun CampoNumerico(
    valor: String,
    aoMudar: (String) -> Unit,
    dica: String,
    modifier: Modifier = Modifier
) {
    val cores = LocalCores.current
    Box(
        modifier
            .fillMaxWidth()
            .height(Medidas.alvoDeToque)
            .clip(RoundedCornerShape(Medidas.raio2))
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.CenterStart
    ) {
        if (valor.isEmpty()) {
            Text(dica, style = MaterialTheme.typography.bodyMedium, color = cores.tinta4)
        }
        androidx.compose.foundation.text.BasicTextField(
            value = valor,
            onValueChange = aoMudar,
            singleLine = true,
            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                keyboardType = KeyboardType.Number
            ),
            // 21sp, como a leitura registrada logo acima: o número digitado
            // tem o tamanho do número lido, senão a conferência muda de corpo
            // no meio do gesto.
            textStyle = MaterialTheme.typography.headlineSmall.copy(
                color = cores.tinta,
                fontFamily = Monoespacada
            ),
            cursorBrush = androidx.compose.ui.graphics.SolidColor(cores.acento),
            modifier = Modifier.fillMaxWidth()
        )
    }
}
