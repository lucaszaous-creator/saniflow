package br.com.saniflow.telas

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
    val aoAbrirEscala: () -> Unit = {},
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
 * Topo do Início: quem está usando, onde, ajuda e sincronização.
 *
 * O avatar abre a conta e a linha de baixo troca a unidade — os dois atalhos que
 * o Início já tinha, no mesmo lugar.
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
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(42.dp).clip(CircleShape).background(cores.acentoFundo)
                .clickable(role = Role.Button, onClick = aoAbrirConta).semantics { contentDescription = "Minha conta" },
            contentAlignment = Alignment.Center
        ) {
            Text(br.com.saniflow.core.painel.iniciais(nome.ifBlank { "Bopra" }),
                style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.acento)
        }
        Column(Modifier.weight(1f).padding(start = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                if (nome.isBlank()) saudacao() else "${saudacao()}, ${br.com.saniflow.core.painel.primeiroNome(nome)}",
                style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold, fontSize = 15.sp),
                color = cores.tinta, maxLines = 1, overflow = TextOverflow.Ellipsis
            )
            Row(
                Modifier.clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClick = aoTrocarUnidade)
                    .semantics(mergeDescendants = true) { contentDescription = "Trocar unidade: $linha" },
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(linha, style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp), color = cores.tinta3,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = cores.tinta3, modifier = Modifier.size(16.dp))
            }
        }
        IconButton(onClick = aoConhecerApp) {
            Icon(Icons.Outlined.HelpOutline, "Conhecer o app", tint = cores.tinta3, modifier = Modifier.size(21.dp))
        }
        IconButton(onClick = aoVerSincronizacao) {
            Icon(Icons.Outlined.NotificationsNone, "Ver pendências de sincronização",
                tint = if (temPendencia) cores.atencao else cores.tinta3, modifier = Modifier.size(21.dp))
        }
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
    Row(modifier.fillMaxWidth().padding(top = 6.dp, start = 2.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(titulo, style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold), color = cores.tinta)
        if (apoio != null) {
            Text(apoio, Modifier.weight(1f), style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp), color = cores.tinta3,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
        } else {
            Box(Modifier.weight(1f))
        }
        if (acao != null && aoTocarAcao != null) {
            Text(acao, Modifier.clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClick = aoTocarAcao)
                .heightIn(min = 32.dp).padding(horizontal = 6.dp, vertical = 6.dp),
                style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold), color = cores.acento)
        }
    }
}

/** O cartão do Início: papel branco, borda fina, raio do sistema. */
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
            .then(if (descricao != null) Modifier.semantics(mergeDescendants = true) { contentDescription = descricao } else Modifier)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        content = conteudo
    )
}

/** Botão compacto ao lado de uma linha: `Continuar`, `Ver`, `Medir`. */
@Composable
internal fun BotaoDaLinha(texto: String, primario: Boolean = false, aoTocar: () -> Unit) {
    val cores = LocalCores.current
    val forma = RoundedCornerShape(10.dp)
    Box(
        Modifier.heightIn(min = 40.dp).clip(forma)
            .background(if (primario) cores.acento else cores.papel)
            .border(1.dp, if (primario) cores.acento else cores.linha, forma)
            .clickable(role = Role.Button, onClick = aoTocar)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(texto, style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
            color = if (primario) Color.White else cores.tinta, maxLines = 1)
    }
}

/** Quadrado de ícone colorido no começo da linha. */
@Composable
internal fun IconeDaLinha(icone: ImageVector, cor: Color, fundo: Color) {
    Box(Modifier.size(32.dp).clip(RoundedCornerShape(10.dp)).background(fundo), contentAlignment = Alignment.Center) {
        Icon(icone, contentDescription = null, tint = cor, modifier = Modifier.size(18.dp))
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
