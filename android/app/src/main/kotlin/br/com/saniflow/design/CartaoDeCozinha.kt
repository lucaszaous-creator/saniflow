package br.com.saniflow.design

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.outlined.BakeryDining
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Factory
import androidx.compose.material.icons.outlined.Hotel
import androidx.compose.material.icons.outlined.LocalHospital
import androidx.compose.material.icons.outlined.RoomService
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import br.com.saniflow.core.cadastro.EstadoDaUnidade
import br.com.saniflow.core.cadastro.SituacaoDaUnidade
import br.com.saniflow.core.modelo.Segmento

/**
 * Cores de uma cozinha conforme o estado: o cartão escuro `noite` com `menta` na
 * visita em andamento, âmbar com pendência, verde em dia.
 *
 * `destaque` é a cor do progresso e do texto do selo — `menta` sobre a noite,
 * a própria cor do título nos cartões claros.
 */
data class TomDaCozinha(val fundo: Color, val titulo: Color, val apoio: Color, val selo: Color, val destaque: Color = titulo)

@Composable
fun tomDaCozinha(estado: EstadoDaUnidade): TomDaCozinha {
    val cores = LocalCores.current
    return when (estado) {
        EstadoDaUnidade.VISITA_EM_ANDAMENTO -> TomDaCozinha(cores.noite, TextoSobreNoite, cores.noiteTexto,
            cores.menta.copy(alpha = 0.16f), destaque = cores.menta)
        EstadoDaUnidade.ATENCAO -> TomDaCozinha(cores.atencaoFundo, cores.tinta, cores.atencao, cores.atencao.copy(alpha = 0.14f))
        EstadoDaUnidade.EM_DIA -> TomDaCozinha(cores.okFundo, cores.tinta, cores.ok, cores.ok.copy(alpha = 0.14f))
    }
}

/** Ícone do tipo de cozinha: ajuda a reconhecer a unidade de relance. */
fun Segmento.icone(): ImageVector = when (this) {
    Segmento.ALIMENTACAO_ESCOLAR -> Icons.Outlined.School
    Segmento.COZINHA_INDUSTRIAL -> Icons.Outlined.Factory
    Segmento.RESTAURANTE -> Icons.Outlined.Restaurant
    Segmento.HOSPITAL -> Icons.Outlined.LocalHospital
    Segmento.PADARIA -> Icons.Outlined.BakeryDining
    Segmento.HOTELARIA -> Icons.Outlined.Hotel
    Segmento.REDE -> Icons.Outlined.Storefront
    Segmento.CATERING -> Icons.Outlined.RoomService
}

/**
 * Cartão de uma cozinha no carrossel da escolha de unidade.
 *
 * O conteúdo tem largura fixa (`largura`): no carrossel do Material 3 o cartão é
 * recortado ao encolher, e o texto não pode refluir enquanto a pessoa arrasta.
 */
