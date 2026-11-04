package br.com.saniflow.core.sync

/**
 * O texto que a pessoa lê quando o servidor recusa um registro da fila.
 *
 * O servidor devolve um código por registro (`ASSINATURA_NECESSARIA`,
 * `VERSAO_CONFLITANTE`...). Mostrar o código cru na fila deixa a equipe sem
 * saber o que fazer; o portal já traduz os mesmos códigos em `portal.js`
 * (`rejectionMessage`), e o app segue o mesmo texto. Um código desconhecido
 * vira uma orientação genérica; uma mensagem que já é texto (falha de rede,
 * "Sessão expirada...") passa como veio.
 */
object MotivoDeRecusa {

    const val ASSINATURA_NECESSARIA = "ASSINATURA_NECESSARIA"

    private val CODIGO = Regex("^[A-Z][A-Z0-9_]{2,}$")

    private val mensagens = mapOf(
        ASSINATURA_NECESSARIA to "A assinatura da consultoria precisa estar vigente para salvar novos registros. " +
            "Nada foi perdido: o registro continua no aparelho e segue quando o plano for regularizado no portal.",
        "VERSAO_CONFLITANTE" to "Este registro foi atualizado por outra pessoa. Atualize os dados e tente novamente.",
        "VERSAO_BASE_AUSENTE" to "A versão atual do registro não está disponível. Atualize os dados e tente novamente.",
        "VERSAO_BASE_INVALIDA" to "A versão atual do registro não está disponível. Atualize os dados e tente novamente.",
        "SEM_PERMISSAO" to "Seu perfil não tem permissão para gravar este registro.",
        "PERFIL_SEM_PERMISSAO" to "Só a responsável técnica ou a nutricionista criam e alteram este registro.",
        "REGISTRO_JA_EXISTE" to "Este registro já existe no servidor. Atualize os dados e confira antes de enviar de novo.",
        "REGISTRO_PAI_NAO_ENCONTRADO" to "O registro relacionado não está mais disponível.",
        "REGISTRO_NAO_ENCONTRADO" to "O registro não está mais disponível no servidor.",
        "REGISTRO_EXCLUIDO" to "O registro foi excluído no servidor.",
        "UNIDADE_OBRIGATORIA" to "Selecione uma unidade válida.",
        "UNIDADE_INVALIDA" to "A unidade deste registro não está disponível para sua conta.",
        "UNIDADE_NAO_ENCONTRADA" to "A unidade deste registro não está disponível para sua conta.",
        "UNIDADE_NAO_PODE_MUDAR" to "Um registro não muda de unidade depois de criado.",
        "CAMPO_TENANT_NAO_PERMITIDO" to "O registro contém um campo de organização inválido.",
        "BAIXA_INVALIDA" to "Confira motivo, quantidade e observação da baixa.",
        "BAIXA_JA_REGISTRADA" to "Este lote já recebeu uma baixa. Atualize os dados para consultar o histórico.",
        "DOCUMENTO_INVALIDO" to "Confira título, categoria, datas e versão anterior do documento.",
        "COMPROMISSO_INVALIDO" to "Confira data, duração e responsável. A pessoa precisa ter acesso à agenda da unidade.",
        "FICHA_INVALIDA" to "Revise os dados da ficha: nome, rendimento, porções e ingredientes.",
        "FICHA_REFERENCIA_INVALIDA" to "A versão anterior, o produto ou algum insumo não está disponível nesta unidade.",
        "ACAO_CORRETIVA_INVALIDA" to "A etapa exige descrição da ação, execução e verificação de eficácia válidas.",
        "ROTEIRO_INVALIDO" to "Revise o modelo: nome de 3 a 160 caracteres, pelo menos um item e campos de cada tipo completos.",
        "ROTEIRO_PUBLICADO_IMUTAVEL" to "Modelo publicado não muda: crie uma nova versão.",
        "ROTEIRO_VERSAO_INVALIDA" to "A versão anterior deste modelo não confere. Atualize e crie a nova versão a partir da vigente.",
        "RESPOSTA_INCOERENTE" to "O resultado não confere com o valor informado para este item. Revise a resposta.",
        "VISITA_INVALIDA" to "Confira os dados da visita e dos itens extras.",
        "INSUMO_INVALIDO" to "Revise os dados do insumo.",
        "LOTE_INVALIDO" to "Revise os dados do lote: produto, datas e quantidade.",
        "LOTE_CODIGO_DUPLICADO" to "Já existe um lote com este código. Atualize os dados antes de enviar de novo.",
        "PRODUTO_INVALIDO" to "Revise os dados do produto.",
        "EQUIPAMENTO_INVALIDO" to "Revise os dados do equipamento.",
        "OCORRENCIA_INVALIDA" to "Revise os dados da ocorrência.",
        "DADOS_INVALIDOS" to "Alguns dados do registro não foram aceitos. Revise e salve de novo."
    )

    /** O código do servidor vira orientação; texto já legível passa como veio. */
    fun mensagem(motivo: String?): String {
        val limpo = motivo?.trim().orEmpty()
        if (limpo.isEmpty()) return "O servidor não confirmou o registro. Ele continua no aparelho."
        mensagens[limpo]?.let { return it }
        return if (CODIGO.matches(limpo)) {
            "O servidor recusou este registro. Atualize os dados e revise as permissões."
        } else limpo
    }

    fun ehDeAssinatura(motivo: String?): Boolean = motivo?.trim() == ASSINATURA_NECESSARIA
}
