package br.com.saniflow.core.boaspraticas

import br.com.saniflow.core.appcc.PlanoAppcc
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.Insumo as InsumoDoCadastro
import br.com.saniflow.core.modelo.Documento as DocumentoDoCadastro
import br.com.saniflow.core.modelo.Equipamento as EquipamentoDoCadastro
import br.com.saniflow.core.modelo.Unidade as UnidadeDoCadastro
import java.time.LocalDate

/**
 * O que o gerador recebe. Formato neutro, o mesmo dos casos compartilhados com
 * o portal (core/src/test/resources/boas-praticas-casos.json): o app converte o
 * cadastro local ([ManualDeBoasPraticas.gerar] com os tipos do domínio) e o
 * portal converte o snapshot (site/portal/boas-praticas.js, `entradaDoPortal`).
 */
data class EntradaBoasPraticas(
    val unidade: Unidade,
    val responsavelTecnica: Responsavel? = null,
    val consultoria: String? = null,
    val equipamentos: List<Equipamento> = emptyList(),
    val fornecedores: List<Fornecedor> = emptyList(),
    val fichas: List<Ficha> = emptyList(),
    val insumos: List<Insumo> = emptyList(),
    val documentos: List<Documento> = emptyList(),
    /** Turnos da escala da unidade; vazio usa os turnos de medição dos equipamentos. */
    val turnos: List<String> = emptyList(),
    /** Texto da RT por campo: `"<documento>.<campo>"`, ex. `POP_HIGIENIZACAO.saneantes`. */
    val complementos: Map<String, String> = emptyMap()
) {
    data class Unidade(
        val id: String,
        val nome: String,
        val cnpj: String? = null,
        val endereco: String? = null,
        val municipio: String? = null,
        val uf: String? = null,
        val segmento: String? = null,
        val responsavelLocal: String? = null
    )
    data class Responsavel(val nome: String?, val registro: String?)
    data class Equipamento(val id: String, val nome: String, val minimo: Double?, val maximo: Double?, val turnos: List<String> = emptyList(), val ativo: Boolean = true)
    data class DocumentoDoFornecedor(val tipo: String, val validade: String?)
    data class Fornecedor(val id: String, val nome: String, val categorias: List<String> = emptyList(), val documentos: List<DocumentoDoFornecedor> = emptyList(), val ativo: Boolean = true)
    data class Ficha(val id: String, val nome: String, val conservacao: String?, val passosCriticos: List<String> = emptyList(), val ativa: Boolean = true)
    data class Insumo(val id: String, val nome: String, val alergenicos: List<String> = emptyList())
    data class Documento(
        val id: String,
        val titulo: String,
        val tipo: String,
        val versao: Int = 1,
        val emitidoEm: String?,
        val venceEm: String?,
        val substituido: Boolean = false
    )
}

/**
 * Manual de Boas Práticas e os 4 POPs obrigatórios da RDC 216/2004 (item
 * 4.11.4) propostos para uma unidade (varredura de concorrentes, G3).
 *
 * Os modelos do catálogo são preenchidos com o que a consultoria já cadastrou:
 * identificação da unidade, responsável técnica, equipamentos com faixa e
 * turnos, fornecedores com documentos, fichas com passos críticos, alergênicos
 * dos insumos, laudos e o Plano APPCC validado em Documentos. O texto muda com
 * a UF, o município e a data (CVS 5/2013 até 31/01/2027, CVS 3/2026 depois;
 * Portaria SMS 2.619/2011 na capital). O que falta vira pendência com o lugar
 * de corrigir, e os campos de texto livre ficam para a RT completar.
 *
 * É proposta: cada documento só vale depois de completado, conferido no local,
 * datado e assinado. Determinístico, espelhado em site/portal/boas-praticas.js.
 */
