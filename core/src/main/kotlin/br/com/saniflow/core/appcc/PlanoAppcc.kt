package br.com.saniflow.core.appcc

import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.Insumo as InsumoDoCadastro
import br.com.saniflow.core.modelo.Equipamento as EquipamentoDoCadastro
import br.com.saniflow.core.modelo.Produto as ProdutoDoCadastro
import br.com.saniflow.core.modelo.Unidade as UnidadeDoCadastro
import br.com.saniflow.core.validade.UnidadeDePrazo
import java.text.Normalizer
import java.time.LocalDate

/**
 * O que o gerador recebe. Formato neutro, o mesmo dos casos compartilhados com
 * o portal (core/src/test/resources/appcc-casos.json): o app converte o
 * cadastro local ([PlanoAppcc.gerar] com os tipos do domínio) e o portal
 * converte o snapshot (site/portal/appcc.js, `entradaDoPortal`).
 */
data class EntradaAppcc(
    val unidade: Unidade,
    val fichas: List<Ficha> = emptyList(),
    val insumos: List<Insumo> = emptyList(),
    val equipamentos: List<Equipamento> = emptyList(),
    val produtos: List<Produto> = emptyList()
) {
    data class Unidade(val id: String, val nome: String, val uf: String? = null, val segmento: String? = null)
    data class Passo(val descricao: String, val critico: Boolean = false)
    data class Ingrediente(val nome: String, val insumoId: String?)
    data class Ficha(
        val id: String,
        val nome: String,
        val conservacao: String?,
        val validadeEmDias: Int? = null,
        val passos: List<Passo> = emptyList(),
        val ingredientes: List<Ingrediente> = emptyList(),
        val ativa: Boolean = true
    )
    data class Insumo(val id: String, val nome: String, val alergenicos: List<String> = emptyList())
    data class Equipamento(
        val id: String,
        val nome: String,
        val minimo: Double?,
        val maximo: Double?,
        val turnos: List<String> = emptyList(),
        val ativo: Boolean = true
    )
    data class Regra(val quantidade: Int, val unidade: String)
    data class Produto(
        val id: String,
        val nome: String,
        val fichaId: String? = null,
        val regras: Map<String, Regra> = emptyMap(),
        val ativo: Boolean = true
    )
}

/**
 * Plano APPCC proposto para uma unidade (docs/plano-ondas-1-4.md, item 16).
 *
 * Montado a partir do que a consultoria já cadastrou: o modo de preparo e a
 * conservação de cada ficha técnica dizem por quais etapas a preparação passa;
 * a faixa de cada equipamento diz o que ele guarda e qual rotina de medição
 * monitora a etapa; as regras de validade dos produtos entram nos prazos. Para
 * cada etapa saem os perigos, a decisão da árvore (PCC ou PC) com o porquê, os
 * limites da norma vigente na UF e na data, o monitoramento, a ação corretiva,
 * a verificação e o registro. O que falta no cadastro vira pendência com o
 * lugar de corrigir.
 *
 * É proposta: o plano só vale depois que a responsável técnica confere no local,
 * valida e assina. Determinístico — mesma entrada, mesmo plano, mesma
 * [impressao] — e espelhado em site/portal/appcc.js.
 */
