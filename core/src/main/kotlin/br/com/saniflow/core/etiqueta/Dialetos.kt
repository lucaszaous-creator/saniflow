package br.com.saniflow.core.etiqueta

import java.nio.charset.Charset

/**
 * Linguagens de impressora térmica suportadas.
 *
 * Não existe biblioteca que fale com todas: a Zebra usa ZPL, a maior parte do
 * mercado usa ESC/POS, modelos portáteis usam CPCL e os mais antigos, EPL. A
 * saída é uma camada interna que recebe o layout e traduz para o dialeto do
 * modelo pareado — o que este arquivo é.
 */
enum class Dialeto(val rotulo: String, val aceitaUtf8: Boolean) {
    ZPL("ZPL II", aceitaUtf8 = true),
    ESC_POS("ESC/POS", aceitaUtf8 = false),
    CPCL("CPCL", aceitaUtf8 = false),
    /** EPL2 da Zebra e PPLB da Argox e da Elgin: os comandos são os mesmos. */
    EPL("EPL2 / PPLB", aceitaUtf8 = false)
}

/** Como a impressora é alcançada. */
enum class Transporte(val rotulo: String) {
    BLUETOOTH_CLASSICO("Bluetooth"),
    BLUETOOTH_LE("Bluetooth LE"),
    WIFI("Wi-Fi"),
    USB("USB")
}

/**
 * Modelo homologado.
 *
 * A recomendação do plano técnico é começar com três modelos, um por faixa de
 * preço, e só crescer a lista com demanda real — cada modelo novo exige a
 * impressora física em mãos. Por isso a lista é curta e explícita, e não uma
 * promessa de compatibilidade universal.
 */
data class ModeloDeImpressora(
    val fabricante: String,
    val modelo: String,
    val dialeto: Dialeto,
    val pontosPorMilimetro: Int,
    val larguraMaximaEmMm: Int,
    val transportes: Set<Transporte>,
    val homologado: Boolean = true
) {
    val nome: String get() = "$fabricante $modelo"

    /** Converte milímetros em pontos da cabeça de impressão. */
    fun pontos(milimetros: Double): Int = kotlin.math.round(milimetros * pontosPorMilimetro).toInt()

    companion object {
        val ZEBRA_ZD220 = ModeloDeImpressora(
            "Zebra", "ZD220", Dialeto.ZPL, 8, 104,
            setOf(Transporte.USB, Transporte.WIFI)
        )
        val ZEBRA_ZQ220 = ModeloDeImpressora(
            "Zebra", "ZQ220", Dialeto.CPCL, 8, 72,
            setOf(Transporte.BLUETOOTH_CLASSICO)
        )
        val ARGOX_OS214 = ModeloDeImpressora(
            "Argox", "OS-214 plus", Dialeto.EPL, 8, 104,
            setOf(Transporte.USB)
        )
        /**
         * Elgin L42 Pro: impressora de etiquetas da mesma família da Argox
         * OS-214 plus, com as linguagens PPLA e PPLB. O PPLB fala os comandos do
         * EPL2. Fica fora dos homologados até sair uma etiqueta numa L42 Pro de
         * verdade: o catálogo só afirma o que alguém já imprimiu.
         */
        val ELGIN_L42PRO = ModeloDeImpressora(
            "Elgin", "L42 Pro", Dialeto.EPL, 8, 104,
            setOf(Transporte.USB, Transporte.WIFI),
            homologado = false
        )
        val BROTHER_RJ2050 = ModeloDeImpressora(
            "Brother", "RJ-2050", Dialeto.ESC_POS, 8, 48,
            setOf(Transporte.BLUETOOTH_CLASSICO, Transporte.BLUETOOTH_LE)
        )

        /**
         * Impressora fora do catálogo, pela linguagem que ela fala. É o que
         * deixa cada cozinha usar a impressora que já tem: a pessoa escolhe a
         * linguagem no manual dela, e o Bopra traduz a mesma etiqueta.
         */
        fun generica(dialeto: Dialeto, larguraMaximaEmMm: Int = 104) = ModeloDeImpressora(
            "Outra impressora", dialeto.rotulo, dialeto, 8, larguraMaximaEmMm,
            setOf(Transporte.BLUETOOTH_CLASSICO, Transporte.WIFI), homologado = false
        )

        /**
         * Reconhece o modelo pelo nome anunciado no Bluetooth (igual ao
         * `reconhecer` do SaniflowKit). Modelo desconhecido de marca conhecida
         * herda a linguagem da marca, sem selo de homologado; nome genérico de
         * térmica ("PRINTER", "POS") cai em ESC/POS, o mais comum. Nome que não
         * diz nada volta nulo e a pessoa escolhe a linguagem na tela.
         */
        fun reconhecer(nomeAnunciado: String): ModeloDeImpressora? {
            val nome = nomeAnunciado.uppercase()
            val semEspacos = nome.replace(" ", "")
            HOMOLOGADOS.firstOrNull { semEspacos.contains(it.modelo.uppercase().replace(" ", "")) }?.let { return it }
            fun desconhecido(base: ModeloDeImpressora) = base.copy(modelo = nomeAnunciado, homologado = false)
            return when {
                nome.contains("ZEBRA") || nome.startsWith("ZD") || nome.startsWith("ZQ") -> desconhecido(ZEBRA_ZD220)
                nome.contains("ARGOX") || nome.startsWith("OS-") -> desconhecido(ARGOX_OS214)
                nome.contains("ELGIN") -> desconhecido(ELGIN_L42PRO)
                nome.contains("BROTHER") || nome.startsWith("RJ-") || nome.startsWith("QL-") -> desconhecido(BROTHER_RJ2050)
                nome.contains("PRINTER") || nome.contains("POS") -> generica(Dialeto.ESC_POS).copy(modelo = nomeAnunciado)
                else -> null
            }
        }

        /** Catálogo exibido na tela de pareamento. */
        val HOMOLOGADOS = listOf(
            ZEBRA_ZD220, ZEBRA_ZQ220, ARGOX_OS214, ELGIN_L42PRO, BROTHER_RJ2050
        )
    }
}