data class ManualDeBoasPraticas(
    val catalogo: String,
    val unidade: Unidade,
    val data: LocalDate,
    val normaSp: String?,
    val normas: List<Norma>,
    val documentos: List<Documento>,
    val pendencias: List<Pendencia>,
    val avisos: List<String>,
    val conferir: List<String>,
    val fontes: List<CatalogoDeBoasPraticas.Fonte>,
    val mesesDeValidade: Int
) {
    data class Unidade(val id: String, val nome: String, val uf: String?, val municipio: String?)

    /** `situacao`: `null` (vigente), "até dd/mm/aaaa" ou "a partir de dd/mm/aaaa". */
    data class Norma(val id: String, val rotulo: String, val url: String, val situacao: String?) {
        val texto: String get() = if (situacao == null) rotulo else "$rotulo $situacao"
    }

    data class Tabela(val colunas: List<String>, val linhas: List<List<String>>, val vazio: String)

    data class Complemento(val id: String, val chave: String, val rotulo: String, val ajuda: String, val valor: String?)

    data class Secao(
        val id: String,
        val titulo: String,
        val paragrafos: List<String>,
        val numerada: Boolean,
        val tabela: Tabela?,
        val complementos: List<Complemento>
    )

    data class Documento(
        val id: String,
        /** `MANUAL_BOAS_PRATICAS` ou `POP`, o tipo do registro em Documentos. */
        val tipo: String,
        /** 0 no manual; 1 a 4 nos POPs. */
        val numero: Int,
        val titulo: String,
        val base: String,
        val secoes: List<Secao>,
        /** Resumo do conteúdo vindo do cadastro (sem a RT e sem o texto dela): muda quando o cadastro muda. */
        val impressao: String
    )

    /** `dado` falta no cadastro; `conferir` é da RT. `alvoTipo`: unidade, assinatura, identidade, equipamento, fornecedor, ficha, documento, appcc ou complemento. */
    data class Pendencia(val codigo: String, val tipo: String, val texto: String, val alvoTipo: String, val alvoId: String?)

    val manual: Documento get() = documentos.first { it.numero == 0 }
    val pops: List<Documento> get() = documentos.filter { it.numero > 0 }

    companion object {

        /** A partir do cadastro do app. `documentos` são os da unidade; `fichasArquivadas` saem do manual. */
        fun gerar(
            unidade: UnidadeDoCadastro,
            equipamentos: List<EquipamentoDoCadastro>,
            fichas: List<FichaTecnica>,
            insumos: List<InsumoDoCadastro>,
            documentos: List<DocumentoDoCadastro>,
            fornecedores: List<EntradaBoasPraticas.Fornecedor>,
            responsavelTecnica: EntradaBoasPraticas.Responsavel?,
            consultoria: String?,
            data: LocalDate,
            fichasArquivadas: Set<String> = emptySet(),
            catalogo: CatalogoDeBoasPraticas = CatalogoDeBoasPraticas.padrao
        ): ManualDeBoasPraticas {
            val substituidos = documentos.mapNotNull { it.substituiVersao?.valor }.toSet()
            return gerar(
                EntradaBoasPraticas(
                    unidade = EntradaBoasPraticas.Unidade(unidade.id.valor, unidade.nome, unidade.cnpj, unidade.endereco, unidade.municipio, unidade.uf,
                        unidade.segmento.name, unidade.responsavelLocal),
                    responsavelTecnica = responsavelTecnica,
                    consultoria = consultoria,
                    equipamentos = equipamentos.map { e ->
                        EntradaBoasPraticas.Equipamento(e.id.valor, e.nome, e.faixa.minimo, e.faixa.maximo, e.turnosObrigatorios.sortedBy { it.ordinal }.map { it.name }, e.ativo)
                    },
                    fornecedores = fornecedores,
                    fichas = fichas.map { f ->
                        EntradaBoasPraticas.Ficha(f.id.valor, f.nome, f.conservacao.name,
                            f.modoDePreparo.sortedBy { it.ordem }.filter { it.pontoCritico }.map { it.descricao }, f.id.valor !in fichasArquivadas)
                    },
                    insumos = insumos.map { i -> EntradaBoasPraticas.Insumo(i.id.valor, i.nome, i.alergenicos.map { it.name }) },
                    documentos = documentos.filter { it.tipo.name !in setOf("MANUAL_BOAS_PRATICAS", "POP") }.map { d ->
                        EntradaBoasPraticas.Documento(d.id.valor, d.titulo, d.tipo.name, d.versao, d.emitidoEm.toString(), d.venceEm?.toString(), d.id.valor in substituidos)
                    }
                ),
                data, catalogo
            )
        }

        fun gerar(entrada: EntradaBoasPraticas, data: LocalDate, catalogo: CatalogoDeBoasPraticas = CatalogoDeBoasPraticas.padrao): ManualDeBoasPraticas {
            val real = GeradorDeBoasPraticas(entrada, data, catalogo, neutro = false).montar()
            val neutro = GeradorDeBoasPraticas(entrada, data, catalogo, neutro = true).montar()
            val documentos = real.documentos.mapIndexed { i, d ->
                d.copy(impressao = PlanoAppcc.fnv1a("${catalogo.versao}|${entrada.unidade.id}|${d.id}|${canonico(neutro.documentos[i])}"))
            }
            return ManualDeBoasPraticas(
                catalogo = catalogo.versao, unidade = real.unidade, data = data, normaSp = real.normaSp, normas = real.normas,
                documentos = documentos,
                pendencias = real.pendencias.filter { it.tipo == "dado" } + real.pendencias.filter { it.tipo == "conferir" },
                avisos = catalogo.avisos, conferir = catalogo.conferir, fontes = catalogo.fontes, mesesDeValidade = catalogo.mesesDeValidade
            )
        }

        /** Texto que identifica o conteúdo vindo do cadastro (o mesmo `canonico` do portal). */
        private fun canonico(doc: Documento): String = doc.secoes.joinToString("\n\n") { s ->
            (listOf(s.titulo) + s.paragrafos + (s.tabela?.linhas?.map { it.joinToString("|") } ?: emptyList())).joinToString("\n")
        }

        /** Troca `{nome}` pelo valor; nome desconhecido fica como está. */
        fun preencher(texto: String, valores: Map<String, String>): String =
            Regex("\\{([A-Za-z0-9]+)\\}").replace(texto) { m -> valores[m.groupValues[1]] ?: m.value }

        fun juntarE(lista: List<String>): String =
            if (lista.size <= 1) lista.joinToString("") else lista.dropLast(1).joinToString(", ") + " e " + lista.last()

        fun cnpj(valor: String?): String {
            val limpo = valor?.trim().orEmpty()
            val d = limpo.filter { it.isDigit() }
            return if (d.length == 14) "${d.substring(0, 2)}.${d.substring(2, 5)}.${d.substring(5, 8)}/${d.substring(8, 12)}-${d.substring(12)}" else limpo
        }
    }
}

