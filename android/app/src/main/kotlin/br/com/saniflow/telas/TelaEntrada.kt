package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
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
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import kotlinx.coroutines.launch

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
fun TelaEntrada(aoEntrar: () -> Unit) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val escopo = rememberCoroutineScope()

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

    Column(
        Modifier
            .fillMaxSize()
            .background(cores.papel)
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Medidas.margem),
        verticalArrangement = Arrangement.Center
    ) {
        Spacer(Modifier.height(Medidas.espacoLongo))
        Image(
            painter = painterResource(R.drawable.saniflow_mark),
            contentDescription = "Marca Saniflow",
            modifier = Modifier.size(56.dp)
        )
        Spacer(Modifier.height(Medidas.espacoCurto))
        Text(
            "Segurança alimentar,\nda cozinha ao laudo.",
            style = MaterialTheme.typography.headlineMedium,
            color = cores.tinta
        )
        Spacer(Modifier.height(Medidas.espacoCurto))
        Text(
            "Entre uma vez com sinal. Depois disso o aplicativo trabalha offline, " +
                "e sobe o que registrou quando a rede voltar.",
            style = MaterialTheme.typography.bodyMedium,
            color = cores.tinta3
        )

        Spacer(Modifier.height(Medidas.espacoLongo * 2))

        CampoDeFormulario(
            rotulo = "E-mail",
            valor = email,
            aoMudar = { email = it; erros = emptyList() },
            dica = "voce@empresa.com.br",
            erro = erroDe(CampoDeEntrada.EMAIL),
            teclado = KeyboardType.Email,
            habilitado = !enviando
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
            habilitado = !enviando
        )

        androidx.compose.material3.TextButton(enabled = !enviando, onClick = {
            try {
                contexto.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,
                    android.net.Uri.parse("${BuildConfig.PORTAL_BASE}/portal/#recuperar")))
            } catch (erro: android.content.ActivityNotFoundException) {
                erroDeRecuperacao = "Abra ${BuildConfig.PORTAL_BASE}/portal/ no navegador e toque em Esqueci minha senha."
            }
        }) { Text("Esqueci minha senha") }
        erroDeRecuperacao?.let { Text(it, color = cores.critico, style = MaterialTheme.typography.bodySmall) }

        if (erroGeral != null) {
            Spacer(Modifier.height(Medidas.espaco))
            Text(erroGeral, style = MaterialTheme.typography.bodyMedium, color = cores.critico)
        }

        Spacer(Modifier.height(Medidas.espacoLongo))

        BotaoPrimario(
            texto = if (enviando) "Entrando…" else "Entrar",
            habilitado = !enviando
        ) {
            enviando = true
            erros = emptyList()
            escopo.launch {
                tratar(app.repositorioDeAcesso.entrar(PedidoDeEntrada(email, senha)))
            }
        }

        Spacer(Modifier.height(Medidas.espacoLongo * 2))
        Regua(Modifier.fillMaxWidth())
        Spacer(Modifier.height(Medidas.espacoLongo))

        /*
         * A entrada de demonstração é um caminho separado e rotulado, e não um
         * atalho escondido. O servidor de produção ainda não existe; sem isto não
         * há como percorrer o aplicativo. Sai quando a autenticação entrar — está
         * na lista de pendências do README.
         */
        Text(
            "Sem conta ainda?",
            style = MaterialTheme.typography.titleSmall,
            color = cores.tinta
        )
        Spacer(Modifier.height(6.dp))
        Text(
            "Crie sua conta pelo portal Saniflow. Para conhecer as áreas do aplicativo, " +
                "a demonstração usa uma unidade e registros de exemplo, " +
                "sem enviar dados ao servidor.",
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3
        )
        Spacer(Modifier.height(Medidas.espaco))
        BotaoSecundario(texto = "Entrar em demonstração", habilitado = !enviando) {
            enviando = true
            erros = emptyList()
            escopo.launch { tratar(app.repositorioDeAcesso.entrarEmDemonstracao()) }
        }
        Spacer(Modifier.height(Medidas.espacoLongo))
    }
}
