package br.com.saniflow.design

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import br.com.bopra.R

/** Reutiliza a marca do projeto nos cabeçalhos, apresentação e navegação. */
@Composable
fun MarcaSaniflow(modifier: Modifier = Modifier, tamanho: Dp = 28.dp, mostrarNome: Boolean = false) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        val cores = LocalCores.current
        // A marca é azul-noite sobre transparente: no tema escuro ela sumia no
        // fundo, então vira uma cor só, a da tinta clara do tema.
        Image(painterResource(R.drawable.bopra_mark), contentDescription = if (mostrarNome) null else "Marca Bopra",
            modifier = Modifier.size(tamanho),
            colorFilter = if (cores.escuro) androidx.compose.ui.graphics.ColorFilter.tint(cores.tinta) else null)
        if (mostrarNome) Text("Bopra", style = MaterialTheme.typography.titleLarge, color = LocalCores.current.acento)
    }
}
