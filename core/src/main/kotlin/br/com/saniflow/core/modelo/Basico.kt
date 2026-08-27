package br.com.saniflow.core.modelo

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime

/**
 * Tipos de base do domínio Saniflow.
 *
 * Regra geral do produto: todo registro guarda autor, data, hora e — quando o
 * aparelho permite — localização. Correção nunca sobrescreve: entra como versão
 * nova e a anterior fica preservada. Ver [br.com.saniflow.core.sync.Trilha].
 */

/** Identificador estável, gerado no aparelho para funcionar sem sinal. */
@JvmInline
value class Id(val valor: String) {
    override fun toString(): String = valor

    companion object {
        /** Gera um identificador local. O servidor aceita o id do aparelho como chave. */
        fun novo(): Id = Id(java.util.UUID.randomUUID().toString())
    }
}

/**
 * Perfil de acesso.
 *
 * São dois perfis de trabalho e um de leitura. A nutricionista é quem vai à
 * unidade: conduz a inspeção, cumpre a agenda, responde o checklist e abre
 * unidade nova dentro do que o plano contratado permite. O estabelecimento é
 * quem toca a cozinha todo dia: imprime etiqueta, cadastra produto e
 * equipamento e recebe a não conformidade apontada na visita. O portal do
 * cliente só lê.
 *
 * A divisão não é hierarquia, é responsabilidade. Quem aponta a não
 * conformidade não é quem a encerra: encerrar é atestar que o problema saiu da
 * cozinha, e atestar o próprio trabalho é como um apontamento vira "resolvido"
 * sem ninguém ter voltado lá.
 */
enum class Perfil(val rotulo: String) {
    NUTRICIONISTA("Nutricionista"),
    ESTABELECIMENTO("Estabelecimento"),
    CLIENTE("Portal do cliente");

    /** Quem conduz visita técnica, responde o roteiro e assina o relatório. */
    val conduzVisita: Boolean get() = this == NUTRICIONISTA

    /** Quem enxerga custo de insumo e margem. */
    val veCusto: Boolean get() = this == NUTRICIONISTA

    /** Quem abre unidade nova — dentro do teto do plano, ver [br.com.saniflow.core.acesso.Plano]. */
    val cadastraUnidade: Boolean get() = this == NUTRICIONISTA

    /**
     * Quem cria e altera produto, equipamento e a regra de validade.
     *
     * A regra de validade é o que sai impresso na etiqueta e o que a
     * fiscalização lê, e por muito tempo ela ficou só com a responsável
     * técnica. O estabelecimento entra aqui porque é ele quem conhece o próprio
     * cardápio: manter o cadastro trancado do lado de fora fazia a cozinha
     * etiquetar no produto errado enquanto esperava a próxima visita — que é
     * pior do que um prazo revisado tarde.
     */
    val editaCadastro: Boolean get() = this == NUTRICIONISTA || this == ESTABELECIMENTO

    /** Quem imprime e reimprime etiqueta na bancada. */
    val imprimeEtiqueta: Boolean get() = this == NUTRICIONISTA || this == ESTABELECIMENTO

    /** Quem recebe o apontamento, responde e anexa a evidência do que foi feito. */
    val respondeNaoConformidade: Boolean get() = this == NUTRICIONISTA || this == ESTABELECIMENTO

    /** Quem dá o apontamento por encerrado. */
    val encerraNaoConformidade: Boolean get() = this == NUTRICIONISTA

    /** O portal do cliente é somente leitura. */
    val somenteLeitura: Boolean get() = this == CLIENTE

    /**
     * Ocupa um dos assentos contados pelo plano.
     *
     * Só a nutricionista. O acesso do estabelecimento vem junto com a unidade e
     * o portal do cliente é leitura — cobrar assento por eles faria o plano
     * Essencial estourar no primeiro cliente que quisesse imprimir a própria
     * etiqueta. Ver [br.com.saniflow.core.acesso.UsoDoPlano].
     */
    val ocupaAssento: Boolean get() = this == NUTRICIONISTA

