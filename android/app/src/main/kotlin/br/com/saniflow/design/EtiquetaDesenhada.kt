package br.com.saniflow.design

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.com.saniflow.captura.QrDeRastreio
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.etiqueta.TextosDaEtiqueta

/**
 * A etiqueta como ela sai da impressora, desenhada na tela.
 *
 * Espelho de `ios/Saniflow/Design/Etiqueta+Desenho.swift`. O layout é o
 * `.lbl-print` de `site/styles.css` — mesma largura de 310dp, mesmo fio de 2dp
 * no cabeçalho, mesmos tamanhos de rótulo e valor.
 *
 * Tamanhos fixos e não escaláveis: a etiqueta é documento de largura conhecida,
 * e texto crescendo dentro dela quebra a linha do lote, que é o que a
 * fiscalização lê. `conferir-layout.py` cobra caixa de largura fixa em volta de
 * texto; aqui a largura fixa é a etiqueta inteira, e não a linha — cada valor
 * tem `maxLines = 1` para que a coluna da direita não desalinhe.
 */
@Composable
fun EtiquetaDesenhada(
    etiqueta: EtiquetaDeManipulado,
    modifier: Modifier = Modifier,
    faltas: Set<String> = emptySet()
) {
    val cores = LocalCores.current

    Column(
        modifier
            .width(LARGURA_DA_ETIQUETA)
            .clip(RoundedCornerShape(Medidas.raio2))
            .background(cores.papel)
            .border(1.dp, cores.linha, RoundedCornerShape(Medidas.raio2))
            .padding(18.dp)
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            Text(
                TextosDaEtiqueta.CABECALHO,
                style = MaterialTheme.typography.headlineSmall.copy(
                    fontSize = 13.sp, lineHeight = 16.sp, letterSpacing = 1.56.sp
                ),
                color = cores.tinta,
                maxLines = 1
            )
            Spacer(Modifier.width(Medidas.espacoCurto))
            Text(
                TextosDaEtiqueta.cabecalhoDaUnidade(etiqueta.nomeDaUnidade),
                Modifier.weight(1f),
                style = MaterialTheme.typography.labelSmall,
                color = cores.tinta3,
                textAlign = TextAlign.End,
                maxLines = 1
            )
        }
        Spacer(Modifier.height(9.dp))
        Canvas(Modifier.fillMaxWidth().height(2.dp)) { drawRect(cores.tinta) }

        Text(
            etiqueta.nomeDoProduto.uppercase(),
            Modifier.padding(top = 12.dp, bottom = 14.dp),
            style = MaterialTheme.typography.headlineSmall.copy(
                fontSize = 16.sp, lineHeight = 19.sp, letterSpacing = (-0.32).sp
            ),
            color = if (faltas.contains("produto")) cores.critico else cores.tinta
        )

        LinhaDaEtiqueta(
            TextosDaEtiqueta.ROTULO_MANIPULACAO,
            etiqueta.linhaDeManipulacao(),
            faltas.contains("manipulacao")
        )
        LinhaDaEtiqueta(
            TextosDaEtiqueta.ROTULO_VALIDADE,
            etiqueta.linhaDeValidade(),
            faltas.contains("validade")
        )
        LinhaDaEtiqueta(
            TextosDaEtiqueta.ROTULO_CONSERVACAO,
            etiqueta.conservacao.descricaoEtiqueta.uppercase(),
            faltas.contains("conservacao")
        )
        LinhaDaEtiqueta(
            TextosDaEtiqueta.ROTULO_LOTE, etiqueta.codigoDoLote, faltas.contains("lote")
        )
        etiqueta.quantidade?.let {
            LinhaDaEtiqueta(TextosDaEtiqueta.ROTULO_QUANTIDADE, it, faltas.contains("quantidade"))
        }
        LinhaDaEtiqueta(
            TextosDaEtiqueta.ROTULO_RESPONSAVEL,
            etiqueta.responsavel.uppercase(),
            faltas.contains("responsável")
        )

        Row(
            Modifier.padding(top = 13.dp, bottom = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(13.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            QrDeRastreio(conteudo = etiqueta.urlDoQr, modifier = Modifier.size(60.dp))
            CodigoDeBarras(Modifier.weight(1f).height(38.dp))
        }

        Regua(forte = true)
        Text(
            etiqueta.normas,
            Modifier.fillMaxWidth().padding(top = 8.dp),
            style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.8.sp),
            color = cores.tinta,
            textAlign = TextAlign.Center,
            maxLines = 1
        )
    }
}

/** 310dp é a largura do desenho do site; o rolo homologado é de 50 mm. */
val LARGURA_DA_ETIQUETA = 310.dp

@Composable
private fun LinhaDaEtiqueta(rotulo: String, valor: String, falta: Boolean) {
    val cores = LocalCores.current
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(vertical = 4.dp),
            verticalAlignment = Alignment.Bottom
        ) {
            Text(
                rotulo,
                style = MaterialTheme.typography.labelSmall.copy(
                    fontSize = 10.sp, letterSpacing = 0.6.sp
                ),
                color = if (falta) cores.critico else cores.tinta3,
                maxLines = 1
            )
            // Valor vazio vira travessão: espaço em branco na etiqueta parece
            // falha de impressão, não campo faltando.
            Text(
                valor.ifBlank { TextosDaEtiqueta.VALOR_VAZIO },
                Modifier.weight(1f),
                style = MaterialTheme.typography.labelSmall.copy(
                    fontSize = 12.sp, fontWeight = FontWeight.Medium
                ),
                color = if (falta) cores.critico else cores.tinta,
                textAlign = TextAlign.End,
                maxLines = 1
            )
        }
        // Fio pontilhado: é o que separa par de par no desenho do site.
        Canvas(Modifier.fillMaxWidth().height(1.dp)) {
            drawLine(
                color = cores.linha,
                start = Offset(0f, 0f),
                end = Offset(size.width, 0f),
                strokeWidth = size.height,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(2f, 2f))
            )
        }
    }
}

/**
 * Código de barras do lote.
 *
 * Desenho, e não código legível por leitor óptico: a etiqueta impressa recebe o
 * código do dialeto da impressora. Prometer na tela um código que o leitor não
 * lê seria pior que não desenhar nada.
 */
@Composable
private fun CodigoDeBarras(modifier: Modifier = Modifier) {
    val cores = LocalCores.current
    Canvas(modifier) {
        var x = 0f
        val padrao = listOf(2f to true, 2f to false, 1f to true, 4f to false, 3f to true, 2f to false)
        while (x < size.width) {
            padrao.forEach { (largura, preenche) ->
                if (preenche && x < size.width) {
                    drawRect(
                        color = cores.tinta,
                        topLeft = Offset(x, 0f),
                        size = Size(largura, size.height)
                    )
                }
                x += largura
            }
        }
    }
}
