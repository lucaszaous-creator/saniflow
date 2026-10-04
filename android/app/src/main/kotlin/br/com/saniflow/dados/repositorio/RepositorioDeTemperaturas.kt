package br.com.saniflow.dados.repositorio

import androidx.room.withTransaction
import br.com.saniflow.dados.local.BancoLocal
import br.com.saniflow.core.modelo.AcaoCorretiva
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.LeituraDeResfriamento
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.sync.AcaoDeTrilha
import br.com.saniflow.core.sync.Entidade
import br.com.saniflow.core.sync.TipoDeAlteracao
import br.com.saniflow.core.temperatura.RotinaDeMedicao
import br.com.saniflow.dados.local.CadastroDao
import br.com.saniflow.dados.local.JsonDoAplicativo
import br.com.saniflow.dados.local.TemperaturaDao
import br.com.saniflow.dados.local.paraDominio
import br.com.saniflow.dados.local.paraEntidade
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * Medição de temperatura e curva de resfriamento.
 *
 * Um desvio sem ação corretiva não é um registro completo: é uma pendência. O
 * repositório trata os dois como o mesmo objeto porque, na inspeção, o que vale
 * é o par — o desvio e o que foi feito diante dele.
 */
class RepositorioDeTemperaturas(
    private val banco: BancoLocal,
    private val temperaturaDao: TemperaturaDao,
    private val cadastroDao: CadastroDao,
    private val auditoria: Auditoria,
    private val permissaoDeEscrita: PermissaoDeEscrita,
    private val fuso: ZoneId = ZoneId.systemDefault()
) {

    @Serializable
    private data class MedicaoParaEnvio(
        val id: String,
        val unidadeId: String,
        val equipamentoId: String,
        val leitura: Double,
        val turno: String,
        val emMillis: Long,
        val dentroDaFaixa: Boolean,
        val nomeDoEquipamento: String,
        val minimo: Double?,
        val maximo: Double?,
        val autorId: String,
        val autorNome: String,
        val autorRegistro: String?
    )

    @Serializable
    private data class LeituraParaEnvio(val emMillis: Long, val temperatura: Double)

    @Serializable
    private data class ResfriamentoParaEnvio(
        val id: String,
        val unidadeId: String,
        val loteId: String?,
        val iniciadoEmMillis: Long,
        val temperaturaInicial: Double,
        val temperaturaAlvo: Double,
        val limiteEmHoras: Int,
        val leituras: List<LeituraParaEnvio>,
        val concluidoEmMillis: Long?
    )

    fun equipamentos(unidadeId: Id): Flow<List<Equipamento>> =
        cadastroDao.equipamentosDaUnidade(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun medicoesDeHoje(unidadeId: Id, hoje: LocalDate = LocalDate.now()): Flow<List<MedicaoDeTemperatura>> {
        val de = hoje.atStartOfDay(fuso).toInstant()
        val ate = hoje.atTime(LocalTime.MAX).atZone(fuso).toInstant()
        return temperaturaDao.doPeriodo(unidadeId.valor, de, ate)
            .map { linhas -> linhas.map { it.paraDominio() } }
    }

    fun historicoDoEquipamento(equipamentoId: Id): Flow<List<MedicaoDeTemperatura>> =
        temperaturaDao.doEquipamento(equipamentoId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    /**
     * Última leitura de cada equipamento com a pendência do turno corrente.
     *
     * É a tela de temperaturas: uma linha por equipamento, faixa, leitura e
     * situação. Sem leitura no turno, a linha mostra a pendência em vez de
     * repetir a leitura de ontem como se fosse de hoje.
     */
    fun painelDoTurno(
        unidadeId: Id,
        turno: Turno,
        hoje: LocalDate = LocalDate.now()
    ): Flow<List<LinhaDeEquipamento>> = combine(
        equipamentos(unidadeId),
        medicoesDeHoje(unidadeId, hoje)
    ) { equipamentos, medicoes ->
        val pendentes = RotinaDeMedicao.pendencias(equipamentos, medicoes, turno).map { it.equipamentoId }.toSet()
        equipamentos.map { equipamento ->
            LinhaDeEquipamento(
                equipamento = equipamento,
                ultimaLeitura = medicoes
                    .filter { it.equipamentoId == equipamento.id }
                    .maxByOrNull { it.autoria.em },
                pendenteNoTurno = equipamento.id in pendentes
            )
        }
    }

    data class LinhaDeEquipamento(
        val equipamento: Equipamento,
        val ultimaLeitura: MedicaoDeTemperatura?,
        val pendenteNoTurno: Boolean
    ) {
        val desvio: Boolean get() = ultimaLeitura?.desvio == true
        val exigeAcaoCorretiva: Boolean get() = ultimaLeitura?.pendente == true
    }

    suspend fun registrarMedicao(
        unidadeId: Id,
        equipamento: Equipamento,
        leitura: Double,
        autoria: Autoria
    ): MedicaoDeTemperatura = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "temperaturas")
        require(leitura.isFinite() && leitura in -100.0..300.0) { "Informe uma temperatura entre −100 e 300 °C." }
        require(equipamento.unidadeId == unidadeId) { "O equipamento não pertence à unidade atual." }
        val vigente = cadastroDao.equipamentosAgora(unidadeId.valor).firstOrNull { it.id == equipamento.id.valor }?.paraDominio()
        require(vigente != null) { "Equipamento indisponível ou inativo. Atualize a lista." }
        require(vigente.faixa == equipamento.faixa && vigente.nome == equipamento.nome) { "O cadastro do equipamento mudou. Confira a faixa antes de medir." }
        val medicao = MedicaoDeTemperatura(
            unidadeId = unidadeId,
            equipamentoId = equipamento.id,
            nomeDoEquipamento = equipamento.nome,
            faixa = equipamento.faixa,
            leitura = leitura,
            turno = Turno.de(autoria.em.atZone(fuso).hour),
            autoria = autoria
        )
        temperaturaDao.salvar(medicao.paraEntidade())

        auditoria.registrar(
            entidade = Entidade.MEDICAO,
            registroId = medicao.id,
            tipo = TipoDeAlteracao.CRIACAO,
            acao = AcaoDeTrilha.CRIACAO,
            descricao = "Temperatura · ${equipamento.nome} · ${leitura}°C",
            corpo = JsonDoAplicativo.encodeToString(
                MedicaoParaEnvio(
                    id = medicao.id.valor,
                    unidadeId = unidadeId.valor,
                    equipamentoId = equipamento.id.valor,
                    leitura = leitura,
                    turno = medicao.turno.name,
                    emMillis = autoria.em.toEpochMilli(),
                    dentroDaFaixa = medicao.dentroDaFaixa,
                    nomeDoEquipamento = medicao.nomeDoEquipamento,
                    minimo = medicao.faixa.minimo, maximo = medicao.faixa.maximo,
                    autorId = autoria.profissionalId.valor, autorNome = autoria.nome,
                    autorRegistro = autoria.registroProfissional
                )
            ),
            autoria = autoria,
            unidadeId = unidadeId,
            valorNovo = leitura.toString()
        )
        medicao
    }

    @Serializable
    private data class CorrecaoParaEnvio(
        val unidadeId: String, val acaoCorretiva: String, val acaoCorretivaEmMillis: Long,
        val acaoAutorId: String, val acaoAutorNome: String, val acaoAutorRegistro: String?
    )

    suspend fun registrarAcaoCorretiva(medicaoId: Id, unidadeId: Id, descricao: String, autoria: Autoria) = banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "temperaturas")
        val texto = descricao.trim()
        require(texto.length in 4..2000) { "Descreva a correção com 4 a 2.000 caracteres." }
        val medicao = requireNotNull(temperaturaDao.medicaoAgora(medicaoId.valor)) { "Medição não encontrada." }
        require(medicao.unidadeId == unidadeId.valor) { "A medição não pertence à unidade atual." }
        require(medicao.acaoCorretiva == null) { "Esta medição já possui ação corretiva registrada." }
        temperaturaDao.salvar(medicao.copy(acaoCorretiva = texto, acaoCorretivaEm = autoria.em,
            acaoAutorId = autoria.profissionalId.valor, acaoAutorNome = autoria.nome,
            acaoAutorRegistro = autoria.registroProfissional, pendente = true))
        auditoria.registrar(entidade = Entidade.MEDICAO, registroId = medicaoId, tipo = TipoDeAlteracao.ATUALIZACAO,
            acao = AcaoDeTrilha.ALTERACAO, descricao = "Ação corretiva registrada",
            corpo = JsonDoAplicativo.encodeToString(CorrecaoParaEnvio(unidadeId.valor, texto, autoria.em.toEpochMilli(),
                autoria.profissionalId.valor, autoria.nome, autoria.registroProfissional)),
            autoria = autoria, unidadeId = unidadeId, valorNovo = texto)
    }

    /** Ação corretiva já montada, para exibição imediata sem esperar o banco. */
    fun acaoCorretivaDe(descricao: String, autoria: Autoria) = AcaoCorretiva(descricao, autoria)

    // ── Resfriamento ──────────────────────────────────────────────────────

    fun resfriamentosAtivos(unidadeId: Id): Flow<List<Resfriamento>> =
        temperaturaDao.resfriamentosAtivos(unidadeId.valor).map { linhas -> linhas.map { it.paraDominio() } }

    fun resfriamento(id: Id): Flow<Resfriamento?> =
        temperaturaDao.resfriamento(id.valor).map { it?.paraDominio() }

    suspend fun iniciarResfriamento(
        unidadeId: Id,
        loteId: Id?,
        nomeDoProduto: String,
        codigoDoLote: String?,
        temperaturaInicial: Double,
        temperaturaAlvo: Double,
        limiteEmHoras: Int,
        autoria: Autoria
    ): Resfriamento {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "temperaturas")
        require(nomeDoProduto.isNotBlank()) { "Informe o nome da preparação." }
        require(temperaturaInicial.isFinite() && temperaturaInicial in -100.0..300.0) { "Informe uma temperatura entre −100 e 300 °C." }
        require(temperaturaAlvo.isFinite() && temperaturaAlvo in -100.0..300.0) { "Informe uma meta entre −100 e 300 °C." }
        require(limiteEmHoras > 0) { "Informe um prazo em horas maior que zero." }
        return banco.withTransaction {
        permissaoDeEscrita.exigirAutoria(autoria.profissionalId)
        permissaoDeEscrita.exigirModulo(unidadeId, "temperaturas")
        val resfriamento = Resfriamento(
            unidadeId = unidadeId,
            loteId = loteId,
            nomeDoProduto = nomeDoProduto.trim(),
            codigoDoLote = codigoDoLote,
            iniciadoEm = autoria.em,
            temperaturaInicial = temperaturaInicial,
            temperaturaAlvo = temperaturaAlvo,
            limiteEmHoras = limiteEmHoras,
            autoria = autoria
        )
        temperaturaDao.salvarResfriamento(resfriamento.paraEntidade())

        auditoria.registrar(
            entidade = Entidade.RESFRIAMENTO,
            registroId = resfriamento.id,
            tipo = TipoDeAlteracao.CRIACAO,
            acao = AcaoDeTrilha.CRIACAO,
            descricao = "Resfriamento iniciado · $nomeDoProduto",
            corpo = JsonDoAplicativo.encodeToString(paraEnvio(resfriamento)),
            autoria = autoria,
            unidadeId = unidadeId
        )
        resfriamento
        }
    }

    /**
     * Anota uma medição na curva.
     *
     * A leitura é acrescentada, nunca substitui a anterior: a sequência inteira é
     * o registro, e é ela que prova que o alimento passou pela faixa de risco no
     * tempo previsto.
     */
    suspend fun medirResfriamento(
        resfriamentoId: Id,
        temperatura: Double,
        autoria: Autoria
    ): Resfriamento? {
        permissaoDeEscrita.exigir()
        val atual = temperaturaDao.resfriamentoAgora(resfriamentoId.valor)?.paraDominio() ?: return null
        permissaoDeEscrita.exigirModulo(atual.unidadeId, "temperaturas")
        val atualizado = atual.copy(
            leituras = atual.leituras + LeituraDeResfriamento(autoria.em, temperatura)
        )
        temperaturaDao.salvarResfriamento(atualizado.paraEntidade())

        auditoria.registrar(
            entidade = Entidade.RESFRIAMENTO,
            registroId = resfriamentoId,
            tipo = TipoDeAlteracao.ATUALIZACAO,
            acao = AcaoDeTrilha.ALTERACAO,
            descricao = "Leitura de resfriamento · ${temperatura}°C",
            corpo = JsonDoAplicativo.encodeToString(paraEnvio(atualizado)),
            autoria = autoria,
            unidadeId = atual.unidadeId,
            valorNovo = temperatura.toString()
        )
        return atualizado
    }

    suspend fun concluirResfriamento(
        resfriamentoId: Id,
        temperaturaFinal: Double,
        autoria: Autoria
    ): Resfriamento? {
        permissaoDeEscrita.exigir()
        val comLeitura = medirResfriamento(resfriamentoId, temperaturaFinal, autoria) ?: return null
        val concluido = comLeitura.copy(concluidoEm = autoria.em)
        temperaturaDao.salvarResfriamento(concluido.paraEntidade())

        auditoria.registrar(
            entidade = Entidade.RESFRIAMENTO,
            registroId = resfriamentoId,
            tipo = TipoDeAlteracao.ATUALIZACAO,
            acao = AcaoDeTrilha.ALTERACAO,
            descricao = "Resfriamento concluído · ${temperaturaFinal}°C",
            corpo = JsonDoAplicativo.encodeToString(paraEnvio(concluido)),
            autoria = autoria,
            unidadeId = concluido.unidadeId,
            valorNovo = "concluido"
        )
        return concluido
    }

    /** Todos os processos em curso do aparelho — base da notificação persistente. */
    suspend fun todosAtivos(): List<Resfriamento> =
        temperaturaDao.todosResfriamentosAtivos().map { it.paraDominio() }

    private fun paraEnvio(resfriamento: Resfriamento) = ResfriamentoParaEnvio(
        id = resfriamento.id.valor,
        unidadeId = resfriamento.unidadeId.valor,
        loteId = resfriamento.loteId?.valor,
        iniciadoEmMillis = resfriamento.iniciadoEm.toEpochMilli(),
        temperaturaInicial = resfriamento.temperaturaInicial,
        temperaturaAlvo = resfriamento.temperaturaAlvo,
        limiteEmHoras = resfriamento.limiteEmHoras,
        leituras = resfriamento.leituras.map {
            LeituraParaEnvio(it.em.toEpochMilli(), it.temperatura)
        },
        concluidoEmMillis = resfriamento.concluidoEm?.toEpochMilli()
    )

    fun agora(): Instant = Instant.now()
}
