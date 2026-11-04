package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Backspace
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.acesso.RegraDoPin
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.dados.Sessao
import br.com.saniflow.dados.rede.EstadoDoPinJson
import br.com.saniflow.dados.rede.PessoaDoAparelhoJson
import br.com.saniflow.dados.repositorio.RepositorioDoAparelhoDaCozinha.ResultadoDoPin
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.PadraoVisual
import br.com.saniflow.design.Regua
import kotlinx.coroutines.launch

/*
 * Item 9 · Assinatura por PIN em aparelho compartilhado.
 *
 * Três peças: a troca de pessoa (lista da equipe e teclado do PIN, em tela
 * cheia, fora das abas), a seção da gestão em Minha conta (habilitar ou
 * desabilitar este celular) e a seção da equipe em Minha conta (criar ou trocar
 * o próprio PIN). O PIN nunca fica no aparelho: vai ao servidor e é esquecido.
 */

/** Verdadeiro quando este celular está habilitado como aparelho da cozinha. */
@Composable
internal fun lembrarAparelhoCompartilhado(): Boolean {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val aparelho by app.aparelhoDaCozinha.aparelho.collectAsStateWithLifecycle()
    return aparelho != null
}

/** Botão do Início da cozinha no aparelho compartilhado. */
@Composable
internal fun BotaoTrocarPessoa() {
    val app = LocalContext.current.applicationContext as SaniflowApp
    BotaoSecundario("Trocar pessoa", aoTocar = { app.aparelhoDaCozinha.pedirTroca() })
}

/**
 * Troca de pessoa no aparelho da cozinha.
 *
 * [aoEntrarComSenha] leva à entrada por e-mail e senha (gestão, ou PIN
 * bloqueado); [aoCancelar] existe quando já há alguém com sessão aberta.
 */
@Composable
fun TelaTrocaDePessoa(aoEntrarComSenha: () -> Unit, aoCancelar: (() -> Unit)?) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val repositorio = app.aparelhoDaCozinha
    val aparelho by repositorio.aparelho.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    var pessoas by remember { mutableStateOf<List<PessoaDoAparelhoJson>?>(null) }
    var falha by remember { mutableStateOf<String?>(null) }
    var escolhida by remember { mutableStateOf<PessoaDoAparelhoJson?>(null) }
    var pendentes by remember { mutableIntStateOf(0) }
    var tentativa by remember { mutableIntStateOf(0) }

    LaunchedEffect(tentativa) {
        falha = null
        pendentes = if (aoCancelar != null) repositorio.pendentesDaPessoaAtual() else 0
        repositorio.pessoas().onSuccess { pessoas = it }.onFailure { falha = it.message }
    }

    Column(Modifier.fillMaxSize().background(cores.papel2).windowInsetsPadding(WindowInsets.statusBars),
        horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 560.dp).fillMaxWidth().weight(1f).padding(horizontal = Medidas.margem, vertical = 16.dp)) {
            val pessoa = escolhida
            if (pessoa == null) {
                Text("Quem vai usar agora?", style = MaterialTheme.typography.displayMedium, color = cores.tinta,
                    modifier = Modifier.semantics { heading() })
                Text(aparelho?.nomeDaUnidade?.ifBlank { null }?.let { "Aparelho da cozinha · $it" } ?: "Aparelho da cozinha",
                    style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
                Spacer(Modifier.height(12.dp))
                if (pendentes > 0) AvisoDeFormulario(
                    "Há $pendentes ${if (pendentes == 1) "registro" else "registros"} da pessoa atual ainda não enviados. " +
                        "Eles ficam guardados neste aparelho e sobem quando ela entrar de novo com rede.",
                    erro = false, modifier = Modifier.padding(bottom = 12.dp))
                falha?.let { AvisoDeFormulario(it, modifier = Modifier.padding(bottom = 12.dp)) }
                val lista = pessoas
                when {
                    lista == null && falha == null -> EstadoVazio("Carregando a equipe", "Buscando quem pode assinar neste aparelho.")
                    lista != null && lista.isEmpty() -> EstadoVazio("Ninguém com PIN ainda",
                        "Cada pessoa da equipe cria o próprio PIN em Minha conta, entrando uma vez com e-mail e senha.")
                    lista != null -> LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(lista, key = { it.id }) { item ->
                            Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).clip(RoundedCornerShape(Medidas.raio3)).background(cores.papel)
                                .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio3))
                                .clickable(role = Role.Button) { escolhida = item }
                                .semantics(mergeDescendants = true) { contentDescription = "Entrar como ${item.nome}" }
                                .padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Box(Modifier.size(40.dp).clip(CircleShape).background(cores.acentoFundo), contentAlignment = Alignment.Center) {
                                    Text(br.com.saniflow.core.painel.iniciais(item.nome), color = cores.acento,
                                        style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold))
                                }
                                Text(item.nome, style = MaterialTheme.typography.titleMedium, color = cores.tinta)
                            }
                        }
                    }
                }
                if (falha != null) BotaoSecundario("Tentar de novo", Modifier.padding(top = 8.dp), aoTocar = { tentativa++ })
                Spacer(Modifier.weight(if (pessoas.isNullOrEmpty()) 1f else 0.01f))
                BotaoSecundario("Entrar com e-mail e senha", Modifier.padding(top = 12.dp), aoTocar = aoEntrarComSenha)
                aoCancelar?.let { BotaoSecundario("Voltar", Modifier.padding(top = 8.dp), aoTocar = it) }
            } else {
                TecladoDoPin(
                    pessoa = pessoa,
                    aoEnviar = { pin -> repositorio.entrarComPin(pessoa.id, pin) },
                    aoTrocarPessoa = { escolhida = null },
                    aoEntrarComSenha = aoEntrarComSenha
                )
            }
        }
    }
}

