package br.com.saniflow.design

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Contadores, filtros e leituras com hierarquia visual compartilhada. */

/** Um contador da faixa. */
data class Contador(
    val rotulo: String,
    val valor: String,
    val cor: Color? = null,
    val aoTocar: (() -> Unit)? = null
)

/** Métricas em cartões de duas colunas, com rótulos legíveis em telas pequenas. */
@Composable
fun FaixaDeContadores(contadores: List<Contador>, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    Column(modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = Medidas.espaco),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        contadores.chunked(2).forEach { par ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                par.forEach { contador ->
                    CartaoDeMetrica(contador.rotulo, contador.valor, Modifier.weight(1f),
                        corDoValor = contador.cor, aoTocar = contador.aoTocar)
                }
                if (par.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

/** Uma faixa da régua de validades. */
data class FaixaDeValidade(val rotulo: String, val valor: String, val cor: Color)

/**
 * Régua de faixas — o filtro que substitui os quatro cartões.
 *
 * A ativa é marcada por sublinhado de 2dp na cor da faixa, e não por
 * preenchimento: preenchido, o filtro pesa como estado do lote e disputa a
 * leitura com a lista abaixo.
 */
@Composable
fun ReguaDeFaixas(
    faixas: List<FaixaDeValidade>,
    escolhida: String?,
    modifier: Modifier = Modifier,
    aoEscolher: (String) -> Unit
) {
    val cores = LocalCores.current
    Column(modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = Medidas.margem, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            faixas.forEach { faixa ->
                val ativa = faixa.rotulo == escolhida
                Column(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(Medidas.raio1))
                        .background(if (ativa) cores.acentoFundo else cores.papel)
                        .border(1.dp, if (ativa) cores.acento else cores.linha2, RoundedCornerShape(Medidas.raio1))
                        .selectable(selected = ativa, onClick = { aoEscolher(faixa.rotulo) })
                        .padding(top = 12.dp, bottom = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        faixa.valor,
                        style = leituraMono(),
                        color = faixa.cor,
                        maxLines = 1
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        faixa.rotulo.uppercase(),
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.tinta3,
                        maxLines = 1,
                        textAlign = TextAlign.Center
                    )
                    Spacer(Modifier.height(8.dp))
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(2.dp)
                            .background(if (ativa) faixa.cor else Color.Transparent)
                    )
                }
            }
        }
        Regua(forte = true)
    }
}

/**
 * Linha de equipamento com as três colunas alinhadas.
 *
 * Mesma gramática de `LinhaDeValidade`, e pelo mesmo motivo: esta é a outra lista
 * que a cozinha varre de luva, comparando número com número na vertical. O estado
 * sai pela barra lateral e pelo fundo tonal, o que libera a direita para a
 * leitura em mono.
 */
@Composable
fun LinhaDeEquipamento(
    nome: String,
    faixa: String,
    leitura: String,
    tom: TomDeSelo,
    modifier: Modifier = Modifier,
    aoTocar: (() -> Unit)? = null
) {
    val cores = LocalCores.current
    val (frente, fundo) = when (tom) {
        TomDeSelo.CRITICO -> cores.critico to cores.criticoFundo
        TomDeSelo.ATENCAO -> cores.atencao to cores.atencaoFundo
        TomDeSelo.INFO -> cores.info to cores.infoFundo
        TomDeSelo.OK -> cores.ok to cores.papel
        TomDeSelo.NEUTRO -> cores.linha to cores.papel
    }

    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Medidas.margem, vertical = 5.dp)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(fundo)
            .border(1.dp, cores.linha2, RoundedCornerShape(Medidas.raio2))
            .then(if (aoTocar != null) Modifier.clickable(onClick = aoTocar) else Modifier)
            .heightIn(min = 88.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(Modifier.width(3.dp).heightIn(min = 52.dp).background(frente))
        Column(
            Modifier
                .weight(1f)
                .padding(horizontal = 16.dp, vertical = 14.dp)
        ) {
            Text(
                nome,
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                faixa,
                style = MaterialTheme.typography.bodySmall,
                color = cores.tinta3,
                maxLines = 1
            )
        }
        Text(
            leitura,
            Modifier.padding(end = Medidas.margem),
            style = leituraMono(),
            color = if (tom == TomDeSelo.NEUTRO) cores.tinta4 else frente,
            maxLines = 1
        )
    }
}

/**
 * O número que se compara na vertical: mono de 21sp.
 *
 * O mesmo tamanho da leitura de temperatura e do `Tipografia.monoMedio` do iOS.
 * Escrito uma vez porque as três peças acima o repetiriam, e número que muda de
 * corpo entre uma faixa e a lista logo abaixo dela é lido duas vezes.
 */
@Composable
private fun leituraMono() =
    MaterialTheme.typography.headlineSmall.copy(fontFamily = Monoespacada)
