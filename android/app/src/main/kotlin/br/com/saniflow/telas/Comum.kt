package br.com.saniflow.telas

import androidx.compose.runtime.Composable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.compose.ui.platform.LocalContext
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Coordenada
import br.com.saniflow.dados.Sessao
import java.time.Instant

/**
 * Criação de modelo de tela.
 *
 * Cada tela recebe a aplicação e monta o que precisa. Sem contêiner de injeção:
 * o grafo é raso e a fábrica explícita deixa visível, na própria tela, de quais
 * repositórios ela depende.
 */
@Composable
inline fun <reified VM : ViewModel> lembrarModelo(
    crossinline criar: (SaniflowApp) -> VM
): VM {
    val aplicacao = LocalContext.current.applicationContext as SaniflowApp
    return viewModel(
        factory = viewModelFactory { initializer { criar(aplicacao) } }
    )
}

/**
 * Autoria do registro que está sendo feito agora.
 *
 * Todo registro do produto carrega autor, data, hora e — quando disponível —
 * localização. Montar isso em um lugar só evita que uma tela esqueça um dos
 * campos e produza um registro que não se sustenta na inspeção.
 */
fun Sessao.Estado.autoria(onde: Coordenada? = null, em: Instant = Instant.now()) = Autoria(
    profissionalId = profissionalId ?: br.com.saniflow.core.modelo.Id("nao-identificado"),
    nome = nome.ifBlank { "Equipe da cozinha" },
    registroProfissional = registroProfissional,
    em = em,
    onde = onde
)

/** `−19°C`, `4°C`, `58°C` — com o sinal de menos tipográfico das telas. */
fun formatarTemperatura(valor: Double, casas: Int = 0): String {
    val texto = String.format(java.util.Locale.US, "%.${casas}f", kotlin.math.abs(valor))
    val comVirgula = texto.replace('.', ',')
    return if (valor < 0) "−$comVirgula°C" else "$comVirgula°C"
}

/** `12 un.`, `2,5 kg` — sem decimal quando não há fração. */
fun formatarQuantidade(valor: Double, unidade: String): String {
    val texto = if (valor == valor.toLong().toDouble()) {
        valor.toLong().toString()
    } else {
        String.format(java.util.Locale.US, "%.2f", valor).replace('.', ',').trimEnd('0').trimEnd(',')
    }
    return "$texto $unidade"
}