    companion object {
        /** Como os perfis se chamavam antes de virarem dois. */
        private val HERANCA = mapOf(
            "responsaveltecnica" to NUTRICIONISTA,
            "equipecozinha" to ESTABELECIMENTO
        )

        /**
         * Perfil vindo do servidor ou do disco, incluindo os nomes antigos.
         *
         * Nome desconhecido cai em [CLIENTE], que é somente leitura. Um perfil
         * que o servidor passou a emitir e esta versão do aplicativo ainda não
         * conhece não pode virar permissão de escrita por omissão — e a falha
         * aparece na cara de quem entrou, com o rótulo trocado na tela, em vez
         * de virar registro gravado por quem não devia. Os nomes antigos estão
         * mapeados justamente para essa queda não atingir quem já usava o
         * produto.
         *
         * A comparação ignora maiúsculas e sublinhados porque o Kotlin guarda
         * `EQUIPE_COZINHA` e o Swift guarda `equipeCozinha` para o mesmo
         * perfil: sem normalizar, a mesma resposta do servidor viraria acesso
         * diferente conforme o aparelho.
         */
        fun de(bruto: String?): Perfil {
            val chave = normalizar(bruto) ?: return CLIENTE
            return entries.firstOrNull { normalizar(it.name) == chave }
                ?: HERANCA[chave]
                ?: CLIENTE
        }

        private fun normalizar(bruto: String?): String? =
            bruto?.lowercase()?.filter { it.isLetterOrDigit() }?.takeIf { it.isNotEmpty() }
    }
}

/** Módulos do produto, usados no controle de permissão por unidade. */
enum class Modulo(val rotulo: String) {
    ETIQUETAGEM("Etiquetagem"),
    VALIDADES("Validades"),
    VISITAS("Visitas técnicas"),
    TEMPERATURAS("Temperaturas"),
    DOCUMENTOS("Documentos"),
    EQUIPE("Equipe e carteira"),
    FICHAS("Fichas técnicas"),
    ROTULAGEM("Rotulagem nutricional"),
    AGENDA("Agenda e roteiro")
}

/** Tipo de operação atendida — define o roteiro de visita sugerido. */
enum class Segmento(val rotulo: String) {
    COZINHA_INDUSTRIAL("Cozinha industrial"),
    RESTAURANTE("Restaurante"),
    ALIMENTACAO_ESCOLAR("Alimentação escolar"),
    HOSPITAL("Hospital"),
    PADARIA("Padaria"),
    HOTELARIA("Hotelaria"),
    REDE("Rede ou franquia"),
    CATERING("Catering")
}

/**
 * Forma de conservação do manipulado. Determina qual regra de validade
 * secundária se aplica e o que sai impresso na etiqueta.
 */
enum class Conservacao(val rotulo: String, val descricaoEtiqueta: String) {
    CONGELADO("Congelado", "CONGELADO −18°C"),
    RESFRIADO("Resfriado", "RESFRIADO 0 A 5°C"),
    AMBIENTE("Ambiente", "TEMPERATURA AMBIENTE"),
    DESCONGELAMENTO("Descongelamento", "EM DESCONGELAMENTO 0 A 5°C");

    companion object {
        /** As três opções oferecidas na tela de nova etiqueta do aplicativo. */
        val principais: List<Conservacao> = listOf(CONGELADO, RESFRIADO, AMBIENTE)
    }
}

/** Faixa aceitável de temperatura de um equipamento, em graus Celsius. */
data class FaixaTemperatura(
    val minimo: Double?,
    val maximo: Double?
) {
    init {
        require(minimo != null || maximo != null) { "A faixa precisa de pelo menos um limite" }
        if (minimo != null && maximo != null) {
            require(minimo <= maximo) { "Mínimo maior que o máximo na faixa de temperatura" }
        }
    }

    fun contem(leitura: Double): Boolean =
        (minimo == null || leitura >= minimo) && (maximo == null || leitura <= maximo)

    /** Distância até a faixa, em graus. Zero quando a leitura está dentro. */
    fun desvioEmGraus(leitura: Double): Double = when {
        minimo != null && leitura < minimo -> minimo - leitura
        maximo != null && leitura > maximo -> leitura - maximo
        else -> 0.0
    }

    /** Texto curto, no formato que o aplicativo mostra na lista de equipamentos. */
    fun rotulo(): String = when {
        minimo != null && maximo != null -> "${formata(minimo)} a ${formata(maximo)}°C"
        minimo != null -> "mínimo ${formata(minimo)}°C"
        else -> "máximo ${formata(maximo!!)}°C"
    }

    private fun formata(v: Double): String {
        val inteiro = v.toLong()
        return if (v == inteiro.toDouble()) {
            if (v < 0) "−${-inteiro}" else "$inteiro"
        } else {
            val texto = String.format(java.util.Locale.forLanguageTag("pt-BR"), "%.1f", kotlin.math.abs(v))
            if (v < 0) "−$texto" else texto
        }
    }

    companion object {
        val CONGELADOR = FaixaTemperatura(-22.0, -18.0)
        val CAMARA_FRIA = FaixaTemperatura(2.0, 6.0)
        val GELADEIRA = FaixaTemperatura(2.0, 6.0)
        val BALCAO_QUENTE = FaixaTemperatura(minimo = 60.0, maximo = null)
        val BALCAO_FRIO = FaixaTemperatura(minimo = null, maximo = 10.0)
    }
}

