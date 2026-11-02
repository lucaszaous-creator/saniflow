package br.com.saniflow.telas

import android.graphics.BitmapFactory
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.TipoDocumento
import br.com.saniflow.dados.repositorio.RepositorioDeGestao
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.CampoDeFormulario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.sync.TrabalhoDeSincronizacao
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.LocalDate

/**
 * Documento da unidade pelo aplicativo: alvará, laudo, certificado.
 *
 * O arquivo é PDF, como no portal. Foto tirada na hora vira um PDF de uma
 * página no próprio aparelho, para o servidor receber um formato só.
 */
class ModeloDeNovoDocumento(private val app: SaniflowApp) : ViewModel() {
    data class Estado(
        val titulo: String = "",
        val tipo: TipoDocumento = TipoDocumento.OUTRO,
        val emitidoEm: String = LocalDate.now().emTexto(),
        val venceEm: String = "",
        val arquivo: File? = null,
        val nomeDoArquivo: String? = null,
        val preparando: Boolean = false,
        val salvando: Boolean = false,
        val salvo: Boolean = false,
        val erro: String? = null
    )

    private val interno = MutableStateFlow(Estado())
    val estado = interno.asStateFlow()

    fun atualizar(transformar: (Estado) -> Estado) {
        if (!interno.value.salvando && !interno.value.salvo) interno.value = transformar(interno.value).copy(erro = null)
    }

    /** Dentro de `compartilhar/`, a pasta de cache que o FileProvider já expõe para a câmera. */
    private fun pastaTemporaria(): File = File(app.cacheDir, "compartilhar/documentos-novos").apply { if (!isDirectory) mkdirs() }

    fun arquivoDeCaptura(): File = File(pastaTemporaria(), "foto-${System.currentTimeMillis()}.jpg")

    /** PDF escolhido no aparelho: copiado para o cache, conferido pelo cabeçalho `%PDF-`. */
    fun usarPdf(uri: Uri) = preparar("documento.pdf") {
        val destino = File(pastaTemporaria(), "escolhido-${System.currentTimeMillis()}.pdf")
        val entrada = requireNotNull(app.contentResolver.openInputStream(uri)) { "Não foi possível ler o arquivo." }
        entrada.use { origem -> destino.outputStream().use { origem.copyTo(it) } }
        require(destino.length() in 5L..RepositorioDeGestao.LIMITE_DE_PDF) { "Selecione um PDF de até 10 MB." }
        val cabecalho = destino.inputStream().use { val bytes = ByteArray(5); it.read(bytes); String(bytes, Charsets.US_ASCII) }
        require(cabecalho == "%PDF-") { "O arquivo escolhido não é um PDF." }
        destino
    }

    /** Foto vira PDF de uma página, A4, com a imagem inteira e sem distorção. */
    fun usarFoto(foto: File) = preparar("foto.pdf") {
        val opcoes = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(foto.absolutePath, opcoes)
        var amostra = 1
        while (maxOf(opcoes.outWidth, opcoes.outHeight) / amostra > 2000) amostra *= 2
        val imagem = requireNotNull(BitmapFactory.decodeFile(foto.absolutePath, BitmapFactory.Options().apply { inSampleSize = amostra })) {
            "Não foi possível ler a foto."
        }
        val destino = File(pastaTemporaria(), "foto-${System.currentTimeMillis()}.pdf")
        val documento = PdfDocument()
        try {
            val pagina = documento.startPage(PdfDocument.PageInfo.Builder(595, 842, 1).create())
            val margem = 24f
            val escala = minOf((595 - 2 * margem) / imagem.width, (842 - 2 * margem) / imagem.height)
            val largura = imagem.width * escala
            val altura = imagem.height * escala
            val esquerda = (595 - largura) / 2
            val topo = (842 - altura) / 2
            pagina.canvas.drawBitmap(imagem, null, RectF(esquerda, topo, esquerda + largura, topo + altura), null)
            documento.finishPage(pagina)
            destino.outputStream().use { documento.writeTo(it) }
        } finally {
            documento.close()
            imagem.recycle()
            foto.delete()
        }
        require(destino.length() <= RepositorioDeGestao.LIMITE_DE_PDF) { "A foto ficou maior que 10 MB. Tente novamente." }
        destino
    }

