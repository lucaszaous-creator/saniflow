package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.MailOutline
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.BuildConfig
import br.com.saniflow.R
import br.com.saniflow.core.acesso.CampoDeEntrada
import br.com.saniflow.core.acesso.ErroDeEntrada
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.dados.repositorio.RepositorioDeAcesso
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import kotlinx.coroutines.launch
import kotlinx.coroutines.CoroutineScope

/**
 * Entrada no aplicativo.
 *
 * Tela simples de propósito: dois campos e um botão. É a primeira coisa que a
 * pessoa vê do produto, muitas vezes na cozinha, com o celular na mão errada — e
 * qualquer coisa a mais aqui é uma coisa a mais entre ela e o trabalho.
 *
 * A validação e as frases de erro vêm do núcleo, e não desta tela: são as mesmas
 * do iPhone, palavra por palavra.
 */
@Composable
fun TelaEntrada(aoEntrar: () -> Unit, escopoDeAcesso: CoroutineScope) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    // O portão mantém este escopo vivo após a sessão trocar a tela de entrada
    // pela escolha de unidade. A importação inicial precisa terminar nessa troca.
    val escopo = escopoDeAcesso

    var email by remember { mutableStateOf("") }
    var senha by remember { mutableStateOf("") }
    var erros by remember { mutableStateOf(emptyList<ErroDeEntrada>()) }
    var enviando by remember { mutableStateOf(false) }
    var entrou by remember { mutableStateOf(false) }
    var erroDeRecuperacao by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(entrou) { if (entrou) aoEntrar() }

    fun erroDe(campo: CampoDeEntrada) = erros.firstOrNull { it.campo == campo }?.mensagem
    val erroGeral = erros.firstOrNull { it.campo == CampoDeEntrada.NENHUM }?.mensagem

    fun tratar(resultado: RepositorioDeAcesso.Resultado) {
        enviando = false
        when (resultado) {
            is RepositorioDeAcesso.Resultado.Entrou -> entrou = true
            is RepositorioDeAcesso.Resultado.Recusado -> erros = resultado.erros
        }
    }

    fun entrar() {
        if (enviando) return
        enviando = true
        erros = emptyList()
        escopo.launch { tratar(app.repositorioDeAcesso.entrar(PedidoDeEntrada(email, senha))) }
    }

    val formulario: @Composable (Modifier) -> Unit = { modifier ->
        Column(modifier) {
            Column(Modifier.fillMaxWidth().animateContentSize().clip(RoundedCornerShape(Medidas.raio3))
                .background(cores.papel).padding(20.dp)) {
                Text("Bem-vindo de volta", style = MaterialTheme.typography.titleLarge, color = cores.tinta)
                Spacer(Modifier.height(4.dp))
                Text("Entre com o acesso criado pela sua equipe.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                Spacer(Modifier.height(20.dp))

                CampoDeFormulario(
                    rotulo = "E-mail",
                    valor = email,
                    aoMudar = { email = it; erros = emptyList() },
                    dica = "voce@empresa.com.br",
                    erro = erroDe(CampoDeEntrada.EMAIL),
                    teclado = KeyboardType.Email,
                    habilitado = !enviando,
                    icone = Icons.Outlined.MailOutline
                )

                Spacer(Modifier.height(Medidas.espaco))

                CampoDeFormulario(
                    rotulo = "Senha",
                    valor = senha,
                    aoMudar = { senha = it; erros = emptyList() },
                    erro = erroDe(CampoDeEntrada.SENHA),
                    segredo = true,
                    teclado = KeyboardType.Password,
                    acaoDoTeclado = ImeAction.Done,
                    habilitado = !enviando,
                    icone = Icons.Outlined.Lock,
                    aoConcluir = ::entrar
                )

                androidx.compose.material3.TextButton(enabled = !enviando, onClick = {
                    try {
                        contexto.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,
                            android.net.Uri.parse("${BuildConfig.PORTAL_BASE}/portal/#recuperar")))
                    } catch (erro: android.content.ActivityNotFoundException) {
                        erroDeRecuperacao = "Abra ${BuildConfig.PORTAL_BASE}/portal/ no navegador e toque em Esqueci minha senha."
                    }
                }) { Text("Esqueci minha senha") }
                erroDeRecuperacao?.let { AvisoDeFormulario(it) }

                if (erroGeral != null) {
                    Spacer(Modifier.height(Medidas.espaco))
                    AvisoDeFormulario(erroGeral)
                }

                Spacer(Modifier.height(12.dp))

                BotaoPrimario(
                    texto = if (enviando) "Entrando…" else "Entrar",
                    habilitado = !enviando,
                    emAndamento = enviando,
                    aoTocar = ::entrar
                )
            }

            Spacer(Modifier.height(16.dp))
            BotaoSecundario(texto = "Entrar em demonstração", habilitado = !enviando) {
                enviando = true
                erros = emptyList()
                escopo.launch { tratar(app.repositorioDeAcesso.entrarEmDemonstracao()) }
            }
            Spacer(Modifier.height(8.dp))
            Text("Uma cozinha de exemplo, sem envio ao servidor.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            Spacer(Modifier.height(Medidas.espacoLongo))
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize().background(cores.papel2)
        .windowInsetsPadding(WindowInsets.safeDrawing).imePadding(), contentAlignment = Alignment.Center) {
        if (maxWidth >= 840.dp) {
            Row(Modifier.widthIn(max = 1000.dp).fillMaxWidth().padding(horizontal = 32.dp, vertical = 20.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(48.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(24.dp)) {
                    MarcaDaEntrada()
                    Text("Sua operação,\nem dia.", style = MaterialTheme.typography.headlineLarge, color = cores.acentoForte)
                    Text("Produção organizada, prazos acompanhados e registros da sua equipe no mesmo lugar.",
                        style = MaterialTheme.typography.bodyLarge, color = cores.tinta2)
                    Text("Acesse a unidade e continue de onde parou.", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                }
                formulario(Modifier.widthIn(max = 420.dp).fillMaxWidth().verticalScroll(rememberScrollState()))
            }
        } else {
            Column(Modifier.widthIn(max = 420.dp).fillMaxSize().verticalScroll(rememberScrollState())
                .padding(horizontal = Medidas.margem, vertical = 24.dp), verticalArrangement = Arrangement.spacedBy(24.dp)) {
                MarcaDaEntrada()
                formulario(Modifier.fillMaxWidth())
            }
        }
    }
}

@Composable
private fun MarcaDaEntrada() {
    val cores = LocalCores.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Image(painterResource(R.drawable.saniflow_mark), contentDescription = "Marca Saniflow", modifier = Modifier.size(38.dp))
        Column {
            Text("Saniflow", style = MaterialTheme.typography.titleLarge, color = cores.acentoForte)
            Text("Sua operação, em dia.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}
