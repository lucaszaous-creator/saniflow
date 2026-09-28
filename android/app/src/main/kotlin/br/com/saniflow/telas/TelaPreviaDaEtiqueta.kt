package br.com.saniflow.telas

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import br.com.saniflow.core.etiqueta.ConferenciaDeEtiqueta
import br.com.saniflow.core.etiqueta.EtiquetaDeManipulado
import br.com.saniflow.core.etiqueta.TextosDaEtiqueta
import br.com.saniflow.design.BotaoPrimario
import br.com.saniflow.design.BotaoSecundario
import br.com.saniflow.design.CabecalhoDeTela
import br.com.saniflow.design.EtiquetaDesenhada
import br.com.saniflow.design.LinhaDeValor
import br.com.saniflow.design.LocalCores
import br.com.saniflow.design.Medidas
import br.com.saniflow.design.Regua
import br.com.saniflow.design.RotuloMono
import br.com.saniflow.design.Selo
import br.com.saniflow.design.TomDeSelo

/**
 * Pré-visualização da etiqueta, antes de imprimir.
 *
 * Espelho de `ios/Saniflow/Telas/TelaPreviaDaEtiqueta.swift`.
 *
 * `ConferenciaDeEtiqueta` já barrava etiqueta incompleta, mas barrava sem
 * mostrar o que seria impresso: a pessoa via um botão desligado e não sabia qual
 * campo faltava. Esta tela põe a etiqueta na frente de quem vai colá-la no pote,
 * com a lista de campos embaixo.
 *
 * Ela não decide nada: quem diz se pode confirmar continua sendo o núcleo.
 *
 * O lote ainda não existe aqui — é o botão desta tela que chama
 * `etiquetarEImprimir`, e é `GeradorDeLote` quem atribui o código lá dentro. Por
 * isso a linha do lote aparece como «ao confirmar» e o desenho mostra travessão,
 * em vez de acusar uma falta que ninguém consegue corrigir.
 */
@Composable
fun TelaPreviaDaEtiqueta(
    etiqueta: EtiquetaDeManipulado,
    quantidade: Int,
    rodapeDaImpressora: String?,
    aoImprimir: () -> Unit,
    aoVoltar: () -> Unit,
    imprimindo: Boolean = false
) {
    val cores = LocalCores.current

    val faltas = ConferenciaDeEtiqueta.faltasAntesDoLote(etiqueta)
    val camposComFalta = faltas.map { it.campo }.toSet()
    val podeConfirmar = faltas.isEmpty()
    val loteAindaNaoGerado = etiqueta.codigoDoLote.isBlank()

    fun nasceComOLote(campo: String) =
        loteAindaNaoGerado && campo in ConferenciaDeEtiqueta.CAMPOS_DO_LOTE

    fun situacaoDe(campo: String): String = when {
        nasceComOLote(campo) -> TextosDaEtiqueta.CAMPO_AO_CONFIRMAR
        campo in camposComFalta -> TextosDaEtiqueta.CAMPO_FALTA
        else -> TextosDaEtiqueta.CAMPO_OK
    }

    fun corDe(campo: String): Color = when {
        nasceComOLote(campo) -> cores.tinta3
        campo in camposComFalta -> cores.critico
        else -> cores.ok
    }

    Column(Modifier.fillMaxSize().background(cores.papel)) {
        CabecalhoDeTela(
            titulo = TextosDaEtiqueta.TITULO,
            subtitulo = TextosDaEtiqueta.SUBTITULO,
            aoVoltar = aoVoltar,
            acessorio = {
                Selo(
                    texto = if (podeConfirmar) TextosDaEtiqueta.SELO_PRONTA
                    else TextosDaEtiqueta.SELO_INCOMPLETA,
                    tom = if (podeConfirmar) TomDeSelo.OK else TomDeSelo.CRITICO
                )
            }
        )

        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            RotuloMono(
                TextosDaEtiqueta.ROTULO_PREVIA,
                Modifier.padding(Medidas.margem, Medidas.espaco)
            )

            // Papel2 atrás da etiqueta: papel branco sobre papel branco faz a
            // etiqueta parecer parte da tela.
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(cores.papel2)
                    .padding(Medidas.margem),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                EtiquetaDesenhada(etiqueta = etiqueta, faltas = camposComFalta)
                rodapeDaImpressora?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.labelSmall,
                        color = cores.tinta3
                    )
                }
            }

            Regua(forte = true)

            faltas.firstOrNull()?.let { primeira ->
                Column(Modifier.padding(Medidas.margem, Medidas.espacoLongo, Medidas.margem, 0.dp)) {
                    Text(
                        primeira.motivo + ". " + TextosDaEtiqueta.BLOQUEIO,
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(Medidas.raio2))
                            .background(cores.criticoFundo)
                            .padding(12.dp),
                        style = MaterialTheme.typography.bodySmall,
                        color = cores.critico
                    )
                }
            }

            RotuloMono(
                TextosDaEtiqueta.ROTULO_CAMPOS,
                Modifier.padding(Medidas.margem, Medidas.espaco)
            )

            Column(Modifier.padding(horizontal = Medidas.margem)) {
                CAMPOS_DA_CONFERENCIA.forEach { (chave, rotulo) ->
                    LinhaDeValor(
                        rotulo = rotulo,
                        valor = situacaoDe(chave),
                        corDoValor = corDe(chave)
                    )
                }
            }

            Column(
                Modifier.padding(Medidas.margem),
                verticalArrangement = Arrangement.spacedBy(Medidas.espacoCurto)
            ) {
                BotaoPrimario(
                    texto = if (imprimindo) "Registrando impressão…" else TextosDaEtiqueta.botaoImprimir(quantidade),
                    habilitado = podeConfirmar && !imprimindo,
                    aoTocar = aoImprimir
                )
                BotaoSecundario(TextosDaEtiqueta.BOTAO_EDITAR, aoTocar = aoVoltar)
            }
            Spacer(Modifier.height(Medidas.espacoLongo))
        }
    }
}

/**
 * Ordem de leitura da lista, e não ordem do enum: é a mesma sequência da
 * etiqueta desenhada acima dela.
 */
private val CAMPOS_DA_CONFERENCIA = listOf(
    "produto" to "Produto",
    "lote" to "Lote",
    "validade" to "Validade",
    "responsável" to "Responsável técnico",
    "unidade" to "Unidade",
    "qr" to "QR de rastreio"
)