/** Teclado grande, para usar de luva: 6 números e envio automático no sexto. */
@Composable
private fun TecladoDoPin(
    pessoa: PessoaDoAparelhoJson,
    aoEnviar: suspend (String) -> ResultadoDoPin,
    aoTrocarPessoa: () -> Unit,
    aoEntrarComSenha: () -> Unit
) {
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    var digitos by remember { mutableStateOf("") }
    var erro by remember { mutableStateOf<String?>(null) }
    var bloqueado by remember { mutableStateOf(false) }
    var enviando by remember { mutableStateOf(false) }

    fun tocar(digito: Char) {
        if (enviando || bloqueado || digitos.length >= RegraDoPin.TAMANHO) return
        digitos += digito
        if (digitos.length == RegraDoPin.TAMANHO) {
            val pin = digitos
            enviando = true; erro = null
            escopo.launch {
                when (val resultado = aoEnviar(pin)) {
                    ResultadoDoPin.Entrou -> Unit
                    is ResultadoDoPin.Recusado -> { erro = resultado.mensagem; bloqueado = resultado.bloqueado }
                }
                digitos = ""; enviando = false
            }
        }
    }

    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(pessoa.nome, style = MaterialTheme.typography.headlineMedium, color = cores.tinta, textAlign = TextAlign.Center,
            modifier = Modifier.semantics { heading() })
        Text("Digite o seu PIN de 6 números", style = MaterialTheme.typography.bodyMedium, color = cores.tinta3)
        Spacer(Modifier.height(16.dp))
        Row(Modifier.clearAndSetSemantics { contentDescription = "${digitos.length} de 6 números digitados" },
            horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            repeat(RegraDoPin.TAMANHO) { i ->
                Box(Modifier.size(16.dp).clip(CircleShape)
                    .background(if (i < digitos.length) cores.acento else cores.papel)
                    .border(1.5.dp, if (i < digitos.length) cores.acento else cores.linhaForte, CircleShape))
            }
        }
        Spacer(Modifier.height(12.dp))
        erro?.let { AvisoDeFormulario(it, modifier = Modifier.padding(bottom = 8.dp)) }
        if (enviando) Text("Conferindo…", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        Spacer(Modifier.height(8.dp))
        val linhas = listOf(listOf('1', '2', '3'), listOf('4', '5', '6'), listOf('7', '8', '9'))
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            for (linha in linhas) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for (d in linha) TeclaDoPin(d.toString(), "$d", !bloqueado && !enviando) { tocar(d) }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Spacer(Modifier.size(width = 88.dp, height = 72.dp))
                TeclaDoPin("0", "0", !bloqueado && !enviando) { tocar('0') }
                // Ícone de traço no lugar do símbolo Unicode: o padrão não usa símbolo como ícone.
                TeclaDoPin(null, "Apagar o último número", digitos.isNotEmpty() && !enviando) { digitos = digitos.dropLast(1) }
            }
        }
        Spacer(Modifier.height(16.dp))
        if (bloqueado) BotaoPrimario("Entrar com e-mail e senha", aoTocar = aoEntrarComSenha)
        BotaoSecundario("Trocar pessoa", Modifier.padding(top = 8.dp), aoTocar = aoTrocarPessoa)
    }
}

