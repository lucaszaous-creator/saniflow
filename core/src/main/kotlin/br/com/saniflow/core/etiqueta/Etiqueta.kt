package br.com.saniflow.core.etiqueta

import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.formatoBr
import br.com.saniflow.core.modelo.formatoCompletoBr
import java.time.LocalDateTime

/**
 * Conteúdo de uma etiqueta de manipulado, já resolvido e pronto para desenho.
 *
 * O modelo é independente de impressora: quem sabe falar ZPL ou ESC/POS é o
 * dialeto, não a etiqueta. Sem essa separação cada modelo homologado exigiria
 * reescrever o layout, e a lista de compatíveis nunca cresceria.
 */
data class EtiquetaDeManipulado(
    val loteId: Id,
    val nomeDaUnidade: String,
    val nomeDoProduto: String,
    val manipuladoEm: LocalDateTime,
    val venceEm: LocalDateTime,
    val conservacao: Conservacao,
    val codigoDoLote: String,
    val responsavel: String,
    val normas: String,
    val quantidade: String? = null,
    val urlDoQr: String,
    /** Congelado: prazo da regra DESCONGELAMENTO do produto, impresso como "após descongelar". */
    val aposDescongelar: PrazoDaEtiqueta? = null,
    /** Descongelamento: quando o lote de origem foi congelado. */
    val congeladoEm: LocalDateTime? = null
) {
    /** `MANIPULAÇÃO 26/08/2026 · 14:20` */
    fun linhaDeManipulacao(): String = manipuladoEm.formatoCompletoBr()

    /** Validade em dia cheio; o horário só aparece quando o prazo é contado em horas. */
    fun linhaDeValidade(): String =
        if (venceEm.hour == 23 && venceEm.minute == 59) venceEm.toLocalDate().formatoBr()
        else venceEm.formatoCompletoBr()

    companion object {
        const val BASE_DO_QR = "https://app.bopra.example/l/"

        fun de(
            lote: Lote,
            nomeDaUnidade: String,
            autoria: Autoria = lote.autoria,
            normas: String = NormasDaEtiqueta.FEDERAL,
            aposDescongelar: PrazoDaEtiqueta? = null,
            congeladoEm: LocalDateTime? = null
        ) = EtiquetaDeManipulado(
            loteId = lote.id,
            nomeDaUnidade = nomeDaUnidade,
            nomeDoProduto = lote.nomeDoProduto,
            manipuladoEm = lote.validade.manipuladoEm,
            venceEm = lote.validade.venceEm,
            conservacao = lote.validade.conservacao,
            codigoDoLote = lote.codigo,
            responsavel = autoria.rotuloEtiqueta(),
            normas = normas,
            quantidade = formataQuantidade(lote.quantidade, lote.unidadeDeMedida),
            urlDoQr = BASE_DO_QR + lote.id.valor,
            aposDescongelar = aposDescongelar,
            congeladoEm = congeladoEm
        )

        private fun formataQuantidade(valor: Double, unidade: String): String =
            if (valor == valor.toLong().toDouble()) "${valor.toLong()} $unidade"
            else String.format(java.util.Locale.US, "%.2f", valor).replace('.', ',') + " " + unidade
    }
}

/**
 * Conferência antes de imprimir.
 *
 * A promessa do site é que a etiqueta sai com produto, manipulação, validade,
 * lote e responsável preenchidos. Etiqueta incompleta é pior que etiqueta
 * nenhuma: ela parece registro e não sustenta autuação, então a impressão é
 * barrada aqui e não no visual da tela.
 */
object ConferenciaDeEtiqueta {

    data class Falta(val campo: String, val motivo: String)

    fun faltas(etiqueta: EtiquetaDeManipulado): List<Falta> = buildList {
        if (etiqueta.nomeDoProduto.isBlank()) add(Falta("produto", "Produto sem nome"))
        if (etiqueta.codigoDoLote.isBlank()) add(Falta("lote", "Lote não gerado"))
        if (etiqueta.responsavel.isBlank()) add(Falta("responsável", "Responsável técnico não identificado"))
        if (etiqueta.nomeDaUnidade.isBlank()) add(Falta("unidade", "Unidade não identificada"))
        if (!etiqueta.venceEm.isAfter(etiqueta.manipuladoEm)) {
            add(Falta("validade", "Validade anterior ou igual à manipulação"))
        }
        if (etiqueta.urlDoQr.isBlank()) add(Falta("qr", "QR sem destino"))
    }

    fun podeImprimir(etiqueta: EtiquetaDeManipulado): Boolean = faltas(etiqueta).isEmpty()

    /**
     * Os campos que só existem depois de a pessoa confirmar.
     *
     * Os dois derivam do lote: o código vem de `GeradorDeLote` e o QR aponta para
     * o id do registro. Nenhum dos dois é preenchível na tela anterior.
     */
    val CAMPOS_DO_LOTE = setOf("lote", "qr")

    /**
     * As faltas que a pré-visualização pode cobrar.
     *
     * A prévia é desenhada antes de o lote existir: quem atribui o código é
     * `GeradorDeLote`, dentro de `etiquetar`, e reservar a sequência só para
     * mostrá-la obrigaria a devolvê-la quando a pessoa desistisse. Cobrar «Lote
     * não gerado» ali travaria o único botão capaz de gerá-lo.
     *
     * O que a prévia cobra é o resto — produto, validade, responsável e unidade
     * —, e é o mesmo `faltas` que continua barrando a impressão de verdade em
     * `RepositorioDeImpressao.enfileirar`, já com o lote na mão.
     */
    fun faltasAntesDoLote(etiqueta: EtiquetaDeManipulado): List<Falta> =
        faltas(etiqueta).filterNot { it.campo in CAMPOS_DO_LOTE }

    fun podeConfirmar(etiqueta: EtiquetaDeManipulado): Boolean =
        faltasAntesDoLote(etiqueta).isEmpty()
}

/**
 * As normas citadas no rodapé da etiqueta.
 *
 * A federal vale em todo o país; a estadual vem da unidade, porque é a vigilância
 * do estado que a cobra. O site imprime «RDC 216/2004 · CVS 5/2013» porque a
 * unidade do exemplo é paulista — imprimir a CVS numa cozinha de outro estado
 * seria citar norma que não se aplica, num documento que existe para sustentar
 * autuação.
 */
object NormasDaEtiqueta {

    const val FEDERAL = "RDC 216/2004"

    /** Norma sanitária estadual, por UF. Cresce conforme o produto é vendido. */
    private val ESTADUAIS = mapOf("SP" to "CVS 5/2013")

    fun para(uf: String?): String {
        val estadual = ESTADUAIS[uf?.trim()?.uppercase()] ?: return FEDERAL
        return "$FEDERAL · $estadual"
    }
}

/**
 * Reimpressão.
 *
 * Reimprimir não apaga a emissão anterior: registra um evento novo apontando
 * para o mesmo lote. Se três cópias da mesma etiqueta aparecerem em câmaras
 * diferentes, o histórico explica por quê.
 */
data class Reimpressao(
    val id: Id = Id.novo(),
    val loteId: Id,
    val motivo: MotivoDeReimpressao,
    val quantidade: Int,
    val autoria: Autoria
)

enum class MotivoDeReimpressao(val rotulo: String) {
    ETIQUETA_DANIFICADA("Etiqueta danificada"),
    ETIQUETA_DESCOLOU("Etiqueta descolou"),
    FRACIONAMENTO("Fracionamento do lote"),
    ERRO_DE_IMPRESSAO("Falha na impressão"),
    OUTRO("Outro")
}
