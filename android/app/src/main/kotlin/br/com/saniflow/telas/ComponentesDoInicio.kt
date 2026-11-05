package br.com.saniflow.telas

import br.com.saniflow.design.Medidas
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.clearAndSetSemantics
import br.com.saniflow.design.sobreAcento
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.NotificationsNone
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.com.saniflow.core.checklist.FaixaDeConformidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.PadraoVisual
import br.com.saniflow.design.Saudacao
import br.com.saniflow.design.TomDeSelo
import java.time.LocalTime

/**
 * O que o Início chama: um destino por gesto da tela.
 *
 * Uma classe, e não vinte parâmetros soltos, porque os três Inícios (campo,
 * cozinha e cliente) usam subconjuntos diferentes — e quem monta a navegação
 * precisa ver de uma vez para onde cada toque leva.
 */
data class AcoesDoInicio(
    val aoAbrirConta: () -> Unit = {},
    val aoTrocarUnidade: () -> Unit = {},
    val aoAbrirAgenda: () -> Unit = {},
    val aoAbrirVisitas: () -> Unit = {},
    val aoAbrirVisita: (Id) -> Unit = {},
    val aoAbrirPlanoDeAcao: (soAtrasadas: Boolean) -> Unit = {},
    val aoAbrirTemperaturas: () -> Unit = {},
    val aoAbrirValidades: () -> Unit = {},
    val aoAbrirDocumentos: () -> Unit = {},
    val aoAbrirFichas: () -> Unit = {},
    val aoRegistrarLote: () -> Unit = {},
    val aoNovoCompromisso: () -> Unit = {},
    val aoAbrirResfriamento: (Id) -> Unit = {},
    val aoAbrirLote: (Id) -> Unit = {},
    val aoAbrirMural: () -> Unit = {},
    val aoAbrirTreinamentos: () -> Unit = {},
    /** Ocorrências e reclamações (G8). */
    val aoAbrirOcorrencias: () -> Unit = {},
    /** Manutenção (G9): o equipamento da pendência, ou a lista de equipamentos quando há mais de um. */
    val aoAbrirManutencao: (Id?) -> Unit = {}
)

/** `Bom dia`, `Boa tarde`, `Boa noite` — o mesmo corte que o Início já usava. */
internal fun saudacao(agora: LocalTime = LocalTime.now()): String = when (agora.hour) {
    in 5..11 -> "Bom dia"
    in 12..17 -> "Boa tarde"
    else -> "Boa noite"
}

/**
 * Topo do Início: quem está usando, onde, ajuda e sincronização, e a saudação
 * grande do padrão da landing, com o nome em `acento` sublinhado em `ambar`.
 *
 * O avatar abre a conta e a linha da unidade troca a unidade — os dois atalhos
 * que o Início já tinha.
 */
@Composable
internal fun CabecalhoDoInicio(
    nome: String,
    linha: String,
    temPendencia: Boolean,
    aoAbrirConta: () -> Unit,
    aoTrocarUnidade: () -> Unit,
    aoVerSincronizacao: () -> Unit,
    aoConhecerApp: () -> Unit
) {
    val cores = LocalCores.current
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(44.dp).clip(CircleShape).background(cores.acento)
                    .clickable(role = Role.Button, onClick = aoAbrirConta).semantics { contentDescription = "Minha conta" },
                contentAlignment = Alignment.Center
            ) {
                Text(br.com.saniflow.core.painel.iniciais(nome.ifBlank { "Bopra" }),
                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = cores.sobreAcento, modifier = Modifier.clearAndSetSemantics { })
            }
            Row(
                Modifier.weight(1f).padding(start = 10.dp).clip(RoundedCornerShape(Medidas.raio1))
                    .clickable(role = Role.Button, onClick = aoTrocarUnidade)
                    .semantics(mergeDescendants = true) { contentDescription = "Trocar unidade: $linha" }
                    .heightIn(min = 48.dp).padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(linha, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
                    color = cores.tinta2, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = cores.tinta3, modifier = Modifier.size(18.dp))
            }
            IconButton(onClick = aoConhecerApp) {
                Icon(Icons.Outlined.HelpOutline, "Conhecer o app", tint = cores.tinta3, modifier = Modifier.size(22.dp))
            }
            IconButton(onClick = aoVerSincronizacao) {
                Icon(Icons.Outlined.NotificationsNone, "Ver pendências de sincronização",
                    tint = if (temPendencia) cores.atencao else cores.tinta3, modifier = Modifier.size(22.dp))
            }
        }
        Saudacao(saudacao(), if (nome.isBlank()) null else br.com.saniflow.core.painel.primeiroNome(nome))
    }
}

