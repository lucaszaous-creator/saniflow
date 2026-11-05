package br.com.saniflow.telas

import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.etiqueta.Dialeto
import br.com.saniflow.core.etiqueta.ModeloDeImpressora
import br.com.saniflow.core.etiqueta.Transporte
import br.com.saniflow.dados.local.ImpressoraEntidade
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import br.com.saniflow.impressao.ImpressoraPareada
import br.com.saniflow.impressao.Impressoras
import br.com.saniflow.impressao.RepositorioDeImpressao
import br.com.saniflow.impressao.ServicoDeImpressao
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Como a linguagem aparece para quem escolhe: o nome e onde ela costuma estar. */
internal fun rotuloDaLinguagem(d: Dialeto): String = when (d) {
    Dialeto.ZPL -> "ZPL · Zebra"
    Dialeto.EPL -> "EPL / PPLB · Argox e Elgin"
    Dialeto.ESC_POS -> "ESC/POS · térmicas de cupom"
    Dialeto.CPCL -> "CPCL · portáteis Zebra"
}

/**
 * Impressoras da cozinha (etapa 2 da impressão de etiquetas).
 *
 * Cada cozinha usa a impressora que tem. A pessoa escolhe uma impressora já
 * pareada no Bluetooth do Android, ou informa o IP de uma impressora de rede, e
 * diz a linguagem dela (o manual traz). O Bopra traduz a mesma etiqueta para essa
 * linguagem. "Imprimir teste" confere a escolha antes da produção: linguagem
 * errada sai como texto solto ou papel em branco.
 */
