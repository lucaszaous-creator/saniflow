package br.com.saniflow.core.sync

import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Visita
import java.time.Instant

/**
 * Trilha de auditoria — o que transforma o trabalho da nutricionista em
 * evidência defensável.
 *
 * A regra é uma só e não tem exceção: nada é apagado e nada é editado no lugar.
 * Correção entra como versão nova apontando para a anterior. Quem consulta vê o
 * valor vigente; quem audita vê a sequência inteira, com autor, data, hora e
 * localização.
 */
data class EventoDeTrilha(
    val id: Id = Id.novo(),
    val entidade: Entidade,
    val registroId: Id,
    val acao: AcaoDeTrilha,
    val descricao: String,
    val autoria: Autoria,
    val valorAnterior: String? = null,
    val valorNovo: String? = null,
    val corrigeEvento: Id? = null,
    val registradoEm: Instant
) {
    val ehCorrecao: Boolean get() = corrigeEvento != null
}

enum class AcaoDeTrilha(val rotulo: String) {
    CRIACAO("Criação"),
    ALTERACAO("Alteração"),
    CORRECAO("Correção"),
    BAIXA("Baixa"),
    ASSINATURA("Assinatura"),
    IMPRESSAO("Impressão"),
    REIMPRESSAO("Reimpressão"),
    EXPORTACAO("Exportação"),
    ACESSO("Acesso")
}

/**
 * Escrita na trilha.
 *
 * Não existe método de apagar. A ausência é intencional: uma API que permite
 * remover evento de auditoria acaba sendo usada, e aí a trilha inteira perde
 * valor probatório.
 */
class Trilha(eventos: List<EventoDeTrilha> = emptyList()) {

    private val _eventos = eventos.toMutableList()

    val eventos: List<EventoDeTrilha> get() = _eventos.sortedBy { it.registradoEm }

    fun registrar(evento: EventoDeTrilha): Trilha {
        _eventos += evento
        return this
    }

    /**
     * Registra uma correção mantendo o evento corrigido.
     *
     * O evento anterior continua na trilha e passa a ter um sucessor. Nenhum dos
     * dois some da consulta.
     */
    fun corrigir(
        eventoAnterior: EventoDeTrilha,
        valorNovo: String,
        descricao: String,
        autoria: Autoria,
        em: Instant
    ): Trilha = registrar(
        EventoDeTrilha(
            entidade = eventoAnterior.entidade,
            registroId = eventoAnterior.registroId,
            acao = AcaoDeTrilha.CORRECAO,
            descricao = descricao,
            autoria = autoria,
            valorAnterior = eventoAnterior.valorNovo,
            valorNovo = valorNovo,
            corrigeEvento = eventoAnterior.id,
            registradoEm = em
        )
    )

    fun de(registroId: Id): List<EventoDeTrilha> =
        eventos.filter { it.registroId == registroId }

    /** Versão vigente: o último evento que não foi corrigido por nenhum outro. */
    fun vigente(registroId: Id): EventoDeTrilha? {
        val doRegistro = de(registroId)
        val corrigidos = doRegistro.mapNotNull { it.corrigeEvento }.toSet()
        return doRegistro.lastOrNull { it.id !in corrigidos }
    }

    /** Linha do tempo do dia na unidade, como aparece na seção de conformidade do site. */
    fun doDia(dia: java.time.LocalDate, fuso: java.time.ZoneId = java.time.ZoneId.systemDefault()) =
        eventos.filter { it.registradoEm.atZone(fuso).toLocalDate() == dia }
}

/**
 * Resolução de conflito.
 *
 * Como o aparelho grava primeiro localmente, dois profissionais podem alterar a
 * mesma visita sem sinal e chegar com versões diferentes. A regra escolhida no
 * projeto é travar a visita por profissional: quem abre é dono até encerrar.
 * Simples, previsível, e evita a mesclagem automática — que numa vistoria
 * significaria inventar uma resposta que ninguém deu.
 */
object ResolucaoDeConflito {

    sealed interface Decisao {
        /** A alteração local sobe normalmente. */
        data object Aceitar : Decisao

        /** O servidor tem a versão boa; o aparelho descarta a local e recarrega. */
        data class DescartarLocal(val motivo: String) : Decisao

        /** Ninguém decide sozinho: a pessoa escolhe na tela. */
        data class PerguntarAoUsuario(val motivo: String) : Decisao
    }

    /**
     * Visita: só o dono escreve. Se o servidor já tem outro dono, a versão local
     * é descartada — mas o que foi apontado em campo não se perde: vira rascunho
     * anexado à visita do dono, para a profissional reaproveitar.
     */
    fun paraVisita(local: Visita, noServidor: Visita?): Decisao = when {
        noServidor == null -> Decisao.Aceitar
        noServidor.donoId == local.donoId -> Decisao.Aceitar
        noServidor.situacao == br.com.saniflow.core.modelo.SituacaoDaVisita.ENCERRADA ->
            Decisao.DescartarLocal("A visita já foi encerrada por ${noServidor.donoId}")
        else -> Decisao.PerguntarAoUsuario(
            "Outra profissional abriu esta visita antes. Suas respostas ficam guardadas como rascunho."
        )
    }

    /**
     * Registro de campo — medição, etiqueta, apontamento — nunca conflita: cada
     * um é um evento próprio, com id gerado no aparelho. Dois aparelhos medindo
     * a mesma câmara produzem duas medições, e as duas são verdadeiras.
     */
    fun paraRegistroDeCampo(): Decisao = Decisao.Aceitar

    /**
     * Cadastro — produto, equipamento, ficha — usa último a escrever vence, com
     * uma condição: se a versão base do aparelho for anterior à do servidor, a
     * alteração é apresentada à pessoa em vez de sobrescrever em silêncio.
     */
    fun paraCadastro(versaoBaseLocal: Long?, versaoNoServidor: Long): Decisao = when {
        versaoBaseLocal == null -> Decisao.Aceitar
        versaoBaseLocal >= versaoNoServidor -> Decisao.Aceitar
        else -> Decisao.PerguntarAoUsuario(
            "Este cadastro mudou no servidor depois que você abriu a tela."
        )
    }
}
