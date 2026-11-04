package br.com.saniflow.telas

import br.com.saniflow.design.Medidas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.dados.MuralLocal

/** O que a equipe da cozinha tem para fazer fora do turno: avisos a ler. */
internal data class PendenciasDaEquipe(val avisosParaLer: Int = 0) {
    val temAlgo: Boolean get() = avisosParaLer > 0
}

/**
 * Lê as cópias guardadas e, com rede, atualiza o mural em segundo plano.
 * Sem rede o Início continua com a última cópia; nada aqui bloqueia o turno.
 */
@Composable
internal fun lembrarPendenciasDaEquipe(): PendenciasDaEquipe {
    val app = LocalContext.current.applicationContext as SaniflowApp
    var estado by remember { mutableStateOf(PendenciasDaEquipe()) }
    LaunchedEffect(Unit) {
        fun calcular() = PendenciasDaEquipe(MuralLocal.naoLidos(app.muralLocal.ler()))
        estado = calcular()
        val credencial = app.repositorioDeAcesso.credencial() ?: return@LaunchedEffect
        app.api.baixarMural(credencial).onSuccess { app.muralLocal.guardar(it) }
        estado = calcular()
    }
    return estado
}

/** Cartão compacto no topo do Início da cozinha; só aparece quando há algo a fazer. */
@Composable
internal fun CartaoDePendenciasDaEquipe(p: PendenciasDaEquipe, aoAbrirMural: () -> Unit) {
    CartaoDoInicio {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (p.avisosParaLer > 0) {
                LinhaDePendencia(Icons.Outlined.Campaign,
                    if (p.avisosParaLer == 1) "1 aviso da consultoria para ler" else "${p.avisosParaLer} avisos da consultoria para ler",
                    "Abrir o mural e confirmar a leitura", "Ler", aoAbrirMural)
            }
        }
    }
}

@Composable
private fun LinhaDePendencia(icone: androidx.compose.ui.graphics.vector.ImageVector, titulo: String, detalhe: String, acao: String, aoTocar: () -> Unit) {
    val cores = br.com.saniflow.design.LocalCores.current
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio1)).clickable(role = Role.Button, onClick = aoTocar),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        IconeDaLinha(icone, cores.acento, cores.acentoFundo)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(titulo, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(detalhe, style = MaterialTheme.typography.bodySmall, color = cores.tinta3, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        BotaoDaLinha(acao, primario = true, aoTocar = aoTocar)
    }
}
