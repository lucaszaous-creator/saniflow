package br.com.saniflow.dados.repositorio

import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.dados.local.AlteracaoPendenteEntidade
import br.com.saniflow.dados.local.EventoDeTrilhaEntidade
import br.com.saniflow.dados.local.SincronizacaoDao
import br.com.saniflow.dados.local.ChaveDeVersao
import br.com.saniflow.dados.local.PlanejamentoDeVersao
import java.time.Instant

/**
 * Escrita de registro no aparelho.
 *
 * Todo repositório passa por aqui em vez de falar direto com a fila. Assim
 * gravar um registro, enfileirar o envio e registrar a trilha viram um gesto só
 * — e não há caminho no aplicativo que grave sem deixar rastro, que é justamente
 * o que sustenta a promessa de trilha sem edição retroativa.
 */
class Auditoria(
    private val dao: SincronizacaoDao,
    private val permissaoDeEscrita: PermissaoDeEscrita
) {

    suspend fun registrar(
        entidade: Entidade,
        registroId: Id,
        tipo: TipoDeAlteracao,
        acao: AcaoDeTrilha,
        descricao: String,
        corpo: String,
        autoria: Autoria,
        unidadeId: Id? = null,
        valorAnterior: String? = null,
        valorNovo: String? = null,
        corrigeEvento: Id? = null,
        versaoBase: Long? = null
    ) {
        permissaoDeEscrita.exigir()
        val chave = ChaveDeVersao.registro(entidade.name, registroId.valor, corpo)
        val anteriores = dao.pendentes().filter { it.entidade == entidade.name &&
            ChaveDeVersao.registro(it.entidade, it.registroId, it.corpo) == chave }.sortedBy { it.criadaEm }
        val cadastro = entidade in setOf(Entidade.UNIDADE, Entidade.PROFISSIONAL, Entidade.PRODUTO, Entidade.EQUIPAMENTO, Entidade.LOCAL, Entidade.INSUMO, Entidade.FICHA_TECNICA, Entidade.ROTEIRO)
        val base = PlanejamentoDeVersao.proxima(tipo.name, cadastro, versaoBase ?: dao.versaoConfirmada(entidade.name, chave),
            anteriores.map { PlanejamentoDeVersao.Predecessora(it.tipo, it.versaoBase) })
        dao.enfileirar(
            AlteracaoPendenteEntidade(
                id = Id.novo().valor,
                entidade = entidade.name,
                registroId = registroId.valor,
                tipo = tipo.name,
                corpo = corpo,
                criadaEm = autoria.em,
                autorId = autoria.profissionalId.valor,
                autorNome = autoria.nome,
                versaoBase = base
            )
        )
        dao.registrarNaTrilha(
            EventoDeTrilhaEntidade(
                id = Id.novo().valor,
                unidadeId = unidadeId?.valor,
                entidade = entidade.name,
                registroId = registroId.valor,
                acao = acao.name,
                descricao = descricao,
                autorId = autoria.profissionalId.valor,
                autorNome = autoria.nome,
                autorRegistro = autoria.registroProfissional,
                latitude = autoria.onde?.latitude,
                longitude = autoria.onde?.longitude,
                valorAnterior = valorAnterior,
                valorNovo = valorNovo,
                corrigeEvento = corrigeEvento?.valor,
                registradoEm = autoria.em
            )
        )
    }

    /**
     * Evento que não gera envio.
     *
     * Impressão e exportação de dossiê não alteram registro, mas precisam
     * aparecer na trilha: saber quem imprimiu a etiqueta e quem exportou o
     * dossiê é parte do que a LGPD cobra e do que o cliente pergunta.
     */
    suspend fun apenasTrilha(
        entidade: Entidade,
        registroId: Id,
        acao: AcaoDeTrilha,
        descricao: String,
        autoria: Autoria,
        unidadeId: Id? = null,
        valorNovo: String? = null
    ) {
        if (acao == AcaoDeTrilha.EXPORTACAO) {
            permissaoDeEscrita.exigirSessaoAutenticada()
        } else {
            permissaoDeEscrita.exigir()
        }
        dao.registrarNaTrilha(
            EventoDeTrilhaEntidade(
                id = Id.novo().valor,
                unidadeId = unidadeId?.valor,
                entidade = entidade.name,
                registroId = registroId.valor,
                acao = acao.name,
                descricao = descricao,
                autorId = autoria.profissionalId.valor,
                autorNome = autoria.nome,
                autorRegistro = autoria.registroProfissional,
                latitude = autoria.onde?.latitude,
                longitude = autoria.onde?.longitude,
                valorAnterior = null,
                valorNovo = valorNovo,
                corrigeEvento = null,
                registradoEm = autoria.em
            )
        )
    }

    fun agora(): Instant = Instant.now()
}
