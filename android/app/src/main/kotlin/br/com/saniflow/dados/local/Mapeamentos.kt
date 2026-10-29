package br.com.saniflow.dados.local

import br.com.saniflow.core.ficha.Alergenico
import br.com.saniflow.core.ficha.ComposicaoNutricional
import br.com.saniflow.core.ficha.FichaTecnica
import br.com.saniflow.core.ficha.IngredienteDaFicha
import br.com.saniflow.core.ficha.Insumo
import br.com.saniflow.core.ficha.OrigemDaComposicao
import br.com.saniflow.core.ficha.PassoDePreparo
import br.com.saniflow.core.modelo.Anexo
import br.com.saniflow.core.modelo.Assinatura
import br.com.saniflow.core.modelo.Autoria
import br.com.saniflow.core.modelo.BaixaDeLote
import br.com.saniflow.core.modelo.Compromisso
import br.com.saniflow.core.modelo.Conservacao
import br.com.saniflow.core.modelo.Coordenada
import br.com.saniflow.core.modelo.Dinheiro
import br.com.saniflow.core.modelo.Documento
import br.com.saniflow.core.modelo.Equipamento
import br.com.saniflow.core.modelo.FaixaTemperatura
import br.com.saniflow.core.modelo.Gravidade
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.ItemDeImpressao
import br.com.saniflow.core.modelo.ItemDeRoteiro
import br.com.saniflow.core.modelo.LeituraDeResfriamento
import br.com.saniflow.core.modelo.Lote
import br.com.saniflow.core.modelo.MedicaoDeTemperatura
import br.com.saniflow.core.modelo.Modulo
import br.com.saniflow.core.modelo.MovimentoDeLote
import br.com.saniflow.core.modelo.NaoConformidade
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.core.modelo.Preco
import br.com.saniflow.core.modelo.Produto
import br.com.saniflow.core.modelo.Profissional
import br.com.saniflow.core.modelo.Quantidade
import br.com.saniflow.core.modelo.Resfriamento
import br.com.saniflow.core.modelo.RespostaDeItem
import br.com.saniflow.core.modelo.RespostaDeVisita
import br.com.saniflow.core.modelo.Roteiro
import br.com.saniflow.core.modelo.Segmento
import br.com.saniflow.core.modelo.SituacaoDoRoteiro
import br.com.saniflow.core.modelo.SituacaoDaVisita
import br.com.saniflow.core.modelo.TipoDeMovimento
import br.com.saniflow.core.modelo.TipoDocumento
import br.com.saniflow.core.modelo.TrabalhoDeImpressao
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.modelo.UnidadeDeMedida
import br.com.saniflow.core.modelo.Unidade
import br.com.saniflow.core.modelo.Visita
import br.com.saniflow.core.validade.BaseDeContagem
import br.com.saniflow.core.validade.DegrauDeAlerta
import br.com.saniflow.core.validade.MotivoDeBaixa
import br.com.saniflow.core.validade.RegraDeValidade
import br.com.saniflow.core.validade.UnidadeDePrazo
import br.com.saniflow.core.validade.ValidadeCalculada
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.time.Instant

/**
 * Ponte entre as tabelas do Room e o domínio.
 *
 * As entidades são achatadas de propósito — coluna simples ordena e indexa, e o
 * banco local precisa responder rápido a "o que vence nas próximas 48 horas" com
 * o celular na mão de alguém de luva. O que não cabe em coluna vai para JSON,
 * mas só o que não é consultado: regra de validade, leituras de curva, itens de
 * roteiro. Nada disso entra em cláusula WHERE.
 */

val JsonDoAplicativo: Json = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    prettyPrint = false
}

// ── Regra de validade ─────────────────────────────────────────────────────

@Serializable
data class RegraJson(
    val quantidade: Int,
    val unidade: String,
    val base: String,
    val venceNoFimDoDia: Boolean,
    val normaReferencia: String? = null,
    val observacao: String? = null
)

fun RegraDeValidade.paraJson() = RegraJson(
    quantidade = quantidade,
    unidade = unidade.name,
    base = base.name,
    venceNoFimDoDia = venceNoFimDoDia,
    normaReferencia = normaReferencia,
    observacao = observacao
)

