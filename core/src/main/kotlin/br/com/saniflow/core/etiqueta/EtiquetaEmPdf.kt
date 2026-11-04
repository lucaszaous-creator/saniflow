package br.com.saniflow.core.etiqueta

import br.com.saniflow.core.ficha.Alergenico

/**
 * Etiqueta em PDF, sem impressora integrada (docs/plano-ondas-1-4.md, item 14).
 *
 * O app abre o diálogo de impressão do próprio sistema e o portal baixa o PDF:
 * quem imprime é a impressora que o aparelho ou o computador já conhece. O
 * Bopra só garante que o conteúdo sai igual nos dois lados — e é este arquivo
 * que decide o conteúdo: campos, ordem, formato das datas e onde o texto corta.
 *
 * As regras são conferidas pelo portal (site/portal/etiquetas.js) com os casos
 * de core/src/test/resources/etiqueta-casos.json; mudou aqui, muda lá no mesmo
 * commit.
 *
 * O conteúdo segue a RDC 216/2004 (item 4.8.15) e a CVS 5/2013: nome do
 * produto, data e hora de manipulação, validade, conservação, lote e
 * responsável. A linha de alérgicos usa a redação da RDC 727/2022 e só aparece
 * quando a ficha do produto traz o dado.
 */
enum class FormatoDeEtiqueta(
    val rotulo: String,
    /** Tamanho de cada etiqueta, em milímetros. */
    val larguraMm: Double,
    val alturaMm: Double,
    /** Etiquetas por folha; 1 é rolo ou etiqueta avulsa (a página tem o tamanho da etiqueta). */
    val colunas: Int,
    val linhas: Int,
    /** Folha A4: margem superior e esquerda e passo entre etiquetas, em milímetros. */
    val margemSuperiorMm: Double = 0.0,
    val margemEsquerdaMm: Double = 0.0,
    val passoHorizontalMm: Double = 0.0,
    val passoVerticalMm: Double = 0.0,
    /** Caracteres por linha do título e dos valores. Etiqueta estreita corta antes. */
    val limiteDoTitulo: Int,
    val limiteDaLinha: Int
) {
    ETIQUETA_60X40("Etiqueta 60 × 40 mm", 60.0, 40.0, 1, 1, limiteDoTitulo = 24, limiteDaLinha = 30),
    ETIQUETA_100X50("Etiqueta 100 × 50 mm", 100.0, 50.0, 1, 1, limiteDoTitulo = 38, limiteDaLinha = 48),

    /** Folha A4 com 21 etiquetas de 63,5 × 38,1 mm (3 colunas × 7 linhas). */
    A4_21("Folha A4 · 21 etiquetas (63,5 × 38,1 mm)", 63.5, 38.1, 3, 7,
        margemSuperiorMm = 15.15, margemEsquerdaMm = 7.21, passoHorizontalMm = 66.04, passoVerticalMm = 38.1,
        limiteDoTitulo = 24, limiteDaLinha = 30),

    /** Folha A4 com 14 etiquetas de 99,1 × 38,1 mm (2 colunas × 7 linhas). */
    A4_14("Folha A4 · 14 etiquetas (99,1 × 38,1 mm)", 99.1, 38.1, 2, 7,
        margemSuperiorMm = 15.15, margemEsquerdaMm = 4.65, passoHorizontalMm = 101.6, passoVerticalMm = 38.1,
        limiteDoTitulo = 38, limiteDaLinha = 48);

    val porFolha: Int get() = colunas * linhas
    val emFolhaA4: Boolean get() = porFolha > 1

    companion object {
        const val LARGURA_A4_MM = 210.0
        const val ALTURA_A4_MM = 297.0
    }
}

