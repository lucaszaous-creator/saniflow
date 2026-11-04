package br.com.saniflow.telas

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MailOutline
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.acesso.CampoDeRecuperacao
import br.com.saniflow.core.acesso.ErroDeRecuperacao
import br.com.saniflow.core.acesso.ValidacaoDeRecuperacao
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import kotlinx.coroutines.launch
import androidx.compose.material.icons.outlined.CheckCircle

/**
 * Recuperação de senha sem sair do aplicativo.
 *
 * Mesma linha da entrada: fundo limpo, título grande, uma ação por tela. O
 * pedido nunca diz se o e-mail tem conta — a frase de envio é igual nos dois
 * casos, como no portal.
 */
@Composable
fun TelaPedirRecuperacao(emailInicial: String, aoVoltar: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val escopo = rememberCoroutineScope()
    var email by rememberSaveable { mutableStateOf(emailInicial) }
    var erros by remember { mutableStateOf(emptyList<ErroDeRecuperacao>()) }
    var enviando by remember { mutableStateOf(false) }
    var enviado by rememberSaveable { mutableStateOf(false) }

    fun enviar() {
        if (enviando) return
        enviando = true
        erros = emptyList()
        escopo.launch {
            erros = app.repositorioDeAcesso.pedirRecuperacao(email)
            enviando = false
            if (erros.isEmpty()) enviado = true
        }
    }

    BackHandler(onBack = aoVoltar)
    if (enviado) {
        TelaDeRecuperacao(aoVoltar = aoVoltar, icone = Icons.Outlined.CheckCircle,
            titulo = "Confira seu e-mail",
            texto = "Se houver uma conta para ${email.trim().lowercase()}, o link chega em alguns minutos. " +
                "Abra o link neste celular para criar a nova senha.",
            rodape = {
                BotaoPrimario(texto = "Voltar para entrar", aoTocar = aoVoltar)
                LinkDeRodape("Não chegou? Enviar de novo", habilitado = !enviando) { enviado = false }
            })
        return
    }
    TelaDeRecuperacao(aoVoltar = aoVoltar, titulo = "Recuperar\nsua senha",
        texto = "Informe o e-mail da sua conta. Enviaremos um link para criar uma nova senha.",
        rodape = { LinkDeRodape("Voltar para entrar", habilitado = !enviando, aoTocar = aoVoltar) }) {
        CampoDeFormulario(
            rotulo = "E-mail",
            valor = email,
            aoMudar = { email = it; erros = emptyList() },
            dica = "voce@empresa.com.br",
            erro = erros.firstOrNull { it.campo == CampoDeRecuperacao.EMAIL }?.mensagem,
            teclado = KeyboardType.Email,
            acaoDoTeclado = ImeAction.Done,
            habilitado = !enviando,
            icone = Icons.Outlined.MailOutline,
            aoConcluir = ::enviar
        )
        erros.firstOrNull { it.campo == CampoDeRecuperacao.NENHUM }?.let {
            Spacer(Modifier.height(Medidas.espaco))
            AvisoDeFormulario(it.mensagem)
        }
        Spacer(Modifier.height(20.dp))
        BotaoPrimario(texto = if (enviando) "Enviando…" else "Enviar link",
            habilitado = !enviando, emAndamento = enviando, aoTocar = ::enviar)
    }
}

/**
 * Nova senha, aberta pelo link do e-mail.
 *
 * O token chega pelo App Link e fica só em memória. Concluída a troca, o
 * servidor derruba todas as sessões da conta; a pessoa volta à entrada.
 */