fun RegraJson.paraDominio() = RegraDeValidade(
    quantidade = quantidade,
    unidade = UnidadeDePrazo.valueOf(unidade),
    base = BaseDeContagem.valueOf(base),
    venceNoFimDoDia = venceNoFimDoDia,
    normaReferencia = normaReferencia,
    observacao = observacao
)

fun Map<Conservacao, RegraDeValidade>.serializar(): String =
    JsonDoAplicativo.encodeToString(mapValues { it.value.paraJson() }.mapKeys { it.key.name })

fun String.desserializarRegras(): Map<Conservacao, RegraDeValidade> =
    runCatching {
        JsonDoAplicativo.decodeFromString<Map<String, RegraJson>>(this)
            .mapKeys { Conservacao.valueOf(it.key) }
            .mapValues { it.value.paraDominio() }
    }.getOrDefault(emptyMap())

// ── Cadastro ──────────────────────────────────────────────────────────────

fun UnidadeEntidade.paraDominio() = Unidade(
    id = Id(id),
    nome = nome,
    segmento = Segmento.valueOf(segmento),
    cnpj = cnpj,
    endereco = endereco,
    municipio = municipio,
    uf = uf,
    responsavelLocal = responsavelLocal,
    ativa = ativa
)

fun Unidade.paraEntidade(em: Instant) = UnidadeEntidade(
    id = id.valor,
    nome = nome,
    segmento = segmento.name,
    cnpj = cnpj,
    endereco = endereco,
    municipio = municipio,
    uf = uf,
    responsavelLocal = responsavelLocal,
    ativa = ativa,
    atualizadoEm = em
)

fun ProfissionalEntidade.paraDominio() = Profissional(
    id = Id(id),
    nome = nome,
    email = email,
    perfil = Perfil.valueOf(perfil),
    registroProfissional = registroProfissional,
    unidades = unidades.map(::Id).toSet(),
    modulos = modulos.mapNotNull { runCatching { Modulo.valueOf(it) }.getOrNull() }.toSet(),
    ativo = ativo
)

fun Profissional.paraEntidade(em: Instant) = ProfissionalEntidade(
    id = id.valor,
    nome = nome,
    email = email,
    perfil = perfil.name,
    registroProfissional = registroProfissional,
    unidades = unidades.map { it.valor },
    modulos = modulos.map { it.name },
    ativo = ativo,
    atualizadoEm = em
)

fun ProdutoEntidade.paraDominio() = Produto(
    id = Id(id),
    unidadeId = Id(unidadeId),
    nome = nome,
    categoria = categoria,
    regras = regrasJson.desserializarRegras(),
    fichaTecnicaId = fichaTecnicaId?.let(::Id),
    ativo = ativo
)

fun Produto.paraEntidade(em: Instant, pendente: Boolean = false) = ProdutoEntidade(
    id = id.valor,
    unidadeId = unidadeId.valor,
    nome = nome,
    categoria = categoria,
    regrasJson = regras.serializar(),
    fichaTecnicaId = fichaTecnicaId?.valor,
    ativo = ativo,
    atualizadoEm = em,
    pendente = pendente
)

fun EquipamentoEntidade.paraDominio() = Equipamento(
    id = Id(id),
    unidadeId = Id(unidadeId),
    nome = nome,
    faixa = FaixaTemperatura(minimo, maximo),
    turnosObrigatorios = turnos.mapNotNull { runCatching { Turno.valueOf(it) }.getOrNull() }.toSet(),
    ativo = ativo
)

fun Equipamento.paraEntidade(em: Instant) = EquipamentoEntidade(
    id = id.valor,
    unidadeId = unidadeId.valor,
    nome = nome,
    minimo = faixa.minimo,
    maximo = faixa.maximo,
    turnos = turnosObrigatorios.map { it.name },
    ativo = ativo,
    atualizadoEm = em
)