/** O que a etiqueta precisa saber do lote. Datas em ISO local da unidade, com ou sem hora. */
data class DadosDaEtiqueta(
    val nomeDaUnidade: String,
    val nomeDoProduto: String,
    val codigoDoLote: String,
    val manipuladoEmIso: String,
    val venceEmIso: String,
    /** CONGELADO, RESFRIADO, AMBIENTE ou DESCONGELAMENTO. */
    val conservacao: String,
    val responsavelNome: String,
    val responsavelRegistro: String? = null,
    /** Códigos de [Alergenico] vindos dos insumos da ficha do produto. */
    val alergenicos: List<String> = emptyList(),
    val podeConter: List<String> = emptyList(),
    val normas: String = NormasDaEtiqueta.FEDERAL,
    /** Congelado: o prazo da regra DESCONGELAMENTO do produto, impresso como "após descongelar". */
    val aposDescongelar: PrazoDaEtiqueta? = null,
    /** Descongelamento: quando o lote foi congelado, para a etiqueta nova não perder a origem. */
    val congeladoEmIso: String? = null
)

/** Prazo de uma regra de validade do produto (quantidade e HORAS ou DIAS). */
data class PrazoDaEtiqueta(val quantidade: Int, val unidade: String)

data class CampoDaEtiqueta(val rotulo: String, val valor: String)

/** Conteúdo pronto para desenhar: cada linha já cortada para o formato. */
data class ConteudoDaEtiqueta(
    val cabecalho: String,
    val titulo: List<String>,
    val campos: List<CampoDaEtiqueta>,
    val alergicos: List<String>,
    val rodape: String,
    /** Avisos do congelado e do descongelamento ("NÃO RECONGELAR"); vazio nas outras conservações. */
    val avisos: List<String> = emptyList()
) {
    /** O código do lote, que sai em corpo maior: é o que se procura num recolhimento. */
    val lote: String get() = campos.first { it.rotulo == EtiquetaEmPdf.ROTULO_LOTE }.valor
}

object EtiquetaEmPdf {

    const val ROTULO_MANIPULACAO = "MANIPULAÇÃO"
    const val ROTULO_VALIDADE = "VALIDADE"
    const val ROTULO_CONSERVACAO = "CONSERVAÇÃO"
    const val ROTULO_LOTE = "LOTE"
    const val ROTULO_RESPONSAVEL = "RESPONSÁVEL"

    /**
     * Congelado e descongelamento têm etiqueta própria: a primeira data diz
     * quando o lote entrou no congelador ou começou a descongelar, e os avisos
     * dizem o que fazer depois. A ordem dos campos é a mesma em todas: a
     * segunda linha é sempre a validade.
     */
    const val ROTULO_CONGELADO_EM = "CONGELADO EM"
    const val ROTULO_DESCONGELAMENTO = "INÍCIO DESCONG."
    const val ROTULO_CONSUMIR_ATE = "CONSUMIR ATÉ"
    const val AVISO_NAO_RECONGELAR = "NÃO RECONGELAR."
    const val RETICENCIAS = "…"

    /**
     * Conservação como sai impressa. Sem o sinal de menos tipográfico (−): a
     * fonte padrão do PDF do portal não o tem, e as duas etiquetas precisam ser
     * iguais.
     */
    private val CONSERVACOES = mapOf(
        "CONGELADO" to "CONGELADO -18 °C OU MENOS",
        "RESFRIADO" to "RESFRIADO 0 A 5 °C",
        "AMBIENTE" to "TEMPERATURA AMBIENTE",
        "DESCONGELAMENTO" to "EM DESCONGELAMENTO 0 A 5 °C"
    )

