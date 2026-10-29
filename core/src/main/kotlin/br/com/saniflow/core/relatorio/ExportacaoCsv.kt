package br.com.saniflow.core.relatorio

import java.io.ByteArrayOutputStream
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Exportação CSV de todos os registros (docs/plano-ondas-1-4.md, item 4).
 *
 * As regras valem para o app e para o portal: o portal repete cada uma em
 * `site/portal/exportacao.js`, e os casos de
 * `core/src/test/resources/exportacao-csv-casos.json` são conferidos dos dois
 * lados (ExportacaoCsvTest.kt e api/test/exportacao-csv.test.js). Mudou aqui,
 * muda lá, ou um dos dois testes quebra.
 *
 * O arquivo é feito para abrir certo no Excel em português: UTF-8 com BOM,
 * ponto e vírgula, vírgula decimal, datas dd/mm/aaaa hh:mm no horário de
 * Brasília e proteção contra fórmula (a mesma do `downloadCsv` do portal,
 * mais tabulação e retorno de carro no início).
 */
object PlanilhaCsv {
    val FUSO: ZoneId = ZoneId.of("America/Sao_Paulo")
    const val BOM = "﻿"
    const val SEPARADOR = ";"
    const val FIM_DE_LINHA = "\r\n"

    private val NUMERO = Regex("^-?\\d+(?:[.,]\\d+)?$")
    private val FORMULA = Regex("^[\\s\\u00A0]*[=+@-]")
    private val CONTROLE_INICIAL = Regex("^[\\t\\r]")
    private val DATA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm")
    private val DATA = DateTimeFormatter.ofPattern("dd/MM/yyyy")

    /**
     * Uma célula, sempre entre aspas. Número (`-18,5`, `3.2`) passa como está;
     * texto que começa com `=`, `+`, `-` ou `@` (mesmo depois de espaços), ou
     * com tabulação ou retorno de carro, ganha um apóstrofo na frente para o
     * Excel não executar fórmula.
     */
    fun celula(valor: String?): String {
        var texto = valor.orEmpty()
        val numerico = NUMERO.matches(texto)
        if (!numerico && (FORMULA.containsMatchIn(texto) || CONTROLE_INICIAL.containsMatchIn(texto))) texto = "'$texto"
        return "\"" + texto.replace("\"", "\"\"") + "\""
    }

    fun linha(celulas: List<String?>): String = celulas.joinToString(SEPARADOR) { celula(it) }

    /** Arquivo inteiro: BOM, cabeçalho, uma linha por registro, CRLF no fim de cada linha. */
    fun arquivo(cabecalho: List<String>, linhas: List<List<String?>>): String =
        BOM + (listOf(cabecalho) + linhas).joinToString("") { linha(it) + FIM_DE_LINHA }

    /**
     * Número com vírgula decimal e sem separador de milhar. Arredonda o valor
     * exato do `Double` meio para cima, como o `toFixed` do JavaScript.
     */
    fun numero(valor: Double?, casas: Int = 1): String {
        if (valor == null || valor.isNaN() || valor.isInfinite()) return ""
        val texto = BigDecimal(valor).setScale(casas, RoundingMode.HALF_UP).toPlainString().replace('.', ',')
        return if (Regex("^-0(,0+)?$").matches(texto)) texto.removePrefix("-") else texto
    }

    fun inteiro(valor: Number?): String = valor?.toLong()?.toString().orEmpty()

    fun dataHora(instante: Instant?): String = instante?.atZone(FUSO)?.format(DATA_HORA).orEmpty()

    /** Data e hora locais já no horário da unidade (lote, compromisso). */
    fun dataHora(local: LocalDateTime?): String = local?.format(DATA_HORA).orEmpty()

    fun data(dia: LocalDate?): String = dia?.format(DATA).orEmpty()

    fun data(instante: Instant?): String = instante?.atZone(FUSO)?.toLocalDate()?.format(DATA).orEmpty()

