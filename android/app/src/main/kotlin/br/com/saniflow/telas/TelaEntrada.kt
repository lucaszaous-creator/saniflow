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
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import br.com.saniflow.design.PadraoVisual
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.com.saniflow.SaniflowApp
import br.com.bopra.R
import br.com.saniflow.core.acesso.CampoDeEntrada
import br.com.saniflow.core.acesso.ErroDeEntrada
import br.com.saniflow.core.acesso.PedidoDeEntrada
import br.com.saniflow.dados.EnderecosDoSite
import br.com.saniflow.dados.EntradaDeDemonstracao
import br.com.saniflow.dados.repositorio.RepositorioDeAcesso
import br.com.bopra.BuildConfig
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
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
fun TelaEntrada(aoEntrar: () -> Unit, escopoDeAcesso: CoroutineScope, aoEsquecerSenha: (email: String) -> Unit = {}) {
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

    val campos: @Composable () -> Unit = {
        Column(Modifier.fillMaxWidth().animateContentSize()) {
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

            // Sem o recuo padrão do botão de texto, o link alinha com os campos.
            androidx.compose.material3.TextButton(enabled = !enviando,
                contentPadding = PaddingValues(vertical = 4.dp), onClick = { aoEsquecerSenha(email) }) {
                Text("Esqueci minha senha", style = MaterialTheme.typography.bodyMedium)
            }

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
    }
    // O rodapé é um link, e não um segundo botão: quem tem conta não deve
    // hesitar entre duas ações do mesmo peso. Na versão da loja ele leva quem
    // ainda não tem conta ao site; a demonstração existe só no debug, para os
    // testes e as capturas (EntradaDeDemonstracao).
    val rodape: @Composable () -> Unit = {
        if (EntradaDeDemonstracao.disponivel) {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                HorizontalDivider(color = cores.linha)
                androidx.compose.material3.TextButton(enabled = !enviando,
                    modifier = Modifier.fillMaxWidth().heightIn(min = PadraoVisual.alturaDaAcao), onClick = {
                    enviando = true
                    erros = emptyList()
                    escopo.launch { tratar(app.repositorioDeAcesso.entrarEmDemonstracao()) }
                }) { Text("Explorar a cozinha de exemplo", style = MaterialTheme.typography.bodyLarge) }
                Text("Só no debug. Sem envio ao servidor.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
        } else {
            PedidoDeConta()
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize().background(cores.papel2)
        .windowInsetsPadding(WindowInsets.safeDrawing).imePadding(), contentAlignment = Alignment.Center) {
        if (maxWidth >= 840.dp) {
            Row(Modifier.widthIn(max = 1000.dp).fillMaxWidth().padding(horizontal = 32.dp, vertical = 20.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(64.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(24.dp)) {
                    MarcaDaEntrada()
                    Text("Sua operação,\nem dia.", style = MaterialTheme.typography.displayMedium.copy(fontSize = 48.sp, lineHeight = 50.sp),
                        color = cores.tinta)
                    Text("Produção organizada, prazos acompanhados e registros da sua equipe no mesmo lugar.",
                        style = MaterialTheme.typography.bodyLarge, color = cores.tinta2)
                }
                Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().verticalScroll(rememberScrollState())) {
                    Text("Entrar na sua conta", style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                    Spacer(Modifier.height(4.dp))
                    Text("Entre com o acesso criado pela sua equipe.", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                    Spacer(Modifier.height(24.dp))
                    campos()
                    Spacer(Modifier.height(32.dp))
                    rodape()
                }
            }
        } else {
            // Tela limpa, sem cartão: a marca e o título abrem a tela, o formulário
            // vem logo abaixo e o rodapé fica no fim da tela. Com o teclado
            // aberto, a tela rola.
            Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().verticalScroll(rememberScrollState())
                .heightIn(min = maxHeight).padding(horizontal = Medidas.margem, vertical = 24.dp)) {
                MarcaDaEntrada()
                Spacer(Modifier.height(32.dp))
                Text("Sua operação,\nem dia.", style = MaterialTheme.typography.displayMedium, color = cores.tinta)
                Spacer(Modifier.height(8.dp))
                Text("Entre com o acesso criado pela sua equipe.", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                Spacer(Modifier.height(28.dp))
                campos()
                Spacer(Modifier.weight(1f))
                Spacer(Modifier.height(24.dp))
                rodape()
            }
        }
    }
}

@Composable
private fun MarcaDaEntrada() {
    val cores = LocalCores.current
    // O slogan já é o título da tela; a marca fica só com o símbolo e o nome.
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Image(painterResource(R.drawable.bopra_mark), contentDescription = null, modifier = Modifier.size(44.dp))
        Text("Bopra", style = MaterialTheme.typography.headlineMedium, color = cores.tinta)
    }
}

/**
 * Para quem chegou à entrada sem conta.
 *
 * O Bopra não tem demonstração pública: quem quer conhecer pede a avaliação de
 * 14 dias, sem cartão, ou uma conversa, no formulário do site (a equipe cria o
 * espaço da empresa). Quem trabalha numa empresa que já usa recebe o convite de
 * quem cuida da conta.
 */
@Composable
private fun PedidoDeConta() {
    val cores = LocalCores.current
    val abrirLink = LocalUriHandler.current
    val enderecos = remember { EnderecosDoSite(BuildConfig.PORTAL_BASE) }
    var semNavegador by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        HorizontalDivider(color = cores.linha)
        Spacer(Modifier.height(Medidas.espaco))
        Text("Ainda não tem conta?", style = MaterialTheme.typography.titleMedium, color = cores.tinta)
        Spacer(Modifier.height(4.dp))
        Text("Comece a avaliação de 14 dias ou agende uma conversa com a equipe Bopra. " +
            "Se a sua empresa já usa o Bopra, peça o convite a quem cuida da conta.",
            style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
        androidx.compose.material3.TextButton(
            modifier = Modifier.fillMaxWidth().heightIn(min = PadraoVisual.alturaDaAcao),
            contentPadding = PaddingValues(vertical = 4.dp),
            onClick = { semNavegador = runCatching { abrirLink.openUri(enderecos.pedidoDeConta) }.isFailure }
        ) {
            Text("Pedir avaliação ou conversa em ${enderecos.siteParaLer}",
                style = MaterialTheme.typography.bodyLarge, modifier = Modifier.fillMaxWidth())
        }
        if (semNavegador) {
            Text("Nenhum navegador abriu o link. Acesse ${enderecos.siteParaLer} pelo computador.",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        }
    }
}