    fun conteudo(dados: DadosDaEtiqueta, formato: FormatoDeEtiqueta): ConteudoDaEtiqueta {
        val limite = formato.limiteDaLinha
        val responsavel = rotuloDoResponsavel(dados.responsavelNome, dados.responsavelRegistro)
        val conservacao = dados.conservacao.uppercase()
        val (rotuloDoInicio, rotuloDaValidade) = when (conservacao) {
            "CONGELADO" -> ROTULO_CONGELADO_EM to ROTULO_VALIDADE
            "DESCONGELAMENTO" -> ROTULO_DESCONGELAMENTO to ROTULO_CONSUMIR_ATE
            else -> ROTULO_MANIPULACAO to ROTULO_VALIDADE
        }
        return ConteudoDaEtiqueta(
            cabecalho = cortar(dados.nomeDaUnidade.trim().uppercase(), limite),
            titulo = quebrar(dados.nomeDoProduto.trim().uppercase(), formato.limiteDoTitulo, maximoDeLinhas = 2),
            campos = listOf(
                CampoDaEtiqueta(rotuloDoInicio, dataHora(dados.manipuladoEmIso, fimDoDiaSemHora = false)),
                CampoDaEtiqueta(rotuloDaValidade, dataHora(dados.venceEmIso, fimDoDiaSemHora = true)),
                CampoDaEtiqueta(ROTULO_CONSERVACAO, cortar(CONSERVACOES[conservacao] ?: conservacao, limite)),
                CampoDaEtiqueta(ROTULO_LOTE, cortar(dados.codigoDoLote.trim(), limite)),
                CampoDaEtiqueta(ROTULO_RESPONSAVEL, cortar(responsavel, limite))
            ),
            // Alérgico não se corta: cada frase começa numa linha e quebra quantas vezes for preciso.
            alergicos = frasesDeAlergicos(dados.alergenicos, dados.podeConter)
                .flatMap { quebrar(it, limite, maximoDeLinhas = Int.MAX_VALUE) },
            rodape = cortar(dados.normas, limite),
            avisos = avisos(conservacao, dados.aposDescongelar, dados.congeladoEmIso)
                .flatMap { quebrar(it, limite, maximoDeLinhas = Int.MAX_VALUE) }
        )
    }

    /**
     * Congelado: `APÓS DESCONGELAR: 72 H EM 0 A 5 °C.` (sem regra de
     * descongelamento no produto, só a proibição) e `NÃO RECONGELAR.`.
     * Descongelamento: `NÃO RECONGELAR.` e `CONGELADO EM 04/11/2026.`.
     */
    fun avisos(conservacao: String, aposDescongelar: PrazoDaEtiqueta?, congeladoEmIso: String?): List<String> = when (conservacao.uppercase()) {
        "CONGELADO" -> listOfNotNull(
            aposDescongelar?.takeIf { it.quantidade > 0 }?.let { "APÓS DESCONGELAR: ${prazo(it)} EM 0 A 5 °C." },
            AVISO_NAO_RECONGELAR
        )
        "DESCONGELAMENTO" -> listOfNotNull(
            AVISO_NAO_RECONGELAR,
            congeladoEmIso?.takeIf { it.isNotBlank() }?.let { "CONGELADO EM ${dataHora(it, fimDoDiaSemHora = true).substringBefore(" ·")}." }
        )
        else -> emptyList()
    }

    /** `72 H`, `1 DIA`, `3 DIAS`. */
    fun prazo(p: PrazoDaEtiqueta): String = when (p.unidade.uppercase()) {
        "HORAS" -> "${p.quantidade} H"
        else -> if (p.quantidade == 1) "1 DIA" else "${p.quantidade} DIAS"
    }

    /**
     * `26/08/2026 · 14:20`. Sem hora no registro, só a data. Validade às 23:59
     * é validade de dia cheio: sai só a data, como na etiqueta térmica.
     */
    fun dataHora(iso: String, fimDoDiaSemHora: Boolean): String {
        val texto = iso.trim()
        val data = Regex("""^(\d{4})-(\d{2})-(\d{2})""").find(texto) ?: return texto
        val (ano, mes, dia) = data.destructured
        val hora = Regex("""^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})""").find(texto)
        val dataBr = "$dia/$mes/$ano"
        if (hora == null) return dataBr
        val (h, m) = hora.destructured
        if (fimDoDiaSemHora && h == "23" && m == "59") return dataBr
        return "$dataBr · $h:$m"
    }

    /** `A. RIBEIRO · CRN-3 12345`, igual a [br.com.saniflow.core.modelo.Autoria.rotuloEtiqueta]. */
    fun rotuloDoResponsavel(nome: String, registro: String?): String {
        val partes = nome.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
        val abreviado = when {
            partes.isEmpty() -> ""
            partes.size == 1 -> partes.first().uppercase()
            else -> "${partes.first().first().uppercaseChar()}. ${partes.last().uppercase()}"
        }
        val reg = registro?.trim()?.takeIf { it.isNotEmpty() }
        return if (reg != null && abreviado.isNotEmpty()) "$abreviado · $reg" else abreviado
    }

