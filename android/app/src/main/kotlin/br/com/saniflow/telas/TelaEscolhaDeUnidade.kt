package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.Icon
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import br.com.saniflow.SaniflowApp
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.Nota
import br.com.saniflow.design.EstadoVazio
import br.com.saniflow.design.LinhaDeLista
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo
import kotlinx.coroutines.launch

/**
 * Escolha do estabelecimento.
 *
 * Uma consultoria atende dezenas de unidades e a mesma pessoa troca de cozinha
 * três vezes no mesmo dia. A unidade escolhida decide o que aparece em toda tela
 * seguinte — quais lotes, quais câmaras, qual roteiro — e é por isso que ela é
 * uma escolha explícita, e não algo inferido da última visita.
 *
 * Também é acessível depois, pelo cabeçalho da tela inicial: trocar de unidade
 * não pode exigir sair e entrar de novo.
 */
@Composable
fun TelaEscolhaDeUnidade(
    aoEscolher: () -> Unit,
    aoVoltar: (() -> Unit)? = null,
    aoAtualizarCarteira: (suspend () -> Result<Unit>)? = null
) {
    val cores = LocalCores.current
    val contexto = LocalContext.current
    val app = contexto.applicationContext as SaniflowApp
    val escopo = rememberCoroutineScope()

    val unidades by app.repositorioDeCadastro.unidades().collectAsState(initial = emptyList())

    /*
     * A sessão inteira, e não `estado.map { it.unidadeAtual }`.
     *
     * Operador de fluxo dentro da composição constrói um Flow novo a cada
     * recomposição, e `collectAsState` reassina o novo a cada vez. Ler o campo
     * do estado já coletado custa nada e não tem esse efeito.
     */
    val sessao by app.sessao.estado.collectAsState(initial = null)
    val atual = sessao?.unidadeAtual
    val carteiraCarregando by app.sessao.carteiraEmAtualizacao.collectAsState()
    var atualizando by remember { mutableStateOf(false) }
    var falhaDaAtualizacao by remember { mutableStateOf<String?>(null) }
    val falha = falhaDaAtualizacao ?: sessao?.falhaDeSincronizacao
    fun atualizar() {
        if (atualizando) return
        atualizando = true
        escopo.launch {
            try {
                val resultado = aoAtualizarCarteira?.invoke() ?: app.repositorioDeAcesso.atualizarCarteira()
                falhaDaAtualizacao = resultado.exceptionOrNull()?.message
            } finally { atualizando = false }
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(cores.papel2)
    ) {
        CabecalhoDeTela(
            titulo = "Onde vamos trabalhar?",
            subtitulo = "Escolha a unidade para acessar os registros da sua operação.",
            aoVoltar = aoVoltar
        )

        if (unidades.isEmpty()) {
            EstadoVazio(
                titulo = if (carteiraCarregando) "Carregando suas unidades" else if (falha != null) "Vamos tentar carregar suas unidades?" else "Nenhuma unidade disponível",
                detalhe = if (carteiraCarregando) "Sua conta está conectada. Estamos buscando a carteira desta sessão." else falha ?: "Sua conta ainda não tem estabelecimento vinculado. Atualize a carteira ou fale com quem administra a consultoria.",
                acao = {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        BotaoPrimario(if (atualizando || carteiraCarregando) "Atualizando…" else "Tentar novamente", habilitado = !atualizando && !carteiraCarregando, aoTocar = ::atualizar)
                        BotaoSecundario("Sair da conta", habilitado = !atualizando && !carteiraCarregando) {
                            escopo.launch { app.repositorioDeAcesso.sair() }
                        }
                    }
                }
            )
            return@Column
        }

        LazyColumn(Modifier.fillMaxSize()) {
            if (falha != null) item {
                Column(Modifier.padding(Medidas.margem), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Nota(falha, tom = TomDeSelo.ATENCAO)
                    BotaoPrimario(if (atualizando || carteiraCarregando) "Atualizando…" else "Tentar novamente", habilitado = !atualizando && !carteiraCarregando, aoTocar = ::atualizar)
                }
            }
            items(unidades, key = { it.id.valor }) { unidade ->
                LinhaDeUnidade(
                    unidade = unidade,
                    escolhida = unidade.id == atual,
                    aoTocar = {
                        escopo.launch {
                            app.sessao.escolherUnidade(unidade.id, unidade.nome)
                            aoEscolher()
                        }
                    }
                )
            }
            item { Spacer(Modifier.height(Medidas.espacoLongo)) }
        }
    }
}

@Composable
private fun LinhaDeUnidade(unidade: Unidade, escolhida: Boolean, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    LinhaDeLista(
        titulo = unidade.nome,
        detalhe = listOfNotNull(
            unidade.segmento.rotulo,
            unidade.municipio,
            unidade.uf
        ).joinToString(" · "),
        marcador = if (escolhida) cores.acento else null,
        selo = if (escolhida) {
            { Selo(texto = "Em uso", tom = TomDeSelo.OK) }
        } else {
            null
        },
        aoTocar = aoTocar
    )
}

/**
 * Faixa do cabeçalho que abre a troca de unidade.
 *
 * Fica na tela inicial. O nome da unidade é a única coisa na interface que muda
 * o significado de tudo o que está abaixo dela, então precisa estar visível o
 * tempo todo — não escondido atrás de um menu.
 */
@Composable
fun FaixaDeUnidade(nome: String, aoTrocar: () -> Unit, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Medidas.margem, vertical = 8.dp)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.acentoFundo)
            .clickable(role = Role.Button, onClick = aoTrocar)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Column(Modifier.weight(1f)) {
        Text("UNIDADE ATUAL", style = MaterialTheme.typography.labelMedium, color = cores.acentoForte)
        Spacer(Modifier.height(4.dp))
        Text(
            nome.ifBlank { "Nenhuma unidade selecionada" },
            style = MaterialTheme.typography.titleMedium,
            color = cores.tinta
        )
        Text(
            "Trocar unidade",
            style = MaterialTheme.typography.bodySmall,
            color = cores.acento
        )
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = cores.acento)
    }
}