@Composable
fun TelaNovaSenha(token: String, aoPedirOutroLink: () -> Unit, aoConcluir: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val escopo = rememberCoroutineScope()
    var senha by remember { mutableStateOf("") }
    var confirmacao by remember { mutableStateOf("") }
    var erros by remember { mutableStateOf(emptyList<ErroDeRecuperacao>()) }
    var enviando by remember { mutableStateOf(false) }
    var concluido by remember { mutableStateOf(false) }

    fun salvar() {
        if (enviando) return
        enviando = true
        erros = emptyList()
        escopo.launch {
            erros = app.repositorioDeAcesso.redefinirSenha(token, senha, confirmacao)
            enviando = false
            if (erros.isEmpty()) concluido = true
        }
    }

    BackHandler(onBack = aoConcluir)
    if (concluido) {
        TelaDeRecuperacao(aoVoltar = aoConcluir, icone = Icons.Outlined.CheckCircle,
            titulo = "Senha redefinida",
            texto = "Entre com a nova senha. Por segurança, a conta saiu de todos os aparelhos.",
            rodape = { BotaoPrimario(texto = "Entrar", aoTocar = aoConcluir) })
        return
    }
    val linkInvalido = erros.any { it == ErroDeRecuperacao.LINK_EXPIRADO || it == ErroDeRecuperacao.SENHA_RECUSADA }
    TelaDeRecuperacao(aoVoltar = aoConcluir, titulo = "Criar nova\nsenha",
        texto = "Use pelo menos ${ValidacaoDeRecuperacao.TAMANHO_MINIMO_DA_NOVA_SENHA} caracteres, " +
            "com letra maiúscula, letra minúscula, número e símbolo.",
        rodape = {
            if (linkInvalido) BotaoPrimario(texto = "Pedir novo link", aoTocar = aoPedirOutroLink)
        }) {
        CampoDeFormulario(
            rotulo = "Nova senha",
            valor = senha,
            aoMudar = { senha = it; erros = emptyList() },
            erro = erros.firstOrNull { it.campo == CampoDeRecuperacao.SENHA }?.mensagem,
            segredo = true,
            teclado = KeyboardType.Password,
            habilitado = !enviando && !linkInvalido,
            icone = Icons.Outlined.Lock
        )
        Spacer(Modifier.height(Medidas.espaco))
        CampoDeFormulario(
            rotulo = "Repita a nova senha",
            valor = confirmacao,
            aoMudar = { confirmacao = it; erros = emptyList() },
            erro = erros.firstOrNull { it.campo == CampoDeRecuperacao.CONFIRMACAO }?.mensagem,
            segredo = true,
            teclado = KeyboardType.Password,
            acaoDoTeclado = ImeAction.Done,
            habilitado = !enviando && !linkInvalido,
            icone = Icons.Outlined.Lock,
            aoConcluir = ::salvar
        )
        erros.firstOrNull { it.campo == CampoDeRecuperacao.NENHUM }?.let {
            Spacer(Modifier.height(Medidas.espaco))
            AvisoDeFormulario(it.mensagem)
        }
        if (!linkInvalido) {
            Spacer(Modifier.height(20.dp))
            BotaoPrimario(texto = if (enviando) "Salvando…" else "Salvar nova senha",
                habilitado = !enviando, emAndamento = enviando, aoTocar = ::salvar)
        }
    }
}

/** Moldura comum: voltar, título grande, texto de apoio, conteúdo e rodapé fixo embaixo. */
@Composable
private fun TelaDeRecuperacao(
    aoVoltar: () -> Unit,
    titulo: String,
    texto: String,
    icone: ImageVector? = null,
    rodape: @Composable () -> Unit = {},
    conteudo: @Composable () -> Unit = {}
) {
    val cores = LocalCores.current
    BoxWithConstraints(Modifier.fillMaxSize().background(cores.papel2)
        .windowInsetsPadding(WindowInsets.safeDrawing).imePadding(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().verticalScroll(rememberScrollState())
            .heightIn(min = maxHeight).padding(horizontal = Medidas.margem, vertical = 16.dp)) {
            Box(
                Modifier.size(48.dp).clip(RoundedCornerShape(Medidas.raio2)).background(cores.papel)
                    .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
                    .clickable(role = Role.Button, onClick = aoVoltar)
                    .semantics { contentDescription = "Voltar" },
                contentAlignment = Alignment.Center
            ) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, tint = cores.tinta) }
            Spacer(Modifier.height(28.dp))
            if (icone != null) {
                Box(Modifier.size(56.dp).clip(RoundedCornerShape(Medidas.raio2)).background(cores.okFundo),
                    contentAlignment = Alignment.Center) {
                    Icon(icone, contentDescription = null, tint = cores.ok, modifier = Modifier.size(28.dp))
                }
                Spacer(Modifier.height(20.dp))
            }
            Text(titulo, style = MaterialTheme.typography.displayMedium, color = cores.tinta)
            Spacer(Modifier.height(8.dp))
            Text(texto, style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
            Spacer(Modifier.height(28.dp))
            conteudo()
            Spacer(Modifier.weight(1f))
            Spacer(Modifier.height(24.dp))
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { rodape() }
        }
    }
}

@Composable
private fun LinkDeRodape(texto: String, habilitado: Boolean = true, aoTocar: () -> Unit) {
    TextButton(enabled = habilitado, onClick = aoTocar,
        modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
        Text(texto, style = MaterialTheme.typography.bodyLarge)
    }
}