    /**
     * `ALÉRGICOS: CONTÉM LEITE E OVOS.` e `ALÉRGICOS: PODE CONTER SOJA.`, e a
     * frase do glúten (Lei 10.674/2003) quando algum cereal com glúten aparece.
     * Sem dado, nenhuma frase: a etiqueta não afirma ausência de alérgico que
     * ninguém declarou. Código desconhecido entra como veio, para não sumir.
     */
    fun frasesDeAlergicos(contem: List<String>, podeConter: List<String>): List<String> {
        fun conhecido(codigo: String) = runCatching { Alergenico.valueOf(codigo.trim().uppercase()) }.getOrNull()
        fun nomes(codigos: List<String>) = codigos.map { (conhecido(it)?.rotulo ?: it.trim()).uppercase() }
            .filter { it.isNotEmpty() }.distinct().sorted()
        fun lista(n: List<String>) = if (n.size == 1) n.first() else n.dropLast(1).joinToString(", ") + " E " + n.last()
        val c = nomes(contem)
        val p = nomes(podeConter).filter { it !in c }
        val contemGluten = contem.any { conhecido(it)?.contemGluten == true }
        val podeConterGluten = podeConter.any { conhecido(it)?.contemGluten == true }
        return listOfNotNull(
            c.takeIf { it.isNotEmpty() }?.let { "ALÉRGICOS: CONTÉM ${lista(it)}." },
            p.takeIf { it.isNotEmpty() }?.let { "ALÉRGICOS: PODE CONTER ${lista(it)}." },
            when {
                contemGluten -> "CONTÉM GLÚTEN."
                podeConterGluten -> "PODE CONTER GLÚTEN."
                else -> null
            }
        )
    }

    /** Uma linha: o que passa do limite vira reticências. */
    fun cortar(texto: String, limite: Int): String {
        val t = texto.trim()
        if (t.length <= limite) return t
        return t.substring(0, limite - 1).trimEnd() + RETICENCIAS
    }

    /**
     * Quebra por palavra em até [maximoDeLinhas]; a última linha corta com
     * reticências. Palavra maior que a linha é partida.
     */
    fun quebrar(texto: String, limite: Int, maximoDeLinhas: Int): List<String> {
        val palavras = texto.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (palavras.isEmpty()) return emptyList()
        val linhas = mutableListOf<String>()
        var atual = ""
        for (palavra in palavras) {
            var resto = palavra
            while (resto.isNotEmpty()) {
                val candidato = if (atual.isEmpty()) resto else "$atual $resto"
                if (candidato.length <= limite) { atual = candidato; resto = "" }
                else if (atual.isEmpty()) { linhas += resto.substring(0, limite); resto = resto.substring(limite) }
                else { linhas += atual; atual = "" }
            }
        }
        if (atual.isNotEmpty()) linhas += atual
        if (linhas.size <= maximoDeLinhas) return linhas
        val mantidas = linhas.take(maximoDeLinhas).toMutableList()
        val ultima = mantidas.last()
        mantidas[mantidas.lastIndex] = if (ultima.length < limite) ultima + RETICENCIAS else cortar(ultima + RETICENCIAS, limite)
        return mantidas
    }

    /**
     * Alérgicos do produto, a partir das fichas vigentes ligadas a ele.
     *
     * Sem ficha ligada, nenhum: a linha some em vez de afirmar o que ninguém
     * cadastrou. Com mais de uma versão vigente, soma as duas — na dúvida, a
     * etiqueta avisa.
     */
    fun alergicosDoProduto(
        fichas: List<FichaDaEtiqueta>,
        insumos: Map<String, InsumoDaEtiqueta>
    ): Pair<List<String>, List<String>> {
        val substituidas = fichas.mapNotNull { it.substituiVersao }.toSet()
        val vigentes = fichas.filter { it.id !in substituidas }
        val usados = vigentes.flatMap { it.insumoIds }.mapNotNull { insumos[it] }
        val contem = usados.flatMap { it.alergenicos }.map { it.uppercase() }.distinct().sorted()
        val podeConter = usados.flatMap { it.podeConter }.map { it.uppercase() }.filter { it !in contem }.distinct().sorted()
        return contem to podeConter
    }

    data class FichaDaEtiqueta(val id: String, val substituiVersao: String?, val insumoIds: List<String>)
    data class InsumoDaEtiqueta(val alergenicos: List<String>, val podeConter: List<String>)
}
