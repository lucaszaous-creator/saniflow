import Foundation
import SwiftData
import SaniflowKit

/// Wire payload for sync. The domain model remains visit-agnostic, while the
/// server needs the visit ID to derive a stable response key per visit/item.
private struct BaixaDeLoteParaSync: Encodable {
    let unidadeId: String
    let baixaMotivo: String
    let baixaQuantidade: Double
    let baixaObservacao: String?
    let baixaCustoEstimado: Int?
    let baixaEmMillis: Int
    let baixaAutorId: String
    let baixaAutorNome: String
}

private struct RespostaDeVisitaParaSync: Encodable {
    let visitaId: Id
    let itemId: Id
    let resposta: RespostaDeItem
    let valor: String?
    let comentario: String?
    let anexos: [Anexo]
    let respondidoEm: Date
}

/// As operações que gravam registro.
///
/// Separadas da leitura de propósito: leitura é barata e acontece a cada
/// recomposição de tela; escrita é o que precisa de trilha, fila de saída e
/// regra de bloqueio, e é aqui que essas três coisas ficam.
@MainActor
extension Repositorio {

    // MARK: - Etiquetagem

    /// Calcula a validade de um produto sem gravar nada.
    ///
    /// A tela de nova etiqueta mostra a validade enquanto a pessoa escolhe a
    /// conservação, antes de qualquer confirmação — é o que dá à cozinha a chance
    /// de perceber que a regra cadastrada está errada antes de imprimir quarenta
    /// etiquetas erradas.
    func previsaoDeValidade(
        produtoId: Id,
        conservacao: Conservacao,
        manipuladoEm: Date
    ) -> ValidadeCalculada {
        let produtoDaUnidade = produto(produtoId)
        return CalculadoraDeValidade.calcular(
            manipuladoEm: manipuladoEm,
            conservacao: conservacao,
            regraDoProduto: produtoDaUnidade?.regra(para: conservacao),
            calendario: produtoDaUnidade.map { calendarioDoLote($0.unidadeId, instante: manipuladoEm) } ?? ReservadorDeFaixas.calendario("America/Sao_Paulo")
        )
    }

    /// Cria o lote e devolve a etiqueta pronta para impressão.
    ///
    /// O lote nasce antes de a impressora receber qualquer byte. Se a impressão
    /// falhar, o produto continua registrado e rastreável, e a etiqueta pode ser
    /// reimpressa — o inverso, imprimir sem registrar, produz etiqueta que não
    /// existe no sistema.
    func etiquetar(
        unidadeId: Id,
        nomeDaUnidade: String,
        produto: Produto,
        conservacao: Conservacao,
        manipuladoEm: Date,
        quantidade: Double,
        unidadeDeMedida: String = "un.",
        nomeDoLocal: String? = nil,
        autoria: Autoria
    ) -> (lote: Lote, etiqueta: EtiquetaDeManipulado)? {
        guard podeRegistrar(em: unidadeId, modulo: .validades, autoria: autoria), quantidade.isFinite, quantidade > 0, produto.unidadeId == unidadeId else { return nil }
        guard let emissao = proximoCodigo(unidadeId: unidadeId, data: manipuladoEm) else { return nil }
        let codigo = emissao.codigo
        let validade = CalculadoraDeValidade.calcular(manipuladoEm: manipuladoEm, conservacao: conservacao,
            regraDoProduto: produto.regra(para: conservacao), calendario: ReservadorDeFaixas.calendario(emissao.timeZone))

        let lote = Lote(
            unidadeId: unidadeId,
            produtoId: produto.id,
            nomeDoProduto: produto.nome,
            codigo: codigo,
            validade: validade,
            quantidade: quantidade,
            unidadeDeMedida: unidadeDeMedida,
            nomeDoLocal: nomeDoLocal,
            autoria: autoria
        )

        contexto.insert(
            LoteLocal(
                identificador: lote.id.valor,
                unidadeId: unidadeId.valor,
                produtoId: produto.id.valor,
                nomeDoProduto: produto.nome,
                codigo: codigo,
                manipuladoEm: manipuladoEm,
                venceEm: validade.venceEm,
                conservacao: conservacao.rawValue,
                regraJson: Serializacao.texto(validade.regraAplicada),
                regraSugerida: validade.regraSugerida,
                quantidade: quantidade,
                unidadeDeMedida: unidadeDeMedida,
                nomeDoLocal: nomeDoLocal,
                autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome,
                autorRegistro: autoria.registroProfissional,
                criadoEm: autoria.em, reservaId: emissao.reservaId, timeZone: emissao.timeZone
            )
        )

        registrar(
            entidade: .lote,
            registroId: lote.id,
            tipo: .criacao,
            acao: .criacao,
            descricao: "Lote registrado · \(codigo)",
            corpo: corpoDoLote(lote, reservaId: emissao.reservaId),
            autoria: autoria,
            unidadeId: unidadeId,
            valorNovo: codigo
        )
        registrarMovimento(loteId: lote.id, tipo: .etiquetaEmitida,
            detalhe: "\(codigo) · \(produto.nome)", autoria: autoria)

        // A norma estadual do rodapé vem da unidade — é a vigilância do estado
        // que a cobra. Sem isso a etiqueta impressa citaria só a federal e
        // divergiria da prévia que a pessoa acabou de conferir.
        return (
            lote,
            EtiquetaDeManipulado(
                lote: lote,
                nomeDaUnidade: nomeDaUnidade,
                autoria: autoria,
                normas: NormasDaEtiqueta.para(uf: unidade(unidadeId)?.uf),
                timeZone: emissao.timeZone
            )
        )
    }

