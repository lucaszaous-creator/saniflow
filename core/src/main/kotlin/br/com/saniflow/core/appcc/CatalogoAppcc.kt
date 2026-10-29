package br.com.saniflow.core.appcc

/**
 * Catálogo do Plano APPCC: etapas típicas de serviço de alimentação, perigos,
 * árvore decisória, limites com a norma de origem, monitoramento, ação
 * corretiva, verificação e as regras que ligam a ficha técnica às etapas.
 *
 * O conteúdo mora em `site/portal/dados/appcc.json`, o mesmo arquivo que o
 * portal lê; o build do núcleo o empacota como `/appcc/appcc.json`
 * (core/build.gradle.kts). Conteúdo é dado, não código: corrigir um limite ou
 * uma data de vigência é editar o JSON, e os dois geradores acompanham.
 */
class CatalogoAppcc private constructor(raiz: Map<String, Any?>) {

    data class Norma(
        val id: String,
        val rotulo: String,
        val citacao: String,
        val ambito: String,
        val vigenteDe: String?,
        val vigenteAte: String?,
        val url: String
    )

    data class Perigo(val tipo: String, val descricao: String, val alergenico: Boolean)

    /** Respostas da árvore; `p4` é `true`, `false` ou `"etapaSeguinte"` (depende do fluxo de cada preparação). */
    data class Arvore(val significativo: Boolean, val p2: Boolean?, val p3: Boolean?, val p4: Any?)

    data class Limite(val descricao: String, val valor: String, val fonte: String, val norma: String)

    data class Monitoramento(val oque: String, val como: String, val frequencia: String, val responsavel: String)

    data class Etapa(
        val id: String,
        val nome: String,
        val medidaDeControle: String,
        val perigos: List<Perigo>,
        val arvore: Arvore,
        val porque: String,
        val limites: List<Limite>,
        val monitoramento: Monitoramento,
        val equipamento: String?,
        val noBopra: String,
        val registro: String,
        val acaoCorretiva: String,
        val verificacao: String,
        val aConfirmar: List<String>
    )

    /** Condição de uma regra: `conservacao` é lista; as demais chaves são verdadeiro ou falso. */
    data class Regra(val quando: Map<String, Any?>, val incluir: List<String>)

    data class LimiteDeEquipamento(val tipo: String, val valor: Double, val norma: String, val texto: String)

    data class UsoDeEquipamento(
        val uso: String,
        val rotulo: String,
        val maximoAte: Double?,
        val minimoDe: Double?,
        val nomes: List<String>,
        val etapas: List<String>,
        val limite: LimiteDeEquipamento
    )

    data class Familia(val chave: String, val nome: String)

    data class Fonte(val rotulo: String, val url: String)

