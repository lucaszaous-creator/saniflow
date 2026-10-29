package br.com.saniflow.telas

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.dados.FornecedoresLocal
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import java.time.LocalDate

/**
 * Fornecedores ativos e a validade dos documentos deles (onda 2, item 7).
 *
 * Só consulta: o cadastro é da gestão, no portal. A lista fica guardada no
 * aparelho, porque é no recebimento, muitas vezes sem sinal, que a cozinha
 * confere se quem entregou está com a licença em dia.
 */
@Composable
fun TelaFornecedores(aoVoltar: () -> Unit) {
    val app = LocalContext.current.applicationContext as SaniflowApp
    val cores = LocalCores.current
    var estado by remember { mutableStateOf<FornecedoresLocal.Lista?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        estado = app.fornecedoresLocal.ler()
        val credencial = app.repositorioDeAcesso.credencial()
        if (credencial == null) { aviso = if (estado == null) "Entre com sua conta para ver os fornecedores." else null; return@LaunchedEffect }
        app.api.baixarFornecedores(credencial)
            .onSuccess { estado = app.fornecedoresLocal.guardar(it); aviso = null }
            .onFailure { aviso = if (estado == null) "Sem conexão. A lista aparece depois da primeira vez com internet." else "Sem conexão: mostrando a lista guardada no aparelho." }
    }

    MolduraDoFormulario(larguraMaxima = 900.dp) {
        CabecalhoDeTela("Fornecedores", subtitulo = "Documentos e validade", aoVoltar = aoVoltar)
        val lista = estado
        aviso?.let { Text(it, Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto), style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
        when {
            lista == null && aviso == null -> EstadoVazio("Carregando fornecedores", "Buscando a lista da sua organização.")
            lista == null -> Unit
            lista.fornecedores.isEmpty() -> EstadoVazio("Nenhum fornecedor cadastrado", "A gestão cadastra os fornecedores e os documentos no portal, em Fornecedores.")
            else -> LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(start = Medidas.margem, end = Medidas.margem, bottom = 96.dp)) {
                item {
                    Text("Atualizada em ${lista.atualizadaEm}", style = MaterialTheme.typography.labelSmall, color = cores.tinta3)
                }
                items(FornecedoresLocal.ordenados(lista.fornecedores, LocalDate.now()), key = { it.id }) { f -> CartaoDoFornecedor(f) }
            }
        }
    }
}

@Composable
private fun CartaoDoFornecedor(f: FornecedoresLocal.Fornecedor) {
    val cores = LocalCores.current
    val hoje = LocalDate.now()
    CartaoDoInicio {
        Text(f.nome, style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
        listOfNotNull(f.cnpj.takeIf { it.length == 14 }?.let { "CNPJ " + it.replace(Regex("(\\d{2})(\\d{3})(\\d{3})(\\d{4})(\\d{2})"), "$1.$2.$3/$4-$5") }, f.contato.ifBlank { null })
            .joinToString(" · ").takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = cores.tinta3) }
        if (f.categorias.isNotEmpty()) Text(f.categorias.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = cores.tinta2)
        if (f.documentos.isEmpty()) Text("Nenhum documento cadastrado.", style = MaterialTheme.typography.bodySmall, color = cores.tinta3)
        f.documentos.forEach { d ->
            val s = FornecedoresLocal.situacao(d, hoje)
            Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = "${d.tipo}: ${s.texto}" },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(listOf(d.tipo, d.numero).filter { it.isNotBlank() }.joinToString(" · "), Modifier.weight(1f),
                    style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                Selo(s.texto, when (s.ordem) { 0 -> TomDeSelo.CRITICO; 1 -> TomDeSelo.ATENCAO; 2 -> TomDeSelo.OK; else -> TomDeSelo.NEUTRO })
            }
        }
    }
}