    fun simOuNao(valor: Boolean): String = if (valor) "Sim" else "Não"
}

/** As áreas da exportação, com o nome do arquivo dentro do .zip e as colunas na ordem. */
enum class AreaDaExportacao(val arquivo: String, val titulo: String, val colunas: List<String>) {
    TEMPERATURAS(
        "temperaturas.csv", "Temperaturas",
        listOf(
            "Registro", "Unidade", "Id da unidade", "Equipamento", "Id do equipamento", "Data e hora",
            "Leitura (°C)", "Mínimo (°C)", "Máximo (°C)", "Resultado", "Responsável pela leitura",
            "Ação corretiva", "Responsável pela ação", "Ação registrada em"
        )
    ),
    RESFRIAMENTOS(
        "resfriamentos.csv", "Resfriamentos",
        listOf(
            "Registro", "Unidade", "Id da unidade", "Produto", "Lote", "Id do lote", "Início",
            "Temperatura inicial (°C)", "Temperatura alvo (°C)", "Limite (h)", "Última temperatura (°C)",
            "Concluído em", "Situação", "Responsável", "Leituras"
        )
    ),
    LOTES(
        "lotes-e-baixas.csv", "Lotes e baixas",
        listOf(
            "Registro", "Código do lote", "Unidade", "Id da unidade", "Produto", "Preparo", "Validade",
            "Quantidade", "Responsável", "Situação", "Baixa em", "Motivo da baixa", "Conta como perda",
            "Quantidade baixada", "Medida", "Responsável pela baixa", "Observação da baixa"
        )
    ),
    VISITAS(
        "visitas.csv", "Visitas",
        listOf(
            "Registro", "Unidade", "Id da unidade", "Modelo", "Iniciada em", "Responsável", "Situação",
            "Nota (%)", "Itens respondidos", "Não conformes"
        )
    ),
    NAO_CONFORMIDADES(
        "nao-conformidades.csv", "Não conformidades e ações corretivas",
        listOf(
            "Registro", "Unidade", "Id da unidade", "Descrição", "Seção", "Gravidade", "Aberta em",
            "Responsável", "Prazo", "Situação", "Ação corretiva", "Execução", "Execução registrada em",
            "Resultado da eficácia", "Verificação", "Verificação registrada em",
            // 5W2H (G17) depois das colunas que já existiam: quem lê por posição não quebra.
            "Por quê (causa raiz)", "Onde", "Como", "Custo estimado (R$)", "Visita de origem"
        )
    ),
    DOCUMENTOS(
        "documentos.csv", "Documentos",
        listOf(
            "Registro", "Unidade", "Id da unidade", "Título", "Tipo", "Versão", "Emitido em", "Vence em",
            "Situação", "Substitui o registro", "Arquivo PDF"
        )
    ),
    AGENDA(
        "agenda.csv", "Agenda",
        listOf(
            "Registro", "Unidade", "Id da unidade", "Data e hora", "Duração (min)", "Tipo", "Compromisso",
            "Profissional", "Situação"
        )
    );

    companion object {
        /** Coluna de custo das baixas: só para quem vê custo (RT e nutricionista). */
        const val COLUNA_DE_CUSTO = "Custo registrado (R$)"

        /** Colunas da ação corretiva; somem para quem não vê o plano de ação. */
        val COLUNAS_DA_ACAO = listOf(
            "Ação corretiva", "Execução", "Execução registrada em", "Resultado da eficácia",
            "Verificação", "Verificação registrada em", "Por quê (causa raiz)", "Onde", "Como", COLUNA_CUSTO_DA_ACAO
        )

        /** Custo estimado da ação (G17): campo financeiro, só para quem vê custo, como [COLUNA_DE_CUSTO]. */
        const val COLUNA_CUSTO_DA_ACAO = "Custo estimado (R$)"
    }
}

