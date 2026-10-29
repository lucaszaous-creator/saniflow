package br.com.saniflow.core.boaspraticas

import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.numeroOuNulo
import br.com.saniflow.core.appcc.obj
import br.com.saniflow.core.appcc.objetos
import br.com.saniflow.core.appcc.texto
import br.com.saniflow.core.appcc.textoOuNulo
import br.com.saniflow.core.appcc.textos

/**
 * Modelos do Manual de Boas Práticas e dos 4 POPs obrigatórios da RDC 216/2004
 * (varredura de concorrentes, G3).
 *
 * O conteúdo mora em `site/portal/dados/boas-praticas.json`, o mesmo arquivo
 * que o portal lê; o build do núcleo o empacota como
 * `/boaspraticas/boas-praticas.json` (core/build.gradle.kts). Texto é dado, não
 * código: corrigir uma frase, um item da norma ou uma data de vigência é editar
 * o JSON, e os dois geradores acompanham.
 */
class CatalogoDeBoasPraticas private constructor(raiz: Map<String, Any?>) {

    data class Norma(val id: String, val rotulo: String, val ambito: String, val vigenteDe: String?, val vigenteAte: String?, val url: String)

    /** Dado que falta no cadastro: o código da pendência e o marcador que entra no texto. */
    data class Falta(val chave: String, val codigo: String, val tipo: String, val alvoTipo: String, val marcador: String, val texto: String)

    data class Mensagem(val tipo: String, val alvoTipo: String, val texto: String)

    /** Texto que depende da norma: entra quando todas as condições valem. */
    data class Opcao(val quando: List<String>, val texto: String)

    data class Bloco(val colunas: List<String>, val vazio: String, val campos: List<String>)

    data class Complemento(val id: String, val rotulo: String, val ajuda: String)

    data class SecaoDoManual(val id: String, val titulo: String, val bloco: String?, val paragrafos: List<String>, val complementos: List<Complemento>)

    data class Pop(
        val id: String,
        val numero: Int,
        val tipo: String,
        val titulo: String,
        val base: String,
        /** Textos por seção (objetivo, campo, responsaveis...). */
        val textos: Map<String, List<String>>,
        val complementos: List<Complemento>
    )

    data class SecaoDoPop(val id: String, val titulo: String, val numerada: Boolean)

    data class Fonte(val rotulo: String, val url: String)

    val versao: String = raiz.texto("versao")
    val normas: Map<String, Norma> = raiz.obj("normas").mapValues { (id, v) ->
        @Suppress("UNCHECKED_CAST") val n = v as Map<String, Any?>
        Norma(id, n.texto("rotulo"), n.texto("ambito"), n.textoOuNulo("vigenteDe"), n.textoOuNulo("vigenteAte"), n.texto("url"))
    }
    val segmentos: Map<String, String> = textosDe(raiz.obj("segmentos"))
    val turnos: Map<String, String> = textosDe(raiz.obj("turnos"))
    val conservacoes: Map<String, String> = textosDe(raiz.obj("conservacoes"))
    val alergenicos: Map<String, String> = textosDe(raiz.obj("alergenicos"))
    val tiposDeDocumento: Map<String, String> = textosDe(raiz.obj("tiposDeDocumento"))
    val prefixoPlanoAppcc: String = raiz.texto("prefixoPlanoAppcc")
    val faltas: List<Falta> = raiz.obj("faltas").map { (chave, v) ->
        @Suppress("UNCHECKED_CAST") val f = v as Map<String, Any?>
        Falta(chave, f.texto("codigo"), f.texto("tipo"), f.texto("alvoTipo"), f.texto("marcador"), f.texto("texto"))
    }
    val mensagens: Map<String, Mensagem> = raiz.obj("mensagens").mapValues { (_, v) ->
        @Suppress("UNCHECKED_CAST") val m = v as Map<String, Any?>
        Mensagem(m.texto("tipo"), m.texto("alvoTipo"), m.texto("texto"))
    }
    val valores: Map<String, String> = textosDe(raiz.obj("valores"))
    val variaveis: Map<String, List<Opcao>> = raiz.obj("variaveis").mapValues { (_, v) ->
        @Suppress("UNCHECKED_CAST") (v as List<Map<String, Any?>>).map { Opcao(it.textos("quando"), it.texto("texto")) }
    }
    val blocos: Map<String, Bloco> = raiz.obj("blocos").mapValues { (_, v) ->
        @Suppress("UNCHECKED_CAST") val b = v as Map<String, Any?>
        Bloco(b.textos("colunas"), b.texto("vazio"), b.textos("campos"))
    }
    private val manual = raiz.obj("manual")
    val manualId: String = manual.texto("id")
    val manualTipo: String = manual.texto("tipo")
    val manualTitulo: String = manual.texto("titulo")
    val manualBase: String = manual.texto("base")
    val secoesDoManual: List<SecaoDoManual> = manual.objetos("secoes").map { s ->
        SecaoDoManual(s.texto("id"), s.texto("titulo"), s.textoOuNulo("bloco"), s.textos("paragrafos"), complementosDe(s))
    }
    val secoesDoPop: List<SecaoDoPop> = raiz.objetos("secoesDoPop").map { SecaoDoPop(it.texto("id"), it.texto("titulo"), it["numerada"] == true) }
    val pops: List<Pop> = raiz.objetos("pops").map { p ->
        Pop(
            p.texto("id"), p.numeroOuNulo("numero")!!.toInt(), p.texto("tipo"), p.texto("titulo"), p.texto("base"),
            secoesDoPop.filter { it.id != "normas" }.associate { it.id to p.textos(it.id) },
            complementosDe(p)
        )
    }
    val mesesDeValidade: Int = raiz.numeroOuNulo("mesesDeValidade")!!.toInt()
    val avisos: List<String> = raiz.textos("avisos")
    val conferir: List<String> = raiz.textos("conferir")
    val fontes: List<Fonte> = raiz.objetos("fontes").map { Fonte(it.texto("rotulo"), it.texto("url")) }

    init {
        secoesDoManual.mapNotNull { it.bloco }.forEach { require(it in blocos) { "Bloco '$it' citado e não descrito" } }
        require(blocos.getValue("identificacao").campos.size == 7) { "O bloco de identificação tem 7 campos" }
        listOf("CVS5", "CVS3", "RDC216").forEach { require(it in normas) { "Norma '$it' ausente do catálogo" } }
    }

    companion object {
        const val RECURSO = "/boaspraticas/boas-praticas.json"

        private fun textosDe(m: Map<String, Any?>): Map<String, String> = m.mapValues { it.value as String }

        private fun complementosDe(m: Map<String, Any?>): List<Complemento> =
            m.objetos("complementos").map { Complemento(it.texto("id"), it.texto("rotulo"), it.texto("ajuda")) }

        fun de(json: String): CatalogoDeBoasPraticas {
            @Suppress("UNCHECKED_CAST")
            return CatalogoDeBoasPraticas(JsonSimples.ler(json) as Map<String, Any?>)
        }

        /** O catálogo empacotado com o núcleo. */
        val padrao: CatalogoDeBoasPraticas by lazy {
            val texto = CatalogoDeBoasPraticas::class.java.getResourceAsStream(RECURSO)?.use { it.readBytes().toString(Charsets.UTF_8) }
                ?: error("Modelos do manual ausentes: $RECURSO (ver core/build.gradle.kts)")
            de(texto)
        }
    }
}

