import Foundation

// MARK: - Resumo da unidade

public enum SituacaoDaUnidade: String, Sendable {
    case noPrazo, atencao, atencaoImediata

    public var rotulo: String {
        switch self {
        case .noPrazo: "no prazo"
        case .atencao: "atenção"
        case .atencaoImediata: "ação imediata"
        }
    }

    /// O texto do selo do cabeçalho — curto, porque cabe num canto.
    ///
    /// Mora aqui pelo mesmo motivo que `rotulo`: as duas telas o escreviam
    /// palavra por palavra, e frase repetida em dois arquivos é frase que
    /// diverge na primeira correção de português.
    public var selo: String {
        switch self {
        case .noPrazo: "ok"
        case .atencao: "atenção"
        case .atencaoImediata: "urgente"
        }
    }
}

public enum TipoDeAcao: String, Sendable {
    case descartar, medir, acaoCorretiva, imprimir, planoDeAcao, documento, visita

    public var rotulo: String {
        switch self {
        case .descartar: "Descarte"
        case .medir: "Medição"
        case .acaoCorretiva: "Ação corretiva"
        case .imprimir: "Impressão"
        case .planoDeAcao: "Plano de ação"
        case .documento: "Documento"
        case .visita: "Visita"
        }
    }
}

public struct AcaoPendente: Hashable, Sendable, Identifiable {
    public let tipo: TipoDeAcao
    public let titulo: String
    public let detalhe: String
    public let referencia: Id
    public let urgente: Bool

    public var id: String { referencia.valor + tipo.rawValue }

    public init(tipo: TipoDeAcao, titulo: String, detalhe: String, referencia: Id, urgente: Bool) {
        self.tipo = tipo; self.titulo = titulo; self.detalhe = detalhe
        self.referencia = referencia; self.urgente = urgente
    }

    public var horizonte: HorizonteDaAcao { urgente ? .agora : .estaSemana }
}

/// O corte da fila de ações.
///
/// Uma lista de dez pendências sem corte lê-se de cima a baixo antes de a pessoa
/// saber se alguma exige levantar da cadeira agora. O corte responde isso na
/// primeira linha; a ordem dentro de cada grupo continua sendo a de urgência.
public enum HorizonteDaAcao: String, CaseIterable, Sendable {
    case agora, estaSemana

    public var rotulo: String {
        switch self {
        case .agora: "Agora"
        case .estaSemana: "Esta semana"
        }
    }
}

/// Resumo que abre o aplicativo.
///
/// A tela inicial não é um painel: é uma fila de trabalho. Os quatro números
/// existem para dizer se está tudo em ordem, e a lista abaixo deles diz o que
/// fazer agora. Tudo é calculado do banco local, para a tela abrir igual com ou
/// sem sinal.
public struct ResumoDaUnidade: Sendable {
    public let unidadeId: Id
    public let nomeDaUnidade: String
    public let validades: ResumoDeValidades
    public let conformidade: Int?
    public let equipamentosAtivos: Int
    public let acoes: [AcaoPendente]

    public var lotesAtivos: Int { validades.total }
    public var criticas: Int { validades.criticos }

    public var situacao: SituacaoDaUnidade {
        if validades.vencidos > 0 { return .atencaoImediata }
        if validades.vencemEm48h > 0 { return .atencao }
        if acoes.contains(where: \.urgente) { return .atencao }
        return .noPrazo
    }