fun DocumentoEntidade.paraDominio(arquivo: Anexo? = null) = Documento(
    id = Id(id),
    unidadeId = Id(unidadeId),
    titulo = titulo,
    tipo = TipoDocumento.valueOf(tipo),
    versao = versao,
    emitidoEm = emitidoEm,
    venceEm = venceEm,
    arquivo = arquivo,
    substituiVersao = substituiVersao?.let(::Id)
)

fun Documento.paraEntidade(em: Instant) = DocumentoEntidade(
    id = id.valor,
    unidadeId = unidadeId.valor,
    titulo = titulo,
    tipo = tipo.name,
    versao = versao,
    emitidoEm = emitidoEm,
    venceEm = venceEm,
    anexoId = arquivo?.id?.valor,
    substituiVersao = substituiVersao?.valor,
    atualizadoEm = em
)

// ── Lote ──────────────────────────────────────────────────────────────────

fun LoteEntidade.paraDominio(): Lote {
    val regra = runCatching {
        JsonDoAplicativo.decodeFromString<RegraJson>(regraJson).paraDominio()
    }.getOrNull()

    return Lote(
        id = Id(id),
        unidadeId = Id(unidadeId),
        produtoId = Id(produtoId),
        nomeDoProduto = nomeDoProduto,
        codigo = codigo,
        validade = ValidadeCalculada(
            manipuladoEm = manipuladoEm,
            venceEm = venceEm,
            regraAplicada = regra,
            conservacao = Conservacao.valueOf(conservacao),
            regraSugerida = regra != null && regraSugerida
        ),
        quantidade = quantidade,
        unidadeDeMedida = unidadeDeMedida,
        localId = localId?.let(::Id),
        nomeDoLocal = nomeDoLocal,
        autoria = Autoria(
            profissionalId = Id(autorId),
            nome = autorNome,
            registroProfissional = autorRegistro,
            em = criadoEm
        ),
        baixa = baixaMotivo?.let { motivo ->
            BaixaDeLote(
                motivo = MotivoDeBaixa.valueOf(motivo),
                quantidade = baixaQuantidade ?: quantidade,
                observacao = baixaObservacao,
                autoria = Autoria(Id(baixaAutorId ?: "sem-atribuicao"), baixaAutorNome ?: "Autoria da baixa não informada", baixaAutorRegistro, baixaEm ?: criadoEm),
                custoEstimado = baixaCustoEstimado
            )
        },
        etiquetasImpressas = etiquetasImpressas
    )
}

fun Lote.paraEntidade(pendente: Boolean = true, alertasEnviados: Set<DegrauDeAlerta> = emptySet()) =
    LoteEntidade(
        id = id.valor,
        unidadeId = unidadeId.valor,
        produtoId = produtoId.valor,
        nomeDoProduto = nomeDoProduto,
        codigo = codigo,
        manipuladoEm = validade.manipuladoEm,
        venceEm = validade.venceEm,
        conservacao = validade.conservacao.name,
        regraJson = validade.regraAplicada?.let { JsonDoAplicativo.encodeToString(it.paraJson()) } ?: "{}",
        regraSugerida = validade.regraSugerida,
        quantidade = quantidade,
        unidadeDeMedida = unidadeDeMedida,
        localId = localId?.valor,
        nomeDoLocal = nomeDoLocal,
        autorId = autoria.profissionalId.valor,
        autorNome = autoria.nome,
        autorRegistro = autoria.registroProfissional,
        criadoEm = autoria.em,
        etiquetasImpressas = etiquetasImpressas,
        baixaMotivo = baixa?.motivo?.name,
        baixaQuantidade = baixa?.quantidade,
        baixaObservacao = baixa?.observacao,
        baixaCustoEstimado = baixa?.custoEstimado,
        baixaEm = baixa?.autoria?.em,
        baixaAutorId = baixa?.autoria?.profissionalId?.valor,
        baixaAutorNome = baixa?.autoria?.nome,
        baixaAutorRegistro = baixa?.autoria?.registroProfissional,
        alertasEnviados = alertasEnviados.map { it.name },
        pendente = pendente
    )

fun LoteEntidade.degrausJaEnviados(): Set<DegrauDeAlerta> =
    alertasEnviados.mapNotNull { runCatching { DegrauDeAlerta.valueOf(it) }.getOrNull() }.toSet()

