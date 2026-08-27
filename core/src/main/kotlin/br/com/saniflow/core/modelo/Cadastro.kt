package br.com.saniflow.core.modelo

import br.com.saniflow.core.validade.RegraDeValidade
import java.time.LocalDate

/** Estabelecimento atendido. A carteira da consultoria é uma lista disto. */
data class Unidade(
    val id: Id = Id.novo(),
    val nome: String,
    val segmento: Segmento,
    val cnpj: String? = null,
    val endereco: String? = null,
    val municipio: String? = null,
    val uf: String? = null,
    val responsavelLocal: String? = null,
    val ativa: Boolean = true
)

/** Profissional da carteira. */
data class Profissional(
    val id: Id = Id.novo(),
    val nome: String,
    val email: String,
    val perfil: Perfil,
    val registroProfissional: String? = null,
    val unidades: Set<Id> = emptySet(),
    val modulos: Set<Modulo> = Modulo.entries.toSet(),
    val ativo: Boolean = true
) {
    /**
     * Cada pessoa enxerga apenas as unidades sob sua responsabilidade.
     *
     * Não há perfil que alcance a carteira inteira por definição, nem a
     * nutricionista: é o que o site promete a quem assina — "cada profissional
     * enxerga apenas as unidades sob sua responsabilidade" — e é o que a
     * fiscalização espera de um produto que guarda dado de cliente ao lado de
     * dado de concorrente. Quem precisa ver tudo recebe tudo em [unidades].
     */
    fun podeVer(unidade: Id): Boolean = unidade in unidades

    fun podeUsar(modulo: Modulo): Boolean = modulo in modulos

    fun podeEscreverEm(unidade: Id, modulo: Modulo): Boolean =
        !perfil.somenteLeitura && podeVer(unidade) && podeUsar(modulo)
}

/** Câmara, freezer, geladeira, balcão — o que tem faixa e recebe medição. */
data class Equipamento(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val nome: String,
    val faixa: FaixaTemperatura,
    val turnosObrigatorios: Set<Turno> = setOf(Turno.MANHA, Turno.TARDE),
    val ativo: Boolean = true
)

/** Local de armazenamento dentro da unidade, usado para filtrar o semáforo de validades. */
data class Local(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val nome: String,
    val equipamentoId: Id? = null,
    val prateleira: String? = null
)

/**
 * Produto do catálogo da unidade.
 *
 * As regras de validade ficam no produto, não na etiqueta: a etiqueta apenas
 * aplica a regra vigente no momento da manipulação e guarda o resultado.
 */
data class Produto(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val nome: String,
    val categoria: String? = null,
    val regras: Map<Conservacao, RegraDeValidade> = emptyMap(),
    val fichaTecnicaId: Id? = null,
    val ativo: Boolean = true
) {
    fun regraPara(conservacao: Conservacao): RegraDeValidade? = regras[conservacao]

    /** Conservações que a unidade autorizou para este produto. */
    val conservacoesDisponiveis: List<Conservacao>
        get() = Conservacao.entries.filter { it in regras }
}

/** Documento da unidade: POP, manual de boas práticas, laudo de água, laudo de pragas. */
data class Documento(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val titulo: String,
    val tipo: TipoDocumento,
    val versao: Int = 1,
    val emitidoEm: LocalDate,
    val venceEm: LocalDate?,
    val arquivo: Anexo?,
    val substituiVersao: Id? = null
) {
    fun diasParaVencer(hoje: LocalDate): Long? =
        venceEm?.let { java.time.temporal.ChronoUnit.DAYS.between(hoje, it) }

    fun vencido(hoje: LocalDate): Boolean = venceEm?.isBefore(hoje) == true
}

enum class TipoDocumento(val rotulo: String) {
    POP("Procedimento operacional padronizado"),
    MANUAL_BOAS_PRATICAS("Manual de boas práticas"),
    LAUDO_AGUA("Laudo de potabilidade da água"),
    LAUDO_PRAGAS("Controle de pragas"),
    LAUDO_LIMPEZA_CAIXA("Limpeza de caixa d'água e de gordura"),
    ALVARA("Alvará sanitário"),
    TREINAMENTO("Registro de treinamento"),
    OUTRO("Outro")
}

/** Compromisso da agenda — visita recorrente contratual ou reinspeção. */
data class Compromisso(
    val id: Id = Id.novo(),
    val unidadeId: Id,
    val profissionalId: Id,
    val quando: java.time.LocalDateTime,
    val duracaoEmMinutos: Int = 90,
    val tipo: TipoCompromisso = TipoCompromisso.VISITA_TECNICA,
    val situacao: SituacaoCompromisso = SituacaoCompromisso.AGENDADA,
    val observacao: String? = null
)

enum class TipoCompromisso(val rotulo: String) {
    VISITA_TECNICA("Visita técnica"),
    REINSPECAO("Reinspeção"),
    TREINAMENTO("Treinamento"),
    IMPLANTACAO("Implantação")
}

enum class SituacaoCompromisso(val rotulo: String) {
    AGENDADA("Agendada"),
    CONFIRMADA("Confirmada"),
    CONCLUIDA("Concluída"),
    CANCELADA("Cancelada")
}