@Composable
private fun TeclaDoPin(rotulo: String?, descricao: String, habilitada: Boolean, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    Box(Modifier.size(width = 88.dp, height = 72.dp).clip(RoundedCornerShape(Medidas.raio2))
        .background(if (habilitada) cores.papel else cores.papel2)
        .border(1.dp, if (habilitada) cores.linhaForte else cores.linha, RoundedCornerShape(Medidas.raio2))
        .clickable(enabled = habilitada, role = Role.Button, onClick = aoTocar)
        .clearAndSetSemantics { contentDescription = descricao },
        contentAlignment = Alignment.Center) {
        val cor = if (habilitada) cores.tinta else cores.tinta4
        if (rotulo == null) {
            Icon(Icons.AutoMirrored.Outlined.Backspace, contentDescription = null, tint = cor, modifier = Modifier.size(28.dp))
        } else {
            // Número grande em Bricolage Grotesque, como os números de cartão.
            Text(rotulo, style = MaterialTheme.typography.displaySmall.copy(fontSize = 28.sp), color = cor)
        }
    }
}

/** Minha conta, gestão: habilitar ou desabilitar este celular para a unidade ativa. */
@Composable
internal fun SecaoDoAparelhoDaCozinha(app: SaniflowApp, atual: Sessao.Estado) {
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    val aparelho by app.aparelhoDaCozinha.aparelho.collectAsStateWithLifecycle()
    var mensagem by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    var ocupado by remember { mutableStateOf(false) }
    Column {
        Text("Aparelho da cozinha", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
            style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        val habilitado = aparelho
        if (habilitado == null) {
            LinhaDeLista(
                titulo = "Usar este aparelho como aparelho da cozinha",
                detalhe = "A equipe de ${atual.nomeDaUnidadeAtual.ifBlank { "unidade ativa" }} troca de pessoa com um PIN de 6 números. " +
                    "Cada registro continua assinado por quem entrou."
            )
            BotaoPrimario("Habilitar neste aparelho", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
                habilitado = atual.temUnidade, emAndamento = ocupado) {
                ocupado = true
                escopo.launch {
                    app.aparelhoDaCozinha.habilitar("Aparelho da cozinha")
                        .onSuccess { mensagem = "Aparelho habilitado. Ao sair da sua conta, a equipe entra por PIN." to false }
                        .onFailure { mensagem = (it.message ?: "Não foi possível habilitar o aparelho.") to true }
                    ocupado = false
                }
            }
        } else {
            LinhaDeLista(
                titulo = "Este é o aparelho da cozinha",
                detalhe = "Unidade: ${habilitado.nomeDaUnidade.ifBlank { "unidade da cozinha" }}. A gestão pode revogar também pelo portal, em Equipe e membros."
            )
            BotaoSecundario("Desabilitar este aparelho", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
                habilitado = !ocupado) {
                ocupado = true
                escopo.launch {
                    app.aparelhoDaCozinha.desabilitar()
                        .onSuccess { mensagem = "Aparelho desabilitado. Ninguém mais entra por PIN nele." to false }
                        .onFailure { mensagem = (it.message ?: "Não foi possível desabilitar o aparelho.") to true }
                    ocupado = false
                }
            }
        }
        mensagem?.let { (texto, erro) -> AvisoDeFormulario(texto, erro = erro, modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto)) }
        Regua(forte = true)
    }
}