/** O algoritmo, passo a passo como em site/portal/boas-praticas.js (`montar`). */
private class GeradorDeBoasPraticas(val entrada: EntradaBoasPraticas, data: LocalDate, val cat: CatalogoDeBoasPraticas, val neutro: Boolean) {

    class Resultado(
        val unidade: ManualDeBoasPraticas.Unidade,
        val normas: List<ManualDeBoasPraticas.Norma>,
        val normaSp: String?,
        val documentos: List<ManualDeBoasPraticas.Documento>,
        val pendencias: List<ManualDeBoasPraticas.Pendencia>
    )

    private val dataIso = data.toString()
    private val un = entrada.unidade
    private val v = cat.valores
    private val pendencias = mutableListOf<ManualDeBoasPraticas.Pendencia>()

    private fun limpo(s: String?) = s?.trim().orEmpty()
    private fun dataBr(iso: String?) = iso.orEmpty().split('-').reversed().joinToString("/")
    private fun preencher(texto: String, valores: Map<String, String>) = ManualDeBoasPraticas.preencher(texto, valores)

    private fun pendencia(codigo: String, valores: Map<String, String> = emptyMap(), alvoId: String? = null) {
        val m = cat.mensagens.getValue(codigo)
        pendencias += ManualDeBoasPraticas.Pendencia(codigo, m.tipo, preencher(m.texto, mapOf("unidade" to un.nome) + valores), m.alvoTipo, alvoId)
    }

