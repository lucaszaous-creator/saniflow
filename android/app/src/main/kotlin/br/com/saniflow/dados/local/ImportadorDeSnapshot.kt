package br.com.saniflow.dados.local

import androidx.room.withTransaction
import kotlinx.coroutines.CancellationException
import br.com.saniflow.core.checklist.RoteiroRdc216
import br.com.saniflow.core.modelo.Id
import br.com.saniflow.core.modelo.Perfil
import br.com.saniflow.dados.rede.ApiSaniflow
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.encodeToString
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset

/** Aplica a carteira do servidor em uma transação, preservando tudo que ainda está na fila offline. */
object ImportadorDeSnapshot {

    data class Resultado(val registrosImportados: Int, val registrosInvalidos: Int)

    suspend fun aplicar(
        banco: BancoLocal,
        snapshot: ApiSaniflow.RespostaDeSnapshot,
        profissionalId: String,
        nome: String,
        email: String,
        perfil: Perfil,
        registroProfissional: String?
    ): Resultado {
        val unidadesPorId = snapshot.unidades.associateBy { it.id }
        val fichaPorProduto = snapshot.registros.entries
            .firstOrNull { it.key.equals("ficha_tecnica", ignoreCase = true) }
            ?.value.orEmpty()
            .sortedWith(compareBy({ inteiro(it.corpo, "versao") ?: 1 }, { it.id }))
            .mapNotNull { ficha -> texto(ficha.corpo, "produtoId")?.let { "${ficha.unidadeId}:$it" to ficha.id } }
            .toMap()
        val profissionais = snapshot.profissionais.ifEmpty {
            listOf(ApiSaniflow.ProfissionalDoSnapshot(
                id = profissionalId,
                nome = nome,
                email = email,
                perfil = perfil.name,
                registroProfissional = registroProfissional,
                unidades = snapshot.unidades.map { it.id }
            ))
        }
        val agora = instante(snapshot.geradoEm, Instant.now())
        var importados = 0
        var invalidos = 0

        banco.withTransaction {
            // Read the outbox under the same write transaction as replacement.
            // Otherwise a field record created between this read and the clears
            // below could be overwritten by an older server snapshot.
            val pendentes = banco.sincronizacaoDao().pendentes()
            val cadastro = banco.cadastroDao()
            val lotes = banco.loteDao()
            val temperaturas = banco.temperaturaDao()
            val visitas = banco.visitaDao()

            // O snapshot é completo e não contém tombstones. A substituição só
            // pode concluir se todos os registros conhecidos forem importáveis;
            // qualquer falha abaixo desfaz também estas remoções.
            cadastro.limparUnidadesDoSnapshot()
            cadastro.limparProfissionaisDoSnapshot()
            cadastro.limparProdutosConfirmados()
            cadastro.limparEquipamentosDoSnapshot()
            cadastro.limparLocaisDoSnapshot()
            cadastro.limparDocumentosDoSnapshot()
            cadastro.limparCompromissosDoSnapshot()
            cadastro.limparInsumosDoSnapshot()
            cadastro.limparFichasConfirmadas()
            cadastro.limparRoteirosConfirmados()
            lotes.limparLotesConfirmados()
            lotes.limparMovimentosConfirmados()
            temperaturas.limparMedicoesConfirmadas()
            temperaturas.limparResfriamentosConfirmados()
            visitas.limparVisitasConfirmadas()
            visitas.limparRespostasConfirmadas()
            visitas.limparNaoConformidadesConfirmadas()
            banco.ocorrenciaDao().limparConfirmadas()

            cadastro.salvarUnidades(snapshot.unidades.map { unidade ->
                UnidadeEntidade(
                    id = unidade.id,
                    nome = unidade.nome,
                    segmento = enumSeguro(unidade.segmento),
                    cnpj = unidade.cnpj,
                    endereco = null,
                    municipio = unidade.municipio,
                    uf = unidade.uf,
                    responsavelLocal = unidade.responsavelLocal,
                    atualizadoEm = agora,
                    timeZone = java.time.ZoneId.of(unidade.timeZone).id
                )
            })
            cadastro.salvarProfissionais(profissionais.map { pessoa ->
                ProfissionalEntidade(
                    id = pessoa.id,
                    nome = pessoa.nome,
                    email = pessoa.email,
                    perfil = perfilSeguro(pessoa.perfil).name,
                    registroProfissional = pessoa.registroProfissional,
                    unidades = pessoa.unidades,
                    modulos = pessoa.modulos.map(::enumSeguro),
                    modulosPorUnidade = JsonDoAplicativo.encodeToString(pessoa.modulosPorUnidade),
                    atualizadoEm = agora
                )
            })

            // Modelos valem para a organização inteira e chegam fora de `registros`.
            // Servidor antigo não manda a chave; aí a RDC 216 do núcleo continua valendo.
            snapshot.roteiros.orEmpty().forEach { modelo ->
                if (temPendente(pendentes, "roteiro", modelo.id, modelo.corpo)) return@forEach
                val entidade = runCatching { roteiroDoSnapshot(modelo, agora) }.getOrNull()
                if (entidade == null) {
                    // Um modelo quebrado não pode travar a carteira inteira: fica de
                    // fora da lista de escolha e aparece na contagem de inválidos.
                    invalidos++
                    return@forEach
                }
                cadastro.salvarRoteiros(listOf(entidade))
                banco.sincronizacaoDao().salvarVersao(VersaoDeRegistroEntidade("ROTEIRO", modelo.id, modelo.versao))
                importados++
            }
            if (cadastro.roteiro(RoteiroRdc216.ID) == null) {
                cadastro.salvarRoteiros(listOf(RoteiroRdc216.roteiro().paraEntidade(agora)))
            }

            snapshot.registros.forEach { (tipo, registros) ->
                registros.forEach recordLoop@ { registro ->
                    require(registro.unidadeId in unidadesPorId) { "O snapshot contém registro fora da carteira autorizada." }
                    val corpo = registro.corpo
                    if (temPendente(pendentes, tipo, registro.id, corpo)) return@recordLoop
                    val quando = instante(registro.atualizadoEm, agora)
                    runCatching {
                        when (tipo.lowercase()) {
                            "produto" -> { cadastro.salvarProdutos(listOf(produto(registro, quando, fichaPorProduto["${registro.unidadeId}:${registro.id}"]))); true }
                            "equipamento" -> {
                                val equipamento = requireNotNull(equipamento(registro, quando)) { "Equipamento sem faixa." }
                                equipamento.paraDominio()
                                cadastro.salvarEquipamentos(listOf(equipamento)); true
                            }
                            "local" -> { cadastro.salvarLocais(listOf(local(registro))); true }
                            "insumo" -> { cadastro.salvarInsumos(listOf(insumo(registro, quando))); true }
                            "ficha_tecnica" -> { cadastro.salvarFichas(listOf(ficha(registro, quando))); true }
                            "lote" -> { lotes.salvar(lote(registro, quando, unidadesPorId[registro.unidadeId]?.timeZone ?: "America/Sao_Paulo")); true }
                            "movimento_de_lote" -> { lotes.salvarMovimento(movimento(registro, quando)); true }
                            "medicao" -> { temperaturas.salvar(medicao(registro, quando)); true }
                            "resfriamento" -> { temperaturas.salvarResfriamento(resfriamento(registro, quando)); true }
                            "visita" -> { visitas.salvar(visita(registro, quando, unidadesPorId)); true }
                            "resposta_de_visita" -> { visitas.salvarResposta(resposta(registro, quando)); true }
                            "nao_conformidade" -> { visitas.salvarNaoConformidade(naoConformidade(registro, quando)); true }
                            "documento" -> { cadastro.salvarDocumentos(listOf(documento(registro, quando))); true }
                            "compromisso" -> { cadastro.salvarCompromissos(listOf(compromisso(registro, quando, unidadesPorId))); true }
                            "ocorrencia" -> { banco.ocorrenciaDao().salvar(ocorrencia(registro)); true }
                            "anexo" -> {
                                val antigo = banco.anexoDao().buscarUm(registro.id)
                                val hash = requireNotNull(texto(corpo, "sha256"))
                                require(Regex("[0-9a-f]{64}").matches(hash) && texto(corpo, "tipo") == "image/jpeg")
                                val visita = requireNotNull(texto(corpo, "visitaId"))
                                require(antigo == null || (antigo.unidadeId == null || antigo.unidadeId == registro.unidadeId) &&
                                    (antigo.visitaId == null || antigo.visitaId == visita) && (antigo.sha256 == null || antigo.sha256 == hash))
                                banco.anexoDao().salvar(AnexoEntidade(registro.id, antigo?.caminhoLocal ?: "", "image/jpeg",
                                    instante(corpo, "capturadoEmMillis", quando), numero(corpo, "latitude"), numero(corpo, "longitude"), null,
                                    true, requireNotNull(texto(corpo, "arquivoCaminho")), registro.unidadeId, visita, hash))
                                true
                            }
                            else -> false
                        }
                    }.fold(
                        onSuccess = {
                            if (it) {
                                banco.sincronizacaoDao().salvarVersao(
                                    VersaoDeRegistroEntidade(tipo.uppercase(), ChaveDeVersao.registro(tipo, registro.id, registro.corpo.toString()), registro.versao)
                                )
                                importados++
                            } else invalidos++
                        },
                        onFailure = { erro ->
                            if (erro is CancellationException) throw erro
                            throw IllegalStateException("Atualização incompleta: registro de $tipo inválido. A cópia local foi preservada.", erro)
                        }
                    )
                }
            }
            cadastro.atualizarVinculosDasFichas()
        }
        return Resultado(importados, invalidos)
    }