@Composable
fun TelaImpressoras(aoVoltar: () -> Unit) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val escopo = rememberCoroutineScope()
    val repositorio = remember { app.repositorioDeImpressao }

    val sessao by app.sessao.estado.collectAsState(initial = null)
    val podeConfigurar = sessao?.perfil?.somenteLeitura == false
    val guardadas by repositorio.impressoras().collectAsState(initial = emptyList())
    var pareadas by remember { mutableStateOf<List<ImpressoraPareada>?>(null) }
    var escolhendoLinguagem by remember { mutableStateOf<ImpressoraPareada?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }
    var testando by remember { mutableStateOf<String?>(null) }
    var enderecoDeRede by remember { mutableStateOf("") }
    var linguagemDeRede by remember { mutableStateOf(Dialeto.ZPL) }

    fun procurar() {
        pareadas = Impressoras.pareadas(contexto)
        aviso = when {
            !Impressoras.temPermissaoDeBluetooth(contexto) -> "Sem permissão de Bluetooth, o Bopra não vê as impressoras pareadas."
            !Impressoras.bluetoothDisponivel(contexto) -> "Ligue o Bluetooth do aparelho e procure de novo."
            pareadas.isNullOrEmpty() -> "Nenhum aparelho pareado. Pareie a impressora nas configurações de Bluetooth do Android e procure de novo."
            else -> null
        }
    }
    val pedir = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { procurar() }

    fun guardar(endereco: String, nome: String, modelo: ModeloDeImpressora, transporte: Transporte) {
        escopo.launch {
            aviso = runCatching { repositorio.guardar(endereco, nome, modelo, transporte) }
                .fold({ "${nome.ifBlank { modelo.nome }} é a impressora da cozinha. Faça uma etiqueta de teste." }, { it.message ?: "Não foi possível guardar." })
        }
    }

    fun testar(impressora: ImpressoraEntidade) {
        testando = impressora.endereco
        escopo.launch {
            val resultado = withContext(Dispatchers.IO) {
                repositorio.canalPara(contexto, impressora).use { repositorio.imprimirTeste(it, impressora) }
            }
            testando = null
            aviso = resultado.fold(
                { "Etiqueta de teste enviada. Se saiu texto solto ou papel em branco, troque a linguagem." },
                { ServicoDeImpressao.mensagemDeFalha(it) }
            )
        }
    }

    AreaResponsiva(larguraMaxima = 760.dp) {
        CabecalhoDeTela(titulo = "Impressoras", subtitulo = "Bluetooth ou Wi-Fi, na linguagem da sua impressora", aoVoltar = aoVoltar)
        LazyColumn(Modifier.weight(1f)) {
            aviso?.let { texto ->
                item {
                    BlocoDaArea {
                        Text(texto, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                    }
                }
            }

            item { SecaoDaArea("Impressora da cozinha", detalhe = "A etiqueta sai na impressora padrão deste aparelho") }
            if (guardadas.isEmpty()) {
                item { EstadoDaArea("Nenhuma impressora escolhida", "Escolha uma impressora pareada no Bluetooth ou informe o IP de uma impressora de rede.") }
            }
            items(guardadas, key = { it.endereco }) { impressora ->
                BlocoDaArea {
                    Column(verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                        LinhaDeLista(
                            titulo = impressora.nome,
                            detalhe = "${runCatching { Transporte.valueOf(impressora.transporte).rotulo }.getOrDefault(impressora.transporte)} · ${impressora.endereco}",
                            selo = { if (impressora.padrao) Selo("padrão", TomDeSelo.OK, Modifier.semantics { contentDescription = "Impressora padrão deste aparelho" }) }
                        )
                        Text("Linguagem", style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                        val atual = runCatching { Dialeto.valueOf(impressora.dialeto) }.getOrDefault(Dialeto.ESC_POS)
                        SeletorDeOpcoes(Dialeto.entries, atual, ::rotuloDaLinguagem, habilitada = { podeConfigurar }) { nova ->
                            val modelo = repositorio.modeloDe(impressora).let { if (it.dialeto == nova) it else ModeloDeImpressora.generica(nova, impressora.larguraMaximaEmMm) }
                            guardar(impressora.endereco, impressora.nome, modelo, runCatching { Transporte.valueOf(impressora.transporte) }.getOrDefault(Transporte.BLUETOOTH_CLASSICO))
                        }
                        if (podeConfigurar) {
                            BotaoSecundario(if (testando == impressora.endereco) "Enviando teste…" else "Imprimir teste", habilitado = testando == null) { testar(impressora) }
                            if (!impressora.padrao) BotaoSecundario("Usar esta impressora") { escopo.launch { repositorio.usarComoPadrao(impressora.endereco) } }
                        }
                    }
                }
            }

            if (podeConfigurar) {
                item { SecaoDaArea("Pareadas no Bluetooth", detalhe = "Pareie a impressora nas configurações do Android antes") }
                item {
                    BlocoDaArea {
                        BotaoSecundario("Procurar impressoras pareadas") {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !Impressoras.temPermissaoDeBluetooth(contexto)) {
                                pedir.launch(arrayOf(Manifest.permission.BLUETOOTH_CONNECT))
                            } else procurar()
                        }
                    }
                }
                items(pareadas.orEmpty(), key = { it.endereco }) { pareada ->
                    BlocoDaArea {
                        LinhaDeLista(
                            titulo = pareada.nome,
                            detalhe = pareada.modelo?.let { rotuloDaLinguagem(it.dialeto) } ?: "Linguagem a escolher",
                            selo = {
                                when {
                                    pareada.modelo?.homologado == true -> Selo("homologada", TomDeSelo.OK,
                                        Modifier.semantics { contentDescription = "Modelo homologado pela Bopra" })
                                    pareada.modelo != null -> Selo("não homologada", TomDeSelo.ATENCAO,
                                        Modifier.semantics { contentDescription = "Modelo não homologado: imprima um teste antes de usar" })
                                }
                            },
                            aoTocar = { escolhendoLinguagem = pareada }
                        )
                    }
                }

                item { SecaoDaArea("Impressora de rede", detalhe = "Wi-Fi ou cabo, na mesma rede do aparelho") }
                item {
                    BlocoDaArea {
                        Column(verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                            val valido = enderecoDeRede.isBlank() || RepositorioDeImpressao.enderecoDeRedeValido(enderecoDeRede)
                            CampoDeFormulario("IP da impressora", enderecoDeRede, { enderecoDeRede = it.trim().take(80) },
                                dica = "192.168.0.50", apoio = "A porta 9100 é a padrão; outra porta vai depois de dois pontos.",
                                erro = if (!valido) "Informe um IP como 192.168.0.50." else null, teclado = KeyboardType.Uri)
                            Text("Linguagem", style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                            SeletorDeOpcoes(Dialeto.entries, linguagemDeRede, ::rotuloDaLinguagem) { linguagemDeRede = it }
                            BotaoPrimario("Guardar impressora de rede", habilitado = enderecoDeRede.isNotBlank() && valido) {
                                guardar(enderecoDeRede, "Impressora de rede ${RepositorioDeImpressao.hostEPorta(enderecoDeRede).first}",
                                    ModeloDeImpressora.generica(linguagemDeRede), Transporte.WIFI)
                            }
                        }
                    }
                }
            }

            item {
                SecaoDaArea("Qual linguagem escolher", detalhe = "O manual da impressora diz qual ela fala")
                BlocoDaArea {
                    Text(
                        "ZPL nas Zebra de mesa; EPL ou PPLB nas Argox e na Elgin L42 Pro; ESC/POS nas térmicas de cupom e nas portáteis genéricas; " +
                            "CPCL nas portáteis Zebra. Homologada quer dizer que já saiu uma etiqueta naquele modelo; as outras costumam funcionar, " +
                            "e a etiqueta de teste confirma.",
                        style = MaterialTheme.typography.bodySmall, color = cores.tinta2
                    )
                }
                Spacer(Modifier.height(Medidas.espacoLongo))
            }
        }
    }

    escolhendoLinguagem?.let { pareada ->
        var linguagem by remember(pareada.endereco) { mutableStateOf(pareada.modelo?.dialeto ?: Dialeto.ESC_POS) }
        AlertDialog(
            onDismissRequest = { escolhendoLinguagem = null },
            title = { Text(pareada.nome) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    Text("Linguagem da impressora", style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                    SeletorDeOpcoes(Dialeto.entries, linguagem, ::rotuloDaLinguagem) { linguagem = it }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val modelo = pareada.modelo?.takeIf { it.dialeto == linguagem } ?: ModeloDeImpressora.generica(linguagem)
                    guardar(pareada.endereco, pareada.nome, modelo, Transporte.BLUETOOTH_CLASSICO)
                    escolhendoLinguagem = null
                }) { Text("Usar esta impressora") }
            },
            dismissButton = { TextButton(onClick = { escolhendoLinguagem = null }) { Text("Cancelar") } }
        )
    }
}