    func registrarMovimento(
        loteId: Id,
        tipo: TipoDeMovimento,
        detalhe: String?,
        autoria: Autoria,
        temperatura: Double? = nil
    ) {
        guard let lote = lote(loteId), podeRegistrar(em: lote.unidadeId, modulo: .validades, autoria: autoria) else { return }
        if let temperatura, !temperatura.isFinite || !(-100...300).contains(temperatura) { return }
        let movimento = MovimentoLocal(
                identificador: Id.novo().valor,
                loteId: loteId.valor,
                tipo: tipo.rawValue,
                detalhe: detalhe,
                temperatura: temperatura,
                autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome,
                em: autoria.em,
                latitude: autoria.onde?.latitude,
                longitude: autoria.onde?.longitude
            )
        contexto.insert(movimento)
        registrar(entidade: .movimentoDeLote, registroId: Id(movimento.identificador), tipo: .criacao,
            acao: .criacao, descricao: "Movimento do lote · \(tipo.rotulo)",
            corpo: Serializacao.texto(movimento.dominio), autoria: autoria, unidadeId: lote.unidadeId)
    }

    /// Baixa do lote — sempre com motivo.
    ///
    /// Sem motivo obrigatório o relatório de perdas vira uma coluna de números sem
    /// causa, e é a causa que faz a cozinha mudar de comportamento.
    func darBaixa(
        loteId: Id,
        motivo: MotivoDeBaixa,
        observacao: String?,
        autoria: Autoria
    ) {
        let chave = loteId.valor
        guard let linha = primeiroModelo(
            LoteLocal.self, onde: #Predicate { $0.identificador == chave }
        ), linha.ativo else { return }

        guard podeRegistrar(em: Id(linha.unidadeId), modulo: .validades, autoria: autoria), linha.quantidade.isFinite, linha.quantidade > 0 else { return }
        linha.baixaMotivo = motivo.rawValue
        linha.baixaQuantidade = linha.quantidade
        linha.baixaObservacao = observacao
        linha.baixaCustoEstimado = custoEstimado(de: linha)
        linha.baixaEm = autoria.em
        linha.pendente = true

        registrarMovimento(loteId: loteId, tipo: .baixa, detalhe: motivo.rotulo, autoria: autoria)

        registrar(
            entidade: .lote,
            registroId: loteId,
            tipo: .atualizacao,
            acao: .baixa,
            descricao: "Baixa · \(linha.nomeDoProduto) · \(motivo.rotulo)",
            corpo: Serializacao.texto(BaixaDeLoteParaSync(unidadeId: linha.unidadeId, baixaMotivo: motivo.rawValue.replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1_$2", options: .regularExpression).uppercased(),
                baixaQuantidade: linha.quantidade, baixaObservacao: observacao, baixaCustoEstimado: linha.baixaCustoEstimado,
                baixaEmMillis: Int(autoria.em.timeIntervalSince1970 * 1000), baixaAutorId: autoria.profissionalId.valor, baixaAutorNome: autoria.nome)),
            autoria: autoria,
            unidadeId: Id(linha.unidadeId),
            valorAnterior: "ativo",
            valorNovo: motivo.rawValue
        )
    }

    /// Custo da perda.
    ///
    /// Sai da ficha técnica quando o produto tem uma. Sem ficha, o custo fica em
    /// branco em vez de ser estimado: número inventado num relatório de perdas
    /// contamina a única métrica que faz a cozinha mudar de comportamento.
    private func custoEstimado(de linha: LoteLocal) -> Int? {
        guard let fichaId = produto(Id(linha.produtoId))?.fichaTecnicaId,
              let ficha = fichaCalculada(fichaId, unidadeId: Id(linha.unidadeId))
        else { return nil }
        return Int(Double(ficha.custoPorPorcao.centavos) * linha.quantidade)
    }