    /** Converte o modelo do snapshot, conferindo itens, faixas e opções antes de gravar. */
    internal fun roteiroDoSnapshot(modelo: ApiSaniflow.RoteiroDoSnapshot, padrao: Instant): RoteiroEntidade {
        val roteiro = RoteiroJson.deCorpo(modelo.id, modelo.corpo)
        require(roteiro.id.valor == modelo.id) { "Modelo com id divergente do registro." }
        return roteiro.paraEntidade(instante(modelo.atualizadoEm, padrao), pendente = false, versaoNoServidor = modelo.versao)
    }

    private fun temPendente(
        pendentes: List<AlteracaoPendenteEntidade>,
        tipo: String,
        id: String,
        corpo: JsonObject
    ): Boolean {
        val nome = tipo.uppercase()
        return pendentes.any { alteracao ->
            if (alteracao.entidade.uppercase() != nome) return@any false
            if (alteracao.registroId == id) return@any true
            tipo.equals("resposta_de_visita", true) && runCatching {
                val local = JsonDoAplicativo.parseToJsonElement(alteracao.corpo).jsonObject
                texto(local, "visitaId") == texto(corpo, "visitaId") &&
                    texto(local, "itemId") == texto(corpo, "itemId")
            }.getOrDefault(false)
        }
    }

