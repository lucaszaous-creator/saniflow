package br.com.saniflow.telas

import android.net.Uri
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.AnimatedVisibility
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.Icon
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.Assignment
import androidx.compose.foundation.layout.size
import br.com.saniflow.design.SecaoDeFormulario
import br.com.saniflow.design.CampoDeFormulario
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Anexo
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.checklist.EncerramentoDaVisita
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.LinhaDeValor
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.SeletorDeOpcoes
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.File
import java.time.Instant
import java.time.LocalDate

/**
 * Apontamento de não conformidade.
 *
 * A foto sai da câmera e recebe carimbo de data, hora e coordenada gravado nos
 * pixels antes de ser guardada. O que vai para o relatório já nasce datado e
 * localizado, e continua assim depois de passar por qualquer aplicativo de
 * mensagem.
 */
class ModeloDeApontamento(
    private val aplicacao: SaniflowApp,
    private val visitaId: Id,
    private val itemId: Id?
) : ViewModel() {

    data class Estado(
        val descricao: String = "",
        val gravidade: Gravidade = Gravidade.MEDIA,
        val prazo: LocalDate = LocalDate.now().plusDays(15),
        val responsavel: String = "",
        val anexos: List<Anexo> = emptyList(),
        val salvando: Boolean = false,
        val preparandoFoto: Boolean = false,
        val salvo: Boolean = false,
        val erro: String? = null,
        val avisoDeLocalizacao: String? = null
    ) {
        val podeSalvar: Boolean
            get() = descricao.isNotBlank() && responsavel.isNotBlank() && !salvando
    }

    private val interno = MutableStateFlow(Estado())
    val estado: StateFlow<Estado> = interno.asStateFlow()

    init {
        viewModelScope.launch {
            // Item do modelo ou item extra da própria visita.
            val item = itemId?.let { id -> aplicacao.repositorioDeVisitas.itemDaVisita(visitaId, id) }
            if (item != null) {
                interno.value = interno.value.copy(
                    descricao = item.titulo,
                    gravidade = item.gravidadePadrao,
                    prazo = EncerramentoDaVisita.prazoSugerido(item.gravidadePadrao, LocalDate.now())
                )
            }
        }
    }

    fun mudarDescricao(texto: String) { if (!interno.value.salvando) interno.value = interno.value.copy(descricao = texto) }
    fun mudarResponsavel(texto: String) { if (!interno.value.salvando) interno.value = interno.value.copy(responsavel = texto) }

    fun mudarGravidade(gravidade: Gravidade) {
        if (interno.value.salvando) return
        interno.value = interno.value.copy(
            gravidade = gravidade,
            prazo = EncerramentoDaVisita.prazoSugerido(gravidade, LocalDate.now())
        )
    }

    /** Carimba a foto recém-capturada e anexa ao apontamento. */
    fun anexarFoto(arquivo: File) {
        if (interno.value.salvando || interno.value.salvo) return
        interno.value = interno.value.copy(salvando = true, preparandoFoto = true, erro = null)
        viewModelScope.launch {
            try {
                val sessao = aplicacao.estadoDaSessao()
                val onde = aplicacao.captura.coordenadaAtual()
                val resultado = aplicacao.captura.carimbar(
                    arquivoOriginal = arquivo,
                    capturadoEm = Instant.now(),
                    onde = onde,
                    rotuloDaUnidade = sessao.nomeDaUnidadeAtual
                )
                interno.value = interno.value.copy(
                    anexos = interno.value.anexos + resultado.anexo,
                    avisoDeLocalizacao = if (onde == null) {
                        "Sem sinal de GPS: a foto foi carimbada com data e hora, sem coordenada."
                    } else null
                )
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível preparar a foto. Tente capturar novamente.")
            } finally {
                interno.value = interno.value.copy(salvando = false, preparandoFoto = false)
            }
        }
    }

    fun salvar() {
        val atual = interno.value
        if (!atual.podeSalvar || atual.salvo) return
        interno.value = atual.copy(salvando = true, erro = null)
        viewModelScope.launch {
            try {
                val cabecalho = checkNotNull(aplicacao.banco.visitaDao().buscar(visitaId.valor)) { "Esta visita não está mais disponível." }
                val sessao = aplicacao.estadoDaSessao()
                aplicacao.repositorioDeVisitas.apontar(
                    visitaId = visitaId,
                    unidadeId = Id(cabecalho.unidadeId),
                    itemId = itemId,
                    descricao = atual.descricao,
                    gravidade = atual.gravidade,
                    prazo = atual.prazo,
                    responsavel = atual.responsavel,
                    anexos = atual.anexos,
                    autoria = sessao.autoria(onde = atual.anexos.firstNotNullOfOrNull { it.onde })
                )
                interno.value = interno.value.copy(salvo = true)
            } catch (cancelado: kotlinx.coroutines.CancellationException) {
                throw cancelado
            } catch (erro: Exception) {
                interno.value = interno.value.copy(erro = erro.message ?: "Não foi possível salvar. Tente novamente.")
            } finally { interno.value = interno.value.copy(salvando = false) }
        }
    }

    fun arquivoDeCaptura(): File = aplicacao.captura.arquivoTemporario()
}

