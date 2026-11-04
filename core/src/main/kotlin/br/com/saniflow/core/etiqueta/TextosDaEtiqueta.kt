package br.com.saniflow.core.etiqueta

/**
 * Frases da pré-visualização da etiqueta.
 *
 * Moram no núcleo, e não na tela, porque `conferir-espelho.py` e
 * `conferir-etiqueta.py` comparam texto voltado à pessoa entre Kotlin e Swift:
 * frase escrita duas vezes na tela é frase que divergirá na primeira correção
 * de português, e a mesma cozinha passa a ler dois textos conforme o aparelho.
 *
 * Os rótulos em caixa alta são os do desenho do site (`.lbl-print__r em`), na
 * ordem em que o site os desenha. A ordem faz parte do layout: quem confere a
 * etiqueta colada no pote lê de cima para baixo e espera manipulação antes de
 * validade.
 *
 * Cada frase fica em um literal só, na mesma linha do `=`. É o formato que
 * `conferir-etiqueta.py` compara valor a valor; frase partida em duas metades
 * some do espelho em silêncio, que é pior que divergir com alarme.
 */
object TextosDaEtiqueta {

    const val TITULO = "Etiqueta"
    const val SUBTITULO = "Conferência antes de imprimir"

    const val SELO_PRONTA = "pronta"
    const val SELO_INCOMPLETA = "incompleta"

    const val ROTULO_PREVIA = "Pré-visualização"
    const val ROTULO_CAMPOS = "Campos obrigatórios"

    const val CABECALHO = "BOPRA"
    const val ROTULO_MANIPULACAO = "MANIPULAÇÃO"
    const val ROTULO_VALIDADE = "VALIDADE"
    const val ROTULO_CONSERVACAO = "CONSERVAÇÃO"
    const val ROTULO_LOTE = "LOTE"
    const val ROTULO_QUANTIDADE = "QUANTIDADE"
    const val ROTULO_RESPONSAVEL = "RESPONSÁVEL"

    /** Congelado e descongelamento: a primeira data e a validade mudam de nome, e entra o aviso. */
    const val ROTULO_CONGELADO_EM = "CONGELADO EM"
    const val ROTULO_INICIO_DESCONGELAMENTO = "INÍCIO DESCONG."
    const val ROTULO_CONSUMIR_ATE = "CONSUMIR ATÉ"
    const val ROTULO_APOS_DESCONGELAR = "APÓS DESCONG."
    const val ROTULO_ATENCAO = "ATENÇÃO"
    const val AVISO_NAO_RECONGELAR = "NÃO RECONGELAR"

    const val CAMPO_OK = "ok"
    const val CAMPO_FALTA = "falta"

    /**
     * O estado do lote na prévia da primeira impressão.
     *
     * O código do lote nasce quando a pessoa confirma — é `GeradorDeLote` quem o
     * atribui, dentro de `etiquetarEImprimir`. Marcar a linha como «falta» seria
     * mentira: não há nada a preencher, e a pessoa ficaria procurando um campo
     * que não existe na tela anterior.
     */
    const val CAMPO_AO_CONFIRMAR = "ao confirmar"

    /** Campo vazio na etiqueta: espaço em branco parece falha de impressão. */
    const val VALOR_VAZIO = "—"

    const val BOTAO_EDITAR = "Voltar e editar"

    /**
     * A frase do bloqueio.
     *
     * Diz o que falta e por que a impressão não sai — «campo obrigatório» não
     * explica nada a quem está de luva com a impressora ligada.
     */
    const val BLOQUEIO =
        "Etiqueta incompleta parece registro e não sustenta autuação. A impressão fica barrada até o campo ser preenchido."

    fun botaoImprimir(quantidade: Int): String = "Imprimir $quantidade etiquetas"

    /** `UN. VILA NOVA` — a unidade no canto do cabeçalho, como no site. */
    fun cabecalhoDaUnidade(nomeDaUnidade: String): String = "UN. " + nomeDaUnidade.uppercase()
}