    private fun produto(row: ApiSaniflow.RegistroDoSnapshot, em: Instant, fichaSincronizada: String? = null) = ProdutoEntidade(
        id = row.id, unidadeId = row.unidadeId,
        nome = texto(row.corpo, "nome") ?: "Produto",
        categoria = texto(row.corpo, "categoria"),
        regrasJson = row.corpo["regras"]?.toString() ?: "{}",
        fichaTecnicaId = fichaSincronizada ?: texto(row.corpo, "fichaTecnicaId"),
        ativo = booleano(row.corpo, "ativo") ?: true,
        atualizadoEm = em,
        pendente = false
    )

    private fun equipamento(row: ApiSaniflow.RegistroDoSnapshot, em: Instant): EquipamentoEntidade? {
        val minimo = numero(row.corpo, "minimo")
        val maximo = numero(row.corpo, "maximo")
        // A faixa é obrigatória no domínio. Sem limites explícitos, não criamos
        // uma faixa fictícia só para preencher o banco local.
        if (minimo == null && maximo == null) return null
        return EquipamentoEntidade(
            id = row.id, unidadeId = row.unidadeId,
            nome = texto(row.corpo, "nome") ?: "Equipamento",
            minimo = minimo, maximo = maximo,
            turnos = lista(row.corpo, "turnos").map(::enumSeguro),
            ativo = booleano(row.corpo, "ativo") ?: true,
            atualizadoEm = em
        )
    }

    private fun local(row: ApiSaniflow.RegistroDoSnapshot) = LocalEntidade(
        id = row.id, unidadeId = row.unidadeId,
        nome = texto(row.corpo, "nome") ?: "Local",
        equipamentoId = texto(row.corpo, "equipamentoId"),
        prateleira = texto(row.corpo, "prateleira")
    )