data class PlanoAppcc(
    val catalogo: String,
    val unidade: EntradaAppcc.Unidade,
    val data: LocalDate,
    /** Norma paulista aplicada, ou `null` fora de SP. */
    val normaSp: String?,
    val produtos: List<Produto>,
    val familias: List<Familia>,
    val equipamentos: List<Equipamento>,
    val etapas: List<Etapa>,
    val pendencias: List<Pendencia>,
    val avisos: List<String>,
    val registrosGerais: String,
    val revisao: String,
    val mesesDeValidade: Int,
    val fontes: List<CatalogoAppcc.Fonte>,
    /** Resumo do conteúdo (etapas, PCC, preparações, pendências): muda quando o plano muda. */
    val impressao: String
) {
    data class Produto(
        val id: String,
        /** `ficha` ou `produto` (produto do catálogo sem ficha técnica). */
        val tipo: String,
        val nome: String,
        val familia: String,
        val conservacao: String?,
        val servico: String?,
        val alergenicos: List<String>,
        val fatos: List<String>,
        val passosCriticos: List<String>,
        val fluxo: List<String>
    )

    data class Familia(val chave: String, val nome: String, val produtos: List<String>, val fluxo: List<String>)

    data class Equipamento(val id: String, val nome: String, val faixa: String, val uso: String?, val usoRotulo: String?, val turnos: String)

    data class Perigo(val tipo: String, val descricao: String, val alergenico: Boolean) {
        val rotuloDoTipo: String get() = when {
            alergenico -> "Químico (alergênico)"
            tipo == "biologico" -> "Biológico"
            tipo == "quimico" -> "Químico"
            else -> "Físico"
        }
    }

    data class Decisao(val respostas: String, val porque: String)

    data class Limite(val descricao: String, val valor: String, val fonte: String, val url: String, val aPartirDe: String?)

    data class Monitoramento(val oque: String, val como: String, val frequencia: String, val responsavel: String, val noBopra: String)

    data class Etapa(
        val id: String,
        val nome: String,
        val produtos: List<String>,
        val equipamentos: List<String>,
        val medidaDeControle: String,
        val perigos: List<Perigo>,
        val pcc: Boolean,
        val numero: String?,
        val decisao: Decisao,
        val limites: List<Limite>,
        val monitoramento: Monitoramento,
        val acaoCorretiva: String,
        val verificacao: String,
        val registro: String,
        val aConfirmar: List<String>
    ) {
        /** Etapa que entrou pela cozinha (equipamento, secos), sem preparação ligada. */
        val comumACozinha: Boolean get() = produtos.isEmpty()
        val classificacao: String get() = numero ?: "PC"
    }

    /** `dado` falta no cadastro; `conferir` é decisão da RT. `alvoTipo`: unidade, ficha, equipamento ou produto. */
    data class Pendencia(val codigo: String, val tipo: String, val texto: String, val alvoTipo: String, val alvoId: String?)

    val pccs: List<Etapa> get() = etapas.filter { it.pcc }
    val pendenciasDeDados: List<Pendencia> get() = pendencias.filter { it.tipo == "dado" }
    val pendenciasAConferir: List<Pendencia> get() = pendencias.filter { it.tipo == "conferir" }

    companion object {

        /** A partir do cadastro do app: fichas ativas, insumos, equipamentos e produtos da unidade. */
        fun gerar(
            unidade: UnidadeDoCadastro,
            fichas: List<FichaTecnica>,
            equipamentos: List<EquipamentoDoCadastro>,
            produtos: List<ProdutoDoCadastro>,
            insumos: List<InsumoDoCadastro> = emptyList(),
            data: LocalDate,
            fichasArquivadas: Set<String> = emptySet(),
            catalogo: CatalogoAppcc = CatalogoAppcc.padrao
        ): PlanoAppcc = gerar(
            EntradaAppcc(
                unidade = EntradaAppcc.Unidade(unidade.id.valor, unidade.nome, unidade.uf, unidade.segmento.name),
                fichas = fichas.map { f ->
                    EntradaAppcc.Ficha(
                        id = f.id.valor, nome = f.nome, conservacao = f.conservacao.name, validadeEmDias = f.validadeEmDias,
                        passos = f.modoDePreparo.sortedBy { it.ordem }.map { EntradaAppcc.Passo(it.descricao, it.pontoCritico) },
                        ingredientes = f.ingredientes.map { EntradaAppcc.Ingrediente(it.nome, it.insumoId.valor) },
                        ativa = f.id.valor !in fichasArquivadas
                    )
                },
                insumos = insumos.map { i -> EntradaAppcc.Insumo(i.id.valor, i.nome, i.alergenicos.map { it.name }) },
                equipamentos = equipamentos.map { e ->
                    EntradaAppcc.Equipamento(e.id.valor, e.nome, e.faixa.minimo, e.faixa.maximo, e.turnosObrigatorios.sortedBy { it.ordinal }.map { it.name }, e.ativo)
                },
                produtos = produtos.map { p ->
                    EntradaAppcc.Produto(
                        p.id.valor, p.nome, p.fichaTecnicaId?.valor,
                        p.regras.entries.associate { (c, r) -> c.name to EntradaAppcc.Regra(r.quantidade, if (r.unidade == UnidadeDePrazo.DIAS) "DIAS" else "HORAS") },
                        p.ativo
                    )
                }
            ),
            data, catalogo
        )

        fun gerar(entrada: EntradaAppcc, data: LocalDate, catalogo: CatalogoAppcc = CatalogoAppcc.padrao): PlanoAppcc =
            Gerador(entrada, data, catalogo).gerar()

        // ── Utilidades compartilhadas com o portal (mesmo comportamento em appcc.js) ──

        /** Sem acento, minúsculas, só letras e números separados por um espaço. */
        fun normalizar(texto: String): String =
            Normalizer.normalize(texto, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()
                .replace(Regex("[^a-z0-9]+"), " ").trim()

        /** Algum termo aparece no texto já normalizado? `*` no fim do termo casa com o começo da palavra. */
        fun casa(termos: List<String>, normalizado: String): Boolean {
            val palavras = normalizado.split(' ').filter { it.isNotEmpty() }
            return termos.any { termo ->
                val partes = termo.split(' ')
                (0..palavras.size - partes.size).any { i ->
                    partes.indices.all { k ->
                        val p = partes[k]
                        if (p.endsWith("*")) palavras[i + k].startsWith(p.dropLast(1)) else palavras[i + k] == p
                    }
                }
            }
        }

        /** `2`, `-18`, `2,5`: o número como sai no plano (hífen comum, que o PDF imprime). */
        fun numero(v: Double): String =
            if (v == Math.floor(v) && !v.isInfinite()) v.toLong().toString()
            else String.format(java.util.Locale.US, "%.1f", v).replace('.', ',')

        fun faixa(minimo: Double?, maximo: Double?): String = when {
            minimo != null && maximo != null -> "${numero(minimo)} a ${numero(maximo)} °C"
            minimo != null -> "mínimo ${numero(minimo)} °C"
            maximo != null -> "máximo ${numero(maximo)} °C"
            else -> "sem faixa"
        }

        fun dataBr(iso: String): String = iso.split('-').reversed().joinToString("/")

        /** FNV-1a de 32 bits em hexadecimal: o mesmo número no portal e no app. */
        fun fnv1a(texto: String): String {
            var h = 0x811c9dc5.toInt()
            for (b in texto.toByteArray(Charsets.UTF_8)) {
                h = h xor (b.toInt() and 0xff)
                h *= 0x01000193
            }
            return "%08x".format(h)
        }
    }
}

/** O algoritmo, passo a passo como em site/portal/appcc.js (`gerar`). */
private class Gerador(val entrada: EntradaAppcc, val data: LocalDate, val cat: CatalogoAppcc) {

    private val dataIso = data.toString()
    private val uf = entrada.unidade.uf?.trim()?.uppercase()?.takeIf { it.isNotEmpty() }
    private val sp = uf == "SP"
    private val pendencias = mutableListOf<PlanoAppcc.Pendencia>()
    private val ordem = cat.etapas.map { it.id }

    private class Item(
        val id: String,
        val tipo: String,
        /** Ficha com modo de preparo: só ela diz o que vem depois de cada etapa (P4). */
        val preparoConhecido: Boolean,
        val nome: String,
        val familia: String,
        val conservacao: String?,
        val servico: String?,
        val alergenicos: List<String>,
        val fatos: List<String>,
        val passosCriticos: List<String>,
        val fluxo: List<String>
    )

    private fun pendencia(codigo: String, tipo: String, texto: String, alvoTipo: String, alvoId: String?) {
        pendencias += PlanoAppcc.Pendencia(codigo, tipo, texto, alvoTipo, alvoId)
    }

    private fun aplicarRegras(flags: Map<String, Any?>): Set<String> {
        val etapas = LinkedHashSet<String>()
        for (regra in cat.regras) {
            val vale = regra.quando.all { (chave, esperado) ->
                if (chave == "conservacao") (esperado as List<*>).contains(flags["conservacao"]) else flags[chave] == esperado
            }
            if (vale) etapas += regra.incluir
        }
        return etapas
    }

    private fun ordenar(ids: Collection<String>): List<String> {
        val lista = ordem.filter { it in ids }.toMutableList()
        val i = lista.indexOf("resfriamento")
        if (i >= 0) {
            val mover = cat.depoisDoResfriamento.filter { it in lista }
            lista.removeAll(mover)
            lista.addAll(lista.indexOf("resfriamento") + 1, mover)
        }
        return lista
    }

    private fun rotuloConservacao(c: String): String = when (c) {
        "CONGELADO" -> "congelada"
        "RESFRIADO" -> "resfriada"
        "AMBIENTE" -> "em temperatura ambiente"
        "DESCONGELAMENTO" -> "em descongelamento"
        else -> c.lowercase()
    }

    private fun ordenarAlergenicos(codigos: Collection<String>): List<String> {
        val conhecidos = cat.alergenicos.keys.filter { it in codigos }
        val outros = codigos.filter { it !in cat.alergenicos }.distinct()
        return (conhecidos + outros).map { cat.alergenicos[it] ?: it.lowercase() }
    }

    private fun familia(coccao: Boolean, resfriamento: Boolean, quente: Boolean, frio: Boolean, hortifrutiCru: Boolean): String {
        val chave = when {
            coccao && resfriamento && quente -> "COZIDA_REAQUECIDA"
            coccao && quente -> "COZIDA_QUENTE"
            coccao && frio -> "COZIDA_FRIA"
            coccao -> "COZIDA_GUARDADA"
            hortifrutiCru -> "CRUA_HORTIFRUTI"
            frio -> "PRONTA_FRIA"
            else -> "ARMAZENADA"
        }
        return chave
    }

    private fun normaAplicavel(id: String): Boolean {
        val n = cat.normas.getValue(id)
        if (n.ambito == "federal") return true
        return sp && (n.vigenteAte == null || dataIso <= n.vigenteAte)
    }

    fun gerar(): PlanoAppcc {
        val un = entrada.unidade
        if (uf == null) pendencia("UNIDADE_SEM_UF", "dado", "Informe a UF de «${un.nome}»: sem ela o plano usa só os limites federais.", "unidade", un.id)

        val fichas = entrada.fichas.filter { it.ativa }
        if (fichas.isEmpty()) pendencia(
            "SEM_FICHAS", "dado",
            "Nenhuma ficha técnica ativa nesta unidade. O plano traz só as etapas comuns à cozinha; cadastre as fichas para montar o fluxo de cada preparação.",
            "ficha", null
        )
        val insumos = entrada.insumos.associateBy { it.id }
        val palavras = cat.palavras
        val itens = mutableListOf<Item>()

        for (f in fichas) {
            val preparo = PlanoAppcc.normalizar(f.passos.joinToString(" ") { it.descricao })
            val ingredientes = PlanoAppcc.normalizar(f.ingredientes.joinToString(" ") { it.nome })
            val coccao = PlanoAppcc.casa(palavras.getValue("coccao"), preparo)
            val resfrTexto = PlanoAppcc.casa(palavras.getValue("resfriamento"), preparo)
            val quenteTexto = PlanoAppcc.casa(palavras.getValue("servidoQuente"), preparo)
            val frioTexto = PlanoAppcc.casa(palavras.getValue("servidoFrio"), preparo)
            val higTexto = PlanoAppcc.casa(palavras.getValue("higienizacao"), preparo)
            val temHortifruti = PlanoAppcc.casa(palavras.getValue("hortifruti"), ingredientes)
            val conservacao = f.conservacao
            var quente = quenteTexto
            var frio = frioTexto
            var deduzido: String? = null
            if (!quenteTexto && !frioTexto) {
                if (coccao) { quente = true; deduzido = "quente" }
                else if (conservacao == "RESFRIADO") { frio = true; deduzido = "frio" }
            }
            val guardadaFria = conservacao in setOf("RESFRIADO", "CONGELADO", "DESCONGELAMENTO")
            val resfriamento = resfrTexto || (coccao && guardadaFria) || (coccao && frio)
            val hortifrutiCru = higTexto || (!coccao && temHortifruti)

            val codigos = f.ingredientes.mapNotNull { it.insumoId?.let(insumos::get) }.flatMap { it.alergenicos }
            val semInsumo = f.ingredientes.count { it.insumoId == null || it.insumoId !in insumos }

            if (f.passos.isEmpty()) pendencia(
                "FICHA_SEM_MODO_DE_PREPARO", "dado",
                "«${f.nome}» não tem modo de preparo: as etapas saíram só da conservação. Descreva o preparo para o plano incluir cocção, resfriamento e serviço.",
                "ficha", f.id
            )
            if (semInsumo > 0) pendencia(
                "INGREDIENTE_SEM_INSUMO", "dado",
                "«${f.nome}» tem ${if (semInsumo == 1) "1 ingrediente" else "$semInsumo ingredientes"} sem insumo cadastrado; os alergênicos podem estar incompletos.",
                "ficha", f.id
            )
            if (deduzido != null) pendencia(
                "SERVICO_DEDUZIDO", "conferir",
                "«${f.nome}»: o serviço $deduzido foi deduzido ${if (deduzido == "quente") "da cocção" else "da conservação"}. Escreva «servir quente» ou «servir frio» no modo de preparo para confirmar.",
                "ficha", f.id
            )
            if (conservacao == "RESFRIADO" && f.validadeEmDias != null) {
                val limite = if (sp && coccao) cat.resfriadoDiasSpPosCoccao else cat.resfriadoDiasFederal
                val fonte = if (sp && coccao) cat.fonteValidadeSp else cat.fonteValidadeFederal
                if (f.validadeEmDias > limite) pendencia(
                    "VALIDADE_ACIMA_DO_LIMITE", "conferir",
                    "«${f.nome}»: validade de ${f.validadeEmDias} dias resfriada passa do limite de $limite dias ($fonte). Confirme o prazo.",
                    "ficha", f.id
                )
            }

            val flags = mapOf(
                "conservacao" to conservacao, "coccao" to coccao, "resfriamento" to resfriamento,
                "servidoQuente" to quente, "servidoFrio" to frio, "hortifrutiCru" to hortifrutiCru
            )
            val fatos = buildList {
                add(if (coccao) "Cocção encontrada no modo de preparo." else if (f.passos.isEmpty()) "Sem modo de preparo cadastrado." else "Sem cocção no modo de preparo.")
                add(if (conservacao != null) "Guardada ${rotuloConservacao(conservacao)}, conforme a ficha." else "Ficha sem forma de conservação.")
                if (resfriamento) add(
                    when {
                        resfrTexto -> "Resfriamento citado no modo de preparo."
                        coccao && guardadaFria -> "Resfriamento deduzido: cozida e guardada ${rotuloConservacao(conservacao!!)}."
                        else -> "Resfriamento deduzido: cozida e servida fria."
                    }
                )
                when {
                    quenteTexto && frioTexto -> add("Servida quente e fria, conforme o modo de preparo.")
                    quenteTexto -> add("Servida quente, conforme o modo de preparo.")
                    frioTexto -> add("Servida fria, conforme o modo de preparo.")
                    deduzido == "quente" -> add("Servida quente, deduzido da cocção: confirme.")
                    deduzido == "frio" -> add("Servida fria, deduzido da conservação: confirme.")
                }
                if (hortifrutiCru) add(if (higTexto) "Higienização citada no modo de preparo." else "Hortifrúti cru entre os ingredientes.")
            }
            itens += Item(
                id = f.id, tipo = "ficha", preparoConhecido = f.passos.isNotEmpty(), nome = f.nome,
                familia = familia(coccao, resfriamento, quente, frio, hortifrutiCru),
                conservacao = conservacao,
                servico = when { quente && frio -> "quente e frio"; quente -> "quente"; frio -> "frio"; else -> null },
                alergenicos = ordenarAlergenicos(codigos),
                fatos = fatos,
                passosCriticos = f.passos.filter { it.critico }.map { it.descricao },
                fluxo = ordenar(aplicarRegras(flags))
            )
        }

        val idsDeFicha = fichas.map { it.id }.toSet()
        val conservacoes = listOf("CONGELADO", "RESFRIADO", "AMBIENTE", "DESCONGELAMENTO")
        for (p in entrada.produtos.filter { it.ativo }) {
            if (p.regras.isEmpty()) pendencia("PRODUTO_SEM_REGRA", "dado", "«${p.nome}» não tem regra de validade cadastrada.", "produto", p.id)
            val resfriado = p.regras["RESFRIADO"]
            if (resfriado != null && resfriado.unidade == "DIAS" && resfriado.quantidade > cat.resfriadoDiasFederal) pendencia(
                "VALIDADE_ACIMA_DO_LIMITE", "conferir",
                "«${p.nome}»: regra de ${resfriado.quantidade} dias resfriado passa do limite de ${cat.resfriadoDiasFederal} dias para preparado a 4 °C (${cat.fonteValidadeFederal}). Confirme se o prazo vem do fabricante.",
                "produto", p.id
            )
            if (p.fichaId != null && p.fichaId in idsDeFicha) continue
            val presentes = conservacoes.filter { it in p.regras }
            if (presentes.isEmpty()) continue
            val etapas = LinkedHashSet<String>()
            presentes.forEach { c ->
                etapas += aplicarRegras(mapOf("conservacao" to c, "coccao" to false, "resfriamento" to false, "servidoQuente" to false, "servidoFrio" to false, "hortifrutiCru" to false))
            }
            itens += Item(
                id = p.id, tipo = "produto", preparoConhecido = false, nome = p.nome, familia = "ARMAZENADA", conservacao = presentes.first(), servico = null,
                alergenicos = emptyList(),
                fatos = listOf("Sem ficha técnica: etapas pela regra de validade (${presentes.joinToString(", ") { rotuloConservacao(it) }})."),
                passosCriticos = emptyList(), fluxo = ordenar(etapas)
            )
        }

        // Equipamentos: o uso sai da faixa (e do nome, para balcão de exposição).
        data class EqClassificado(val e: EntradaAppcc.Equipamento, val uso: CatalogoAppcc.UsoDeEquipamento?)
        val classificados = entrada.equipamentos.filter { it.ativo }.map { e ->
            val faixa = PlanoAppcc.faixa(e.minimo, e.maximo)
            if (e.minimo == null && e.maximo == null) {
                pendencia("EQUIPAMENTO_SEM_FAIXA", "dado", "«${e.nome}» não tem faixa de temperatura. Informe o mínimo e o máximo para ele entrar no monitoramento.", "equipamento", e.id)
                return@map EqClassificado(e, null)
            }
            val nome = PlanoAppcc.normalizar(e.nome)
            val uso = cat.usos.firstOrNull { u ->
                (u.maximoAte == null || (e.maximo != null && e.maximo <= u.maximoAte)) &&
                    (u.minimoDe == null || (e.minimo != null && e.minimo >= u.minimoDe)) &&
                    (u.nomes.isEmpty() || PlanoAppcc.casa(u.nomes, nome))
            }
            if (uso == null) {
                pendencia("EQUIPAMENTO_FAIXA_INDEFINIDA", "dado", "A faixa de «${e.nome}» ($faixa) não indica se é refrigeração, congelamento ou manutenção a quente. Revise o mínimo e o máximo.", "equipamento", e.id)
            } else if (normaAplicavel(uso.limite.norma)) {
                val l = uso.limite
                val fora = if (l.tipo == "maximo") e.maximo == null || e.maximo > l.valor else e.minimo == null || e.minimo < l.valor
                if (fora) pendencia("FAIXA_FORA_DO_LIMITE", "conferir", "A faixa de «${e.nome}» ($faixa) não cumpre o limite de ${l.texto}. Revise a faixa ou confirme o uso do equipamento.", "equipamento", e.id)
            }
            EqClassificado(e, uso)
        }

        val incluidas = LinkedHashSet<String>()
        itens.forEach { incluidas += it.fluxo }
        classificados.forEach { c -> c.uso?.let { incluidas += it.etapas } }
        incluidas += cat.sempre
        if (un.segmento?.uppercase() in cat.transporteNosSegmentos) {
            incluidas += "transporte"
            pendencia("TRANSPORTE_DEDUZIDO", "conferir", "«${un.nome}» é de catering: o plano incluiu o transporte de refeições. Confirme com a cozinha.", "unidade", un.id)
        }

        val turnosRotulo = mapOf("MANHA" to "manhã", "TARDE" to "tarde", "NOITE" to "noite")
        fun juntarE(lista: List<String>): String = if (lista.size <= 1) lista.joinToString("") else lista.dropLast(1).joinToString(", ") + " e " + lista.last()
        val equipamentos = classificados.map { c ->
            PlanoAppcc.Equipamento(c.e.id, c.e.nome, PlanoAppcc.faixa(c.e.minimo, c.e.maximo), c.uso?.uso, c.uso?.rotulo, juntarE(c.e.turnos.map { turnosRotulo[it] ?: it.lowercase() }))
        }

        val todosAlergenicos = itens.flatMap { it.alergenicos }
        val usosSemEquipamentoAvisados = mutableSetOf<String>()
        var numero = 0
        val etapas = ordem.filter { it in incluidas }.map { id ->
            val e = cat.etapa(id)
            val naEtapa = itens.filter { id in it.fluxo }
            val eqs = if (e.equipamento == null) emptyList() else equipamentos.filter { it.uso == e.equipamento }

            // Árvore decisória (Codex): P1 é sempre sim nestas etapas, que têm medida de controle.
            val a = e.arvore
            val (pcc, respostas) = when {
                !a.significativo -> false to "Perigo controlado pelos pré-requisitos (Boas Práticas e POP): não é PCC."
                a.p2 == true -> true to "P1 sim: há medida de controle. P2 sim: a etapa foi feita para eliminar ou reduzir o perigo a nível aceitável."
                a.p3 == false -> false to "P1 sim. P2 não. P3 não: o perigo não chega a nível inaceitável nesta etapa."
                a.p4 == false -> true to "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 não: nenhuma etapa seguinte elimina o perigo."
                a.p4 == "etapaSeguinte" -> {
                    // Só conta quem tem modo de preparo: sem ele não se sabe o que vem depois.
                    val comFicha = naEtapa.filter { it.preparoConhecido }
                    val semEliminacao = comFicha.filter { item ->
                        val i = item.fluxo.indexOf(id)
                        item.fluxo.drop(i + 1).none { it in cat.etapasQueEliminam }
                    }
                    when {
                        comFicha.isEmpty() -> false to "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim, presumido: nenhuma ficha com modo de preparo mostra o que vem depois desta etapa; confirme."
                        semEliminacao.isEmpty() -> false to "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim: uma etapa seguinte (cocção, reaquecimento ou higienização) elimina ou reduz o perigo."
                        else -> true to "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 não para ${semEliminacao.joinToString(", ") { it.nome }}: nenhuma etapa seguinte elimina o perigo."
                    }
                }
                else -> false to "P1 sim. P2 não. P3 sim: o perigo pode aumentar. P4 sim: uma etapa seguinte elimina ou reduz o perigo."
            }

            val alergenicos = if (naEtapa.isEmpty()) todosAlergenicos else naEtapa.flatMap { it.alergenicos }
            val rotulos = cat.alergenicos.values.filter { it in alergenicos } + alergenicos.filter { it !in cat.alergenicos.values }.distinct()
            val perigos = e.perigos.map { p ->
                val descricao = if (p.alergenico && rotulos.isNotEmpty()) "${p.descricao} Nesta unidade: ${rotulos.joinToString(", ")}." else p.descricao
                PlanoAppcc.Perigo(p.tipo, descricao, p.alergenico)
            }

            val limites = e.limites.filter { normaAplicavel(it.norma) }.map { l ->
                val n = cat.normas.getValue(l.norma)
                PlanoAppcc.Limite(
                    l.descricao, l.valor, n.citacao + l.fonte, n.url,
                    n.vigenteDe?.takeIf { dataIso < it }?.let(PlanoAppcc::dataBr)
                )
            }

            val noBopra = if (eqs.isNotEmpty()) {
                "Medição de temperatura no Bopra: " + eqs.joinToString("; ") { q -> "${q.nome} (${q.faixa}${if (q.turnos.isNotEmpty()) "; ${q.turnos}" else ""})" } + "."
            } else {
                if (e.equipamento != null && usosSemEquipamentoAvisados.add(e.equipamento)) {
                    val rotulo = cat.usos.first { it.uso == e.equipamento }.rotulo.lowercase()
                    pendencia("SEM_EQUIPAMENTO_PARA_ETAPA", "dado", "O plano tem «${e.nome}», mas nenhum equipamento de $rotulo está cadastrado. Cadastre-o em Temperaturas para a medição entrar na rotina.", "equipamento", null)
                }
                e.noBopra
            }
            val m = e.monitoramento
            if (pcc) numero++
            PlanoAppcc.Etapa(
                id = id, nome = e.nome, produtos = naEtapa.map { it.nome }, equipamentos = eqs.map { it.nome },
                medidaDeControle = e.medidaDeControle, perigos = perigos, pcc = pcc, numero = if (pcc) "PCC $numero" else null,
                decisao = PlanoAppcc.Decisao(respostas, e.porque), limites = limites,
                monitoramento = PlanoAppcc.Monitoramento(m.oque, m.como, m.frequencia, m.responsavel, noBopra),
                acaoCorretiva = e.acaoCorretiva, verificacao = e.verificacao, registro = e.registro, aConfirmar = e.aConfirmar
            )
        }

        val nomesDeFamilia = cat.familias.associate { it.chave to it.nome }
        val familias = cat.familias.mapNotNull { f ->
            val membros = itens.filter { it.familia == f.chave }
            if (membros.isEmpty()) null else PlanoAppcc.Familia(f.chave, f.nome, membros.map { it.nome }, ordenar(membros.flatMap { it.fluxo }.toSet()))
        }
        val produtos = itens.map {
            PlanoAppcc.Produto(it.id, it.tipo, it.nome, nomesDeFamilia.getValue(it.familia), it.conservacao, it.servico, it.alergenicos, it.fatos, it.passosCriticos, it.fluxo)
        }

        val ordenadas = pendencias.filter { it.tipo == "dado" } + pendencias.filter { it.tipo == "conferir" }
        val cvs5 = cat.normas["CVS5"]
        val cvs3 = cat.normas["CVS3"]
        val normaSp = if (!sp || cvs3?.vigenteDe == null) null
        else if (dataIso < cvs3.vigenteDe) "Portaria CVS 5/2013, até ${cvs5?.vigenteAte?.let(PlanoAppcc::dataBr) ?: ""}; a CVS 3/2026 passa a valer em ${PlanoAppcc.dataBr(cvs3.vigenteDe)}"
        else "Portaria CVS 3/2026, desde ${PlanoAppcc.dataBr(cvs3.vigenteDe)}"

        val canonico = buildString {
            append(cat.versao).append('|').append(un.id).append('|').append(uf ?: "").append('|')
            append(etapas.joinToString(";") { "${it.id}${if (it.pcc) "*" else ""}[${it.produtos.joinToString(",")}]{${it.equipamentos.joinToString(",")}}" })
            append('|')
            append(ordenadas.joinToString(";") { "${it.codigo}:${it.alvoId ?: ""}" })
        }

        return PlanoAppcc(
            catalogo = cat.versao, unidade = un, data = data, normaSp = normaSp,
            produtos = produtos, familias = familias, equipamentos = equipamentos, etapas = etapas, pendencias = ordenadas,
            avisos = cat.avisos, registrosGerais = cat.registrosGerais, revisao = cat.revisao, mesesDeValidade = cat.mesesDeValidade,
            fontes = cat.fontes, impressao = PlanoAppcc.fnv1a(canonico)
        )
    }
}