fun MovimentoEntidade.paraDominio() = MovimentoDeLote(
    id = Id(id),
    loteId = Id(loteId),
    tipo = TipoDeMovimento.valueOf(tipo),
    detalhe = detalhe,
    temperatura = temperatura,
    autoria = Autoria(
        profissionalId = Id(autorId),
        nome = autorNome,
        em = em,
        onde = if (latitude != null && longitude != null) Coordenada(latitude, longitude) else null
    )
)

fun MovimentoDeLote.paraEntidade(pendente: Boolean = true) = MovimentoEntidade(
    id = id.valor,
    loteId = loteId.valor,
    tipo = tipo.name,
    detalhe = detalhe,
    temperatura = temperatura,
    autorId = autoria.profissionalId.valor,
    autorNome = autoria.nome,
    em = autoria.em,
    latitude = autoria.onde?.latitude,
    longitude = autoria.onde?.longitude,
    pendente = pendente
)

// ── Temperatura ───────────────────────────────────────────────────────────

fun MedicaoEntidade.paraDominio() = MedicaoDeTemperatura(
    id = Id(id),
    unidadeId = Id(unidadeId),
    equipamentoId = Id(equipamentoId),
    nomeDoEquipamento = nomeDoEquipamento,
    faixa = FaixaTemperatura(minimo, maximo),
    leitura = leitura,
    turno = Turno.valueOf(turno),
    autoria = Autoria(Id(autorId), autorNome, autorRegistro, em),
    acaoCorretiva = acaoCorretiva?.let {
        br.com.saniflow.core.modelo.AcaoCorretiva(
            descricao = it,
            autoria = Autoria(Id(acaoAutorId ?: "sem-atribuicao"), acaoAutorNome ?: "Autoria da correção não informada", acaoAutorRegistro, acaoCorretivaEm ?: em)
        )
    }
)

fun MedicaoDeTemperatura.paraEntidade(pendente: Boolean = true) = MedicaoEntidade(
    id = id.valor,
    unidadeId = unidadeId.valor,
    equipamentoId = equipamentoId.valor,
    nomeDoEquipamento = nomeDoEquipamento,
    minimo = faixa.minimo,
    maximo = faixa.maximo,
    leitura = leitura,
    turno = turno.name,
    autorId = autoria.profissionalId.valor,
    autorNome = autoria.nome,
    autorRegistro = autoria.registroProfissional,
    em = autoria.em,
    acaoCorretiva = acaoCorretiva?.descricao,
    acaoCorretivaEm = acaoCorretiva?.autoria?.em,
    acaoAutorId = acaoCorretiva?.autoria?.profissionalId?.valor,
    acaoAutorNome = acaoCorretiva?.autoria?.nome,
    acaoAutorRegistro = acaoCorretiva?.autoria?.registroProfissional,
    pendente = pendente
)

@Serializable
private data class LeituraJson(val emMillis: Long, val temperatura: Double)

fun ResfriamentoEntidade.paraDominio() = Resfriamento(
    id = Id(id),
    unidadeId = Id(unidadeId),
    loteId = loteId?.let(::Id),
    nomeDoProduto = nomeDoProduto,
    codigoDoLote = codigoDoLote,
    iniciadoEm = iniciadoEm,
    temperaturaInicial = temperaturaInicial,
    temperaturaAlvo = temperaturaAlvo,
    limiteEmHoras = limiteEmHoras,
    leituras = runCatching {
        JsonDoAplicativo.decodeFromString<List<LeituraJson>>(leiturasJson)
            .map { LeituraDeResfriamento(Instant.ofEpochMilli(it.emMillis), it.temperatura) }
    }.getOrDefault(emptyList()),
    concluidoEm = concluidoEm,
    autoria = Autoria(Id(autorId), autorNome, em = iniciadoEm)
)