    private fun faixa(minimo: Double?, maximo: Double?): String = when {
        minimo != null && maximo != null -> "${PlanoAppcc.numero(minimo)} a ${PlanoAppcc.numero(maximo)} °C"
        minimo != null -> "mínimo ${PlanoAppcc.numero(minimo)} °C"
        maximo != null -> "máximo ${PlanoAppcc.numero(maximo)} °C"
        else -> v.getValue("semFaixa")
    }

    private fun situacaoDoc(venceEm: String?): String = when {
        venceEm.isNullOrEmpty() -> v.getValue("situacaoSemVencimento")
        venceEm < dataIso -> preencher(v.getValue("situacaoVencida"), mapOf("data" to dataBr(venceEm)))
        else -> preencher(v.getValue("situacaoVigente"), mapOf("data" to dataBr(venceEm)))
    }

    fun montar(): Resultado {
        val uf = limpo(un.uf).uppercase().takeIf { it.isNotEmpty() }
        val municipio = limpo(un.municipio).takeIf { it.isNotEmpty() }
        val sp = uf == "SP"
        val capital = sp && PlanoAppcc.normalizar(municipio.orEmpty()) == "sao paulo"
        val cvs5 = cat.normas["CVS5"]
        val cvs3 = cat.normas["CVS3"]
        val flags = mutableSetOf("FEDERAL", if (capital) "SP_CAPITAL" else "FORA_DA_CAPITAL", if (sp) "SP" else "FORA_SP")
        if (sp && cvs5?.vigenteAte != null && dataIso <= cvs5.vigenteAte) flags += "CVS5"
        if (sp && cvs3?.vigenteDe != null) flags += if (dataIso >= cvs3.vigenteDe) "CVS3" else "CVS3_FUTURA"

        // Normas aplicáveis na UF, no município e na data.
        val normas = cat.normas.values.filter { n ->
            n.ambito == "federal" ||
                (n.ambito == "SP" && sp && (n.vigenteAte == null || dataIso <= n.vigenteAte)) ||
                (n.ambito == "SP_CAPITAL" && capital)
        }.map { n ->
            val situacao = when {
                n.vigenteDe != null && dataIso < n.vigenteDe -> "a partir de ${dataBr(n.vigenteDe)}"
                n.vigenteAte != null -> "até ${dataBr(n.vigenteAte)}"
                else -> null
            }
            ManualDeBoasPraticas.Norma(n.id, n.rotulo, n.url, situacao)
        }
        val normaSp = if (!sp || cvs3?.vigenteDe == null) null
        else if (dataIso < cvs3.vigenteDe) "Portaria CVS 5/2013, até ${cvs5?.vigenteAte?.let(::dataBr) ?: ""}; a CVS 3/2026 passa a valer em ${dataBr(cvs3.vigenteDe)}"
        else "Portaria CVS 3/2026, desde ${dataBr(cvs3.vigenteDe)}"

        // Turnos: os da escala, quando vierem; senão, os da medição dos equipamentos.
        val equipamentos = entrada.equipamentos.filter { it.ativo }
        val codigosDeTurno = entrada.turnos.ifEmpty { equipamentos.flatMap { it.turnos } }
        val ordemDosTurnos = cat.turnos.keys.toList()
        fun turnosRotulo(t: String) = cat.turnos[t] ?: t.lowercase()
        fun ordenarTurnos(ts: List<String>) = ordemDosTurnos.filter { it in ts } + ts.filter { it !in ordemDosTurnos }.distinct()
        val turnos = ManualDeBoasPraticas.juntarE(ordenarTurnos(codigosDeTurno).map(::turnosRotulo))

        // Documentos da unidade: o mais recente de cada tipo, sem as versões substituídas.
        val docs = entrada.documentos.filter { !it.substituido }
        val ordem = compareByDescending<EntradaBoasPraticas.Documento> { it.versao }.thenByDescending { it.emitidoEm.orEmpty() }.thenBy { it.id }
        fun ultimo(filtro: (EntradaBoasPraticas.Documento) -> Boolean) = docs.filter(filtro).sortedWith(ordem).firstOrNull()
        fun textoDoLaudo(tipo: String, ausente: String, vencido: String): String {
            val d = ultimo { it.tipo == tipo } ?: run { pendencia(ausente); return v.getValue("laudoAusente") }
            val valores = mapOf("nome" to d.titulo, "emitido" to dataBr(d.emitidoEm), "vence" to dataBr(d.venceEm), "data" to dataBr(d.venceEm))
            return when {
                d.venceEm.isNullOrEmpty() -> preencher(v.getValue("laudoSemVencimento"), valores)
                d.venceEm < dataIso -> { pendencia(vencido, valores, d.id); preencher(v.getValue("laudoVencido"), valores) }
                else -> preencher(v.getValue("laudoVigente"), valores)
            }
        }

        val rt = if (neutro) null else entrada.responsavelTecnica
        val responsavelLocal = limpo(un.responsavelLocal)
        val cidadeUf = if (municipio != null && uf != null) "$municipio/$uf" else municipio ?: uf ?: ""
        val dados = linkedMapOf(
            "unidade" to un.nome,
            "cnpj" to ManualDeBoasPraticas.cnpj(un.cnpj),
            "endereco" to listOf(limpo(un.endereco), cidadeUf).filter { it.isNotEmpty() }.joinToString(", "),
            "segmento" to (cat.segmentos[limpo(un.segmento).uppercase()] ?: limpo(un.segmento)),
            "responsavelLocal" to responsavelLocal,
            "rt" to limpo(rt?.nome),
            "rtRegistro" to limpo(rt?.registro),
            "consultoria" to limpo(entrada.consultoria),
            "turnos" to turnos,
            "cvs5Fim" to (cvs5?.vigenteAte?.let(::dataBr) ?: ""),
            "cvs3Inicio" to (cvs3?.vigenteDe?.let(::dataBr) ?: "")
        )
        val faltando = mapOf(
            "cnpj" to dados.getValue("cnpj").isEmpty(), "endereco" to (uf == null || municipio == null), "responsavelLocal" to responsavelLocal.isEmpty(),
            "rt" to dados.getValue("rt").isEmpty(), "rtRegistro" to dados.getValue("rtRegistro").isEmpty(), "turnos" to turnos.isEmpty()
        )
        for (f in cat.faltas) {
            if (faltando[f.chave] != true) continue
            pendencias += ManualDeBoasPraticas.Pendencia(f.codigo, f.tipo, preencher(f.texto, mapOf("unidade" to un.nome)), f.alvoTipo, if (f.alvoTipo == "unidade") un.id else null)
            if (dados[f.chave].isNullOrEmpty()) dados[f.chave] = f.marcador
        }

        // Equipamentos, fornecedores e fichas viram as tabelas do manual.
        if (equipamentos.isEmpty()) pendencia("SEM_EQUIPAMENTOS")
        val linhasEquip = equipamentos.map { e ->
            if (e.minimo == null && e.maximo == null) pendencia("EQUIPAMENTO_SEM_FAIXA", mapOf("nome" to e.nome), e.id)
            listOf(e.nome, faixa(e.minimo, e.maximo),
                if (e.turnos.isEmpty()) v.getValue("semTurno") else ManualDeBoasPraticas.juntarE((ordemDosTurnos.filter { it in e.turnos } + e.turnos.filter { it !in ordemDosTurnos }).map(::turnosRotulo)))
        }
        val fornecedores = entrada.fornecedores.filter { it.ativo }
        if (fornecedores.isEmpty()) pendencia("SEM_FORNECEDORES")
        val linhasForn = fornecedores.map { f ->
            val vencidos = f.documentos.filter { !it.validade.isNullOrEmpty() && it.validade < dataIso }
            if (vencidos.isNotEmpty()) pendencia("FORNECEDOR_DOCUMENTO_VENCIDO", mapOf("nome" to f.nome, "documentos" to vencidos.joinToString(", ") { it.tipo }), f.id)
            listOf(f.nome, f.categorias.joinToString(", ").ifEmpty { v.getValue("semCategoria") },
                if (f.documentos.isEmpty()) v.getValue("semDocumento") else f.documentos.joinToString("; ") { "${it.tipo}: ${situacaoDoc(it.validade)}" })
        }
        val fichas = entrada.fichas.filter { it.ativa }
        if (fichas.isEmpty()) pendencia("SEM_FICHAS")
        val linhasFichas = fichas.map { f ->
            listOf(f.nome, f.conservacao?.let { cat.conservacoes[it] } ?: "-", if (f.passosCriticos.isEmpty()) v.getValue("semPassoCritico") else f.passosCriticos.joinToString("; "))
        }

        dados["qtdFichas"] = when (fichas.size) { 0 -> "nenhuma ficha"; 1 -> "1 ficha"; else -> "${fichas.size} fichas" }
        val codigosAlerg = entrada.insumos.flatMap { it.alergenicos }
        val alerg = cat.alergenicos.keys.filter { it in codigosAlerg }.map { cat.alergenicos.getValue(it) } +
            codigosAlerg.filter { it !in cat.alergenicos }.distinct().map { it.lowercase() }
        dados["alergenicos"] = if (alerg.isEmpty()) v.getValue("alergenicosNenhum") else ManualDeBoasPraticas.juntarE(alerg)
        dados["limpezaReservatorio"] = textoDoLaudo("LAUDO_LIMPEZA_CAIXA", "SEM_LIMPEZA_RESERVATORIO", "LIMPEZA_RESERVATORIO_VENCIDA")
        dados["laudoPragas"] = textoDoLaudo("LAUDO_PRAGAS", "SEM_LAUDO_PRAGAS", "LAUDO_PRAGAS_VENCIDO")
        dados["laudoAgua"] = textoDoLaudo("LAUDO_AGUA", "SEM_LAUDO_AGUA", "LAUDO_AGUA_VENCIDO")
        fun ehAppcc(d: EntradaBoasPraticas.Documento) = d.tipo == "OUTRO" && d.titulo.startsWith(cat.prefixoPlanoAppcc)
        val appcc = ultimo { ehAppcc(it) && (it.venceEm.isNullOrEmpty() || it.venceEm >= dataIso) }
        if (appcc == null) pendencia("SEM_PLANO_APPCC")
        dados["planoAppcc"] = if (appcc != null) preencher(v.getValue("appccValidado"), mapOf("emitido" to dataBr(appcc.emitidoEm), "versao" to appcc.versao.toString()))
        else v.getValue("appccAusente")
        dados["normasAplicaveis"] = ManualDeBoasPraticas.juntarE(normas.map { it.texto })
        for ((nome, opcoes) in cat.variaveis) {
            dados[nome] = opcoes.filter { o -> o.quando.all { it in flags } }.joinToString(" ") { preencher(it.texto, dados) }
        }

        val linhasDocs = cat.tiposDeDocumento.map { (tipo, rotulo) ->
            val d = ultimo { it.tipo == tipo }
            if (d != null) listOf(d.titulo, rotulo, situacaoDoc(d.venceEm)) else listOf("-", rotulo, v.getValue("documentoAusente"))
        } + listOf(ultimo(::ehAppcc).let { d ->
            if (d != null) listOf(d.titulo, cat.prefixoPlanoAppcc, situacaoDoc(d.venceEm)) else listOf("-", cat.prefixoPlanoAppcc, v.getValue("documentoAusente"))
        })
        val campos = cat.blocos.getValue("identificacao").campos
        val linhaRt = if (faltando.getValue("rt") || faltando.getValue("rtRegistro")) dados.getValue("rt") else "${dados.getValue("rt")} (${dados.getValue("rtRegistro")})"
        val linhasId = listOf(
            listOf(campos[0], dados.getValue("unidade")), listOf(campos[1], dados.getValue("cnpj")), listOf(campos[2], dados.getValue("endereco")),
            listOf(campos[3], dados.getValue("segmento").ifEmpty { v.getValue("segmentoAusente") }), listOf(campos[4], dados.getValue("responsavelLocal")),
            listOf(campos[5], linhaRt)
        ) + (if (dados.getValue("consultoria").isNotEmpty()) listOf(listOf(campos[6], dados.getValue("consultoria"))) else emptyList())
        val tabelas = mapOf("identificacao" to linhasId, "equipamentos" to linhasEquip, "fornecedores" to linhasForn, "preparacoes" to linhasFichas, "documentos" to linhasDocs)
        fun tabela(codigo: String?) = codigo?.let { val b = cat.blocos.getValue(it); ManualDeBoasPraticas.Tabela(b.colunas, tabelas.getValue(it), b.vazio) }

        fun paragrafos(lista: List<String>) = lista.map { preencher(it, dados).trim() }.filter { it.isNotEmpty() }
        fun complementosDe(docId: String, lista: List<CatalogoDeBoasPraticas.Complemento>) = lista.map { c ->
            val chave = "$docId.${c.id}"
            val valor = if (neutro) null else limpo(entrada.complementos[chave]).take(2000).takeIf { it.isNotEmpty() }
            ManualDeBoasPraticas.Complemento(c.id, chave, c.rotulo, c.ajuda, valor)
        }

        val documentos = mutableListOf<ManualDeBoasPraticas.Documento>()
        documentos += ManualDeBoasPraticas.Documento(
            cat.manualId, cat.manualTipo, 0, cat.manualTitulo, cat.manualBase,
            cat.secoesDoManual.map { s -> ManualDeBoasPraticas.Secao(s.id, s.titulo, paragrafos(s.paragrafos), false, tabela(s.bloco), complementosDe(cat.manualId, s.complementos)) },
            impressao = ""
        )
        for (pop in cat.pops) {
            val secoes = cat.secoesDoPop.map { s ->
                val textos = if (s.id == "normas") listOf(preencher(v.getValue("baseLegal"), mapOf("base" to pop.base))) else pop.textos.getValue(s.id)
                ManualDeBoasPraticas.Secao(s.id, s.titulo, paragrafos(textos), s.numerada, null, emptyList())
            } + ManualDeBoasPraticas.Secao("complementos", v.getValue("tituloComplementos"), emptyList(), false, null, complementosDe(pop.id, pop.complementos))
            documentos += ManualDeBoasPraticas.Documento(pop.id, pop.tipo, pop.numero, pop.titulo, pop.base, secoes, impressao = "")
        }
        for (d in documentos) {
            val vazios = d.secoes.flatMap { it.complementos }.filter { it.valor == null }
            if (vazios.isNotEmpty()) pendencia("COMPLEMENTO_VAZIO", mapOf("documento" to d.titulo, "campos" to ManualDeBoasPraticas.juntarE(vazios.map { "«${it.rotulo}»" })), d.id)
        }
        return Resultado(ManualDeBoasPraticas.Unidade(un.id, un.nome, uf, municipio), normas, normaSp, documentos, pendencias)
    }
}