    private fun lote(row: ApiSaniflow.RegistroDoSnapshot, em: Instant, fusoDaUnidade: String): LoteEntidade {
        val body = row.corpo
        val fuso = java.time.ZoneId.of(row.timeZone ?: fusoDaUnidade).id
        val manipulado = br.com.saniflow.dados.rede.dataHoraDoLote(requireNotNull(texto(body, "manipuladoEmIso")), fuso)
        val vence = br.com.saniflow.dados.rede.dataHoraDoLote(requireNotNull(texto(body, "venceEmIso")), fuso)
        require(vence >= manipulado) { "Validade do lote inválida." }
        val regra = regraDoLote(body["regra"])
        // Fallback é o registro real no servidor, nunca captura/manipulação ou updatedAt.
        val criado = if(body["criadoEmMillis"] == null || body["criadoEmMillis"] == JsonNull) {
            requireNotNull(row.registradoEmMillis) { "Tempo de registro do lote indisponível." }
        } else requireNotNull(longo(body,"criadoEmMillis")) { "Tempo de criação do lote inválido." }
        val autorConhecido = !texto(body,"autorId").isNullOrBlank() && !texto(body,"autorNome").isNullOrBlank()
        return LoteEntidade(
            id = row.id, unidadeId = row.unidadeId,
            produtoId = texto(body, "produtoId") ?: "",
            nomeDoProduto = texto(body, "nomeDoProduto") ?: "Produto",
            codigo = texto(body, "codigo") ?: row.id,
            reservaId = texto(body, "reservaId"),
            timeZone = fuso,
            manipuladoEm = manipulado, venceEm = vence,
            conservacao = enumSeguro(texto(body, "conservacao") ?: "RESFRIADO"),
            regraJson = regra?.let { JsonDoAplicativo.encodeToString(it) } ?: "{}",
            regraSugerida = regra != null && (booleano(body, "regraSugerida") ?: false),
            quantidade = numero(body, "quantidade") ?: 0.0,
            unidadeDeMedida = br.com.saniflow.dados.rede.unidadeDoLoteParaExibicao(requireNotNull(texto(body, "unidadeDeMedida"))),
            localId = texto(body, "localId"), nomeDoLocal = texto(body, "nomeDoLocal"),
            autorId = if(autorConhecido) texto(body,"autorId")!! else "sem-atribuicao",
            autorNome = if(autorConhecido) texto(body,"autorNome")!! else "Atribuição indisponível",
            autorRegistro = if(autorConhecido) texto(body,"autorRegistro") else null,
            criadoEm = Instant.ofEpochMilli(criado),
            etiquetasImpressas = inteiro(body, "etiquetasImpressas") ?: 0,
            baixaMotivo = texto(body, "baixaMotivo"),
            baixaQuantidade = numero(body, "baixaQuantidade"),
            baixaObservacao = texto(body, "baixaObservacao"),
            baixaCustoEstimado = longo(body, "baixaCustoEstimado"),
            baixaEm = instanteOpcional(body, "baixaEmMillis"),
            baixaAutorId = texto(body, "baixaAutorId"),
            baixaAutorNome = texto(body, "baixaAutorNome"),
            baixaAutorRegistro = texto(body, "baixaAutorRegistro"),
            pendente = false
        )
    }

    internal fun regraDoLote(valor: JsonElement?): RegraJson? {
        if (valor == null || valor == JsonNull || valor == JsonObject(emptyMap())) return null
        require(valor is JsonObject) { "Regra do lote inválida." }
        val normalizada = JsonObject(valor.mapValues { (chave, item) ->
            if (chave in setOf("unidade", "base")) JsonPrimitive(enumSeguro(item.jsonPrimitive.content)) else item
        })
        return JsonDoAplicativo.decodeFromString<RegraJson>(normalizada.toString()).also { it.paraDominio() }
    }

    private fun movimento(row: ApiSaniflow.RegistroDoSnapshot, em: Instant): MovimentoEntidade {
        val body = row.corpo
        return MovimentoEntidade(
            id = row.id, loteId = texto(body, "loteId") ?: "",
            tipo = enumSeguro(texto(body, "tipo") ?: "ARMAZENADO"),
            detalhe = texto(body, "detalhe"), temperatura = numero(body, "temperatura"),
            autorId = texto(body, "autorId") ?: "sem-atribuicao",
            autorNome = texto(body, "autorNome") ?: "Atribuição indisponível",
            em = instante(body, "emMillis", em), latitude = numero(body, "latitude"),
            longitude = numero(body, "longitude"), pendente = false
        )
    }