fun Resfriamento.paraEntidade(pendente: Boolean = true) = ResfriamentoEntidade(
    id = id.valor,
    unidadeId = unidadeId.valor,
    loteId = loteId?.valor,
    nomeDoProduto = nomeDoProduto,
    codigoDoLote = codigoDoLote,
    iniciadoEm = iniciadoEm,
    temperaturaInicial = temperaturaInicial,
    temperaturaAlvo = temperaturaAlvo,
    limiteEmHoras = limiteEmHoras,
    leiturasJson = JsonDoAplicativo.encodeToString(
        leituras.map { LeituraJson(it.em.toEpochMilli(), it.temperatura) }
    ),
    concluidoEm = concluidoEm,
    autorId = autoria.profissionalId.valor,
    autorNome = autoria.nome,
    pendente = pendente
)

/// ── Roteiro e visita ──────────────────────────────────────────────────────

/**
 * Modelo gravado no aparelho.
 *
 * Itens ilegíveis devolvem `null` e deixam registro no log. Antes caía em
 * silêncio nos itens da RDC 216, e uma visita feita com outro modelo ganhava
 * nota calculada sobre perguntas que ninguém respondeu.
 */
fun RoteiroEntidade.paraDominio(): Roteiro? = runCatching {
    Roteiro(
        id = Id(id),
        nome = nome,
        segmento = segmento?.let(RoteiroJson::segmento),
        versao = versao,
        itens = RoteiroJson.itensDeTexto(itensJson),
        substituiVersao = substituiVersao?.let(::Id),
        origemId = origemId?.let(::Id),
        situacao = SituacaoDoRoteiro.deCodigo(situacao),
        doSistema = doSistema
    )
}.onFailure { erro ->
    runCatching { android.util.Log.w("Bopra", "Modelo de visita $id ilegível no aparelho: ${erro.message}") }
}.getOrNull()

fun Roteiro.paraEntidade(em: Instant, pendente: Boolean = false, versaoNoServidor: Long? = null) = RoteiroEntidade(
    id = id.valor,
    nome = nome,
    segmento = segmento?.name,
    versao = versao,
    itensJson = RoteiroJson.itensParaTexto(itens),
    atualizadoEm = em,
    situacao = situacao.codigo,
    substituiVersao = substituiVersao?.valor,
    origemId = origemId?.valor,
    doSistema = doSistema,
    pendente = pendente,
    versaoNoServidor = versaoNoServidor
)

fun VisitaEntidade.paraDominio(
    respostas: Map<Id, RespostaDeVisita> = emptyMap(),
    naoConformidades: List<NaoConformidade> = emptyList(),
    tracadoDaAssinatura: ByteArray? = null
) = Visita(
    id = Id(id),
    unidadeId = Id(unidadeId),
    nomeDaUnidade = nomeDaUnidade,
    roteiroId = Id(roteiroId),
    nomeDoRoteiro = nomeDoRoteiro,
    donoId = Id(donoId),
    iniciadaEm = iniciadaEm,
    encerradaEm = encerradaEm,
    respostas = respostas,
    naoConformidades = naoConformidades,
    assinatura = assinaturaNome?.let {
        Assinatura(
            nomeDeQuemRecebeu = it,
            cargo = assinaturaCargo,
            tracadoPng = tracadoDaAssinatura,
            coletadaEm = assinaturaEm ?: iniciadaEm
        )
    },
    situacao = SituacaoDaVisita.valueOf(situacao),
    scoreAnterior = scoreAnterior,
    roteiroVersao = roteiroVersao,
    itensExtras = itensExtras()
)

/** Extras ilegíveis somem da tela, mas não derrubam a visita: a nota não depende deles. */
fun VisitaEntidade.itensExtras(): List<ItemDeRoteiro> =
    runCatching { RoteiroJson.itensDeTexto(itensExtrasJson) }.getOrDefault(emptyList())

fun Visita.paraEntidade(arquivoDaAssinatura: String? = null, pendente: Boolean = true) = VisitaEntidade(
    id = id.valor,
    unidadeId = unidadeId.valor,
    nomeDaUnidade = nomeDaUnidade,
    roteiroId = roteiroId.valor,
    nomeDoRoteiro = nomeDoRoteiro,
    donoId = donoId.valor,
    iniciadaEm = iniciadaEm,
    encerradaEm = encerradaEm,
    situacao = situacao.name,
    scoreAnterior = scoreAnterior,
    assinaturaNome = assinatura?.nomeDeQuemRecebeu,
    assinaturaCargo = assinatura?.cargo,
    assinaturaArquivo = arquivoDaAssinatura,
    assinaturaEm = assinatura?.coletadaEm,
    pendente = pendente,
    roteiroVersao = roteiroVersao,
    itensExtrasJson = RoteiroJson.itensParaTexto(itensExtras)
)