    private fun preparar(nome: String, gerar: () -> File) {
        if (interno.value.salvando) return
        interno.value = interno.value.copy(preparando = true, erro = null)
        viewModelScope.launch {
            try {
                val arquivo = withContext(Dispatchers.IO) { gerar() }
                interno.value = interno.value.copy(arquivo = arquivo, nomeDoArquivo = nome)
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (falha: Exception) {
                interno.value = interno.value.copy(erro = falha.message ?: "Não foi possível preparar o arquivo.")
            } finally {
                interno.value = interno.value.copy(preparando = false)
            }
        }
    }

    fun salvar() {
        val atual = interno.value
        if (atual.salvando || atual.salvo || atual.preparando) return
        val emitido = lerData(atual.emitidoEm)
        val vence = atual.venceEm.takeIf(String::isNotBlank)?.let(::lerData)
        when {
            emitido == null -> { interno.value = atual.copy(erro = "Informe a emissão como 28/10/2026."); return }
            atual.venceEm.isNotBlank() && vence == null -> { interno.value = atual.copy(erro = "Informe o vencimento como 28/10/2027."); return }
        }
        interno.value = atual.copy(salvando = true)
        viewModelScope.launch {
            try {
                val sessao = app.estadoDaSessao()
                val unidade = requireNotNull(sessao.unidadeAtual) { "Escolha a unidade antes de cadastrar o documento." }
                app.repositorioDeGestao.criarDocumento(unidade, atual.titulo, atual.tipo, emitido!!, vence, atual.arquivo,
                    atual.nomeDoArquivo, sessao.autoria())
                atual.arquivo?.delete()
                interno.value = interno.value.copy(salvo = true)
                TrabalhoDeSincronizacao.agora(app)
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (falha: Exception) {
                interno.value = interno.value.copy(erro = falha.message ?: "Não foi possível cadastrar o documento.")
            } finally {
                interno.value = interno.value.copy(salvando = false)
            }
        }
    }
}

@Composable
fun TelaNovoDocumento(aoSalvar: () -> Unit, aoVoltar: () -> Unit) {
    val modelo: ModeloDeNovoDocumento = lembrarModelo { ModeloDeNovoDocumento(it) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = LocalContext.current
    var caminhoDaFoto by rememberSaveable { mutableStateOf<String?>(null) }

    val escolherPdf = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let(modelo::usarPdf)
    }
    val fotografar = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { deuCerto ->
        val foto = caminhoDaFoto?.let(::File)
        if (deuCerto && foto != null) modelo.usarFoto(foto)
        caminhoDaFoto = null
    }
    val pedirCamera = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { concedida ->
        if (concedida) {
            val arquivo = modelo.arquivoDeCaptura()
            caminhoDaFoto = arquivo.absolutePath
            if (!abrirCamera(contexto, fotografar, FileProvider.getUriForFile(contexto, "${contexto.packageName}.arquivos", arquivo))) caminhoDaFoto = null
        }
    }

    LaunchedEffect(estado.salvo) { if (estado.salvo) aoSalvar() }

    MolduraDoFormulario(larguraMaxima = 720.dp, modifier = Modifier.fillMaxSize().background(cores.papel2)
        .windowInsetsPadding(WindowInsets.safeDrawing)) { _ ->
        CabecalhoDeTela(titulo = "Cadastrar documento", subtitulo = "Alvará, laudo, certificado ou POP", aoVoltar = aoVoltar)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(Medidas.margem),
            verticalArrangement = Arrangement.spacedBy(Medidas.espaco)) {
            SecaoDeFormulario("Documento", icone = Icons.Outlined.Description) {
                CampoDeFormulario(rotulo = "Título", valor = estado.titulo,
                    aoMudar = { valor -> modelo.atualizar { it.copy(titulo = valor) } }, dica = "Alvará sanitário 2026")
                SeletorDeLista("Categoria", estado.tipo.name to estado.tipo.rotulo, TipoDocumento.entries.map { it.name to it.rotulo },
                    aoEscolher = { valor -> modelo.atualizar { it.copy(tipo = TipoDocumento.valueOf(valor)) } }, textoVazio = "Escolha a categoria")
                Row(horizontalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)) {
                    CampoDeFormulario(rotulo = "Emissão", valor = estado.emitidoEm, aoMudar = { valor -> modelo.atualizar { it.copy(emitidoEm = valor) } },
                        modifier = Modifier.weight(1f), dica = "28/10/2026")
                    CampoDeFormulario(rotulo = "Vencimento", valor = estado.venceEm, aoMudar = { valor -> modelo.atualizar { it.copy(venceEm = valor) } },
                        modifier = Modifier.weight(1f), dica = "Opcional")
                }
            }
            SecaoDeFormulario("Arquivo", detalhe = "PDF até 10 MB, ou uma foto que vira PDF") {
                Text(
                    estado.arquivo?.let { "Pronto para envio: ${estado.nomeDoArquivo}" } ?: "Nenhum arquivo escolhido. O documento pode ser cadastrado sem PDF.",
                    style = MaterialTheme.typography.bodySmall, color = cores.tinta3
                )
                BotaoSecundario(if (estado.preparando) "Preparando…" else "Tirar foto", habilitado = !estado.preparando && !estado.salvando) {
                    pedirCamera.launch(android.Manifest.permission.CAMERA)
                }
                BotaoSecundario("Escolher PDF", habilitado = !estado.preparando && !estado.salvando) {
                    escolherPdf.launch(arrayOf("application/pdf"))
                }
            }
            Text("O cadastro sobe pela fila. O PDF sobe em seguida, quando o servidor já conhece o documento.",
                style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
            estado.erro?.let { AvisoDeFormulario(it) }
        }
        Column(Modifier.align(Alignment.End).widthIn(max = 420.dp).fillMaxWidth().padding(Medidas.margem)) {
            BotaoPrimario(if (estado.salvando) "Salvando…" else "Salvar documento",
                habilitado = !estado.salvando && !estado.salvo && !estado.preparando && estado.titulo.trim().length >= 3,
                emAndamento = estado.salvando) { modelo.salvar() }
        }
    }
}