    private fun medicao(row: ApiSaniflow.RegistroDoSnapshot, em: Instant): MedicaoEntidade {
        val body = row.corpo
        val minimo = numero(body, "minimo")
        val maximo = numero(body, "maximo")
        require(minimo != null || maximo != null) { "Medição sem faixa histórica; sincronização requer correção do registro de origem." }
        require((minimo == null || minimo.isFinite()) && (maximo == null || maximo.isFinite()) &&
            (minimo == null || maximo == null || minimo <= maximo)) { "Faixa histórica da medição inválida." }
        return MedicaoEntidade(
            id = row.id, unidadeId = row.unidadeId,
            equipamentoId = texto(body, "equipamentoId") ?: "",
            nomeDoEquipamento = texto(body, "nomeDoEquipamento") ?: "Equipamento",
            minimo = minimo, maximo = maximo,
            leitura = numero(body, "leitura") ?: error("leitura ausente"),
            turno = enumSeguro(texto(body, "turno") ?: "MANHA"),
            autorId = texto(body, "autorId") ?: "sem-atribuicao",
            autorNome = texto(body, "autorNome") ?: "Atribuição indisponível",
            autorRegistro = texto(body, "autorRegistro"),
            em = instante(body, "emMillis", em),
            acaoCorretiva = texto(body, "acaoCorretiva"),
            acaoCorretivaEm = instanteOpcional(body, "acaoCorretivaEmMillis"),
            acaoAutorId = texto(body, "acaoAutorId"), acaoAutorNome = texto(body, "acaoAutorNome"),
            acaoAutorRegistro = texto(body, "acaoAutorRegistro"),
            pendente = false
        )
    }

    private fun resfriamento(row: ApiSaniflow.RegistroDoSnapshot, em: Instant): ResfriamentoEntidade {
        val body = row.corpo
        val leituras = buildJsonArray {
            (body["leituras"] as? JsonArray).orEmpty().forEach { item ->
                val leitura = item as? JsonObject ?: error("Leitura sem horário não pode ser reconstruída.")
                val momento = longo(leitura, "emMillis") ?: error("Horário da leitura ausente.")
                val temperatura = numero(leitura, "temperatura") ?: error("Temperatura da leitura ausente.")
                add(buildJsonObject {
                    put("emMillis", momento)
                    put("temperatura", temperatura)
                })
            }
        }.let(JsonDoAplicativo::encodeToString)
        return ResfriamentoEntidade(
            id = row.id, unidadeId = row.unidadeId,
            loteId = texto(body, "loteId"), nomeDoProduto = texto(body, "nomeDoProduto") ?: "Produto",
            codigoDoLote = texto(body, "codigoDoLote"),
            iniciadoEm = instante(body, "iniciadoEmMillis", em),
            temperaturaInicial = numero(body, "temperaturaInicial") ?: error("temperatura inicial ausente"),
            temperaturaAlvo = numero(body, "temperaturaAlvo") ?: error("temperatura alvo ausente"),
            limiteEmHoras = inteiro(body, "limiteEmHoras") ?: error("limite ausente"),
            leiturasJson = leituras,
            concluidoEm = instanteOpcional(body, "concluidoEmMillis"),
            autorId = texto(body, "autorId") ?: "sem-atribuicao",
            autorNome = texto(body, "autorNome") ?: "Atribuição indisponível",
            pendente = false
        )
    }

    private fun visita(
        row: ApiSaniflow.RegistroDoSnapshot,
        em: Instant,
        unidades: Map<String, ApiSaniflow.UnidadeDoSnapshot>
    ) = VisitaEntidade(
        id = row.id, unidadeId = row.unidadeId,
        nomeDaUnidade = unidades[row.unidadeId]?.nome ?: "Unidade",
        roteiroId = texto(row.corpo, "roteiroId") ?: RoteiroRdc216.ID,
        nomeDoRoteiro = texto(row.corpo, "nomeDoRoteiro") ?: RoteiroRdc216.NOME,
        donoId = texto(row.corpo, "donoId") ?: "sem-atribuicao",
        iniciadaEm = instante(row.corpo, "iniciadaEmMillis", em),
        encerradaEm = instanteOpcional(row.corpo, "encerradaEmMillis"),
        situacao = enumSeguro(texto(row.corpo, "situacao") ?: "RASCUNHO"),
        scoreAnterior = inteiro(row.corpo, "score"),
        assinaturaNome = texto(row.corpo, "assinaturaNome"),
        assinaturaCargo = texto(row.corpo, "assinaturaCargo"),
        assinaturaEm = instanteOpcional(row.corpo, "assinaturaEmMillis"),
        pendente = false,
        roteiroVersao = inteiro(row.corpo, "roteiroVersao") ?: 1,
        itensExtrasJson = (row.corpo["itensExtras"] as? JsonArray)
            ?.let { extras -> RoteiroJson.itensParaTexto(extras.map { RoteiroJson.itemDeJson(it.jsonObject) }) }
            ?: "[]"
    )