fun RespostaEntidade.paraDominio(anexosResolvidos: List<Anexo> = emptyList()) = RespostaDeVisita(
    itemId = Id(itemId),
    resposta = RespostaDeItem.valueOf(resposta),
    valor = valor,
    comentario = comentario,
    anexos = anexosResolvidos,
    respondidoEm = respondidoEm
)

fun RespostaDeVisita.paraEntidade(visitaId: Id, pendente: Boolean = true) = RespostaEntidade(
    visitaId = visitaId.valor,
    itemId = itemId.valor,
    resposta = resposta.name,
    comentario = comentario,
    anexos = anexos.map { it.id.valor },
    respondidoEm = respondidoEm,
    pendente = pendente,
    valor = valor
)

fun NaoConformidadeEntidade.paraDominio(anexosResolvidos: List<Anexo> = emptyList()) = NaoConformidade(
    id = Id(id),
    visitaId = Id(visitaId),
    itemId = itemId?.let(::Id),
    descricao = descricao,
    gravidade = Gravidade.valueOf(gravidade),
    prazo = prazo,
    responsavel = responsavel,
    anexos = anexosResolvidos,
    abertaEm = abertaEm,
    fechadaEm = fechadaEm,
    acaoCorretiva = acaoCorretiva,
    situacaoAcao = runCatching { br.com.saniflow.core.modelo.SituacaoDaAcaoCorretiva.valueOf(situacaoAcao.orEmpty()) }
        .getOrDefault(if (fechadaEm != null) br.com.saniflow.core.modelo.SituacaoDaAcaoCorretiva.CONCLUIDA else br.com.saniflow.core.modelo.SituacaoDaAcaoCorretiva.PENDENTE),
    execucaoDescricao = execucaoDescricao,
    execucaoEm = execucaoEm,
    resultadoEficacia = resultadoEficacia?.let { runCatching { br.com.saniflow.core.modelo.ResultadoDaEficacia.valueOf(it) }.getOrNull() },
    verificacaoDescricao = verificacaoDescricao,
    verificacaoEm = verificacaoEm,
    porQue = porQue,
    onde = onde,
    como = como,
    custoEstimadoCentavos = custoEstimadoCentavos
)

fun NaoConformidade.paraEntidade(unidadeId: Id, pendente: Boolean = true) = NaoConformidadeEntidade(
    id = id.valor,
    visitaId = visitaId.valor,
    unidadeId = unidadeId.valor,
    itemId = itemId?.valor,
    descricao = descricao,
    gravidade = gravidade.name,
    prazo = prazo,
    responsavel = responsavel,
    anexos = anexos.map { it.id.valor },
    abertaEm = abertaEm,
    fechadaEm = fechadaEm,
    pendente = pendente,
    acaoCorretiva = acaoCorretiva,
    situacaoAcao = situacaoAcao.name,
    execucaoDescricao = execucaoDescricao,
    execucaoEm = execucaoEm,
    resultadoEficacia = resultadoEficacia?.name,
    verificacaoDescricao = verificacaoDescricao,
    verificacaoEm = verificacaoEm,
    porQue = porQue,
    onde = onde,
    como = como,
    custoEstimadoCentavos = custoEstimadoCentavos
)

fun AnexoEntidade.paraDominio() = Anexo(
    id = Id(id),
    caminhoLocal = caminhoLocal,
    tipo = tipo,
    capturadoEm = capturadoEm,
    onde = if (latitude != null && longitude != null) {
        Coordenada(latitude, longitude, precisao)
    } else null,
    enviado = enviado
)

fun Anexo.paraEntidade() = AnexoEntidade(
    id = id.valor,
    caminhoLocal = caminhoLocal,
    tipo = tipo,
    capturadoEm = capturadoEm,
    latitude = onde?.latitude,
    longitude = onde?.longitude,
    precisao = onde?.precisaoEmMetros,
    enviado = enviado
)