@Composable
fun CartaoDeCozinha(situacao: SituacaoDaUnidade, largura: Dp, modifier: Modifier = Modifier, visibilidade: Float = 1f) {
    val tom = tomDaCozinha(situacao.estado)
    val cores = LocalCores.current
    val unidade = situacao.unidade
    // Vencido é crítico em qualquer cartão claro; na noite da visita, o contraste pede o tom de apoio.
    val corCritica = if (situacao.estado == EstadoDaUnidade.VISITA_EM_ANDAMENTO) tom.apoio else cores.critico
    Box(modifier.fillMaxHeight().background(tom.fundo)) {
        Icon(unidade.segmento.icone(), contentDescription = null, tint = tom.titulo.copy(alpha = 0.07f),
            modifier = Modifier.align(Alignment.TopEnd).offset(x = 18.dp, y = 64.dp).size(150.dp))
        // Ao encolher no carrossel o conteúdo some, em vez de aparecer cortado.
        Column(Modifier.width(largura).fillMaxHeight().graphicsLayer { alpha = visibilidade }.padding(20.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(situacao.estado.rotulo, style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = tom.destaque, modifier = Modifier.clip(CircleShape).background(tom.selo).padding(horizontal = 10.dp, vertical = 5.dp))
                if (situacao.emUso) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Icons.Outlined.Check, contentDescription = null, tint = tom.apoio, modifier = Modifier.size(16.dp))
                    Text("Em uso", style = MaterialTheme.typography.labelMedium, color = tom.apoio)
                }
            }
            Spacer(Modifier.height(16.dp))
            Text(unidade.nome, style = MaterialTheme.typography.displaySmall, color = tom.titulo,
                maxLines = 3, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(6.dp))
            Text(listOfNotNull(unidade.segmento.rotulo, unidade.municipio?.takeIf(String::isNotBlank)).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall, color = tom.apoio, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.weight(1f))
            situacao.visita?.let { visita ->
                Row(Modifier.fillMaxWidth()) {
                    Text("Checklist", style = MaterialTheme.typography.bodySmall, color = tom.apoio, modifier = Modifier.weight(1f))
                    Text("${visita.respondidos}/${visita.total}", style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = tom.titulo)
                }
                Spacer(Modifier.height(6.dp))
                LinearProgressIndicator(progress = { visita.progresso }, color = tom.destaque, trackColor = tom.titulo.copy(alpha = 0.12f),
                    strokeCap = StrokeCap.Round, drawStopIndicator = {}, gapSize = 0.dp,
                    modifier = Modifier.fillMaxWidth().height(6.dp))
                Spacer(Modifier.height(10.dp))
            }
            val pendencias = situacao.pendencias
            if (pendencias.isEmpty() && situacao.visita == null) LinhaDePendencia(Icons.Outlined.Check, "Nenhuma pendência", tom.apoio)
            pendencias.take(2).forEach { pendencia ->
                val critica = pendencia.gravidade == SituacaoDaUnidade.Gravidade.CRITICA
                LinhaDePendencia(
                    if (critica) Icons.Outlined.ErrorOutline else Icons.Outlined.Schedule,
                    pendencia.texto,
                    if (critica) corCritica else tom.apoio
                )
            }
            Spacer(Modifier.height(14.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(if (situacao.visita != null) "Continuar visita" else "Entrar",
                    style = MaterialTheme.typography.titleMedium, color = tom.titulo, modifier = Modifier.weight(1f))
                Box(Modifier.size(56.dp).clip(CircleShape).background(tom.titulo), contentAlignment = Alignment.Center) {
                    Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = null, tint = tom.fundo)
                }
            }
        }
    }
}

@Composable
private fun LinhaDePendencia(icone: ImageVector, texto: String, cor: Color) {
    Row(Modifier.padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(icone, contentDescription = null, tint = cor, modifier = Modifier.size(16.dp))
        Text(texto, style = MaterialTheme.typography.bodySmall, color = cor)
    }
}

/** Linha da cozinha na vista em lista: bolinha da cor do estado, nome e o que pede atenção. */
@Composable
fun LinhaDeCozinha(situacao: SituacaoDaUnidade, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    val bolinha = when (situacao.estado) {
        EstadoDaUnidade.VISITA_EM_ANDAMENTO -> cores.acento
        EstadoDaUnidade.ATENCAO -> cores.ambarForte
        EstadoDaUnidade.EM_DIA -> cores.ok
    }
    val detalhe = situacao.visita?.let { "Visita em andamento · ${it.respondidos}/${it.total}" }
        ?: situacao.pendencias.firstOrNull()?.texto
        ?: listOfNotNull(situacao.unidade.segmento.rotulo, situacao.unidade.municipio?.takeIf(String::isNotBlank)).joinToString(" · ")
    val corDoDetalhe = when {
        situacao.estado == EstadoDaUnidade.VISITA_EM_ANDAMENTO -> cores.acento
        situacao.pendencias.firstOrNull()?.gravidade == SituacaoDaUnidade.Gravidade.CRITICA -> cores.critico
        situacao.estado == EstadoDaUnidade.ATENCAO -> cores.atencao
        else -> cores.tinta3
    }
    Row(modifier.fillMaxWidth().padding(vertical = 14.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        BolinhaDeEstado(bolinha)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(situacao.unidade.nome, style = MaterialTheme.typography.titleMedium, color = cores.tinta,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(detalhe, style = MaterialTheme.typography.bodySmall, color = corDoDetalhe, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (situacao.emUso) Icon(Icons.Outlined.Check, contentDescription = "Em uso", tint = cores.acento)
        else Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = null, tint = cores.tinta3, modifier = Modifier.size(20.dp))
    }
}
