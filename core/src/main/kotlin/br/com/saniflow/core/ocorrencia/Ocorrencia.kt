package br.com.saniflow.core.ocorrencia

/**
 * Ocorrências e reclamações (G8, docs/varredura-concorrentes-2026-10-28.md).
 *
 * Reclamação de cliente, suspeita de DTA, corpo estranho, falta de energia ou
 * de água: o que acontece na cozinha fora de uma visita. A equipe registra no
 * app, inclusive sem sinal; a responsável técnica ou a nutricionista investiga,
 * liga os lotes envolvidos e encerra com a conclusão.
 *
 * O servidor é a autoridade (infra/supabase/migrations/20261030120000_ocorrencias.sql):
 * esta regra existe para avisar antes de enviar e dar a mesma frase no app e no
 * portal (site/portal/ocorrencias.js), conferidos pelos casos de
 * core/src/test/resources/ocorrencias-casos.json.
 */
enum class CategoriaDeOcorrencia(val rotulo: String, val ajuda: String) {
    RECLAMACAO_CLIENTE("Reclamação de cliente", "Sabor, temperatura, atendimento ou produto servido"),
    SUSPEITA_DTA("Suspeita de DTA", "Mal-estar depois de comer: doença transmitida por alimento"),
    CORPO_ESTRANHO("Corpo estranho", "Cabelo, plástico, metal ou outro objeto no alimento"),
    FALTA_ENERGIA_AGUA("Falta de energia ou água", "Queda de energia, água cortada ou sem pressão"),
    OUTRO("Outro", "O que não se encaixa nas anteriores");

    /** Suspeita de DTA e corpo estranho pedem resposta no mesmo dia. */
    val grave: Boolean get() = this == SUSPEITA_DTA || this == CORPO_ESTRANHO
}

enum class SituacaoDaOcorrencia(val rotulo: String) {
    ABERTA("Aberta"),
    EM_INVESTIGACAO("Em investigação"),
    ENCERRADA("Encerrada")
}

object RegraDaOcorrencia {
    const val MINIMO_DA_DESCRICAO = 10
    const val MINIMO_DA_CONCLUSAO = 10
    const val MAXIMO_DE_TEXTO = 2000
    const val MAXIMO_DE_LOTES = 20

    /** Relógio do aparelho pode estar alguns minutos à frente do da cozinha. */
    const val TOLERANCIA_DO_FUTURO_MS = 5 * 60 * 1000L

    private val transicoes = setOf(
        SituacaoDaOcorrencia.ABERTA to SituacaoDaOcorrencia.EM_INVESTIGACAO,
        SituacaoDaOcorrencia.EM_INVESTIGACAO to SituacaoDaOcorrencia.ABERTA,
        SituacaoDaOcorrencia.EM_INVESTIGACAO to SituacaoDaOcorrencia.ENCERRADA
    )

    /** Para onde a ocorrência pode ir. Só a gestão muda a situação. */
    fun proximas(atual: SituacaoDaOcorrencia, gestao: Boolean): List<SituacaoDaOcorrencia> =
        if (!gestao) emptyList() else SituacaoDaOcorrencia.entries.filter { (atual to it) in transicoes }

    /**
     * Motivo da recusa de um registro novo, com os mesmos códigos do servidor,
     * ou `null` quando pode enviar.
     */
    fun erroNoRegistro(
        categoria: String?,
        descricao: String,
        ocorridoEmMillis: Long,
        agoraMillis: Long,
        lotes: List<String> = emptyList()
    ): String? = when {
        CategoriaDeOcorrencia.entries.none { it.name == categoria } -> "OCORRENCIA_CATEGORIA_OBRIGATORIA"
        descricao.trim().length < MINIMO_DA_DESCRICAO || descricao.trim().length > MAXIMO_DE_TEXTO -> "OCORRENCIA_DESCRICAO_CURTA"
        ocorridoEmMillis < 0 || ocorridoEmMillis > agoraMillis + TOLERANCIA_DO_FUTURO_MS -> "OCORRENCIA_DATA_NO_FUTURO"
        lotes.size > MAXIMO_DE_LOTES || lotes.toSet().size != lotes.size -> "OCORRENCIA_LOTE_INVALIDO"
        else -> null
    }

    /** Motivo da recusa de uma mudança de situação, ou `null` quando pode. */
    fun erroNaMudanca(
        antes: SituacaoDaOcorrencia,
        depois: SituacaoDaOcorrencia,
        gestao: Boolean,
        conclusao: String?
    ): String? = when {
        antes == SituacaoDaOcorrencia.ENCERRADA -> "OCORRENCIA_ENCERRADA"
        antes == depois -> null
        !gestao -> "SEM_PERMISSAO"
        (antes to depois) !in transicoes -> "OCORRENCIA_TRANSICAO_INVALIDA"
        depois == SituacaoDaOcorrencia.ENCERRADA &&
            (conclusao?.trim()?.length ?: 0) < MINIMO_DA_CONCLUSAO -> "OCORRENCIA_CONCLUSAO_OBRIGATORIA"
        else -> null
    }

    /** Nota da equipe ou da gestão: texto de 1 a 2000 caracteres. */
    fun notaValida(texto: String): Boolean = texto.trim().length in 1..MAXIMO_DE_TEXTO

    /** A frase que a pessoa lê, para o motivo do aparelho ou do servidor. */
    fun mensagem(motivo: String?): String = when (motivo) {
        "OCORRENCIA_CATEGORIA_OBRIGATORIA" -> "Escolha a categoria da ocorrência."
        "OCORRENCIA_DESCRICAO_CURTA" -> "Descreva o que aconteceu com pelo menos $MINIMO_DA_DESCRICAO caracteres."
        "OCORRENCIA_DATA_NO_FUTURO" -> "A data e a hora não podem estar no futuro."
        "OCORRENCIA_INVALIDA" -> "Confira a categoria, a descrição e a data da ocorrência."
        "OCORRENCIA_LOTE_INVALIDO" -> "Um dos lotes não é desta unidade ou foi excluído. Escolha de novo."
        "OCORRENCIA_TRANSICAO_INVALIDA" -> "Essa mudança de situação não é permitida. A ocorrência só encerra depois da investigação."
        "OCORRENCIA_CONCLUSAO_OBRIGATORIA" -> "Escreva a conclusão da investigação, com pelo menos $MINIMO_DA_CONCLUSAO caracteres, para encerrar."
        "OCORRENCIA_ENCERRADA" -> "Esta ocorrência está encerrada e não muda mais."
        "OCORRENCIA_IMUTAVEL" -> "O que foi registrado não muda. Acrescente uma nota com a correção."
        "SEM_PERMISSAO" -> "Só a responsável técnica ou a nutricionista muda a situação, os lotes e a ação corretiva."
        "VERSAO_CONFLITANTE" -> "A ocorrência mudou enquanto você editava. Atualize e tente de novo."
        "REGISTRO_JA_EXISTE" -> "Já existe uma ocorrência com este registro e outro conteúdo. Abra o formulário de novo."
        "ASSINATURA_NECESSARIA" -> "A assinatura da consultoria precisa estar em dia para registrar."
        else -> "O servidor recusou a alteração. Atualize e tente de novo."
    }
}