    val versao: String = raiz.texto("versao")
    val normas: Map<String, Norma> = raiz.obj("normas").mapValues { (id, v) ->
        @Suppress("UNCHECKED_CAST") val n = v as Map<String, Any?>
        Norma(id, n.texto("rotulo"), n.texto("citacao"), n.texto("ambito"), n.textoOuNulo("vigenteDe"), n.textoOuNulo("vigenteAte"), n.texto("url"))
    }
    /** Código do insumo → rótulo, na ordem em que o plano lista. */
    val alergenicos: Map<String, String> = raiz.obj("alergenicos").mapValues { it.value as String }
    val palavras: Map<String, List<String>> = raiz.obj("palavras").filterKeys { !it.startsWith("_") }
        .mapValues { (_, v) -> (v as List<*>).map { it as String } }
    val regras: List<Regra> = raiz.objetos("regras").map { Regra(it.obj("quando"), it.textos("incluir")) }
    val familias: List<Familia> = raiz.objetos("familias").map { Familia(it.texto("chave"), it.texto("nome")) }
    val sempre: List<String> = raiz.textos("sempre")
    val transporteNosSegmentos: List<String> = raiz.textos("transporteNosSegmentos")
    val etapasQueEliminam: Set<String> = raiz.textos("etapasQueEliminam").toSet()
    val depoisDoResfriamento: List<String> = raiz.textos("depoisDoResfriamento")
    val usos: List<UsoDeEquipamento> = raiz.objetos("equipamentos").map { u ->
        val l = u.obj("limite")
        UsoDeEquipamento(
            u.texto("uso"), u.texto("rotulo"), u.numeroOuNulo("maximoAte"), u.numeroOuNulo("minimoDe"), u.textos("nomes"), u.textos("etapas"),
            LimiteDeEquipamento(l.texto("tipo"), l.numeroOuNulo("valor")!!, l.texto("norma"), l.texto("texto"))
        )
    }
    private val validade = raiz.obj("validade")
    val resfriadoDiasFederal: Int = validade.numeroOuNulo("resfriadoDiasFederal")!!.toInt()
    val fonteValidadeFederal: String = validade.texto("fonteFederal")
    val resfriadoDiasSpPosCoccao: Int = validade.numeroOuNulo("resfriadoDiasSpPosCoccao")!!.toInt()
    val fonteValidadeSp: String = validade.texto("fonteSp")
    val etapas: List<Etapa> = raiz.objetos("etapas").map { e ->
        val a = e.obj("arvore")
        val m = e.obj("monitoramento")
        Etapa(
            id = e.texto("id"),
            nome = e.texto("nome"),
            medidaDeControle = e.texto("medidaDeControle"),
            perigos = e.objetos("perigos").map { Perigo(it.texto("tipo"), it.texto("descricao"), it["alergenico"] == true) },
            arvore = Arvore(a["significativo"] == true, a["p2"] as? Boolean, a["p3"] as? Boolean, a["p4"]),
            porque = e.texto("porque"),
            limites = e.objetos("limites").map { Limite(it.texto("descricao"), it.texto("valor"), it.texto("fonte"), it.texto("norma")) },
            monitoramento = Monitoramento(m.texto("oque"), m.texto("como"), m.texto("frequencia"), m.texto("responsavel")),
            equipamento = e.textoOuNulo("equipamento"),
            noBopra = e.texto("noBopra"),
            registro = e.texto("registro"),
            acaoCorretiva = e.texto("acaoCorretiva"),
            verificacao = e.texto("verificacao"),
            aConfirmar = e.textos("aConfirmar")
        )
    }
    val registrosGerais: String = raiz.texto("registrosGerais")
    val revisao: String = raiz.texto("revisao")
    val mesesDeValidade: Int = raiz.numeroOuNulo("mesesDeValidade")!!.toInt()
    val avisos: List<String> = raiz.textos("avisos")
    val fontes: List<Fonte> = raiz.objetos("fontes").map { Fonte(it.texto("rotulo"), it.texto("url")) }

    init {
        val ids = etapas.map { it.id }.toSet()
        val citadas = regras.flatMap { it.incluir } + sempre + etapasQueEliminam + depoisDoResfriamento + usos.flatMap { it.etapas } + "transporte"
        citadas.forEach { require(it in ids) { "Etapa '$it' citada no catálogo e não descrita" } }
        etapas.flatMap { e -> e.limites.map { it.norma } }.forEach { require(it in normas) { "Norma '$it' sem descrição no catálogo" } }
        usos.forEach { require(it.limite.norma in normas) { "Norma '${it.limite.norma}' sem descrição no catálogo" } }
    }

    fun etapa(id: String): Etapa = etapas.first { it.id == id }

    companion object {
        const val RECURSO = "/appcc/appcc.json"

        fun de(json: String): CatalogoAppcc {
            @Suppress("UNCHECKED_CAST")
            return CatalogoAppcc(JsonSimples.ler(json) as Map<String, Any?>)
        }

        /** O catálogo empacotado com o núcleo. */
        val padrao: CatalogoAppcc by lazy {
            val texto = CatalogoAppcc::class.java.getResourceAsStream(RECURSO)?.use { it.readBytes().toString(Charsets.UTF_8) }
                ?: error("Catálogo do APPCC ausente: $RECURSO (ver core/build.gradle.kts)")
            de(texto)
        }
    }
}
