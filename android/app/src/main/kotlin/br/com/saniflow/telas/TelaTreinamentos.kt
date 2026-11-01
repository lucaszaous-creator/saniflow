package br.com.saniflow.telas

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.dados.CatalogoDeTreinamentos
import br.com.saniflow.dados.CursoDeTreinamento
import br.com.saniflow.dados.ResultadoDaTentativa
import br.com.saniflow.dados.RotuloDoTreinamento
import br.com.saniflow.dados.TentativaPendente
import br.com.saniflow.dados.Treinamentos
import br.com.saniflow.dados.TreinamentosLocal
import br.com.saniflow.design.BarraDeProgresso
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalDateTime
import java.util.UUID

/**
 * Treinamentos da equipe da cozinha (item 12): lista com a situação de cada
 * curso, leitura das lições, questionário e resultado.
 *
 * As lições e as perguntas vêm do asset e abrem sem rede. A nota que vale é a
 * do servidor. Sem rede, as respostas ficam guardadas e vão na próxima vez que
 * esta tela abrir com sinal; a pessoa é avisada disso na hora.
 */
@Composable
fun TelaTreinamentos(aoVoltar: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val catalogo = remember { runCatching { Treinamentos.ler(app) }.getOrNull() }
    val local = remember { TreinamentosLocal(app) { app.sessao.escopoDoBanco } }
    var estado by remember { mutableStateOf(local.ler()) }
    var aviso by remember { mutableStateOf<String?>(null) }
    var carregando by remember { mutableStateOf(true) }
    var aberto by remember { mutableStateOf<String?>(null) }
    val escopo = rememberCoroutineScope()

    suspend fun sincronizar() {
        carregando = true
        val credencial = app.repositorioDeAcesso.credencial()
        if (credencial == null) {
            aviso = "Entre com sua conta para ver seus treinamentos."; carregando = false; return
        }
        var enviadas = 0
        var recusa: String? = null
        // Primeiro o que ficou guardado sem rede; o servidor devolve o que já tinha se for repetição.
        for (t in local.ler().pendentes) {
            val r = Treinamentos.enviar(app.api, credencial, t)
            val falha = r.exceptionOrNull()
            if (falha == null) { local.tirarPendente(t.id); enviadas++ }
            else if (Treinamentos.valeTentarDepois(falha)) break
            else { local.tirarPendente(t.id); recusa = (falha as? Treinamentos.Recusa)?.mensagem ?: "Uma tentativa guardada foi recusada pelo servidor." }
        }
        Treinamentos.baixar(app.api, credencial)
            .onSuccess { estado = local.guardarSituacao(it) }
            .onFailure { estado = local.ler() }
        val agora = local.ler(); estado = agora
        aviso = when {
            recusa != null -> recusa
            agora.pendentes.isNotEmpty() -> "${agora.pendentes.size} ${if (agora.pendentes.size == 1) "questionário aguarda" else "questionários aguardam"} envio. Vai assim que houver internet."
            enviadas > 0 -> if (enviadas == 1) "O questionário guardado foi enviado." else "Os $enviadas questionários guardados foram enviados."
            estado.atualizadaEm == null -> "Sem conexão. A situação aparece depois da primeira vez com internet."
            else -> null
        }
        carregando = false
    }

    LaunchedEffect(Unit) { sincronizar() }

    val curso = aberto?.let { catalogo?.curso(it) }
    if (curso != null) {
        CursoEmAndamento(curso, local, aoSair = { aberto = null; escopo.launch { sincronizar() } })
        return
    }

    MolduraDoFormulario(larguraMaxima = 840.dp) {
        CabecalhoDeTela("Treinamentos", subtitulo = "Cursos curtos de boas práticas", aoVoltar = aoVoltar)
        aviso?.let { Text(it, Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto), style = MaterialTheme.typography.bodySmall, color = cores.tinta2) }
        when {
            catalogo == null -> EstadoVazio("Cursos indisponíveis", "Atualize o aplicativo para receber os cursos.")
            else -> ListaDeCursos(catalogo, estado, carregando, aoAbrir = { aberto = it })
        }
    }
}

