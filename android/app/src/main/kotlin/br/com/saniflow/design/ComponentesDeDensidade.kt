package br.com.saniflow.design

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

/**
 * Peças de densidade — espelho de `ios/Saniflow/Design/Componentes+Densidade.swift`.
 *
 * Vieram de uma medida, e não de gosto: os quatro `CartaoDeMetrica` em 2×2 ocupam
 * 152dp do topo de Início e de Validades e mostram quatro números. A mesma
 * informação em faixa única ocupa 56dp. Os 96dp que sobram são duas linhas de
 * trabalho a mais antes da primeira rolagem — e a tela existe para mostrar
 * trabalho, não indicador.
 *
 * Os cartões continuam no sistema: em tela onde o número é o assunto (fila de
 * impressão, encerramento) `Destaque` e `CartaoDeMetrica` seguem certos.
 */

/** Um contador da faixa. */
data class Contador(
    val rotulo: String,
    val valor: String,
    val cor: Color? = null,
    val aoTocar: (() -> Unit)? = null
)

/**
 * Contadores em faixa única, separados por fio vertical.
 *
 * Até quatro; acima disso o rótulo é cortado no aparelho estreito e o componente
 * certo volta a ser o cartão.
 */
@Composable
fun FaixaDeContadores(contadores: List<Contador>, modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Medidas.margem, vertical = Medidas.espaco)
            .clip(RoundedCornerShape(Medidas.raio2))
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
    ) {
        contadores.forEachIndexed { indice, contador ->
            if (indice > 0) {
                Box(Modifier.width(1.dp).heightIn(min = 56.dp).background(cores.linha2))
            }
            Column(
                Modifier
                    .weight(1f)
                    .then(
                        if (contador.aoTocar != null) {
                            Modifier.clickable(role = Role.Button, onClick = contador.aoTocar)
                        } else {
                            Modifier
                        }
                    )
                    .padding(horizontal = Medidas.espaco, vertical = 10.dp)
            ) {
                Text(
                    contador.rotulo.uppercase(),
                    style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 1.2.sp),
                    color = cores.tinta3,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    contador.valor,
                    style = leituraMono(),
                    color = contador.cor ?: cores.tinta,
                    maxLines = 1
                )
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
        Row(Modifier.fillMaxWidth()) {
            faixas.forEach { faixa ->
                val ativa = faixa.rotulo == escolhida
                Column(
                    Modifier
                        .weight(1f)
                        .selectable(selected = ativa, onClick = { aoEscolher(faixa.rotulo) })
                        .padding(top = 10.dp),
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
                        style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 1.2.sp),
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
            .background(fundo)
            .then(if (aoTocar != null) Modifier.clickable(onClick = aoTocar) else Modifier)
            .heightIn(min = 52.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(Modifier.width(3.dp).heightIn(min = 52.dp).background(frente))
        Column(
            Modifier
                .weight(1f)
                .padding(horizontal = Medidas.espaco, vertical = 6.dp)
        ) {
            Text(
                nome,
                style = MaterialTheme.typography.titleMedium,
                color = cores.tinta,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                faixa,
                style = MaterialTheme.typography.labelSmall,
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
