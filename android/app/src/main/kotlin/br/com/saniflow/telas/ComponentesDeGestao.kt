package br.com.saniflow.telas

import br.com.saniflow.design.Medidas
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.saniflow.design.CoresSaniflow
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.PadraoVisual
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter

/**
 * Peças comuns das telas de gestão: escolha numa lista, chave liga/desliga,
 * confirmação de exclusão e leitura de data e hora digitadas.
 */

/** Exclusão sempre confirmada: some do aparelho na hora e vira exclusão lógica no servidor. */
@Composable
internal fun ConfirmacaoDeExclusao(
    titulo: String,
    texto: String,
    aoConfirmar: () -> Unit,
    aoCancelar: () -> Unit
) {
    AlertDialog(
        onDismissRequest = aoCancelar,
        title = { Text(titulo) },
        text = { Text(texto) },
        confirmButton = { TextButton(onClick = aoConfirmar) { Text("Excluir", color = LocalCores.current.critico) } },
        dismissButton = { TextButton(onClick = aoCancelar) { Text("Manter") } }
    )
}

@Composable
internal fun LinhaDeChave(rotulo: String, ligado: Boolean, habilitado: Boolean = true, apoio: String? = null, aoMudar: (Boolean) -> Unit) {
    val cores = LocalCores.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(rotulo, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
            apoio?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
        }
        // Ligada em `acento`, a cor da ação no padrão da landing.
        Switch(checked = ligado, onCheckedChange = aoMudar, enabled = habilitado,
            colors = SwitchDefaults.colors(
                checkedThumbColor = if (cores.escuro) cores.papel else Color.White,
                checkedTrackColor = cores.acento, checkedBorderColor = cores.acento,
                uncheckedThumbColor = cores.tinta4, uncheckedTrackColor = cores.papel3,
                uncheckedBorderColor = cores.linhaForte
            ),
            modifier = Modifier.semantics { contentDescription = rotulo })
    }
}

/** Lista suspensa para mais de quatro opções, onde os botões lado a lado não cabem. */
@Composable
internal fun SeletorDeLista(
    rotulo: String,
    selecionado: Pair<String, String>?,
    opcoes: List<Pair<String, String>>,
    aoEscolher: (String) -> Unit,
    textoVazio: String,
    habilitado: Boolean = true
) {
    val cores = LocalCores.current
    var expandido by remember { mutableStateOf(false) }
    val rotacao by animateFloatAsState(if (expandido) 90f else 0f, label = "lista de escolha")
    Column {
        RotuloDeCampo(rotulo)
        Spacer(Modifier.height(6.dp))
        Box {
            Row(
                Modifier.caixaDeEscolha(cores, habilitado) { expandido = true }
                    .semantics { contentDescription = rotulo },
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(selecionado?.second ?: textoVazio, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium,
                    color = if (selecionado == null) cores.tinta3 else cores.tinta)
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = cores.tinta3,
                    modifier = Modifier.rotate(rotacao))
            }
            DropdownMenu(expanded = expandido, onDismissRequest = { expandido = false }) {
                opcoes.forEach { (id, nome) ->
                    DropdownMenuItem(text = { Text(nome, maxLines = 2) }, onClick = { expandido = false; aoEscolher(id) })
                }
            }
        }
    }
}

/**
 * Rótulo acima de campo ou grupo de opções, igual ao de `CampoDeFormulario`:
 * Figtree semibold em `tinta2`. Sem caixa alta e sem mono.
 */
@Composable
internal fun RotuloDeCampo(texto: String, modifier: Modifier = Modifier) {
    Text(texto, modifier, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
        color = LocalCores.current.tinta2)
}

/**
 * Caixa da lista suspensa com a mesma cara do campo de texto do formulário:
 * fundo `papel`, borda `linhaForte`, raio do campo e 56dp de altura.
 */
internal fun Modifier.caixaDeEscolha(cores: CoresSaniflow, habilitado: Boolean = true, aoTocar: () -> Unit): Modifier {
    val forma = RoundedCornerShape(PadraoVisual.raioDoCampo)
    return this.fillMaxWidth().heightIn(min = PadraoVisual.alturaDaAcao).clip(forma)
        .background(if (habilitado) cores.papel else cores.papel2)
        .border(1.dp, cores.linhaForte, forma)
        .clickable(enabled = habilitado, role = Role.DropdownList, onClick = aoTocar)
        .padding(horizontal = 16.dp, vertical = 14.dp)
}

/**
 * Ação curta em texto ao lado de um título (`Remover`, `Subir`), com o alvo de
 * toque de 48dp e o raio do padrão.
 */
@Composable
internal fun AcaoDeTexto(texto: String, cor: Color, aoTocar: () -> Unit) {
    Box(
        Modifier.heightIn(min = PadraoVisual.alvoDeToque).clip(RoundedCornerShape(Medidas.raio1))
            .clickable(role = Role.Button, onClick = aoTocar).padding(horizontal = 10.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(texto, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cor)
    }
}

private val DATA_BR: DateTimeFormatter = DateTimeFormatter.ofPattern("dd/MM/yyyy")
private val HORA: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

/** `28/10/2026` ou `2026-10-28`. Devolve `null` quando não é uma data. */
internal fun lerData(texto: String): LocalDate? {
    val limpo = texto.trim()
    return runCatching { LocalDate.parse(limpo, DATA_BR) }.getOrNull()
        ?: runCatching { LocalDate.parse(limpo) }.getOrNull()
}

internal fun lerHora(texto: String): LocalTime? = runCatching { LocalTime.parse(texto.trim(), HORA) }.getOrNull()

internal fun LocalDate.emTexto(): String = format(DATA_BR)

internal fun LocalTime.emTexto(): String = format(HORA)