@Composable
private fun ListaDeCursos(catalogo: CatalogoDeTreinamentos, estado: TreinamentosLocal.Estado, carregando: Boolean, aoAbrir: (String) -> Unit) {
    val cores = LocalCores.current
    val hoje = estado.ultima?.hoje?.let { runCatching { LocalDate.parse(it) }.getOrNull() }?.let { maxOf(it, LocalDate.now()) } ?: LocalDate.now()
    val situacao = { id: String -> estado.ultima?.situacoes?.firstOrNull { it.cursoId == id } }
    val cursos = catalogo.cursos.sortedWith(compareBy<CursoDeTreinamento> { Treinamentos.rotulo(situacao(it.id), hoje).ordem }.thenBy { it.titulo })
    LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(start = Medidas.margem, end = Medidas.margem, bottom = 96.dp)) {
        estado.atualizadaEm?.let { item { Text("Situação atualizada em $it", style = MaterialTheme.typography.labelSmall, color = cores.tinta3) } }
        if (carregando && estado.ultima == null) item { Text("Buscando sua situação…", style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
        items(cursos, key = { it.id }) { c ->
            val r = Treinamentos.rotulo(situacao(c.id), hoje)
            val aguardando = estado.pendentes.any { it.cursoId == c.id }
            CartaoDoInicio(aoTocar = { aoAbrir(c.id) }, descricao = "${c.titulo}. ${if (aguardando) "Aguardando envio" else r.texto}${r.apoio?.let { ", $it" } ?: ""}. ${c.duracaoMinutos} minutos.") {
                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(c.titulo, style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                        Text(c.resumo, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                        // Duração, lições e nota são contagens: em mono, como os dados do padrão.
                        Text("${c.duracaoMinutos} min · ${c.licoes.size} lições · nota mínima ${c.notaMinima}%", style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada), color = cores.tinta3)
                    }
                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (aguardando) Selo("Aguardando envio", TomDeSelo.INFO)
                        else Selo(r.texto, when (r.tom) { RotuloDoTreinamento.Tom.OK -> TomDeSelo.OK; RotuloDoTreinamento.Tom.ATENCAO -> TomDeSelo.ATENCAO; RotuloDoTreinamento.Tom.CRITICO -> TomDeSelo.CRITICO; else -> TomDeSelo.NEUTRO })
                        r.apoio?.takeIf { !aguardando }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
                    }
                }
            }
        }
        item { Text(catalogo.aviso, Modifier.padding(top = 8.dp), style = MaterialTheme.typography.labelSmall, color = cores.tinta3) }
    }
}

/** Resultado mostrado depois de enviar: do servidor, ou guardado para enviar depois. */
private sealed interface Desfecho {
    data class DoServidor(val r: ResultadoDaTentativa) : Desfecho
    data class Guardado(val acertos: Int, val total: Int) : Desfecho
}