    private fun resposta(row: ApiSaniflow.RegistroDoSnapshot, em: Instant): RespostaEntidade {
        val body = row.corpo
        return RespostaEntidade(
            visitaId = texto(body, "visitaId") ?: error("visitaId ausente"),
            itemId = texto(body, "itemId") ?: error("itemId ausente"),
            resposta = enumSeguro(texto(body, "resposta") ?: error("resposta ausente")),
            comentario = texto(body, "comentario"), anexos = lista(body, "anexos"),
            respondidoEm = instante(body, "respondidoEmMillis", em), pendente = false,
            valor = texto(body, "valor")
        )
    }

    private fun naoConformidade(row: ApiSaniflow.RegistroDoSnapshot, em: Instant): NaoConformidadeEntidade {
        val body = row.corpo
        return NaoConformidadeEntidade(
            id = row.id, visitaId = texto(body, "visitaId") ?: error("visitaId ausente"),
            unidadeId = row.unidadeId, itemId = texto(body, "itemId"),
            descricao = texto(body, "descricao") ?: "",
            gravidade = enumSeguro(texto(body, "gravidade") ?: "MEDIA"),
            prazo = texto(body, "prazoIso")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
                ?: em.atZone(ZoneOffset.UTC).toLocalDate(),
            responsavel = texto(body, "responsavel") ?: "Não atribuído",
            anexos = lista(body, "anexos"),
            abertaEm = instante(body, "abertaEmMillis", em),
            fechadaEm = if (booleano(body, "fechada") == true || texto(body, "fechada") == "true") instante(body, "fechadaEmMillis", em) else null,
            pendente = false,
            acaoCorretiva = texto(body, "acaoCorretiva"),
            situacaoAcao = texto(body, "situacaoAcao"),
            execucaoDescricao = texto(body, "execucaoDescricao"),
            execucaoEm = instanteOpcional(body, "execucaoEmMillis"),
            resultadoEficacia = texto(body, "resultadoEficacia"),
            verificacaoDescricao = texto(body, "verificacaoDescricao"),
            verificacaoEm = instanteOpcional(body, "verificacaoEmMillis"),
            versaoNoServidor = row.versao,
            porQue = texto(body, "porQue"),
            onde = texto(body, "onde"),
            como = texto(body, "como"),
            custoEstimadoCentavos = longo(body, "custoEstimadoCentavos")
        )
    }

    private fun documento(row: ApiSaniflow.RegistroDoSnapshot, em: Instant) = DocumentoEntidade(
        id = row.id, unidadeId = row.unidadeId,
        titulo = texto(row.corpo, "titulo") ?: "Documento",
        tipo = enumSeguro(texto(row.corpo, "tipo") ?: "OUTRO"),
        versao = inteiro(row.corpo, "versao") ?: 1,
        emitidoEm = texto(row.corpo, "emitidoEmIso")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
            ?: em.atZone(ZoneOffset.UTC).toLocalDate(),
        venceEm = texto(row.corpo, "venceEmIso")?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
        anexoId = texto(row.corpo, "anexoId"), substituiVersao = texto(row.corpo, "substituiVersao"),
        atualizadoEm = em, arquivoCaminho = texto(row.corpo, "arquivoCaminho")
    )

    private fun ficha(row: ApiSaniflow.RegistroDoSnapshot, em: Instant): FichaEntidade {
        val body = row.corpo
        val rendimento = body["rendimento"] as? JsonObject
        val rendimentoValor = numero(body, "rendimentoValor") ?: rendimento?.get("valor")?.jsonPrimitive?.doubleOrNull
            ?: error("Rendimento da ficha ausente")
        val rendimentoUnidade = texto(body, "rendimentoUnidade") ?: texto(rendimento ?: JsonObject(emptyMap()), "unidade")
            ?: error("Unidade de rendimento ausente")
        val ingredientes = body["ingredientes"] as? JsonArray ?: error("Ingredientes da ficha ausentes")
        val modo = body["modoDePreparo"] as? JsonArray ?: error("Modo de preparo ausente")
        return FichaEntidade(
            id = row.id, unidadeId = row.unidadeId,
            nome = texto(body, "nome") ?: error("Nome da ficha ausente"),
            tipo = texto(body, "tipo"), versao = inteiro(body, "versao") ?: 1,
            porcoes = inteiro(body, "porcoes") ?: error("Porções da ficha ausentes"),
            rendimentoValor = rendimentoValor, rendimentoUnidade = enumSeguro(rendimentoUnidade),
            tempoDePreparoEmMinutos = inteiro(body, "tempoDePreparoEmMinutos"),
            conservacao = enumSeguro(texto(body, "conservacao") ?: error("Conservação da ficha ausente")),
            validadeEmDias = inteiro(body, "validadeEmDias"),
            ingredientesJson = ingredientes.toString(), modoDePreparoJson = modo.toString(),
            utensilios = lista(body, "utensilios"), substituiVersao = texto(body, "substituiVersao"),
            atualizadaEm = em, pendente = false,
            produtoId = texto(body, "produtoId"),
            versaoNoServidor = row.versao,
            arquivado = booleano(body, "arquivado") ?: false
        )
    }