/** Coordenada gravada junto da foto de não conformidade. */
data class Coordenada(
    val latitude: Double,
    val longitude: Double,
    val precisaoEmMetros: Double? = null
) {
    /** Formato exibido sobre a foto: `−23.5505, −46.6333`. */
    fun rotulo(): String {
        fun g(v: Double): String {
            val texto = String.format(java.util.Locale.US, "%.4f", kotlin.math.abs(v))
            return if (v < 0) "−$texto" else texto
        }
        return "${g(latitude)}, ${g(longitude)}"
    }
}

/** Autoria de um registro. Nunca é opcional: é o que sustenta o registro na inspeção. */
data class Autoria(
    val profissionalId: Id,
    val nome: String,
    val registroProfissional: String? = null,
    val em: Instant,
    val onde: Coordenada? = null
) {
    /** `A. RIBEIRO · CRN-3 12345`, como sai impresso na etiqueta. */
    fun rotuloEtiqueta(): String {
        val abreviado = abreviaNome(nome)
        return registroProfissional?.let { "$abreviado · $it" } ?: abreviado
    }

    private fun abreviaNome(completo: String): String {
        val partes = completo.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
        if (partes.size <= 1) return completo.uppercase()
        val inicial = partes.first().first().uppercaseChar()
        return "$inicial. ${partes.last().uppercase()}"
    }
}

/** Assinatura coletada na tela ao encerrar a visita. */
data class Assinatura(
    val nomeDeQuemRecebeu: String,
    val cargo: String? = null,
    val tracadoPng: ByteArray?,
    val coletadaEm: Instant
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Assinatura) return false
        return nomeDeQuemRecebeu == other.nomeDeQuemRecebeu &&
            cargo == other.cargo &&
            coletadaEm == other.coletadaEm &&
            (tracadoPng?.contentEquals(other.tracadoPng) ?: (other.tracadoPng == null))
    }

    override fun hashCode(): Int {
        var resultado = nomeDeQuemRecebeu.hashCode()
        resultado = 31 * resultado + (cargo?.hashCode() ?: 0)
        resultado = 31 * resultado + coletadaEm.hashCode()
        resultado = 31 * resultado + (tracadoPng?.contentHashCode() ?: 0)
        return resultado
    }
}

/** Referência a um arquivo guardado no aparelho até a sincronização. */
data class Anexo(
    val id: Id = Id.novo(),
    val caminhoLocal: String,
    val tipo: String = "image/jpeg",
    val capturadoEm: Instant,
    val onde: Coordenada? = null,
    val enviado: Boolean = false
)

/** Janela de tempo fechada, usada em turno e em curva de resfriamento. */
data class Periodo(val inicio: LocalDateTime, val fim: LocalDateTime) {
    init { require(!fim.isBefore(inicio)) { "Período com fim antes do início" } }
}

/** Turno de trabalho — a rotina de medição de temperatura é por turno. */
enum class Turno(val rotulo: String) {
    MANHA("Manhã"), TARDE("Tarde"), NOITE("Noite");

    companion object {
        fun de(hora: Int): Turno = when {
            hora < 12 -> MANHA
            hora < 18 -> TARDE
            else -> NOITE
        }
    }
}

/** Data sem hora, com o formato brasileiro que o produto usa em toda parte. */
fun LocalDate.formatoBr(): String = "%02d/%02d/%04d".format(dayOfMonth, monthValue, year)

/** Data e hora no formato curto das telas: `26/08 14:20`. */
fun LocalDateTime.formatoCurtoBr(): String =
    "%02d/%02d %02d:%02d".format(dayOfMonth, monthValue, hour, minute)

/** Data e hora completa: `26/08/2026 · 14:20`. */
fun LocalDateTime.formatoCompletoBr(): String =
    "%02d/%02d/%04d · %02d:%02d".format(dayOfMonth, monthValue, year, hour, minute)

/**
 * `−17,1 °C`, `4 °C` — a leitura como a cozinha a lê.
 *
 * Mora no núcleo, e não na tela, porque agora a fila de ações da tela inicial
 * mostra a leitura do desvio na coluna da direita: número voltado à pessoa é
 * frase voltada à pessoa. O espelho é `FormatoBr.temperatura` no Swift, que já
 * morava no núcleo — era o Kotlin que tinha a formatação só dentro do
 * aplicativo.
 *
 * O sinal é o menos tipográfico (−), e não o hífen: é o que a etiqueta impressa
 * e o site usam, e trocar de sinal no meio do produto é o tipo de detalhe que
 * ninguém nota até alguém comparar dois relatórios.
 */
fun formatarTemperatura(valor: Double, casas: Int = 0): String {
    val texto = String.format(java.util.Locale.US, "%.${casas}f", kotlin.math.abs(valor))
        .replace('.', ',')
    return if (valor < 0) "−$texto°C" else "$texto°C"
}