/**
 * Texto para impressora que não fala UTF-8.
 *
 * ESC/POS, CPCL e EPL trabalham com página de código. Onde há CP850 disponível
 * o acento é preservado; onde não há, o texto é transliterado em vez de sair
 * como caractere quebrado — `VALIDADE` importa mais que o til.
 */
object TextoDeImpressora {

    private val SUBSTITUICOES = mapOf(
        'á' to 'a', 'à' to 'a', 'â' to 'a', 'ã' to 'a', 'ä' to 'a',
        'é' to 'e', 'ê' to 'e', 'è' to 'e', 'ë' to 'e',
        'í' to 'i', 'î' to 'i', 'ì' to 'i', 'ï' to 'i',
        'ó' to 'o', 'ô' to 'o', 'õ' to 'o', 'ò' to 'o', 'ö' to 'o',
        'ú' to 'u', 'û' to 'u', 'ù' to 'u', 'ü' to 'u',
        'ç' to 'c', 'ñ' to 'n',
        'Á' to 'A', 'À' to 'A', 'Â' to 'A', 'Ã' to 'A', 'Ä' to 'A',
        'É' to 'E', 'Ê' to 'E', 'È' to 'E', 'Ë' to 'E',
        'Í' to 'I', 'Î' to 'I', 'Ì' to 'I', 'Ï' to 'I',
        'Ó' to 'O', 'Ô' to 'O', 'Õ' to 'O', 'Ò' to 'O', 'Ö' to 'O',
        'Ú' to 'U', 'Û' to 'U', 'Ù' to 'U', 'Ü' to 'U',
        'Ç' to 'C', 'Ñ' to 'N'
    )

    /** Troca o sinal de menos tipográfico e os travessões por equivalentes de 7 bits. */
    private val PONTUACAO = mapOf(
        '−' to '-', '–' to '-', '—' to '-',
        '·' to '*', '•' to '*',
        '“' to '"', '”' to '"', '‘' to '\'', '’' to '\''
    )

    fun transliterar(texto: String): String = buildString(texto.length) {
        for (c in texto) {
            val substituto = SUBSTITUICOES[c] ?: PONTUACAO[c]
            when {
                substituto != null -> append(substituto)
                c.code in 32..126 -> append(c)
                c == '\n' -> append(c)
                else -> append(' ')
            }
        }
    }

    /** Normaliza a pontuação tipográfica mantendo os acentos, para dialetos com CP850. */
    fun semPontuacaoTipografica(texto: String): String = buildString(texto.length) {
        for (c in texto) append(PONTUACAO[c] ?: c)
    }

    /**
     * Converte para os bytes que a impressora entende.
     *
     * `charset` nulo significa que o modelo não tem página de código utilizável e
     * o texto vai transliterado em ASCII.
     */
    fun bytes(texto: String, charset: Charset?): ByteArray =
        if (charset == null) transliterar(texto).toByteArray(Charsets.US_ASCII)
        else {
            val preparado = semPontuacaoTipografica(texto)
            if (charset.newEncoder().canEncode(preparado)) preparado.toByteArray(charset)
            else transliterar(preparado).toByteArray(Charsets.US_ASCII)
        }

    /** CP850 cobre o português; nem toda impressora a traz, então a busca é tolerante. */
    fun cp850(): Charset? = runCatching { Charset.forName("IBM850") }.getOrNull()
}