/** Título de bloco com contagem opcional e um atalho à direita. */
@Composable
internal fun SecaoDoInicio(
    titulo: String,
    modifier: Modifier = Modifier,
    apoio: String? = null,
    acao: String? = null,
    aoTocarAcao: (() -> Unit)? = null
) {
    val cores = LocalCores.current
    // Título de bloco em Bricolage Grotesque, como o `h2` dos mockups.
    Row(modifier.fillMaxWidth().padding(top = 10.dp, start = 2.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(titulo, Modifier.weight(1f, fill = false).semantics { heading() },
            style = MaterialTheme.typography.headlineSmall, color = cores.tinta)
        if (apoio != null) {
            Text(apoio, Modifier.weight(1f), style = MaterialTheme.typography.bodySmall, color = cores.tinta3,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
        } else {
            Box(Modifier.weight(1f))
        }
        if (acao != null && aoTocarAcao != null) {
            Box(Modifier.clip(RoundedCornerShape(Medidas.raio1)).clickable(role = Role.Button, onClick = aoTocarAcao)
                .heightIn(min = 48.dp).padding(horizontal = 8.dp), contentAlignment = Alignment.Center) {
                Text(acao, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.acento,
                    maxLines = 1)
            }
        }
    }
}

/** O cartão do Início: papel branco, borda `linha`, raio 24. */
@Composable
internal fun CartaoDoInicio(
    modifier: Modifier = Modifier,
    aoTocar: (() -> Unit)? = null,
    descricao: String? = null,
    conteudo: @Composable ColumnScope.() -> Unit
) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(PadraoVisual.raioDoCartao)
    Column(
        modifier.fillMaxWidth().clip(forma).background(cores.papel).border(1.dp, cores.linha, forma)
            .then(if (aoTocar != null) Modifier.clickable(role = Role.Button, onClick = aoTocar) else Modifier)
            // O cartão é lido de uma vez, como um item só.
            .then(if (descricao != null) Modifier.semantics(mergeDescendants = true) { contentDescription = descricao }
                else Modifier.semantics(mergeDescendants = true) { })
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = conteudo
    )
}

/** Botão compacto ao lado de uma linha: `Continuar`, `Ver`, `Medir`. */
@Composable
internal fun BotaoDaLinha(texto: String, primario: Boolean = false, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(Medidas.raio2)
    Box(
        Modifier.heightIn(min = 48.dp).clip(forma)
            .background(if (primario) cores.acento else cores.papel)
            .border(1.dp, if (primario) cores.acento else cores.linhaForte, forma)
            .clickable(role = Role.Button, onClick = aoTocar)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(texto, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold),
            color = if (primario) cores.sobreAcento else cores.tinta, maxLines = 1)
    }
}

/** Quadro de ícone colorido no começo da linha: 40dp, raio 12, fundo claro do estado. */
@Composable
internal fun IconeDaLinha(icone: ImageVector, cor: Color, fundo: Color) {
    Box(Modifier.size(40.dp).clip(RoundedCornerShape(Medidas.raio1)).background(fundo), contentAlignment = Alignment.Center) {
        Icon(icone, contentDescription = null, tint = cor, modifier = Modifier.size(20.dp))
    }
}

/** Tom do selo de cada faixa de conformidade, igual ao mockup aprovado. */
internal fun tomDaFaixa(faixa: FaixaDeConformidade?): TomDeSelo = when (faixa) {
    FaixaDeConformidade.CRITICA -> TomDeSelo.CRITICO
    FaixaDeConformidade.ATENCAO -> TomDeSelo.ATENCAO
    FaixaDeConformidade.ADEQUADA -> TomDeSelo.INFO
    FaixaDeConformidade.EXCELENTE -> TomDeSelo.OK
    null -> TomDeSelo.NEUTRO
}