@Composable
private fun CursoEmAndamento(curso: CursoDeTreinamento, local: TreinamentosLocal, aoSair: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val cores = LocalCores.current
    val escopo = rememberCoroutineScope()
    val total = curso.licoes.size
    var passo by remember { mutableStateOf(0) }
    val respostas = remember { mutableStateMapOf<String, Int>() }
    // O id da tentativa nasce quando o questionário abre: reenviar não duplica.
    var tentativa by remember { mutableStateOf<String?>(null) }
    var desfecho by remember { mutableStateOf<Desfecho?>(null) }
    var enviando by remember { mutableStateOf(false) }
    var erro by remember { mutableStateOf<String?>(null) }

    fun recomecar(paraLicoes: Boolean) { respostas.clear(); tentativa = null; desfecho = null; erro = null; passo = if (paraLicoes) 0 else total }

    BackHandler { when { desfecho != null -> aoSair(); passo > 0 -> passo--; else -> aoSair() } }

    fun enviar() {
        val id = tentativa ?: UUID.randomUUID().toString().also { tentativa = it }
        val t = TentativaPendente(id, curso.id, curso.versao, respostas.toMap(), LocalDateTime.now().toString())
        enviando = true; erro = null
        escopo.launch {
            val credencial = app.repositorioDeAcesso.credencial()
            if (credencial == null) {
                local.guardarPendente(t); desfecho = Desfecho.Guardado(Treinamentos.acertosLocais(curso, t.respostas), curso.questionario.perguntas.size)
            } else {
                Treinamentos.enviar(app.api, credencial, t)
                    .onSuccess { local.tirarPendente(id); desfecho = Desfecho.DoServidor(it) }
                    .onFailure { falha ->
                        if (Treinamentos.valeTentarDepois(falha)) { local.guardarPendente(t); desfecho = Desfecho.Guardado(Treinamentos.acertosLocais(curso, t.respostas), curso.questionario.perguntas.size) }
                        else erro = (falha as? Treinamentos.Recusa)?.mensagem ?: "Não foi possível enviar. Tente de novo."
                    }
            }
            enviando = false
        }
    }

    MolduraDoFormulario(larguraMaxima = 720.dp) {
        val d = desfecho
        val subtitulo = when { d != null -> "Resultado"; passo < total -> "Lição ${passo + 1} de $total"; else -> "Questionário" }
        CabecalhoDeTela(curso.titulo, subtitulo = subtitulo, aoVoltar = { if (d == null && passo > 0) passo-- else aoSair() })
        BarraDeProgresso(if (d != null) 1f else (passo + 1f) / (total + 1f), Modifier.padding(horizontal = Medidas.margem))
        when {
            d != null -> Resultado(curso, d, Modifier.weight(1f), aoRefazer = { recomecar(false) }, aoReler = { recomecar(true) }, aoSair = aoSair)
            passo < total -> {
                val l = curso.licoes[passo]
                LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(Medidas.margem), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    item { Text(l.titulo, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall, color = cores.tinta) }
                    items(l.conteudo) { p ->
                        if (p.startsWith("• ")) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("•", style = MaterialTheme.typography.bodyLarge, color = cores.acento)
                            Text(p.removePrefix("• ").replace(" • ", "\n"), style = MaterialTheme.typography.bodyLarge, color = cores.tinta)
                        } else Text(p, style = MaterialTheme.typography.bodyLarge, color = cores.tinta)
                    }
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (passo > 0) BotaoSecundario("Voltar", Modifier.weight(1f)) { passo-- }
                    BotaoPrimario(if (passo + 1 < total) "Próxima lição" else "Ir para o questionário", Modifier.weight(1.4f)) { passo++ }
                }
            }
            else -> {
                val perguntas = curso.questionario.perguntas
                LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(Medidas.margem), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    item {
                        Text("Para passar: ${curso.notaMinima}% de acerto. A nota vale quando o servidor recebe as respostas.",
                            style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                    }
                    itemsIndexed(perguntas, key = { _, q -> q.id }) { i, q ->
                        Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("${i + 1}. ${q.enunciado}", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                            q.alternativas.forEachIndexed { j, alternativa ->
                                val marcada = respostas[q.id] == j
                                val forma = RoundedCornerShape(Medidas.raio2)
                                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(forma)
                                    .background(if (marcada) cores.acentoFundo else cores.papel)
                                    .border(1.dp, if (marcada) cores.acento else cores.linha, forma)
                                    .selectable(selected = marcada, enabled = !enviando, role = Role.RadioButton) { respostas[q.id] = j }
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    RadioButton(selected = marcada, onClick = null, colors = RadioButtonDefaults.colors(selectedColor = cores.acento))
                                    Text(alternativa, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                                }
                            }
                        }
                    }
                }
                Column(Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    erro?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.critico) }
                    val faltam = perguntas.count { it.id !in respostas }
                    if (faltam > 0) Text(if (faltam == 1) "Falta responder 1 pergunta." else "Faltam $faltam perguntas.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                    BotaoPrimario(if (erro != null) "Enviar de novo" else "Enviar respostas", habilitado = faltam == 0, emAndamento = enviando) { enviar() }
                }
            }
        }
    }
}

