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
import br.com.saniflow.R

/** Reutiliza a marca do projeto nos cabeçalhos, apresentação e navegação. */
@Composable
fun MarcaSaniflow(modifier: Modifier = Modifier, tamanho: Dp = 28.dp, mostrarNome: Boolean = false) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Image(painterResource(R.drawable.saniflow_mark), contentDescription = if (mostrarNome) null else "Marca Saniflow",
            modifier = Modifier.size(tamanho))
        if (mostrarNome) Text("Saniflow", style = MaterialTheme.typography.titleLarge, color = LocalCores.current.acento)
    }
}