    private fun insumo(row: ApiSaniflow.RegistroDoSnapshot, em: Instant): InsumoEntidade {
        val body = row.corpo
        val composicao = (body["composicaoPor100"] ?: body["composicao"]) as? JsonObject
            ?: error("Composição nutricional do insumo ausente")
        fun medida(abreviado: String, longo: String) =
            numero(composicao, abreviado) ?: numero(composicao, longo)
            ?: error("O campo nutricional $longo do insumo está ausente")
        val composicaoLocal = buildJsonObject {
            put("kcal", medida("kcal", "valorEnergeticoKcal"))
            put("carboidratos", medida("carboidratos", "carboidratosTotaisG"))
            put("acucaresTotais", medida("acucaresTotais", "acucaresTotaisG"))
            put("acucaresAdicionados", medida("acucaresAdicionados", "acucaresAdicionadosG"))
            put("proteinas", medida("proteinas", "proteinasG"))
            put("gordurasTotais", medida("gordurasTotais", "gordurasTotaisG"))
            put("gordurasSaturadas", medida("gordurasSaturadas", "gordurasSaturadasG"))
            put("gordurasTrans", medida("gordurasTrans", "gordurasTransG"))
            put("fibra", medida("fibra", "fibraAlimentarG"))
            put("sodio", medida("sodio", "sodioMg"))
        }
        val nome = texto(body, "nome")?.takeIf(String::isNotBlank) ?: error("Nome do insumo ausente")
        val custoOculto = booleano(body, "custoOculto") == true
        val centavos = longo(body, "precoCentavos") ?: if (custoOculto) 0L else error("Preço de compra do insumo ausente")
        require(centavos >= 0) { "O preço de compra do insumo não pode ser negativo." }
        val quantidadeDoPreco = numero(body, "precoPorQuantidade") ?: if (custoOculto) 1.0 else error("Quantidade de compra do insumo ausente")
        require(quantidadeDoPreco.isFinite() && quantidadeDoPreco > 0.0) {
            "A quantidade de compra do insumo precisa ser positiva."
        }
        val unidadeDoPreco = texto(body, "precoPorUnidade") ?: if (custoOculto) "GRAMA" else error("Unidade de compra do insumo ausente")
        require(unidadeDoPreco in setOf("GRAMA", "QUILO", "MILILITRO", "LITRO", "UNIDADE")) {
            "Unidade de compra do insumo desconhecida: $unidadeDoPreco"
        }
        val densidade = numero(body, "densidade") ?: 1.0
        require(densidade.isFinite() && densidade > 0.0) { "A densidade do insumo precisa ser positiva." }
        return InsumoEntidade(
            id = row.id,
            unidadeId = row.unidadeId,
            nome = nome,
            precoCentavos = centavos,
            precoPorQuantidade = quantidadeDoPreco,
            precoPorUnidade = unidadeDoPreco,
            composicaoJson = composicaoLocal.toString(),
            densidade = densidade,
            alergenicos = lista(body, "alergenicos"),
            podeConter = lista(body, "podeConter"),
            origemDaComposicao = texto(body, "origemDaComposicao") ?: "ESTIMADA",
            referenciaDaComposicao = texto(body, "referenciaDaComposicao"),
            transgenico = booleano(body, "transgenico") ?: false,
            atualizadoEm = em,
            pendente = false,
            versaoNoServidor = row.versao,
            arquivado = booleano(body, "arquivado") ?: false
        )
    }