/** Minha conta, equipe da cozinha: criar ou trocar o próprio PIN. */
@Composable
internal fun SecaoDoPinDaCozinha(app: SaniflowApp) {
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    var estado by remember { mutableStateOf<EstadoDoPinJson?>(null) }
    var falha by remember { mutableStateOf<String?>(null) }
    var editando by remember { mutableStateOf(false) }
    var pin by remember { mutableStateOf("") }
    var confirmacao by remember { mutableStateOf("") }
    var salvando by remember { mutableStateOf(false) }
    var aviso by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        app.aparelhoDaCozinha.estadoDoPin().onSuccess { estado = it }.onFailure { falha = it.message }
    }
    Column {
        Text("PIN do aparelho da cozinha", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
            style = MaterialTheme.typography.titleLarge, color = cores.tinta)
        Text("Com o PIN você entra no celular compartilhado da cozinha sem digitar e-mail e senha. " +
            "Não conte o seu PIN a ninguém: o que for registrado com ele fica no seu nome.",
            modifier = Modifier.padding(horizontal = Medidas.margem), style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        estado?.let {
            LinhaDeLista("Situação", if (it.definido) "PIN criado" else "Ainda sem PIN")
        }
        if (editando) {
            val numeros: (String) -> String = { valor -> valor.filter { c -> c in '0'..'9' }.take(RegraDoPin.TAMANHO) }
            OutlinedTextField(value = pin, onValueChange = { pin = numeros(it) }, label = { Text("Novo PIN (6 números)") },
                singleLine = true, visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                shape = RoundedCornerShape(PadraoVisual.raioDoCampo), colors = coresDoCampoDoPin(),
                modifier = Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto))
            OutlinedTextField(value = confirmacao, onValueChange = { confirmacao = numeros(it) }, label = { Text("Repita o PIN") },
                singleLine = true, visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                shape = RoundedCornerShape(PadraoVisual.raioDoCampo), colors = coresDoCampoDoPin(),
                modifier = Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto))
            BotaoPrimario("Salvar PIN", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco), emAndamento = salvando) {
                salvando = true; falha = null
                escopo.launch {
                    app.aparelhoDaCozinha.definirPin(pin, confirmacao)
                        .onSuccess { estado = it; editando = false; aviso = "PIN salvo. Use-o no aparelho da cozinha." }
                        .onFailure { falha = it.message }
                    pin = ""; confirmacao = ""; salvando = false
                }
            }
            BotaoSecundario("Cancelar", Modifier.padding(horizontal = Medidas.margem), aoTocar = { editando = false; pin = ""; confirmacao = ""; falha = null })
        } else if (estado != null) {
            BotaoSecundario(if (estado?.definido == true) "Trocar meu PIN" else "Criar meu PIN",
                Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco), aoTocar = { editando = true; aviso = null })
        }
        aviso?.let { AvisoDeFormulario(it, erro = false, modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto)) }
        falha?.let { AvisoDeFormulario(it, modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto)) }
        Regua(forte = true)
    }
}

/** As cores do `CampoDeFormulario`: papel, borda `linhaForte` e foco em `acento`. */
@Composable
private fun coresDoCampoDoPin() = LocalCores.current.let { cores ->
    OutlinedTextFieldDefaults.colors(
        focusedContainerColor = cores.papel, unfocusedContainerColor = cores.papel,
        focusedBorderColor = cores.acento, unfocusedBorderColor = cores.linhaForte,
        focusedLabelColor = cores.acento, unfocusedLabelColor = cores.tinta3,
        focusedTextColor = cores.tinta, unfocusedTextColor = cores.tinta,
        cursorColor = cores.acento, errorBorderColor = cores.coral)
}

/** Gestão vê a seção do aparelho; a equipe da cozinha, a do PIN. */
internal fun mostraSecaoDoAparelho(perfil: Perfil) = perfil == Perfil.RESPONSAVEL_TECNICA || perfil == Perfil.NUTRICIONISTA
internal fun mostraSecaoDoPin(perfil: Perfil) = perfil == Perfil.EQUIPE_COZINHA