/** Rótulos legíveis dos códigos gravados; os mesmos que o portal recebe do servidor. */
object RotulosDaExportacao {
    /** Igual ao `portalStatus` de api/src/server.js. */
    fun situacaoDaVisita(codigo: String?): String = when (codigo.orEmpty().uppercase()) {
        "ENCERRADA", "SINCRONIZADA", "CONCLUIDA", "CONCLUÍDA" -> "Concluído"
        "EM_ANDAMENTO", "EM ANDAMENTO" -> "Em andamento"
        "ABERTA", "PENDENTE", "RASCUNHO" -> "Pendente"
        else -> codigo?.takeIf(String::isNotBlank) ?: "Sem informação"
    }

    /** Situação da ação da não conformidade; sem situação gravada vale o fechamento. */
    fun situacaoDaNaoConformidade(situacaoAcao: String?, fechada: Boolean): String =
        when (situacaoAcao.orEmpty().uppercase()) {
            "PENDENTE" -> "Pendente"
            "EM_ANDAMENTO" -> "Em andamento"
            "EM_VERIFICACAO" -> "Em verificação"
            "CONCLUIDA" -> "Concluída"
            else -> if (fechada) "Concluída" else "Pendente"
        }

    fun gravidade(codigo: String?): String = when (codigo.orEmpty().uppercase()) {
        "ALTA" -> "Alta"
        "MEDIA" -> "Média"
        "BAIXA" -> "Baixa"
        else -> "Sem classificação"
    }

    fun eficacia(codigo: String?): String = when (codigo.orEmpty().uppercase()) {
        "EFICAZ" -> "Eficaz"
        "NAO_EFICAZ" -> "Não eficaz"
        "" -> ""
        else -> codigo.orEmpty()
    }

    /** `dentroDaFaixa` gravado na leitura (o servidor confere, T1). */
    fun resultadoDaTemperatura(dentroDaFaixa: Boolean?): String = when (dentroDaFaixa) {
        true -> "Dentro da faixa"
        false -> "Fora da faixa"
        null -> "Sem avaliação"
    }

    /** Igual ao `projectLotDates` de api/src/lot-dates.js. */
    fun situacaoDoLote(baixado: Boolean, vence: LocalDate?, hoje: LocalDate): String {
        if (baixado) return "Baixado"
        vence ?: return "Sem validade"
        val dias = ChronoUnit.DAYS.between(hoje, vence)
        return when {
            dias < 0 -> "Vencido"
            dias == 0L -> "Vence hoje"
            dias == 1L -> "Vence em 1 dia"
            else -> "No prazo"
        }
    }

    /** Igual à situação dos documentos no snapshot do portal (api/src/server.js). */
    fun situacaoDoDocumento(vence: LocalDate?, hoje: LocalDate, substituido: Boolean): String {
        if (substituido) return "Versão anterior"
        vence ?: return "Sem vencimento"
        val dias = ChronoUnit.DAYS.between(hoje, vence)
        return when {
            dias < 0 -> "Vencido"
            dias == 0L -> "Renovar hoje"
            dias <= 30 -> "Renovar em $dias dias"
            else -> "Vigente"
        }
    }

    /** Iguais aos do snapshot do portal (api/src/server.js, compromissos). */
    fun tipoDeCompromisso(codigo: String?): String = when (codigo.orEmpty().uppercase()) {
        "VISITA_TECNICA" -> "Visita técnica"
        "REINSPECAO" -> "Reinspeção"
        "TREINAMENTO" -> "Treinamento"
        "IMPLANTACAO" -> "Implantação"
        "" -> "Visita técnica"
        else -> codigo.orEmpty()
    }

    fun situacaoDoCompromisso(codigo: String?): String = when (codigo.orEmpty().uppercase()) {
        "AGENDADA" -> "Agendada"
        "CONFIRMADA" -> "Confirmada"
        "CONCLUIDA" -> "Concluída"
        "CANCELADA" -> "Cancelada"
        else -> "Sem situação"
    }