    func contarEtiquetasImpressas(loteId: Id, quantidade: Int, autoria: Autoria) {
        let chave = loteId.valor
        guard quantidade > 0, quantidade <= 10_000,
              let linha = primeiroModelo(LoteLocal.self, onde: #Predicate { $0.identificador == chave }),
              podeRegistrar(em: Id(linha.unidadeId), modulo: .validades, autoria: autoria) else { return }
        linha.etiquetasImpressas += quantidade
        apenasTrilha(
            entidade: .lote,
            registroId: loteId,
            acao: .impressao,
            descricao: "\(quantidade) etiqueta(s) impressa(s)",
            autoria: autoria,
            unidadeId: Id(linha.unidadeId),
            valorNovo: String(quantidade)
        )
    }

    /// A reimpressão no histórico do lote, com o motivo, as cópias e o meio
    /// (PDF ou a impressora). A contagem fica com quem emitiu as etiquetas.
    func registrarReimpressao(loteId: Id, copias: Int, meio: String, motivo: MotivoDeReimpressao, autoria: Autoria) {
        registrarMovimento(loteId: loteId, tipo: .reimpressao,
            detalhe: [motivo.rotulo, copias == 1 ? "1 cópia" : "\(copias) cópias", meio].joined(separator: " · "),
            autoria: autoria)
    }

    /// Etiquetas que saíram no PDF (Etiquetar e reimpressão em lote).
    ///
    /// Como `registrarEtiquetaImpressa` do Android: lote que já tem etiqueta só
    /// recebe outra com o motivo, e a reimpressão entra no histórico do lote com
    /// ele. A primeira emissão já está no histórico desde o registro do lote.
    @discardableResult
    func registrarEtiquetasEmPdf(loteId: Id, copias: Int, formato: String, motivo: MotivoDeReimpressao?, autoria: Autoria) -> Bool {
        guard let lote = lote(loteId), lote.ativo, (1...200).contains(copias),
              podeRegistrar(em: lote.unidadeId, modulo: .validades, autoria: autoria) else { return false }
        let reimpressao = lote.etiquetasImpressas > 0
        if reimpressao {
            guard let motivo else { return false }
            registrarReimpressao(loteId: loteId, copias: copias, meio: "PDF \(formato)", motivo: motivo, autoria: autoria)
        }
        contarEtiquetasImpressas(loteId: loteId, quantidade: copias, autoria: autoria)
        salvar()
        return true
    }

    /// Degraus de alerta ainda não disparados, em toda a carteira.
    func alertasPendentes(agora: Date) -> [(lote: Lote, degrau: DegrauDeAlerta)] {
        buscarModelos(LoteLocal.self, onde: #Predicate { $0.baixaEm == nil })
            .flatMap { linha in
                DegrauDeAlerta
                    .pendentes(venceEm: linha.venceEm, agora: agora, jaEnviados: linha.degrausJaEnviados)
                    .map { (linha.dominio, $0) }
            }
    }

    func marcarAlertaEnviado(loteId: Id, degrau: DegrauDeAlerta) {
        let chave = loteId.valor
        guard let linha = primeiroModelo(
            LoteLocal.self, onde: #Predicate { $0.identificador == chave }
        ) else { return }

        if !linha.alertasEnviados.contains(degrau.rawValue) {
            linha.alertasEnviados.append(degrau.rawValue)
            salvar()
        }
    }

    // MARK: - Sequencial de lote

    /// Próximo código de lote do dia para esta unidade.
    ///
    /// Consome apenas a faixa aprovada para este aparelho. A tela reserva outra
    /// online ao esgotar. A demonstração usa códigos locais até o limite de 999.
    private func corpoDoLote(_ lote: Lote, reservaId: String?) -> String {
        let original = Serializacao.texto(lote)
        guard let reservaId, var objeto = try? JSONSerialization.jsonObject(with: Data(original.utf8)) as? [String: Any] else { return original }
        objeto["reservaId"] = reservaId
        guard let dados = try? JSONSerialization.data(withJSONObject: objeto, options: [.sortedKeys]) else { return original }
        return String(decoding: dados, as: UTF8.self)
    }

    private func proximoCodigo(unidadeId: Id, data: Date) -> (codigo: String, reservaId: String?, timeZone: String)? {
        var calendario = calendarioDaUnidade(unidadeId)
        let dia = calendario.startOfDay(for: data)
        let chave = ReservadorDeFaixas.chave(unidadeId.valor, data, timeZone: calendario.timeZone.identifier)
        let guardada: FaixaDeSequencialLocal?
        if emDemonstracao { guardada = primeiroModelo(FaixaDeSequencialLocal.self, onde: #Predicate { $0.chave == chave }) }
        else {
            guard let aparelho = try? obterAparelho() else { return nil }
            guardada = try? ReservadorDeFaixas.aprovada(contexto, unidade: unidadeId.valor, instante: data, deviceId: aparelho)
        }
        if let guardada {
            if let fuso = guardada.timeZone { calendario = ReservadorDeFaixas.calendario(fuso) }
            if let faixa = FaixaDeSequencial(
               data: guardada.data, inicio: guardada.inicio,
               fim: guardada.fim, proximo: guardada.proximo
           ),
           let consumida = faixa.consumir(calendario: calendario) {
            guardada.proximo = consumida.restante.proximo
            do { try contexto.save() } catch { contexto.rollback(); return nil }
            return (consumida.codigo, guardada.reservaId, calendario.timeZone.identifier)
            }
        }

        guard emDemonstracao else { return nil }
        let codigosDoDia = buscarModelos(LoteLocal.self).filter { $0.unidadeId == unidadeId.valor }.map(\.dominio)
            .filter { calendario.isDate($0.validade.manipuladoEm, inSameDayAs: dia) }
            .map(\.codigo)

        let sequencial = GeradorDeLote.proximoSequencial(codigosDoDia: codigosDoDia)
        guard sequencial <= 999 else { return nil }
        guard let faixa = FaixaDeSequencial(
            data: dia, inicio: sequencial, fim: min(sequencial + 98, 999), proximo: sequencial
        ), let consumida = faixa.consumir(calendario: calendario) else {
            return nil
        }

        contexto.insert(
            FaixaDeSequencialLocal(
                chave: chave, unidadeId: unidadeId.valor, data: dia,
                inicio: consumida.restante.inicio, fim: consumida.restante.fim,
                proximo: consumida.restante.proximo
            )
        )
        salvar()
        return (consumida.codigo, nil, calendario.timeZone.identifier)
    }

    // MARK: - Temperatura

    func registrarMedicao(
        unidadeId: Id,
        equipamento: Equipamento,
        leitura: Double,
        autoria: Autoria
    ) -> MedicaoDeTemperatura? {
        guard podeRegistrar(em: unidadeId, modulo: .temperaturas, autoria: autoria), equipamento.unidadeId == unidadeId, leitura.isFinite, (-100...300).contains(leitura) else { return nil }
        let turno = Turno.de(hora: Calendar.brasileiro.component(.hour, from: autoria.em))
        let medicao = MedicaoDeTemperatura(
            unidadeId: unidadeId, equipamentoId: equipamento.id,
            nomeDoEquipamento: equipamento.nome, faixa: equipamento.faixa,
            leitura: leitura, turno: turno, autoria: autoria
        )

        contexto.insert(
            MedicaoLocal(
                identificador: medicao.id.valor,
                unidadeId: unidadeId.valor,
                equipamentoId: equipamento.id.valor,
                nomeDoEquipamento: equipamento.nome,
                minimo: equipamento.faixa.minimo,
                maximo: equipamento.faixa.maximo,
                leitura: leitura,
                turno: turno.rawValue,
                autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome,
                autorRegistro: autoria.registroProfissional,
                em: autoria.em
            )
        )

        registrar(
            entidade: .medicao,
            registroId: medicao.id,
            tipo: .criacao,
            acao: .criacao,
            descricao: "Temperatura · \(equipamento.nome) · \(FormatoBr.temperatura(leitura))",
            corpo: Serializacao.texto(medicao),
            autoria: autoria,
            unidadeId: unidadeId,
            valorNovo: String(leitura)
        )
        return medicao
    }

    func registrarAcaoCorretiva(
        medicaoId: Id,
        unidadeId: Id,
        descricao: String,
        autoria: Autoria
    ) {
        guard podeRegistrar(em: unidadeId, modulo: .temperaturas, autoria: autoria), descricao.trimmingCharacters(in: .whitespacesAndNewlines).count >= 4 else { return }
        let chave = medicaoId.valor
        guard let linha = primeiroModelo(
            MedicaoLocal.self, onde: #Predicate { $0.identificador == chave }
        ), linha.unidadeId == unidadeId.valor else { return }

        linha.acaoCorretiva = descricao
        linha.acaoCorretivaEm = autoria.em

        registrar(
            entidade: .medicao,
            registroId: medicaoId,
            tipo: .atualizacao,
            acao: .alteracao,
            descricao: "Ação corretiva registrada",
            corpo: Serializacao.texto(AcaoCorretivaParaSync(unidadeId: unidadeId, acaoCorretiva: descricao,
                acaoCorretivaEmMillis: Int64(autoria.em.timeIntervalSince1970 * 1000))),
            autoria: autoria,
            unidadeId: unidadeId,
            valorNovo: descricao
        )
    }

    // MARK: - Resfriamento

    func iniciarResfriamento(
        unidadeId: Id,
        loteId: Id?,
        nomeDoProduto: String,
        codigoDoLote: String?,
        temperaturaInicial: Double,
        temperaturaAlvo: Double = 4,
        limiteEmHoras: Int = 6,
        autoria: Autoria
    ) -> Resfriamento? {
        guard podeRegistrar(em: unidadeId, modulo: .temperaturas, autoria: autoria), temperaturaInicial.isFinite, temperaturaAlvo.isFinite, limiteEmHoras > 0 else { return nil }
        let resfriamento = Resfriamento(
            unidadeId: unidadeId, loteId: loteId, nomeDoProduto: nomeDoProduto,
            codigoDoLote: codigoDoLote, iniciadoEm: autoria.em,
            temperaturaInicial: temperaturaInicial, temperaturaAlvo: temperaturaAlvo,
            limiteEmHoras: limiteEmHoras, autoria: autoria
        )

        contexto.insert(
            ResfriamentoLocal(
                identificador: resfriamento.id.valor,
                unidadeId: unidadeId.valor,
                loteId: loteId?.valor,
                nomeDoProduto: nomeDoProduto,
                codigoDoLote: codigoDoLote,
                iniciadoEm: autoria.em,
                temperaturaInicial: temperaturaInicial,
                temperaturaAlvo: temperaturaAlvo,
                limiteEmHoras: limiteEmHoras,
                autorId: autoria.profissionalId.valor,
                autorNome: autoria.nome
            )
        )

        registrar(
            entidade: .resfriamento,
            registroId: resfriamento.id,
            tipo: .criacao,
            acao: .criacao,
            descricao: "Resfriamento iniciado · \(nomeDoProduto)",
            corpo: Serializacao.texto(resfriamento),
            autoria: autoria,
            unidadeId: unidadeId
        )
        return resfriamento
    }

    /// Anota uma medição na curva.
    ///
    /// A leitura é acrescentada, nunca substitui a anterior: a sequência inteira é
    /// o registro, e é ela que prova que o alimento passou pela faixa de risco no
    /// tempo previsto.
    @discardableResult
    func medirResfriamento(
        resfriamentoId: Id,
        temperatura: Double,
        autoria: Autoria,
        concluindo: Bool = false
    ) -> Resfriamento? {
        let chave = resfriamentoId.valor
        guard let linha = primeiroModelo(
            ResfriamentoLocal.self, onde: #Predicate { $0.identificador == chave }
        ) else { return nil }

        guard podeRegistrar(em: Id(linha.unidadeId), modulo: .temperaturas, autoria: autoria), temperatura.isFinite, (-100...300).contains(temperatura) else { return nil }
        var leituras = Serializacao.leituras(de: linha.leiturasJson)
        leituras.append(LeituraDeResfriamento(em: autoria.em, temperatura: temperatura))
        linha.leiturasJson = Serializacao.texto(leituras)
        if concluindo { linha.concluidoEm = autoria.em }

        let atualizado = linha.dominio
        registrar(
            entidade: .resfriamento,
            registroId: resfriamentoId,
            tipo: .atualizacao,
            acao: .alteracao,
            descricao: concluindo
                ? "Resfriamento concluído · \(FormatoBr.temperatura(temperatura))"
                : "Leitura de resfriamento · \(FormatoBr.temperatura(temperatura))",
            corpo: Serializacao.texto(atualizado),
            autoria: autoria,
            unidadeId: Id(linha.unidadeId),
            valorNovo: String(temperatura)
        )
        return atualizado
    }

    func resfriamentoLocal(_ id: Id) -> ResfriamentoLocal? {
        let chave = id.valor
        return primeiroModelo(ResfriamentoLocal.self, onde: #Predicate { $0.identificador == chave })
    }

    func todosResfriamentosAtivos() -> [Resfriamento] {
        buscarModelos(ResfriamentoLocal.self, onde: #Predicate { $0.concluidoEm == nil })
            .map(\.dominio)
    }

    // MARK: - Visita

    /// Abre a visita e trava por profissional.
    ///
    /// Quem abre é dono até encerrar. É a regra de conflito escolhida no projeto:
    /// o modelo offline permite que duas pessoas preencham a mesma vistoria sem
    /// saber uma da outra, e mesclar respostas de vistoria automaticamente
    /// significaria inventar um "conforme" que ninguém marcou.
    func abrirVisita(
        unidadeId: Id,
        nomeDaUnidade: String,
        roteiro: Roteiro,
        autoria: Autoria
    ) -> Visita? {
        guard podeRegistrar(em: unidadeId, modulo: .visitas, autoria: autoria, tecnico: true) else { return nil }
        let visita = Visita(
            unidadeId: unidadeId, nomeDaUnidade: nomeDaUnidade, roteiroId: roteiro.id,
            nomeDoRoteiro: roteiro.nome, donoId: autoria.profissionalId,
            iniciadaEm: autoria.em, situacao: .emAndamento,
            scoreAnterior: scoreDaUltimaVisita(daUnidade: unidadeId)?.percentual,
            roteiroVersao: roteiro.versao
        )

        contexto.insert(
            VisitaLocal(
                identificador: visita.id.valor, unidadeId: unidadeId.valor,
                nomeDaUnidade: nomeDaUnidade, roteiroId: roteiro.id.valor,
                nomeDoRoteiro: roteiro.nome, donoId: autoria.profissionalId.valor,
                iniciadaEm: autoria.em, situacao: SituacaoDaVisita.emAndamento.rawValue,
                scoreAnterior: visita.scoreAnterior
            )
        )
        if let nova = self.visita(visita.id) { nova.roteiroVersao = roteiro.versao }

        registrar(
            entidade: .visita,
            registroId: visita.id,
            tipo: .criacao,
            acao: .criacao,
            descricao: "Visita aberta · \(nomeDaUnidade)",
            corpo: Serializacao.texto(visita),
            autoria: autoria,
            unidadeId: unidadeId
        )
        return visita
    }

    /// Responde um item. Grava na hora — o preenchimento não tem botão de salvar.
    func responder(
        visitaId: Id,
        itemId: Id,
        resposta: RespostaDeItem,
        valor: String? = nil,
        comentario: String?,
        anexos: [Anexo],
        autoria: Autoria
    ) {
        guard let visitaLocal = visita(visitaId) else { return }

        guard podeRegistrar(em: Id(visitaLocal.unidadeId), modulo: .visitas, autoria: autoria) else { return }
        guard registrarAnexos(anexos, unidade: Id(visitaLocal.unidadeId), visita: visitaId) else { return }
        let itemChave = itemId.valor
        let jaExistia = visitaLocal.respostas.contains { $0.itemId == itemChave }
        if let existente = visitaLocal.respostas.first(where: { $0.itemId == itemChave }) {
            existente.resposta = resposta.rawValue
            existente.valor = valor
            existente.comentario = comentario
            existente.anexos = anexos.map(\.id.valor)
            existente.respondidoEm = autoria.em
        } else {
            let nova = RespostaLocal(
                itemId: itemChave, resposta: resposta.rawValue, valor: valor, comentario: comentario,
                anexos: anexos.map(\.id.valor), respondidoEm: autoria.em, visita: visitaLocal
            )
            contexto.insert(nova)
            visitaLocal.respostas.append(nova)
        }

        registrar(
            entidade: .respostaDeVisita,
            registroId: itemId,
            tipo: jaExistia ? .atualizacao : .criacao,
            acao: .alteracao,
            descricao: "Item respondido · \(resposta.rotulo)",
            corpo: Serializacao.texto(
                RespostaDeVisitaParaSync(
                    visitaId: visitaId, itemId: itemId, resposta: resposta, valor: valor,
                    comentario: comentario, anexos: anexos, respondidoEm: autoria.em
                )
            ),
            autoria: autoria,
            unidadeId: Id(visitaLocal.unidadeId),
            valorNovo: resposta.rawValue
        )
    }

    /// Abre o apontamento de não conformidade, com prazo e responsável.
    @discardableResult
    func apontar(
        visitaId: Id,
        itemId: Id?,
        descricao: String,
        gravidade: Gravidade,
        prazo: Date,
        responsavel: String,
        anexos: [Anexo],
        autoria: Autoria
    ) -> NaoConformidade? {
        guard let visitaLocal = visita(visitaId) else { return nil }

        guard podeRegistrar(em: Id(visitaLocal.unidadeId), modulo: .visitas, autoria: autoria, tecnico: true) else { return nil }
        guard registrarAnexos(anexos, unidade: Id(visitaLocal.unidadeId), visita: visitaId) else { return nil }
        let apontamento = NaoConformidade(
            visitaId: visitaId, itemId: itemId, descricao: descricao, gravidade: gravidade,
            prazo: prazo, responsavel: responsavel, anexos: anexos, abertaEm: autoria.em
        )

        let linha = NaoConformidadeLocal(
            identificador: apontamento.id.valor,
            unidadeId: visitaLocal.unidadeId,
            itemId: itemId?.valor,
            descricao: descricao,
            gravidade: gravidade.rawValue,
            prazo: prazo,
            responsavel: responsavel,
            anexos: anexos.map(\.id.valor),
            abertaEm: autoria.em,
            visita: visitaLocal
        )
        contexto.insert(linha)
        visitaLocal.naoConformidades.append(linha)

        registrar(
            entidade: .naoConformidade,
            registroId: apontamento.id,
            tipo: .criacao,
            acao: .criacao,
            descricao: "Não conformidade aberta · \(gravidade.rotulo)",
            corpo: Serializacao.texto(apontamento),
            autoria: autoria,
            unidadeId: Id(visitaLocal.unidadeId),
            valorNovo: descricao
        )
        return apontamento
    }

    /// Encerra a visita e devolve o relatório pronto para virar PDF.
    ///
    /// Devolve `nil` quando ainda há pendência: item sem resposta, não
    /// conformidade sem foto ou assinatura não coletada. Encerrar assim mesmo
    /// produziria um documento assinado com lacuna, e é justamente esse documento
    /// que a fiscalização vai ler.
    func encerrarVisita(
        visitaId: Id,
        assinatura: Assinatura,
        arquivoDaAssinatura: String?,
        autoria: Autoria,
        profissional: String,
        registroProfissional: String?
    ) -> RelatorioDeVisita? {
        guard let visitaLocal = visita(visitaId),
              let roteiro = roteiro(Id(visitaLocal.roteiroId))
        else { return nil }

        guard podeRegistrar(em: Id(visitaLocal.unidadeId), modulo: .visitas, autoria: autoria, tecnico: true), visitaLocal.donoId == autoria.profissionalId.valor else { return nil }
        var emAndamento = visitaLocal.dominio
        emAndamento.assinatura = assinatura

        guard EncerramentoDaVisita.podeEncerrar(visita: emAndamento, roteiro: roteiro) else {
            return nil
        }

        visitaLocal.assinaturaNome = assinatura.nomeDeQuemRecebeu
        visitaLocal.assinaturaCargo = assinatura.cargo
        visitaLocal.assinaturaArquivo = arquivoDaAssinatura
        visitaLocal.assinaturaEm = assinatura.coletadaEm
        visitaLocal.encerradaEm = autoria.em
        visitaLocal.situacao = SituacaoDaVisita.encerrada.rawValue

        let encerrada = visitaLocal.dominio
        let score = ScoreDeConformidade.de(visita: encerrada, roteiro: roteiro)
        guard var corpo = (try? JSONSerialization.jsonObject(with: Data(Serializacao.texto(encerrada).utf8))) as? [String: Any] else { return nil }
        corpo["score"] = score.percentual
        guard let dados = try? JSONSerialization.data(withJSONObject: corpo, options: [.sortedKeys]) else { return nil }

        registrar(
            entidade: .visita,
            registroId: visitaId,
            tipo: .atualizacao,
            acao: .assinatura,
            descricao: "Relatório assinado · \(visitaLocal.nomeDaUnidade) · \(score.percentual)%",
            corpo: String(decoding: dados, as: UTF8.self),
            autoria: autoria,
            unidadeId: Id(visitaLocal.unidadeId),
            valorAnterior: SituacaoDaVisita.emAndamento.rawValue,
            valorNovo: SituacaoDaVisita.encerrada.rawValue
        )

        return RelatorioDeVisita.montar(
            visita: encerrada, roteiro: roteiro,
            profissional: profissional, registroProfissional: registroProfissional
        )
    }

    func pendenciasDeEncerramento(visitaId: Id) -> [EncerramentoDaVisita.Pendencia] {
        guard let visitaLocal = visita(visitaId),
              let roteiro = roteiro(Id(visitaLocal.roteiroId))
        else { return [] }
        return EncerramentoDaVisita.pendencias(visita: visitaLocal.dominio, roteiro: roteiro)
    }

    // MARK: - Sincronização

    func removerAlteracoes(_ ids: [String]) {
        for identificador in ids {
            if let linha = primeiroModelo(
                AlteracaoPendenteLocal.self,
                onde: #Predicate { $0.identificador == identificador }
            ) {
                contexto.delete(linha)
            }
        }
        salvar()
    }

    func confirmarAlteracoes(_ ids: [String], enviadas: [AlteracaoPendente], filaAntes: [AlteracaoPendente]? = nil) {
        let cadastro: Set<Entidade> = [.unidade, .profissional, .produto, .equipamento, .local, .insumo, .fichaTecnica]
        let aceitas = enviadas.filter { ids.contains($0.id.valor) }
        let remover = (filaAntes ?? enviadas).filter { atual in aceitas.contains { aceita in
            atual.id == aceita.id || (cadastro.contains(aceita.entidade) && aceita.tipo == .atualizacao && atual.tipo == .atualizacao &&
                atual.entidade == aceita.entidade && atual.registroId == aceita.registroId && atual.criadaEm <= aceita.criadaEm &&
                atual.autoria.profissionalId == aceita.autoria.profissionalId)
        } }.map(\.id.valor)
        removerAlteracoes(remover)
    }

    func registrarFalhaDeEnvio(_ ids: [String], erro: String, em: Date) {
        for identificador in ids {
            if let linha = primeiroModelo(
                AlteracaoPendenteLocal.self,
                onde: #Predicate { $0.identificador == identificador }
            ) {
                linha.tentativas += 1
                linha.ultimaTentativaEm = em
                linha.ultimoErro = erro
            }
        }
        salvar()
    }

    // MARK: - Apoio interno

    func buscarModelos<T: PersistentModel>(
        _ tipo: T.Type,
        onde predicado: Predicate<T>? = nil,
        ordenadoPor ordem: [SortDescriptor<T>] = []
    ) -> [T] {
        var descritor = FetchDescriptor<T>(predicate: predicado, sortBy: ordem)
        descritor.includePendingChanges = true
        return (try? contexto.fetch(descritor)) ?? []
    }

    func primeiroModelo<T: PersistentModel>(
        _ tipo: T.Type,
        onde predicado: Predicate<T>
    ) -> T? {
        var descritor = FetchDescriptor<T>(predicate: predicado)
        descritor.fetchLimit = 1
        descritor.includePendingChanges = true
        return (try? contexto.fetch(descritor))?.first
    }
}

// MARK: - Cadastro

extension Repositorio {

    /// Profissionais da carteira. Usado pela entrada de demonstração.
    func profissionais() -> [Profissional] {
        buscarModelos(ProfissionalLocal.self, ordenadoPor: [SortDescriptor(\.nome)])
            .filter(\.ativo)
            .map(\.dominio)
    }

    /// O que a tela de produto recebe de volta.
    enum ResultadoDoProduto: Equatable {
        case salvo(Produto)
        case semPermissao
        case invalido([String])
    }

    /// Cria ou altera um produto.
    ///
    /// Espelha `RepositorioDeCadastro.salvarProduto` no Android.
    ///
    /// A validação roda de novo aqui, mesmo a tela já tendo validado. A tela
    /// protege a pessoa de errar; o repositório protege o banco de receber o que
    /// outro caminho — um teste, uma tela futura, uma sincronização mal formada —
    /// mandaria sem passar por ela.
    @discardableResult
    func salvarProduto(
        _ rascunho: RascunhoDeProduto,
        autoria: Autoria,
        perfil: Perfil,
        em agora: Date = .now
    ) -> ResultadoDoProduto {
        guard podeRegistrar(em: rascunho.unidadeId, modulo: .validades, autoria: autoria) else { return .semPermissao }
        guard perfil.cadastraProduto else { return .semPermissao }

        let erros = ValidacaoDeProduto.validar(rascunho)
        guard erros.isEmpty else { return .invalido(erros.map(\.mensagem)) }

        guard let produto = ValidacaoDeProduto.converter(rascunho) else {
            return .invalido(["Não foi possível montar o produto."])
        }

        let anterior = self.produto(produto.id)
        let chave = produto.id.valor

        if let modelo = primeiroModelo(
            ProdutoLocal.self, onde: #Predicate { $0.identificador == chave }
        ) {
            modelo.nome = produto.nome
            modelo.categoria = produto.categoria
            modelo.regrasJson = Serializacao.texto(regras: produto.regras)
            modelo.ativo = produto.ativo
        } else {
            contexto.insert(
                ProdutoLocal(
                    identificador: produto.id.valor,
                    unidadeId: produto.unidadeId.valor,
                    nome: produto.nome,
                    categoria: produto.categoria,
                    regrasJson: Serializacao.texto(regras: produto.regras),
                    fichaTecnicaId: produto.fichaTecnicaId?.valor,
                    ativo: produto.ativo
                )
            )
        }

        registrar(
            entidade: .produto,
            registroId: produto.id,
            tipo: anterior == nil ? .criacao : .atualizacao,
            acao: anterior == nil ? .criacao : .alteracao,
            descricao: anterior == nil
                ? "Produto criado: \(produto.nome)"
                : "Produto alterado: \(produto.nome)",
            corpo: Serializacao.texto(produto),
            autoria: autoria,
            unidadeId: produto.unidadeId,
            valorAnterior: anterior.map(Repositorio.descrever),
            valorNovo: Repositorio.descrever(produto)
        )

        salvar()
        return .salvo(produto)
    }

    /// Como o produto aparece na trilha.
    ///
    /// Texto, e não JSON: quem lê a trilha numa inspeção precisa entender o que
    /// mudou sem abrir um editor. `Resfriado 5 dias · Congelado 90 dias` responde
    /// a pergunta; um objeto serializado não.
    static func descrever(_ produto: Produto) -> String {
        let partes = produto.conservacoesDisponiveis.map { conservacao in
            "\(conservacao.rotulo) \(produto.regra(para: conservacao)?.rotulo ?? "")"
        }
        return partes.isEmpty ? produto.nome : partes.joined(separator: " · ")
    }
}

private struct AcaoCorretivaParaSync: Encodable {
    let unidadeId: Id
    let acaoCorretiva: String
    let acaoCorretivaEmMillis: Int64
}