@Composable
private fun Resultado(curso: CursoDeTreinamento, d: Desfecho, modifier: Modifier, aoRefazer: () -> Unit, aoReler: () -> Unit, aoSair: () -> Unit) {
    val cores = LocalCores.current
    LazyColumn(modifier.fillMaxWidth(), contentPadding = PaddingValues(Medidas.margem), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            val (titulo, texto, tom) = when (d) {
                is Desfecho.DoServidor -> if (d.r.aprovado)
                    Triple("Curso concluído", "Você acertou ${d.r.acertos} de ${d.r.total} (${d.r.nota}%). Registro válido até ${Treinamentos.dataBr(d.r.validoAte)}.", cores.ok)
                else Triple("Ainda não foi desta vez", "Você acertou ${d.r.acertos} de ${d.r.total} (${d.r.nota}%). A nota mínima é ${d.r.notaMinima}%. Releia as lições e tente de novo.", cores.atencao)
                is Desfecho.Guardado -> Triple("Respostas guardadas no aparelho",
                    "Sem internet agora. As respostas vão para o servidor na próxima vez que você abrir Treinamentos com sinal, e só então a nota vale. Pela sua conta, foram ${d.acertos} acertos de ${d.total}.", cores.info)
            }
            // Cartão de resultado no fundo claro do estado (verde, âmbar ou azul), sem borda colorida.
            val fundo = when (tom) { cores.ok -> cores.okFundo; cores.atencao -> cores.atencaoFundo; else -> cores.acentoFundo }
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3)).background(fundo)
                .semantics(mergeDescendants = true) { contentDescription = "$titulo. $texto" }.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(titulo, style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
                Text(texto, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
            }
        }
        val erradas = (d as? Desfecho.DoServidor)?.r?.erradas.orEmpty()
        if (erradas.isNotEmpty()) {
            item { Text(if (erradas.size == 1) "Reveja esta pergunta" else "Reveja estas perguntas", style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta) }
            items(curso.questionario.perguntas.filter { it.id in erradas }, key = { it.id }) { q ->
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(q.enunciado, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                    Text(q.explicacao, style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
                }
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (d is Desfecho.DoServidor && !d.r.aprovado) {
                    BotaoPrimario("Refazer o questionário", aoTocar = aoRefazer)
                    BotaoSecundario("Reler as lições", aoTocar = aoReler)
                } else BotaoPrimario("Voltar aos treinamentos", aoTocar = aoSair)
            }
        }
    }
}

/**
 * Quantos cursos pedem ação (pendente, vencido ou com prazo passado), para o
 * cartão do Início da cozinha. Lê o que está guardado e, com rede, atualiza.
 */
@Composable
internal fun lembrarTreinamentosPendentes(): Int {
    val app = LocalContext.current.applicationContext as SaniflowApp
    var quantos by remember { mutableStateOf(0) }
    LaunchedEffect(Unit) {
        val local = TreinamentosLocal(app) { app.sessao.escopoDoBanco }
        quantos = Treinamentos.pedemAcao(local.ler().ultima, LocalDate.now())
        val credencial = app.repositorioDeAcesso.credencial() ?: return@LaunchedEffect
        Treinamentos.baixar(app.api, credencial).onSuccess { quantos = Treinamentos.pedemAcao(local.guardarSituacao(it).ultima, LocalDate.now()) }
    }
    return quantos
}

/** Cartão compacto do Início: só aparece quando há curso a fazer. */
@Composable
internal fun CartaoDeTreinamentoPendente(quantos: Int, aoAbrir: () -> Unit) {
    val cores = LocalCores.current
    val titulo = if (quantos == 1) "Treinamento pendente" else "$quantos treinamentos pendentes"
    CartaoDoInicio(aoTocar = aoAbrir, descricao = "$titulo. Leia as lições e responda o questionário.") {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            IconeDaLinha(androidx.compose.material.icons.Icons.Outlined.School, cores.atencao, cores.atencaoFundo)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
                Text("Leia as lições e responda o questionário", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            }
            BotaoDaLinha("Abrir", primario = true, aoTocar = aoAbrir)
        }
    }
}