    /** Ocorrência (G8): a linha do tempo vem pronta do servidor, com a autoria da sessão. */
    private fun ocorrencia(row: ApiSaniflow.RegistroDoSnapshot): OcorrenciaEntidade {
        val corpo = row.corpo
        return OcorrenciaEntidade(
            id = row.id, unidadeId = row.unidadeId,
            categoria = requireNotNull(texto(corpo, "categoria")),
            descricao = requireNotNull(texto(corpo, "descricao")),
            ocorridoEmMillis = requireNotNull(longo(corpo, "ocorridoEmMillis")),
            registradoEmMillis = requireNotNull(longo(corpo, "registradoEmMillis")),
            autorId = texto(corpo, "autorId"), autorNome = texto(corpo, "autorNome"),
            situacao = requireNotNull(texto(corpo, "situacao")),
            lotesJson = (corpo["lotesIds"] as? JsonArray)?.toString() ?: "[]",
            notasJson = (corpo["notas"] as? JsonArray)?.toString() ?: "[]",
            conclusao = texto(corpo, "conclusao"), acaoCorretiva = texto(corpo, "acaoCorretiva"),
            acaoPrazoIso = texto(corpo, "acaoPrazoIso"), encerradaPorNome = texto(corpo, "encerradaPorNome"),
            encerradaEmMillis = longo(corpo, "encerradaEmMillis"),
            pendente = false, versaoNoServidor = row.versao
        )
    }

    private fun compromisso(
        row: ApiSaniflow.RegistroDoSnapshot,
        em: Instant,
        unidades: Map<String, ApiSaniflow.UnidadeDoSnapshot>
    ) = CompromissoEntidade(
        id = row.id, unidadeId = row.unidadeId,
        nomeDaUnidade = unidades[row.unidadeId]?.nome ?: "Unidade",
        profissionalId = texto(row.corpo, "profissionalId") ?: "sem-atribuicao",
        quando = dataHora(row.corpo, "quando", em),
        duracaoEmMinutos = inteiro(row.corpo, "duracaoEmMinutos") ?: 0,
        tipo = enumSeguro(texto(row.corpo, "tipo") ?: "VISITA_TECNICA"),
        situacao = enumSeguro(texto(row.corpo, "situacao") ?: "AGENDADA"),
        observacao = texto(row.corpo, "observacao"), atualizadoEm = em,
        versaoNoServidor = row.versao
    )

    private fun texto(json: JsonObject, chave: String): String? =
        json[chave]?.takeUnless { it == JsonNull }?.jsonPrimitive?.contentOrNull

    private fun numero(json: JsonObject, chave: String): Double? = json[chave]?.jsonPrimitive?.doubleOrNull
    private fun inteiro(json: JsonObject, chave: String): Int? = json[chave]?.jsonPrimitive?.intOrNull
    private fun longo(json: JsonObject, chave: String): Long? = json[chave]?.jsonPrimitive?.longOrNull
    private fun booleano(json: JsonObject, chave: String): Boolean? = json[chave]?.jsonPrimitive?.booleanOrNull
    private fun lista(json: JsonObject, chave: String): List<String> =
        (json[chave] as? JsonArray)?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()

    private fun instante(json: JsonObject, chave: String, padrao: Instant): Instant =
        instanteOpcional(json, chave) ?: padrao

    private fun instanteOpcional(json: JsonObject, chave: String): Instant? {
        val value = json[chave] ?: return null
        val millis = (value as? JsonPrimitive)?.longOrNull
        if (millis != null) return Instant.ofEpochMilli(millis)
        val texto = (value as? JsonPrimitive)?.contentOrNull ?: return null
        return runCatching { Instant.parse(texto) }.getOrNull()
            ?: runCatching { LocalDateTime.parse(texto).toInstant(ZoneOffset.UTC) }.getOrNull()
    }

    private fun instante(texto: String, padrao: Instant): Instant =
        runCatching { Instant.parse(texto) }.getOrElse { padrao }

    private fun dataHora(json: JsonObject, chave: String, padrao: Instant): LocalDateTime {
        val texto = texto(json, chave) ?: return LocalDateTime.ofInstant(padrao, ZoneOffset.UTC)
        return runCatching { LocalDateTime.parse(texto) }.getOrElse {
            runCatching { LocalDate.parse(texto).atStartOfDay() }
                .getOrElse { LocalDateTime.ofInstant(padrao, ZoneOffset.UTC) }
        }
    }

    private fun enumSeguro(valor: String): String = valor
        .replace(Regex("([a-z])([A-Z])")) { "${it.groupValues[1]}_${it.groupValues[2]}" }
        .replace('-', '_')
        .uppercase()

    private fun perfilSeguro(valor: String): Perfil =
        runCatching { Perfil.valueOf(enumSeguro(valor)) }.getOrDefault(Perfil.CLIENTE)
}
