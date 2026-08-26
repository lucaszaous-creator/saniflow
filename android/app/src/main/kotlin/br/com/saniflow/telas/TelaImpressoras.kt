package br.com.saniflow.telas

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.item
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.etiqueta.ModeloDeImpressora
import br.com.saniflow.dados.local.ImpressoraEntidade
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.impressao.ImpressoraPareada
import br.com.saniflow.impressao.Impressoras
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * Impressoras.
 *
 * Lista o que já está pareado no Android em vez de varrer o ambiente: parear é
 * tarefa do sistema e a pessoa já fez isso uma vez. O aplicativo reconhece o
 * modelo pelo nome anunciado e escolhe o dialeto — ZPL, ESC/POS, CPCL ou EPL.
 * Modelo desconhecido não é recusado: cai em ESC/POS e fica marcado como não
 * homologado, porque travar a cozinha por causa de um nome inesperado é pior que
 * imprimir com o dialeto mais comum do mercado.
 */
class ModeloDeImpressoras(private val aplicacao: SaniflowApp) : ViewModel() {

    private val encontradas = MutableStateFlow<List<ImpressoraPareada>>(emptyList())
    val disponiveis: StateFlow<List<ImpressoraPareada>> = encontradas.asStateFlow()

    val guardadas: StateFlow<List<ImpressoraEntidade>> =
        aplicacao.repositorioDeImpressao.impressoras()
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    fun procurar() {
        encontradas.value = Impressoras.pareadas(aplicacao)
    }

    fun usar(impressora: ImpressoraPareada) {
        viewModelScope.launch {
            aplicacao.repositorioDeImpressao.registrarImpressora(impressora, comoPadrao = true)
            aplicacao.sessao.definirImpressoraPadrao(impressora.endereco)
            procurar()
        }
    }
}

@Composable
fun TelaImpressoras(aoVoltar: () -> Unit) {
    val modelo: ModeloDeImpressoras = lembrarModelo { ModeloDeImpressoras(it) }
    val disponiveis by modelo.disponiveis.collectAsStateWithLifecycle()
    val guardadas by modelo.guardadas.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    var pediuPermissao by remember { mutableStateOf(false) }

    val pedir = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { concedidas ->
        pediuPermissao = true
        if (concedidas.values.all { it }) modelo.procurar()
    }

    Column(Modifier.fillMaxSize()) {
        CabecalhoDeTela(
            titulo = "Impressoras",
            subtitulo = "Bluetooth, USB ou Wi-Fi",
            aoVoltar = aoVoltar
        )

        LazyColumn(Modifier.fillMaxSize()) {
            if (guardadas.isNotEmpty()) {
                item { RotuloMono("Configuradas", Modifier.padding(Medidas.margem, Medidas.espaco)) }
                items(guardadas, key = { it.endereco }) { impressora ->
                    LinhaDeLista(
                        titulo = "${impressora.fabricante} ${impressora.modelo}",
                        detalhe = "${impressora.dialeto} · ${impressora.larguraMaximaEmMm} mm · ${impressora.transporte}",
                        marcador = if (impressora.padrao) cores.acento else null,
                        selo = { if (impressora.padrao) Selo("padrão", TomDeSelo.OK) }
                    )
                    Regua()
                }
            }

            item {
                Column(Modifier.padding(Medidas.margem)) {
                    RotuloMono("Pareadas no aparelho")
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    BotaoSecundario("Procurar impressoras") {
                        pedir.launch(permissoesDeBluetooth())
                    }
                }
                Regua()
            }

            if (disponiveis.isEmpty()) {
                item {
                    EstadoVazio(
                        titulo = if (pediuPermissao) "Nenhuma impressora reconhecida" else "Nada procurado ainda",
                        detalhe = if (pediuPermissao) {
                            "Pareie a impressora nas configurações de Bluetooth do Android e procure de novo."
                        } else {
                            "Toque em procurar para listar as impressoras já pareadas neste aparelho."
                        }
                    )
                }
            } else {
                items(disponiveis, key = { it.endereco }) { impressora ->
                    LinhaDeLista(
                        titulo = impressora.nome,
                        detalhe = "${impressora.modelo.dialeto.rotulo} · ${impressora.endereco}",
                        selo = {
                            Selo(
                                texto = if (impressora.modelo.homologado) "homologada" else "não homologada",
                                tom = if (impressora.modelo.homologado) TomDeSelo.OK else TomDeSelo.ATENCAO
                            )
                        },
                        aoTocar = { modelo.usar(impressora) }
                    )
                    Regua()
                }
            }

            item {
                Spacer(Modifier.height(Medidas.espacoLongo))
                Column(Modifier.padding(horizontal = Medidas.margem)) {
                    RotuloMono("Modelos homologados")
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    ModeloDeImpressora.HOMOLOGADOS.forEach {
                        Text(
                            "· ${it.nome} — ${it.dialeto.rotulo}, ${it.larguraMaximaEmMm} mm",
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta2
                        )
                    }
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    Text(
                        "Outros modelos costumam funcionar em ESC/POS. Homologar um modelo exige a " +
                            "impressora física em mãos, então a lista cresce com demanda real.",
                        style = MaterialTheme.typography.labelSmall,
                        color = cores.tinta3
                    )
                }
                Spacer(Modifier.height(96.dp))
            }
        }
    }
}

/**
 * Permissões de Bluetooth por versão.
 *
 * Até o Android 11 a varredura exigia localização; a partir do 12 há permissões
 * próprias. Pedir localização em aparelho novo assusta e reduz a taxa de aceite
 * sem necessidade nenhuma.
 */
private fun permissoesDeBluetooth(): Array<String> =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN)
    } else {
        @Suppress("DEPRECATION")
        arrayOf(
            Manifest.permission.BLUETOOTH,
            Manifest.permission.BLUETOOTH_ADMIN,
            Manifest.permission.ACCESS_FINE_LOCATION
        )
    }