@Composable
fun TelaApontamento(visitaId: Id, itemId: Id?, aoVoltar: () -> Unit) {
    val modelo: ModeloDeApontamento = lembrarModelo { ModeloDeApontamento(it, visitaId, itemId) }
    val estado by modelo.estado.collectAsStateWithLifecycle()
    val cores = LocalCores.current
    val contexto = LocalContext.current

    // Somente o caminho temporário vai no estado da Activity; File não é serializado.
    var caminhoPendente by rememberSaveable(visitaId.valor, itemId?.valor) { mutableStateOf<String?>(null) }

    val capturar = rememberLauncherForActivityResult(
        ActivityResultContracts.TakePicture()
    ) { deuCerto ->
        val arquivo = caminhoPendente?.let(::File)
        if (deuCerto && arquivo != null) modelo.anexarFoto(arquivo)
        caminhoPendente = null
    }

    val pedirCamera = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { concedida ->
        if (concedida) {
            val arquivo = modelo.arquivoDeCaptura()
            caminhoPendente = arquivo.absolutePath
            if (!abrirCamera(contexto, capturar, uriDe(contexto, arquivo))) caminhoPendente = null
        }
    }

    androidx.compose.runtime.LaunchedEffect(estado.salvo) {
        if (estado.salvo) aoVoltar()
    }

    MolduraDoFormulario(larguraMaxima = 720.dp) { amplo ->
        CabecalhoDeTela(
            titulo = "Apontamento",
            subtitulo = "Evidência e ação corretiva",
            aoVoltar = aoVoltar,
            // A gravidade escolhida fica no cabeçalho, como no mockup: é ela que
            // define o prazo, e quem revisa o apontamento depois lê primeiro o
            // quanto isso é grave.
            acessorio = {
                Selo(
                    texto = estado.gravidade.rotulo.lowercase(),
                    tom = when (estado.gravidade) {
                        Gravidade.ALTA -> TomDeSelo.CRITICO
                        Gravidade.MEDIA -> TomDeSelo.ATENCAO
                        Gravidade.BAIXA -> TomDeSelo.NEUTRO
                    }
                )
            }
        )

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
        ) {
            // ── Evidência ─────────────────────────────────────────────────
            SecaoDeFormulario("Evidência", modifier = Modifier.padding(Medidas.margem).animateContentSize(),
                detalhe = "1 de 2 · Registre o que foi encontrado", icone = Icons.Outlined.PhotoCamera) {

                if (estado.anexos.isEmpty()) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(136.dp)
                            .clip(RoundedCornerShape(Medidas.raio2))
                            .background(cores.acentoFundo)
                            .border(1.dp, cores.linhaForte, RoundedCornerShape(Medidas.raio2))
                            .clickable(enabled = !estado.salvando) {
                                pedirCamera.launch(android.Manifest.permission.CAMERA)
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Outlined.PhotoCamera, contentDescription = null, tint = cores.acento, modifier = Modifier.size(28.dp))
                            Text("Adicionar foto", style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold), color = cores.acentoForte)
                            Text("A captura registra data e hora", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                        }
                    }
                } else {
                    estado.anexos.forEach { anexo ->
                        val bitmap = remember(anexo.caminhoLocal) {
                            android.graphics.BitmapFactory.decodeFile(anexo.caminhoLocal)
                                ?.asImageBitmapSeguro()
                        }
                        if (bitmap != null) {
                            Image(
                                bitmap = bitmap,
                                contentDescription = "Foto da não conformidade",
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(200.dp)
                                    .clip(RoundedCornerShape(Medidas.raio2)),
                                contentScale = ContentScale.Crop
                            )
                            Spacer(Modifier.height(Medidas.espacoCurto))
                        }
                        Text(
                            buildString {
                                append("Foto · ")
                                append(
                                    anexo.capturadoEm.atZone(java.time.ZoneId.systemDefault())
                                        .toLocalDateTime()
                                        .let { "%02d/%02d %02d:%02d".format(it.dayOfMonth, it.monthValue, it.hour, it.minute) }
                                )
                                anexo.onde?.let {
                                    append(" · ")
                                    append(it.rotulo())
                                }
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = cores.tinta3
                        )
                        Spacer(Modifier.height(Medidas.espacoCurto))
                    }
                    BotaoSecundario("Adicionar outra foto", habilitado = !estado.salvando) {
                        pedirCamera.launch(android.Manifest.permission.CAMERA)
                    }
                }

                AnimatedVisibility(estado.preparandoFoto) {
                    Text("Preparando e carimbando a foto…", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                }

                estado.avisoDeLocalizacao?.let {
                    Spacer(Modifier.height(Medidas.espacoCurto))
                    AvisoDeFormulario(it, erro = false)
                }
            }
            Regua(forte = true)

            // ── Campos ────────────────────────────────────────────────────
            SecaoDeFormulario("Correção", modifier = Modifier.padding(Medidas.margem),
                detalhe = "2 de 2 · Descreva e atribua a responsabilidade", icone = Icons.Outlined.Assignment) {
                CampoDeFormulario(
                    rotulo = "O que foi encontrado",
                    valor = estado.descricao,
                    aoMudar = modelo::mudarDescricao,
                    dica = "O que foi encontrado",
                    habilitado = !estado.salvando,
                    linhas = 2
                )

                Spacer(Modifier.height(Medidas.espacoLongo))
                Text("Gravidade", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta2)
                Spacer(Modifier.height(Medidas.espacoCurto))
                SeletorDeOpcoes(
                    opcoes = Gravidade.entries,
                    escolhida = estado.gravidade,
                    rotulo = { it.rotulo },
                    aoEscolher = modelo::mudarGravidade
                )

                Spacer(Modifier.height(Medidas.espacoLongo))
                LinhaDeValor(
                    rotulo = "Prazo",
                    valor = "%02d/%02d/%04d".format(
                        estado.prazo.dayOfMonth, estado.prazo.monthValue, estado.prazo.year
                    )
                )
                Text(
                    "Sugerido pela gravidade escolhida",
                    style = MaterialTheme.typography.bodySmall,
                    color = cores.tinta3
                )

                Spacer(Modifier.height(Medidas.espacoLongo))
                CampoDeFormulario(
                    rotulo = "Responsável pela correção",
                    valor = estado.responsavel,
                    aoMudar = modelo::mudarResponsavel,
                    dica = "Quem responde pela correção no estabelecimento",
                    habilitado = !estado.salvando
                )
            }

            Column(
                Modifier.padding(horizontal = Medidas.margem).animateContentSize(),
                verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                BotaoPrimario(
                    texto = if (estado.preparandoFoto) "Preparando foto…" else if (estado.salvando) "Salvando…" else "Salvar apontamento",
                    habilitado = estado.podeSalvar,
                    emAndamento = estado.preparandoFoto || estado.salvando,
                    aoTocar = modelo::salvar
                )
                AnimatedVisibility(estado.erro != null) {
                    AvisoDeFormulario(estado.erro.orEmpty())
                }
                if (!estado.podeSalvar && !estado.salvando) {
                    Text(
                        "Descrição e responsável são obrigatórios: sem eles o plano de ação não pode ser cobrado.",
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta3
                    )
                }
            }
            Spacer(Modifier.height(96.dp))
        }
    }
}