    public static func montar(
        unidadeId: Id,
        nomeDaUnidade: String,
        lotes: [Lote],
        equipamentos: [Equipamento],
        medicoesDeHoje: [MedicaoDeTemperatura],
        naoConformidadesAbertas: [NaoConformidade],
        documentos: [Documento],
        ultimoScore: ScoreDeConformidade?,
        agora: Date,
        calendario: Calendar = .brasileiro
    ) -> ResumoDaUnidade {
        let ativos = lotes.filter(\.ativo)
        let validades = ResumoDeValidades.de(vencimentos: ativos.map(\.validade.venceEm), agora: agora)
        let turno = Turno.de(hora: calendario.component(.hour, from: agora))

        var acoes: [AcaoPendente] = []

        for lote in ativos
            .filter({ $0.situacao(agora: agora) == .vencido })
            .sorted(by: { $0.validade.venceEm < $1.validade.venceEm }) {
            let prazo = lote.rotuloDePrazo(agora: agora, calendario: calendario)
                .replacingOccurrences(of: "−", with: "")
            acoes.append(
                AcaoPendente(
                    tipo: .descartar,
                    titulo: "Descartar \(lote.nomeDoProduto.lowercased())",
                    detalhe: "vencido \(prazo) atrás",
                    referencia: lote.id,
                    urgente: true
                )
            )
        }

        for pendencia in RotinaDeMedicao.pendencias(
            equipamentos: equipamentos, medicoesDoDia: medicoesDeHoje, turnoCorrente: turno
        ) {
            acoes.append(
                AcaoPendente(
                    tipo: .medir,
                    titulo: "Medir \(pendencia.nome.lowercased())",
                    detalhe: "turno da \(turno.rotulo.lowercased())",
                    referencia: pendencia.equipamentoId,
                    urgente: false
                )
            )
        }

        for medicao in RotinaDeMedicao.desviosEmAberto(medicoesDeHoje) {
            acoes.append(
                AcaoPendente(
                    tipo: .acaoCorretiva,
                    titulo: "Registrar ação corretiva",
                    detalhe: "\(medicao.nomeDoEquipamento) fora da faixa",
                    referencia: medicao.id,
                    urgente: true
                )
            )
        }

        for apontamento in naoConformidadesAbertas
            .filter({ $0.atrasada(hoje: agora, calendario: calendario) }) {
            acoes.append(
                AcaoPendente(
                    tipo: .planoDeAcao,
                    titulo: "Plano de ação vencido",
                    detalhe: apontamento.descricao,
                    referencia: apontamento.id,
                    urgente: true
                )
            )
        }

        for documento in documentos {
            guard let dias = documento.diasParaVencer(hoje: agora, calendario: calendario),
                  dias <= 30 else { continue }
            acoes.append(
                AcaoPendente(
                    tipo: .documento,
                    titulo: "Renovar \(documento.titulo.lowercased())",
                    detalhe: dias < 0 ? "vencido" : "vence em breve",
                    referencia: documento.id,
                    urgente: dias < 0
                )
            )
        }

        return ResumoDaUnidade(
            unidadeId: unidadeId,
            nomeDaUnidade: nomeDaUnidade,
            validades: validades,
            conformidade: ultimoScore?.percentual,
            equipamentosAtivos: equipamentos.filter(\.ativo).count,
            acoes: acoes.sorted { $0.urgente && !$1.urgente }
        )
    }
}

/// Relatório de perdas.
///
/// O argumento comercial mais forte do produto — "a perda por vencimento
/// praticamente parou" — só se sustenta se a perda for medida. O custo vem da
/// ficha técnica quando o produto tem uma; sem ficha, a quantidade é contada e o
/// custo fica em branco em vez de ser estimado no chute.
public struct RelatorioDePerdas: Sendable {
    public let periodo: String
    public let lotesBaixados: Int
    public let lotesPerdidos: Int
    public let custoPerdido: Dinheiro
    public let custoSemFicha: Int

    /// Índice de descarte: lotes perdidos sobre lotes baixados.
    public var indiceDeDescarte: Double {
        lotesBaixados == 0 ? 0 : Double(lotesPerdidos) / Double(lotesBaixados)
    }

    public var indiceFormatado: String {
        String(format: "%.1f", indiceDeDescarte * 100).replacingOccurrences(of: ".", with: ",") + "%"
    }

    public static func de(lotes: [Lote], periodo: String) -> RelatorioDePerdas {
        let baixados = lotes.filter { $0.baixa != nil }
        let perdidos = baixados.filter { $0.baixa!.motivo.contaComoPerda }
        return RelatorioDePerdas(
            periodo: periodo,
            lotesBaixados: baixados.count,
            lotesPerdidos: perdidos.count,
            custoPerdido: Dinheiro(centavos: perdidos.reduce(0) { $0 + ($1.baixa?.custoEstimado ?? 0) }),
            custoSemFicha: perdidos.filter { $0.baixa?.custoEstimado == nil }.count
        )
    }
}

// MARK: - Relatório de visita

public struct LinhaDoRelatorio: Hashable, Sendable, Identifiable {
    public let titulo: String
    public let texto: String
    public let resposta: RespostaDeItem?
    public let comentario: String?
    public let anexos: Int
    public let normaReferencia: String?

    public var id: String { titulo }
}

public struct BlocoDoRelatorio: Hashable, Sendable, Identifiable {
    public let nome: String
    public let itens: [LinhaDoRelatorio]
    public let score: ScoreDeConformidade

    public var id: String { nome }
}