// ── Agenda ────────────────────────────────────────────────────────────────

fun CompromissoEntidade.paraDominio() = Compromisso(
    id = Id(id),
    unidadeId = Id(unidadeId),
    profissionalId = Id(profissionalId),
    quando = quando,
    duracaoEmMinutos = duracaoEmMinutos,
    tipo = br.com.saniflow.core.modelo.TipoCompromisso.valueOf(tipo),
    situacao = br.com.saniflow.core.modelo.SituacaoCompromisso.valueOf(situacao),
    observacao = observacao
)

// ── Ficha técnica ─────────────────────────────────────────────────────────

@Serializable
data class ComposicaoJson(
    val kcal: Double = 0.0,
    val carboidratos: Double = 0.0,
    val acucaresTotais: Double = 0.0,
    val acucaresAdicionados: Double = 0.0,
    val proteinas: Double = 0.0,
    val gordurasTotais: Double = 0.0,
    val gordurasSaturadas: Double = 0.0,
    val gordurasTrans: Double = 0.0,
    val fibra: Double = 0.0,
    val sodio: Double = 0.0
)

fun ComposicaoNutricional.paraJson() = ComposicaoJson(
    kcal = valorEnergeticoKcal,
    carboidratos = carboidratosTotaisG,
    acucaresTotais = acucaresTotaisG,
    acucaresAdicionados = acucaresAdicionadosG,
    proteinas = proteinasG,
    gordurasTotais = gordurasTotaisG,
    gordurasSaturadas = gordurasSaturadasG,
    gordurasTrans = gordurasTransG,
    fibra = fibraAlimentarG,
    sodio = sodioMg
)

fun ComposicaoJson.paraDominio() = ComposicaoNutricional(
    valorEnergeticoKcal = kcal,
    carboidratosTotaisG = carboidratos,
    acucaresTotaisG = acucaresTotais,
    acucaresAdicionadosG = acucaresAdicionados,
    proteinasG = proteinas,
    gordurasTotaisG = gordurasTotais,
    gordurasSaturadasG = gordurasSaturadas,
    gordurasTransG = gordurasTrans,
    fibraAlimentarG = fibra,
    sodioMg = sodio
)

@Serializable
data class IngredienteJson(
    val insumoId: String,
    val nome: String,
    val quantidade: Double,
    val unidade: String,
    val fatorDeCorrecao: Double = 1.0,
    val observacao: String? = null
)

@Serializable
data class PassoJson(val ordem: Int, val descricao: String, val pontoCritico: Boolean = false)

fun InsumoEntidade.paraDominio() = Insumo(
    id = Id(id),
    nome = nome,
    preco = Preco(
        valor = Dinheiro(precoCentavos),
        por = Quantidade(precoPorQuantidade, UnidadeDeMedida.valueOf(precoPorUnidade))
    ),
    composicaoPor100 = runCatching {
        JsonDoAplicativo.decodeFromString<ComposicaoJson>(composicaoJson).paraDominio()
    }.getOrDefault(ComposicaoNutricional.ZERO),
    densidade = densidade,
    alergenicos = alergenicos.mapNotNull { runCatching { Alergenico.valueOf(it) }.getOrNull() }.toSet(),
    podeConter = podeConter.mapNotNull { runCatching { Alergenico.valueOf(it) }.getOrNull() }.toSet(),
    origemDaComposicao = runCatching { OrigemDaComposicao.valueOf(origemDaComposicao) }
        .getOrDefault(OrigemDaComposicao.ESTIMADA),
    referenciaDaComposicao = referenciaDaComposicao,
    transgenico = transgenico
)

