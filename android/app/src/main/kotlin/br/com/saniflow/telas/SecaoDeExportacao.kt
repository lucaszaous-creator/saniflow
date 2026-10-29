package br.com.saniflow.telas

import android.content.ClipData
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import br.com.saniflow.SaniflowApp
import br.com.saniflow.dados.ExportadorDeRegistros
import br.com.saniflow.dados.Sessao
import br.com.saniflow.design.AvisoDeFormulario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.ZoneId

/**
 * Minha conta → Exportar registros (CSV), para a responsável técnica e a
 * nutricionista. Gera o .zip da unidade ativa a partir do banco deste aparelho
 * e abre o compartilhamento do Android (e-mail, Drive, WhatsApp...).
 */
@Composable
fun SecaoDeExportacao(app: SaniflowApp, sessao: Sessao.Estado) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val escopo = rememberCoroutineScope()
    var periodo by remember { mutableStateOf(PeriodoDaExportacao.TRINTA_DIAS) }
    var gerando by remember { mutableStateOf(false) }
    var aviso by remember { mutableStateOf<Pair<String, Boolean>?>(null) }

    Column {
        Text("Exportar registros (CSV)", Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
            style = MaterialTheme.typography.titleMedium, color = cores.tinta)
        Text(
            "Temperaturas, resfriamentos, lotes e baixas, visitas, não conformidades, documentos e agenda de " +
                "${sessao.nomeDaUnidadeAtual.ifBlank { "unidade ativa" }}, em um .zip com uma planilha por área. Abre no Excel." +
                if (sessao.emDemonstracao) " Na demonstração, os dados são ilustrativos." else "",
            modifier = Modifier.padding(horizontal = Medidas.margem),
            style = MaterialTheme.typography.bodySmall,
            color = cores.tinta3
        )
        Column(Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto).selectableGroup()) {
            PeriodoDaExportacao.entries.forEach { opcao ->
                Row(
                    Modifier.fillMaxWidth()
                        .selectable(selected = periodo == opcao, enabled = !gerando, role = Role.RadioButton) { periodo = opcao }
                        .padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    RadioButton(selected = periodo == opcao, onClick = null, enabled = !gerando)
                    Text(opcao.rotulo, style = MaterialTheme.typography.bodyMedium, color = cores.tinta)
                }
            }
        }
        BotaoSecundario(
            texto = if (gerando) "Preparando o arquivo…" else "Exportar registros (CSV)",
            habilitado = !gerando && sessao.unidadeAtual != null,
            modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto),
            aoTocar = {
                gerando = true; aviso = null
                escopo.launch {
                    runCatching {
                        val (de, ate) = periodo.intervalo(LocalDate.now(ZoneId.of("America/Sao_Paulo")))
                        val resultado = ExportadorDeRegistros(app).gerar(de, ate)
                        val uri = app.relatorioEmPdf.uriDe(resultado.arquivo)
                        val compartilhar = Intent(Intent.ACTION_SEND).apply {
                            type = "application/zip"
                            putExtra(Intent.EXTRA_STREAM, uri)
                            putExtra(Intent.EXTRA_SUBJECT, "Registros ${sessao.nomeDaUnidadeAtual} · ${resultado.periodo}")
                            clipData = ClipData.newUri(contexto.contentResolver, resultado.arquivo.name, uri)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        contexto.startActivity(Intent.createChooser(compartilhar, "Compartilhar registros (CSV)"))
                        resultado
                    }.onSuccess {
                        aviso = "Arquivo pronto: ${it.total} ${if (it.total == 1) "registro" else "registros"} de ${it.periodo}." to false
                    }.onFailure {
                        aviso = (it.message?.takeIf(String::isNotBlank) ?: "Não foi possível gerar o arquivo. Tente de novo.") to true
                    }
                    gerando = false
                }
            }
        )
        aviso?.let { (texto, erro) ->
            AvisoDeFormulario(texto, modifier = Modifier.padding(horizontal = Medidas.margem, vertical = Medidas.espacoCurto), erro = erro)
        }
        Regua(forte = true)
    }
}

/** Períodos oferecidos no app; o portal tem também datas livres. */
enum class PeriodoDaExportacao(val rotulo: String) {
    TRINTA_DIAS("Últimos 30 dias"),
    NOVENTA_DIAS("Últimos 90 dias"),
    ESTE_MES("Este mês"),
    MES_PASSADO("Mês passado");

    fun intervalo(hoje: LocalDate): Pair<LocalDate, LocalDate> = when (this) {
        TRINTA_DIAS -> hoje.minusDays(29) to hoje
        NOVENTA_DIAS -> hoje.minusDays(89) to hoje
        ESTE_MES -> hoje.withDayOfMonth(1) to hoje
        MES_PASSADO -> hoje.withDayOfMonth(1).minusMonths(1).let { it to it.withDayOfMonth(it.lengthOfMonth()) }
    }
}
