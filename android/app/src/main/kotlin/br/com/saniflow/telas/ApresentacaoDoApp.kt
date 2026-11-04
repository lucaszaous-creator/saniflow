package br.com.saniflow.telas

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.RestaurantMenu
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.platform.LocalConfiguration
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.MarcaSaniflow
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Monoespacada
import androidx.compose.ui.graphics.Color

/** Apresentação curta, descartável e reaberta pelo botão de ajuda da dashboard. */
@Composable
fun ApresentacaoDoApp(aoConcluir: () -> Unit) {
    val cores = LocalCores.current
    val alturaMaxima = (LocalConfiguration.current.screenHeightDp.dp - 80.dp).coerceAtLeast(200.dp)
    var passo by remember { mutableIntStateOf(0) }
    Dialog(onDismissRequest = aoConcluir) {
        Surface(Modifier.widthIn(max = 420.dp).fillMaxWidth(), shape = RoundedCornerShape(Medidas.raio4), color = cores.papel) {
            Column(Modifier.heightIn(max = alturaMaxima).padding(26.dp), verticalArrangement = Arrangement.spacedBy(24.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    MarcaSaniflow(tamanho = 28.dp, mostrarNome = true)
                    Text("${passo + 1} de 3", style = MaterialTheme.typography.bodySmall.copy(fontFamily = Monoespacada), color = cores.tinta3)
                }
                AnimatedContent(passo, modifier = Modifier.weight(1f, fill = false), label = "apresentacao") { atual ->
                    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                        Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(Medidas.raio3)).background(cores.acentoFundo).padding(24.dp),
                            contentAlignment = Alignment.Center) {
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                // Cabeçalho de janela do padrão: área `acentoFundo` com o ícone em quadro `acento`.
                                Box(Modifier.size(56.dp).clip(RoundedCornerShape(Medidas.raio2)).background(cores.acento),
                                    contentAlignment = Alignment.Center) {
                                    Icon(when (atual) { 0 -> Icons.Outlined.RestaurantMenu; 1 -> Icons.Outlined.Sync; else -> Icons.Outlined.TaskAlt },
                                        null, tint = if (cores.escuro) cores.papel else Color.White, modifier = Modifier.size(28.dp))
                                }
                                Column {
                                    Text(when (atual) { 0 -> "Produção organizada"; 1 -> "Registros no aparelho"; else -> "Prioridades da unidade" },
                                        style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.acentoForte)
                                    Text(when (atual) { 0 -> "Produto · prazo · quantidade"; 1 -> "Envio pela sincronização"; else -> "Cada ação no seu lugar" },
                                        style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
                                }
                            }
                        }
                        Text(when (atual) { 0 -> "Sua cozinha, no ritmo certo."; 1 -> "O trabalho continua sem sinal."; else -> "Saiba por onde começar." },
                            style = MaterialTheme.typography.headlineMedium, color = cores.tinta)
                        Text(when (atual) {
                            0 -> "Registre um lote em três passos. O prazo vem da regra do produto e os registros ficam ligados à sua unidade."
                            1 -> "Os registros são salvos neste aparelho. Quando a conexão voltar, acompanhe o envio no indicador de sincronização."
                            else -> "A tela inicial reúne validades, temperaturas e pendências reais. Toque em uma prioridade para cuidar dela."
                        }, style = MaterialTheme.typography.bodyMedium, color = cores.tinta2)
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                    repeat(3) { indice ->
                        val cor by animateColorAsState(if (indice == passo) cores.acento else cores.linha, label = "pagina-da-apresentacao")
                        Box(Modifier.padding(horizontal = 4.dp).size(7.dp).clip(CircleShape).background(cor))
                    }
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    BotaoPrimario(texto = if (passo == 2) "Começar a usar" else "Continuar",
                        aoTocar = { if (passo == 2) aoConcluir() else passo++ })
                    TextButton(onClick = aoConcluir) { Text("Agora não", style = MaterialTheme.typography.bodySmall) }
                }
            }
        }
    }
}