@Composable
private fun SeletorDeGravidade(
    gravidade: Gravidade,
    escolhido: Boolean,
    modifier: Modifier = Modifier,
    aoTocar: () -> Unit
) {
    val cores = LocalCores.current
    val cor = when (gravidade) {
        Gravidade.ALTA -> cores.critico
        Gravidade.MEDIA -> cores.atencao
        Gravidade.BAIXA -> cores.tinta3
    }
    val fundo = when (gravidade) {
        Gravidade.ALTA -> cores.criticoFundo
        Gravidade.MEDIA -> cores.atencaoFundo
        Gravidade.BAIXA -> cores.papel3
    }

    Box(
        modifier
            .height(Medidas.alvoDeToque)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(if (escolhido) fundo else cores.papel)
            .border(1.dp, if (escolhido) cor else cores.linha, RoundedCornerShape(Medidas.raio2))
            .clickable(onClick = aoTocar),
        contentAlignment = Alignment.Center
    ) {
        Text(
            gravidade.rotulo,
            style = MaterialTheme.typography.labelLarge,
            color = if (escolhido) cor else cores.tinta2
        )
    }
}

private fun uriDe(contexto: android.content.Context, arquivo: File): Uri =
    FileProvider.getUriForFile(contexto, "${contexto.packageName}.arquivos", arquivo)

/** Converte para bitmap de Compose sem estourar quando o arquivo sumiu. */
private fun android.graphics.Bitmap.asImageBitmapSeguro(): ImageBitmap? =
    runCatching { asImageBitmap() }.getOrNull()
