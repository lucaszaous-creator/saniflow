package br.com.saniflow.dados.repositorio

import br.com.saniflow.dados.Sessao
import br.com.saniflow.core.modelo.Perfil
import kotlinx.coroutines.flow.first

/** Impede gravações de negócio quando a sessão ativa é somente leitura. */
class PermissaoDeEscrita(private val sessao: Sessao, private val banco: () -> br.com.saniflow.dados.local.BancoLocal) {

    suspend fun exigirModulo(unidadeId: br.com.saniflow.core.modelo.Id, modulo: String) {
        val estado = sessao.estado.first()
        if (!estado.autenticado || estado.perfil.somenteLeitura) throw SecurityException("Entre com uma conta autorizada para registrar operações.")
        if (estado.emDemonstracao) return
        val cadastro = banco().cadastroDao()
        val pessoa = cadastro.profissional(requireNotNull(estado.profissionalId).valor)
            ?: throw SecurityException("Sincronize os acessos da conta antes de registrar operações.")
        if (!pessoa.ativo || unidadeId.valor !in pessoa.unidades) throw SecurityException("Sua conta não possui acesso a esta unidade.")
        if (estado.perfil in setOf(Perfil.RESPONSAVEL_TECNICA, Perfil.NUTRICIONISTA)) return
        val vinculos = runCatching {
            br.com.saniflow.dados.local.JsonDoAplicativo.decodeFromString<Map<String, List<String>>>(pessoa.modulosPorUnidade)
        }.getOrDefault(emptyMap())
        if (vinculos[unidadeId.valor]?.contains(modulo) != true) {
            throw SecurityException("O módulo não está liberado para sua conta nesta unidade. Atualize os acessos pela sincronização.")
        }
    }


    /**
     * Ocorrência (G8): basta ter a unidade, sem módulo na liberação de acesso,
     * como no servidor (`can_write_unit` com o módulo implícito `ocorrencias`).
     */
    suspend fun exigirUnidade(unidadeId: br.com.saniflow.core.modelo.Id) {
        val estado = sessao.estado.first()
        if (!estado.autenticado || estado.perfil.somenteLeitura) throw SecurityException("Entre com uma conta autorizada para registrar operações.")
        if (estado.emDemonstracao) return
        val pessoa = banco().cadastroDao().profissional(requireNotNull(estado.profissionalId).valor)
            ?: throw SecurityException("Sincronize os acessos da conta antes de registrar operações.")
        if (!pessoa.ativo || unidadeId.valor !in pessoa.unidades) throw SecurityException("Sua conta não possui acesso a esta unidade.")
    }

    suspend fun exigirAutoria(id: br.com.saniflow.core.modelo.Id) {
        val estado = sessao.estado.first()
        if (!estado.autenticado || estado.perfil.somenteLeitura || estado.profissionalId != id) {
            throw SecurityException("Entre com a conta responsável pelo registro para continuar.")
        }
    }

    suspend fun permiteCadastroTecnico(): Boolean {
        val estado = sessao.estado.first()
        return estado.autenticado && !estado.perfil.somenteLeitura && estado.perfil.veCusto
    }

    suspend fun bloqueiaEscrita(): Boolean {
        val estado = sessao.estado.first()
        return !estado.autenticado || estado.perfil.somenteLeitura
    }

    suspend fun exigirSessaoAutenticada() {
        if (!sessao.estado.first().autenticado) {
            throw SecurityException("Entre com uma conta para continuar.")
        }
    }

    suspend fun exigir() {
        exigirSessaoAutenticada()
        if (sessao.estado.first().perfil.somenteLeitura) {
            throw SecurityException("Entre com uma conta autorizada para registrar operações.")
        }
    }

    /** Gestão: só RT e nutricionista excluem lançamentos e gerenciam cadastros técnicos. */
    suspend fun permiteGestao(): Boolean {
        val estado = sessao.estado.first()
        return estado.autenticado && estado.perfil in setOf(Perfil.RESPONSAVEL_TECNICA, Perfil.NUTRICIONISTA)
    }

    suspend fun exigirPerfilDeGestao() {
        exigir()
        if (!permiteGestao()) throw SecurityException("Somente a responsável técnica ou nutricionista pode fazer esta alteração.")
    }

    suspend fun exigirPerfilTecnico() {
        exigir()
        if (sessao.estado.first().perfil !in setOf(Perfil.RESPONSAVEL_TECNICA, Perfil.NUTRICIONISTA)) {
            throw SecurityException("Somente a responsável técnica ou nutricionista pode verificar a eficácia.")
        }
    }
}