/// Relatório de visita, no formato que vai para o PDF.
///
/// A montagem do relatório é domínio, não desenho: as duas plataformas geram o
/// mesmo documento a partir daqui, e o desenho — UIGraphicsPDFRenderer no iOS,
/// PdfDocument no Android — só escreve o que este objeto já decidiu.
public struct RelatorioDeVisita: Sendable {
    public let visitaId: Id
    public let nomeDaUnidade: String
    public let nomeDoRoteiro: String
    public let realizadaEm: Date
    public let profissional: String
    public let registroProfissional: String?
    public let score: ScoreDeConformidade
    public let scoreAnterior: Int?
    public let blocos: [BlocoDoRelatorio]
    public let naoConformidades: [NaoConformidade]
    public let assinatura: Assinatura?

    /// `+14 pontos` / `−3 pontos` / `primeira visita`
    public var variacao: String {
        guard let delta = score.variacao(contra: scoreAnterior) else { return "primeira visita" }
        if delta > 0 { return "+\(delta) pontos" }
        if delta < 0 { return "−\(-delta) pontos" }
        return "estável"
    }

    public var naoConformidadesAbertas: [NaoConformidade] {
        naoConformidades.filter(\.aberta)
    }

    public func porGravidade() -> [(Gravidade, [NaoConformidade])] {
        let agrupadas = Dictionary(grouping: naoConformidadesAbertas, by: \.gravidade)
        return [Gravidade.alta, .media, .baixa].compactMap { gravidade in
            agrupadas[gravidade].map { (gravidade, $0) }
        }
    }

    public static func montar(
        visita: Visita,
        roteiro: Roteiro,
        profissional: String,
        registroProfissional: String?
    ) -> RelatorioDeVisita {
        let blocos = roteiro.blocos.map { nome -> BlocoDoRelatorio in
            let itens = roteiro.itens(doBloco: nome).map { item -> LinhaDoRelatorio in
                let resposta = visita.respostas[item.id]
                return LinhaDoRelatorio(
                    titulo: item.titulo,
                    texto: item.texto,
                    resposta: resposta?.resposta,
                    comentario: resposta?.comentario,
                    anexos: resposta?.anexos.count ?? 0,
                    normaReferencia: item.normaReferencia
                )
            }
            return BlocoDoRelatorio(
                nome: nome,
                itens: itens,
                score: ScoreDeConformidade.de(respostas: itens.map(\.resposta))
            )
        }

        return RelatorioDeVisita(
            visitaId: visita.id,
            nomeDaUnidade: visita.nomeDaUnidade,
            nomeDoRoteiro: visita.nomeDoRoteiro,
            realizadaEm: visita.encerradaEm ?? visita.iniciadaEm,
            profissional: profissional,
            registroProfissional: registroProfissional,
            score: ScoreDeConformidade.de(visita: visita, roteiro: roteiro),
            scoreAnterior: visita.scoreAnterior,
            blocos: blocos,
            naoConformidades: visita.naoConformidades,
            assinatura: visita.assinatura
        )
    }
}

/// Dossiê de inspeção — o documento que sai em um clique quando a vigilância
/// chega sem aviso.
public struct SecaoDoDossie: Hashable, Sendable, Identifiable {
    public let nome: String
    public let quantidade: Int
    public let observacao: String?

    public var id: String { nome }

    public init(nome: String, quantidade: Int, observacao: String? = nil) {
        self.nome = nome; self.quantidade = quantidade; self.observacao = observacao
    }
}

public struct DossieDeInspecao: Sendable {
    public let unidadeId: Id
    public let nomeDaUnidade: String
    public let de: Date
    public let ate: Date
    public let geradoEm: Date
    public let geradoPor: String
    public let secoes: [SecaoDoDossie]
    public let trilha: [EventoDeTrilha]

    public init(
        unidadeId: Id, nomeDaUnidade: String, de: Date, ate: Date, geradoEm: Date,
        geradoPor: String, secoes: [SecaoDoDossie], trilha: [EventoDeTrilha]
    ) {
        self.unidadeId = unidadeId; self.nomeDaUnidade = nomeDaUnidade
        self.de = de; self.ate = ate; self.geradoEm = geradoEm; self.geradoPor = geradoPor
        self.secoes = secoes; self.trilha = trilha
    }

    /// `Dossiê de conformidade · Vila Nova · 01/03/2026 a 26/08/2026`
    public var titulo: String {
        "Dossiê de conformidade · \(nomeDaUnidade) · \(FormatoBr.data(de)) a \(FormatoBr.data(ate))"
    }

    public var totalDeRegistros: Int { secoes.reduce(0) { $0 + $1.quantidade } }

    /// Aviso de cobertura.
    ///
    /// Um dossiê com lacuna é pior que um dossiê curto: a lacuna aparece na
    /// inspeção. O documento diz isso na capa em vez de deixar a fiscalização
    /// descobrir na página quarenta.
    public var lacunas: [String] {
        secoes.filter { $0.quantidade == 0 }.map(\.nome)
    }
}