fun Insumo.paraEntidade(
    unidadeId: Id,
    em: Instant,
    pendente: Boolean = false,
    versaoNoServidor: Long? = null
) = InsumoEntidade(
    id = id.valor,
    unidadeId = unidadeId.valor,
    nome = nome,
    precoCentavos = preco.valor.centavos,
    precoPorQuantidade = preco.por.valor,
    precoPorUnidade = preco.por.unidade.name,
    composicaoJson = JsonDoAplicativo.encodeToString(composicaoPor100.paraJson()),
    densidade = densidade,
    alergenicos = alergenicos.map { it.name },
    podeConter = podeConter.map { it.name },
    origemDaComposicao = origemDaComposicao.name,
    referenciaDaComposicao = referenciaDaComposicao,
    transgenico = transgenico,
    atualizadoEm = em,
    pendente = pendente,
    versaoNoServidor = versaoNoServidor
)

fun FichaEntidade.paraDominio() = FichaTecnica(
    id = Id(id),
    unidadeId = Id(unidadeId),
    nome = nome,
    tipo = tipo,
    versao = versao,
    porcoes = porcoes,
    rendimento = Quantidade(rendimentoValor, UnidadeDeMedida.valueOf(rendimentoUnidade)),
    tempoDePreparoEmMinutos = tempoDePreparoEmMinutos,
    conservacao = Conservacao.valueOf(conservacao),
    validadeEmDias = validadeEmDias,
    ingredientes = runCatching {
        JsonDoAplicativo.decodeFromString<List<IngredienteJson>>(ingredientesJson).map {
            IngredienteDaFicha(
                insumoId = Id(it.insumoId),
                nome = it.nome,
                quantidadeBruta = Quantidade(it.quantidade, UnidadeDeMedida.valueOf(it.unidade)),
                fatorDeCorrecao = it.fatorDeCorrecao,
                observacao = it.observacao
            )
        }
    }.getOrDefault(emptyList()),
    modoDePreparo = runCatching {
        JsonDoAplicativo.decodeFromString<List<PassoJson>>(modoDePreparoJson).map {
            PassoDePreparo(it.ordem, it.descricao, it.pontoCritico)
        }
    }.getOrDefault(emptyList()),
    utensilios = utensilios,
    atualizadaEm = atualizadaEm,
    substituiVersao = substituiVersao?.let(::Id),
    produtoId = produtoId?.let(::Id)
)

fun FichaTecnica.paraEntidade(
    em: Instant,
    pendente: Boolean = false,
    versaoNoServidor: Long? = null
) = FichaEntidade(
    id = id.valor,
    unidadeId = unidadeId.valor,
    nome = nome,
    tipo = tipo,
    versao = versao,
    porcoes = porcoes,
    rendimentoValor = rendimento.valor,
    rendimentoUnidade = rendimento.unidade.name,
    tempoDePreparoEmMinutos = tempoDePreparoEmMinutos,
    conservacao = conservacao.name,
    validadeEmDias = validadeEmDias,
    ingredientesJson = JsonDoAplicativo.encodeToString(
        ingredientes.map {
            IngredienteJson(
                insumoId = it.insumoId.valor,
                nome = it.nome,
                quantidade = it.quantidadeBruta.valor,
                unidade = it.quantidadeBruta.unidade.name,
                fatorDeCorrecao = it.fatorDeCorrecao,
                observacao = it.observacao
            )
        }
    ),
    modoDePreparoJson = JsonDoAplicativo.encodeToString(
        modoDePreparo.map { PassoJson(it.ordem, it.descricao, it.pontoCritico) }
    ),
    utensilios = utensilios,
    substituiVersao = substituiVersao?.valor,
    atualizadaEm = em,
    pendente = pendente,
    produtoId = produtoId?.valor,
    versaoNoServidor = versaoNoServidor
)

// ── Impressão ─────────────────────────────────────────────────────────────

fun TrabalhoDeImpressaoEntidade.paraDominio(itens: List<ItemDeImpressaoEntidade>) = TrabalhoDeImpressao(
    id = Id(id),
    unidadeId = Id(unidadeId),
    nome = nome,
    impressora = impressora,
    itens = itens.sortedBy { it.ordem }.map {
        ItemDeImpressao(
            id = Id(it.id),
            loteId = Id(it.loteId),
            descricao = it.descricao,
            quantidade = it.quantidade,
            emitidas = it.emitidas,
            erro = it.erro
        )
    },
    criadoEm = criadoEm,
    pausado = pausado,
    concluidoEm = concluidoEm
)