    val MOTIVOS_DE_BAIXA = mapOf(
        "CONSUMO" to "Consumo",
        "TRANSFERENCIA" to "Transferência para outra unidade",
        "DESCARTE_VENCIMENTO" to "Descarte por vencimento",
        "DESCARTE_AVARIA" to "Descarte por avaria",
        "DESCARTE_TEMPERATURA" to "Descarte por desvio de temperatura",
        "DEVOLUCAO" to "Devolução ao fornecedor",
        "RECOLHIMENTO" to "Recolhimento (recall)"
    )

    fun motivoDaBaixa(codigo: String?): String =
        codigo?.let { MOTIVOS_DE_BAIXA[it.uppercase()] ?: "Motivo não reconhecido" }.orEmpty()

    fun contaComoPerda(codigo: String?): Boolean =
        codigo.orEmpty().uppercase() in setOf("DESCARTE_VENCIMENTO", "DESCARTE_AVARIA", "DESCARTE_TEMPERATURA", "RECOLHIMENTO")
}

/**
 * Pacote .zip com uma planilha por área e o LEIA-ME. Sem compressão: CSV de
 * registros é pequeno, e o arquivo abre em qualquer descompactador.
 */
object PacoteDeExportacao {
    fun zip(arquivos: List<Pair<String, ByteArray>>, em: Instant = Instant.now()): ByteArray {
        val saida = ByteArrayOutputStream()
        ZipOutputStream(saida, Charsets.UTF_8).use { zip ->
            zip.setMethod(ZipOutputStream.STORED)
            for ((nome, bytes) in arquivos) {
                val crc = CRC32().apply { update(bytes) }
                zip.putNextEntry(ZipEntry(nome).apply {
                    method = ZipEntry.STORED
                    size = bytes.size.toLong()
                    compressedSize = bytes.size.toLong()
                    this.crc = crc.value
                    time = em.toEpochMilli()
                })
                zip.write(bytes)
                zip.closeEntry()
            }
        }
        return saida.toByteArray()
    }

    /** Texto do LEIA-ME, igual ao do portal. */
    fun leiaMe(
        organizacao: String,
        unidade: String,
        periodo: String,
        geradoEm: Instant,
        geradoPor: String,
        contagem: List<Pair<AreaDaExportacao, Int>>,
        demonstracao: Boolean
    ): String = buildString {
        val fim = PlanilhaCsv.FIM_DE_LINHA
        append(PlanilhaCsv.BOM)
        append("Exportação de registros do Bopra").append(fim)
        if (demonstracao) append("DADOS ILUSTRATIVOS DA DEMONSTRAÇÃO. Não são registros reais.").append(fim)
        append(fim)
        if (organizacao.isNotBlank()) append("Organização: ").append(organizacao).append(fim)
        append("Unidade: ").append(unidade).append(fim)
        append("Período: ").append(periodo).append(fim)
        append("Gerado em: ").append(PlanilhaCsv.dataHora(geradoEm)).append(" por ").append(geradoPor).append(fim)
        append(fim)
        append("Arquivos:").append(fim)
        for ((area, total) in contagem) {
            append("- ").append(area.arquivo).append(": ").append(area.titulo).append(", ")
                .append(total).append(if (total == 1) " registro" else " registros").append(fim)
        }
        append(fim)
        append("Como ler:").append(fim)
        append("- Separador ponto e vírgula e codificação UTF-8: abre direto no Excel e no Google Planilhas.").append(fim)
        append("- Datas e horas no horário de Brasília (America/Sao_Paulo), no formato dd/mm/aaaa hh:mm.").append(fim)
        append("- Números com vírgula decimal. Temperaturas em °C.").append(fim)
        append("- A coluna \"Registro\" é o identificador do registro no Bopra; use-a para achar o registro original.").append(fim)
        append("- Documentos saem todos, com emissão e validade. Os outros arquivos trazem os registros do período.").append(fim)
        append("- Texto que começa com =, +, - ou @ ganha um apóstrofo na frente, para a planilha não executar fórmula.").append(fim)
    }
}
