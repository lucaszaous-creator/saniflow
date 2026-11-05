import SwiftData
import SwiftUI
import SaniflowKit

/// Manutenção, chamados e calibração de um equipamento (G9).
///
/// Espelha `TelaManutencao.kt`. A leitura vem da última cópia de
/// `/v1/manutencao` guardada no aparelho e é atualizada quando há sinal;
/// registrar precisa de internet, e o servidor decide quem pode o quê e grava
/// quem e quando pela sessão. Quem registra temperatura abre chamado; a gestão
/// (RT e nutricionista) move o chamado, cadastra o plano preventivo e registra
/// a calibração.
struct TelaManutencao: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    let equipamentoId: Id

    enum Aba: Hashable, CaseIterable {
        case chamados, plano, calibracoes
        var rotulo: String {
            switch self {
            case .chamados: "Chamados"
            case .plano: "Preventiva"
            case .calibracoes: "Calibração"
            }
        }
    }

    /// O formulário aberto; o id do registro novo nasce quando ele abre.
    enum Formulario: Equatable {
        case abrirChamado(id: String)
        case resolver(chamadoId: String)
        case plano(planoId: String?, id: String)
        case realizacao(planoId: String)
        case calibracao(id: String)
    }

    @State private var equipamento: Equipamento?
    @State private var copia: CopiaLocal<ManutencaoRemota>.Copia?
    @State private var aviso: String?
    @State private var buscando = true
    @State private var leiturasFora: [MedicaoDeTemperatura] = []
    @State private var aba: Aba = .chamados
    @State private var formulario: Formulario?
    @State private var salvando = false
    @State private var erro: String?
    @State private var versao = 0
    @State private var editandoEquipamento = false

    private var gestao: Bool { sessao.perfil.conduzVisita }
    private var podeAbrir: Bool { !sessao.perfil.somenteLeitura }
    private var hoje: DataCivil { DataCivil(.now) }
    private var dados: ManutencaoRemota? { copia?.dados.doEquipamento(equipamentoId.valor) }

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: equipamento?.nome ?? "Equipamento", subtitulo: "Manutenção e calibração")
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if let aviso { AvisoDeGestao(texto: aviso, tom: .atencao) }
                if let copia { TextoDeApoio(texto: "Atualizada em \(copia.rotuloDaAtualizacao)") }
                if let dados { situacao(dados) }
                SeletorDeOpcoes(opcoes: Aba.allCases, escolhida: aba, rotulo: \.rotulo, aoEscolher: { nova in
                    aba = nova; formulario = nil; erro = nil
                })
                if gestao {
                    BotaoSecundario(texto: "Editar equipamento") { editandoEquipamento = true }
                }
                if let dados {
                    switch aba {
                    case .chamados: chamados(dados.chamados)
                    case .plano: planos(dados.planos)
                    case .calibracoes: calibracoes(dados.calibracoes)
                    }
                } else if buscando {
                    EstadoVazio(titulo: "Carregando", detalhe: "Buscando a manutenção deste equipamento.")
                }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { prepararLocal() }
        .task(id: versao) { await atualizar() }
        .refreshable { await atualizar() }
        .sheet(isPresented: $editandoEquipamento, onDismiss: prepararLocal) {
            TelaEquipamento(equipamentoId: equipamentoId)
        }
    }

    // MARK: - Situação (o cartão escuro da tela)

    private func situacao(_ dados: ManutencaoRemota) -> some View {
        let pendencias = dados.pendencias(daUnidade: nil, hoje: hoje)
        let vigente = RegraDeManutencao.calibracaoVigente(dados.calibracoes.compactMap(\.dominio))
        let proxima = dados.planos.compactMap(\.dominio).filter(\.ativo).map { RegraDeManutencao.proximaPreventiva($0) }.min()
        return CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text(pendencias.isEmpty ? "Manutenção em dia" : (pendencias.count == 1 ? "1 pendência" : "\(pendencias.count) pendências"))
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                ForEach(pendencias.prefix(3), id: \.self) { p in
                    Text("\(p.titulo) · \(p.detalhe)")
                        .font(FonteDeGestao.corpoMenor)
                        .foregroundStyle(cores.noiteTexto)
                        .fixedSize(horizontal: false, vertical: true)
                }
                FluxoDeChips(espaco: 6) {
                    if let proxima { SeloNoite(texto: "Preventiva \(proxima.br)") }
                    if let vigente {
                        SeloNoite(texto: "Calibração até \(RegraDeManutencao.proximaCalibracao(calibradoEm: vigente.calibradoEm, validadeMeses: vigente.validadeMeses).br)")
                    }
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: - Chamados

    @ViewBuilder
    private func chamados(_ lista: [ManutencaoRemota.Chamado]) -> some View {
        TextoDeApoio(texto: "Defeitos e consertos, do registro à solução.")
        if case let .abrirChamado(id)? = formulario {
            FormularioDeChamado(leituras: leiturasFora, salvando: salvando, erro: erro,
                                aoCancelar: { formulario = nil; erro = nil }) { descricao, urgencia, medicaoId in
                if let codigo = RegraDeManutencao.erroNaAbertura(descricao: descricao, urgencia: urgencia.rawValue) {
                    erro = RegraDeManutencao.mensagem(codigo); return
                }
                salvar(.chamados, id: id, versaoBase: 0, dados: [
                    "equipamentoId": .texto(equipamentoId.valor),
                    "descricao": .texto(descricao.trimmingCharacters(in: .whitespacesAndNewlines)),
                    "urgencia": .texto(urgencia.rawValue),
                    "medicaoId": medicaoId.map(ValorJson.texto) ?? .nulo
                ])
            }
        } else if podeAbrir {
            BotaoPrimario(texto: "Abrir chamado", icone: "plus") {
                formulario = .abrirChamado(id: Self.novoId()); erro = nil
            }
        }
        if lista.isEmpty, !isFormulario(.abrirChamado) {
            EstadoVazio(titulo: "Nenhum chamado",
                        detalhe: "Quando algo der defeito (porta que não veda, ruído, gelo acumulado), abra um chamado. A gestão acompanha até resolver.")
        }
        ForEach(lista) { chamado in
            CartaoDoChamado(chamado: chamado, gestao: gestao, salvando: salvando,
                            resolvendo: formulario == .resolver(chamadoId: chamado.id), erro: erro,
                            aoIniciar: {
                                salvar(.chamados, id: chamado.id, versaoBase: chamado.versao, dados: ["situacao": .texto(SituacaoDoChamado.emAtendimento.rawValue)])
                            },
                            aoAbrirResolucao: { formulario = .resolver(chamadoId: chamado.id); erro = nil },
                            aoCancelar: { formulario = nil; erro = nil },
                            aoResolver: { resolucao in
                                let antes = SituacaoDoChamado.de(chamado.situacao) ?? .aberto
                                if let codigo = RegraDeManutencao.erroNaTransicao(antes: antes, depois: .resolvido, gestao: true, resolucao: resolucao) {
                                    erro = RegraDeManutencao.mensagem(codigo); return
                                }
                                salvar(.chamados, id: chamado.id, versaoBase: chamado.versao, dados: [
                                    "situacao": .texto(SituacaoDoChamado.resolvido.rawValue),
                                    "resolucao": .texto(resolucao.trimmingCharacters(in: .whitespacesAndNewlines))
                                ])
                            })
        }
        if formulario == nil, let erro { AvisoDeGestao(texto: erro, tom: .critico) }
    }

    // MARK: - Plano preventivo

    @ViewBuilder
    private func planos(_ lista: [ManutencaoRemota.Plano]) -> some View {
        TextoDeApoio(texto: "A próxima data conta a partir da última realização.")
        if case let .plano(planoId: nil, id: id)? = formulario {
            FormularioDePlano(plano: nil, salvando: salvando, erro: erro, aoCancelar: { formulario = nil; erro = nil }) { corpo in
                var dados = corpo
                dados["equipamentoId"] = .texto(equipamentoId.valor)
                salvar(.planos, id: id, versaoBase: 0, dados: dados)
            }
        } else if gestao {
            BotaoPrimario(texto: "Novo plano", icone: "plus") { formulario = .plano(planoId: nil, id: Self.novoId()); erro = nil }
        }
        if lista.isEmpty, !isFormulario(.plano) {
            EstadoVazio(titulo: "Sem plano preventivo",
                        detalhe: gestao ? "Cadastre o que precisa ser feito e de quanto em quanto tempo. O app avisa quando atrasar."
                                        : "A gestão cadastra o plano preventivo deste equipamento.")
        }
        ForEach(lista) { plano in
            if editandoPlano(plano.id) {
                FormularioDePlano(plano: plano, salvando: salvando, erro: erro, aoCancelar: { formulario = nil; erro = nil }) { corpo in
                    salvar(.planos, id: plano.id, versaoBase: plano.versao, dados: corpo)
                }
            } else {
                CartaoDoPlano(plano: plano, hoje: hoje, gestao: gestao, salvando: salvando,
                              registrando: formulario == .realizacao(planoId: plano.id), erro: erro,
                              aoRegistrar: { formulario = .realizacao(planoId: plano.id); erro = nil },
                              aoEditar: { formulario = .plano(planoId: plano.id, id: plano.id); erro = nil },
                              aoCancelar: { formulario = nil; erro = nil },
                              aoConfirmarRealizacao: { feita, observacao in
                                  guard let data = DataCivil(br: feita), data <= hoje else {
                                      erro = RegraDeManutencao.mensagem("PLANO_REALIZACAO_INVALIDA"); return
                                  }
                                  salvar(.planos, id: plano.id, versaoBase: plano.versao, dados: [
                                      "realizadaEm": .texto(data.iso),
                                      "observacaoDaRealizacao": .texto(observacao.trimmingCharacters(in: .whitespacesAndNewlines))
                                  ])
                              })
            }
        }
        if formulario == nil, let erro { AvisoDeGestao(texto: erro, tom: .critico) }
    }

    // MARK: - Calibração

    @ViewBuilder
    private func calibracoes(_ lista: [ManutencaoRemota.Calibracao]) -> some View {
        TextoDeApoio(texto: "A calibração mais recente é a que vale. Dados medidos não mudam depois de gravados; o certificado é ligado no portal.")
        if case let .calibracao(id)? = formulario {
            FormularioDeCalibracao(hoje: hoje, salvando: salvando, erro: erro, aoCancelar: { formulario = nil; erro = nil }) { corpo in
                var dados = corpo
                dados["equipamentoId"] = .texto(equipamentoId.valor)
                salvar(.calibracoes, id: id, versaoBase: 0, dados: dados)
            }
        } else if gestao {
            BotaoPrimario(texto: "Registrar calibração", icone: "plus") { formulario = .calibracao(id: Self.novoId()); erro = nil }
        }
        if lista.isEmpty, !isFormulario(.calibracao) {
            EstadoVazio(titulo: "Nenhuma calibração",
                        detalhe: gestao ? "Registre a calibração do termômetro contra um padrão rastreável. O app diz se ficou dentro da tolerância."
                                        : "A gestão registra as calibrações do termômetro deste equipamento.")
        }
        let vigente = RegraDeManutencao.calibracaoVigente(lista.compactMap(\.dominio))
        ForEach(lista) { c in
            CartaoDaCalibracao(calibracao: c, vigente: c.id == vigente?.id, hoje: hoje)
        }
        if formulario == nil, let erro { AvisoDeGestao(texto: erro, tom: .critico) }
    }

    // MARK: - Dados

    private enum TipoDeFormulario { case abrirChamado, plano, calibracao }

    private func isFormulario(_ tipo: TipoDeFormulario) -> Bool {
        switch (tipo, formulario) {
        case (.abrirChamado, .abrirChamado?), (.plano, .plano?), (.calibracao, .calibracao?): true
        default: false
        }
    }

    private func editandoPlano(_ id: String) -> Bool {
        if case let .plano(planoId, _)? = formulario { return planoId == id }
        return false
    }

    static func novoId() -> String { UUID().uuidString.lowercased() }

    private func prepararLocal() {
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        equipamento = repositorio.equipamento(equipamentoId)
        leiturasFora = repositorio.leiturasForaDaFaixa(doEquipamento: equipamentoId)
        if copia == nil { copia = CopiasDeGestao.manutencao(escopo: banco.escopo).ler() }
    }

    private func atualizar() async {
        let local = CopiasDeGestao.manutencao(escopo: banco.escopo)
        if copia == nil { copia = local.ler() }
        guard let api = ApiSaniflow.daConta(sessao) else {
            buscando = false
            aviso = sessao.emDemonstracao
                ? (copia == nil ? "Na demonstração não há manutenção registrada para este equipamento." : "Demonstração: os registros são de exemplo e não podem ser alterados.")
                : (copia == nil ? "Entre com sua conta para ver e registrar a manutenção." : "Mostrando a última lista guardada. Entre com sua conta para atualizar.")
            return
        }
        buscando = true
        defer { buscando = false }
        do {
            let novos = try await api.baixarManutencao()
            if let guardada = try? local.guardar(novos) {
                copia = guardada
            } else {
                copia = CopiaLocal<ManutencaoRemota>.Copia(atualizadaEm: .now, dados: novos)
            }
            aviso = nil
        } catch {
            aviso = copia == nil
                ? "Sem conexão. A manutenção aparece depois da primeira vez com internet."
                : "Sem conexão: mostrando a última lista guardada. Para registrar, é preciso internet."
        }
    }

    private func salvar(_ area: AreaDeManutencao, id: String, versaoBase: Int64, dados: [String: ValorJson]) {
        guard !salvando else { return }
        guard let api = ApiSaniflow.daConta(sessao) else {
            erro = sessao.emDemonstracao
                ? "Na demonstração a manutenção é só de leitura. Entre com sua conta para registrar."
                : "Entre com sua conta para registrar."
            return
        }
        salvando = true
        erro = nil
        Task {
            do {
                try await api.salvarManutencao(area, id: id, versaoBase: versaoBase, dados: dados)
                formulario = nil
                versao += 1
            } catch {
                erro = ApiSaniflow.fraseDeFalha(error, semRede: "Sem conexão. Registrar precisa de internet; tente de novo quando o sinal voltar.")
            }
            salvando = false
        }
    }
}

// MARK: - Cartões

private func tomDoPrazo(_ codigo: CodigoDoPrazo) -> TomDeSelo {
    switch codigo {
    case .atrasado: .critico
    case .venceEmBreve: .atencao
    case .emDia: .ok
    }
}

private struct CartaoDoChamado: View {
    @Environment(\.cores) private var cores
    let chamado: ManutencaoRemota.Chamado
    let gestao: Bool
    let salvando: Bool
    let resolvendo: Bool
    let erro: String?
    let aoIniciar: () -> Void
    let aoAbrirResolucao: () -> Void
    let aoCancelar: () -> Void
    let aoResolver: (String) -> Void

    @State private var resolucao = ""

    private var situacao: SituacaoDoChamado? { SituacaoDoChamado.de(chamado.situacao) }
    private var urgencia: UrgenciaDoChamado? { UrgenciaDoChamado.de(chamado.urgencia) }

    private var tomDaSituacao: TomDeSelo {
        switch situacao {
        case .resolvido?: return .ok
        case .emAtendimento?: return .info
        default: return .atencao
        }
    }

    private var tomDaUrgencia: TomDeSelo {
        switch urgencia {
        case .alta?: return .critico
        case .media?: return .atencao
        default: return .neutro
        }
    }

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                resumoDoChamado
                acoes
            }
        }
    }

    /// O que o VoiceOver lê de uma vez: situação, urgência, descrição e quem abriu.
    private var resumoDoChamado: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            FluxoDeChips(espaco: 6) {
                Selo(texto: situacao?.rotulo ?? chamado.situacao, tom: tomDaSituacao)
                Selo(texto: "Urgência \((urgencia?.rotulo ?? chamado.urgencia).lowercased())", tom: tomDaUrgencia)
            }
            Text(chamado.descricao)
                .font(FonteDeGestao.corpo)
                .foregroundStyle(cores.tinta)
                .fixedSize(horizontal: false, vertical: true)
            if let leitura = chamado.medicaoLeitura {
                TextoDeApoio(texto: "Leitura fora da faixa: \(RegraDeManutencao.graus(leitura)) \(FormatoDeGestao.dataEHora(millis: chamado.medicaoEmMillis))")
            }
            TextoDeApoio(texto: "Aberto por \(chamado.abertoPorNome) em \(FormatoDeGestao.dataEHora(millis: chamado.abertoEmMillis))"
                         + (chamado.atendimentoPorNome.map { " · atendimento: \($0)" } ?? ""))
            if situacao == .resolvido {
                Text("Resolução: \(chamado.resolucao ?? "") (\(chamado.resolvidoPorNome ?? ""), \(FormatoDeGestao.dataEHora(millis: chamado.resolvidoEmMillis)))")
                    .font(FonteDeGestao.miudo)
                    .foregroundStyle(cores.tinta2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var acoes: some View {
        if resolvendo {
            CampoDeGestao(rotulo: "O que foi feito?", valor: $resolucao, dica: "Técnico trocou a borracha da porta", linhas: 3, limite: 1000)
            if let erro { AvisoDeGestao(texto: erro, tom: .critico) }
            HStack(spacing: Medidas.espacoCurto) {
                BotaoDaLinha(texto: "Cancelar", aoTocar: aoCancelar)
                BotaoDaLinha(texto: salvando ? "Salvando…" : "Marcar como resolvido", primario: true, habilitado: !salvando) {
                    aoResolver(resolucao)
                }
            }
        } else if gestao, situacao != .resolvido {
            HStack(spacing: Medidas.espacoCurto) {
                if situacao == .aberto {
                    BotaoDaLinha(texto: "Iniciar atendimento", habilitado: !salvando, aoTocar: aoIniciar)
                }
                BotaoDaLinha(texto: "Resolver", primario: true, habilitado: !salvando, aoTocar: aoAbrirResolucao)
            }
        }
    }
}

private struct CartaoDoPlano: View {
    @Environment(\.cores) private var cores
    let plano: ManutencaoRemota.Plano
    let hoje: DataCivil
    let gestao: Bool
    let salvando: Bool
    let registrando: Bool
    let erro: String?
    let aoRegistrar: () -> Void
    let aoEditar: () -> Void
    let aoCancelar: () -> Void
    let aoConfirmarRealizacao: (String, String) -> Void

    @State private var feita = DataCivil(.now).br
    @State private var observacao = ""

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text(plano.titulo)
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(cores.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                if !plano.ativo {
                    Selo(texto: "Desativado")
                } else if let regra = plano.dominio {
                    let proxima = RegraDeManutencao.proximaPreventiva(regra)
                    let prazo = RegraDeManutencao.prazo(vencimento: proxima, hoje: hoje, avisoDias: RegraDeManutencao.avisoPreventivaDias)
                    Selo(texto: prazo.texto, tom: tomDoPrazo(prazo.codigo))
                    TextoDeApoio(texto: "\(regra.periodicidade.rotulo) · próxima em \(proxima.br) · "
                                 + (regra.ultimaRealizacao.map { "última em \($0.br)" } ?? "ainda sem realização"))
                }
                if !plano.observacoes.trimmingCharacters(in: .whitespaces).isEmpty {
                    Text(plano.observacoes).font(FonteDeGestao.miudo).foregroundStyle(cores.tinta2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                ForEach(Array(plano.realizacoes.prefix(3).enumerated()), id: \.offset) { _, r in
                    TextoDeApoio(texto: "\(FormatoDeGestao.dataBr(r.feitaEm)) · \(r.porNome)" + (r.observacao.map { " · \($0)" } ?? ""))
                }
                if registrando {
                    CampoDeGestao(rotulo: "Feita em", valor: $feita, dica: "dd/mm/aaaa", teclado: .numbersAndPunctuation)
                    CampoDeGestao(rotulo: "Observação (opcional)", valor: $observacao, dica: "Técnico da Frio Sul", limite: 600)
                    if let erro { AvisoDeGestao(texto: erro, tom: .critico) }
                    HStack(spacing: Medidas.espacoCurto) {
                        BotaoDaLinha(texto: "Cancelar", aoTocar: aoCancelar)
                        BotaoDaLinha(texto: salvando ? "Salvando…" : "Registrar", primario: true, habilitado: !salvando) {
                            aoConfirmarRealizacao(feita, observacao)
                        }
                    }
                } else if gestao {
                    HStack(spacing: Medidas.espacoCurto) {
                        if plano.ativo { BotaoDaLinha(texto: "Registrar realização", primario: true, habilitado: !salvando, aoTocar: aoRegistrar) }
                        BotaoDaLinha(texto: "Editar plano", habilitado: !salvando, aoTocar: aoEditar)
                    }
                }
            }
        }
    }
}

private struct CartaoDaCalibracao: View {
    @Environment(\.cores) private var cores
    let calibracao: ManutencaoRemota.Calibracao
    let vigente: Bool
    let hoje: DataCivil

    var body: some View {
        let dentro = RegraDeManutencao.dentroDaTolerancia(desvioC: calibracao.desvioC, toleranciaC: calibracao.toleranciaC)
        Cartao(fundo: !dentro && vigente ? cores.criticoFundo : nil, borda: !dentro && vigente ? cores.criticoBorda : nil) {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(FormatoDeGestao.dataBr(calibracao.calibradoEm))
                        .font(FonteDeGestao.mono)
                        .foregroundStyle(cores.tinta)
                    if !calibracao.instrumento.isEmpty {
                        Text("· \(calibracao.instrumento)")
                            .font(FonteDeGestao.cabecalho)
                            .foregroundStyle(cores.tinta)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                FluxoDeChips(espaco: 6) {
                    Selo(texto: dentro ? "Dentro da tolerância" : "Fora da tolerância", tom: dentro ? .ok : .critico)
                    if vigente, let em = DataCivil(iso: calibracao.calibradoEm) {
                        let proxima = RegraDeManutencao.proximaCalibracao(calibradoEm: em, validadeMeses: calibracao.validadeMeses)
                        let prazo = RegraDeManutencao.prazo(vencimento: proxima, hoje: hoje, avisoDias: RegraDeManutencao.avisoCalibracaoDias)
                        Selo(texto: prazo.texto, tom: tomDoPrazo(prazo.codigo))
                    } else if !vigente {
                        Selo(texto: "Substituída")
                    }
                }
                TextoDeApoio(texto: "Desvio de \(RegraDeManutencao.graus(calibracao.desvioC)) para tolerância de ±\(RegraDeManutencao.graus(calibracao.toleranciaC)) · padrão: \(calibracao.padraoDeReferencia)")
                TextoDeApoio(texto: "Próxima em \(FormatoDeGestao.dataBr(calibracao.proximaEm.isEmpty ? proximaCalculada : calibracao.proximaEm)) · certificado: \(calibracao.certificadoTitulo ?? "não ligado") · por \(calibracao.registradaPorNome)")
                if !dentro, vigente {
                    TextoDeApoio(texto: "Termômetro fora da tolerância: ajuste ou troque o instrumento e registre uma nova calibração.", tom: .critico)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var proximaCalculada: String? {
        DataCivil(iso: calibracao.calibradoEm).map { RegraDeManutencao.proximaCalibracao(calibradoEm: $0, validadeMeses: calibracao.validadeMeses).iso }
    }
}

// MARK: - Formulários

private struct FormularioDeChamado: View {
    @Environment(\.cores) private var cores
    let leituras: [MedicaoDeTemperatura]
    let salvando: Bool
    let erro: String?
    let aoCancelar: () -> Void
    let aoEnviar: (String, UrgenciaDoChamado, String?) -> Void

    @State private var descricao = ""
    @State private var urgencia: UrgenciaDoChamado = .media
    @State private var medicao: String?

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                SecaoDeGestao(titulo: "Abrir chamado")
                CampoDeGestao(rotulo: "O que está acontecendo?", valor: $descricao,
                              dica: "A porta não veda e a temperatura sobe à tarde", linhas: 3, limite: 1000)
                Text("Urgência").font(FonteDeGestao.rotulo).foregroundStyle(cores.tinta2).accessibilityAddTraits(.isHeader)
                FluxoDeChips {
                    ForEach(UrgenciaDoChamado.allCases, id: \.self) { u in
                        ChipDeGestao(texto: u.rotulo, escolhido: urgencia == u) { urgencia = u }
                    }
                }
                if !leituras.isEmpty {
                    Text("Leitura fora da faixa (opcional)").font(FonteDeGestao.rotulo).foregroundStyle(cores.tinta2)
                    FluxoDeChips {
                        ForEach(leituras) { l in
                            ChipDeGestao(texto: "\(RegraDeManutencao.graus(l.leitura)) · \(FormatoDeGestao.dataEHora(l.autoria.em))",
                                         escolhido: medicao == l.id.valor, mono: true) {
                                medicao = medicao == l.id.valor ? nil : l.id.valor
                            }
                        }
                    }
                }
                TextoDeApoio(texto: "Quem abre e quando ficam registrados pela sua conta. Alta é para o que põe alimento em risco agora. É preciso internet para enviar.")
                if let erro { AvisoDeGestao(texto: erro, tom: .critico) }
                HStack(spacing: Medidas.espacoCurto) {
                    BotaoDaLinha(texto: "Cancelar", aoTocar: aoCancelar)
                    BotaoDaLinha(texto: salvando ? "Enviando…" : "Abrir chamado", primario: true, habilitado: !salvando) {
                        aoEnviar(descricao, urgencia, medicao)
                    }
                }
            }
        }
    }
}

private struct FormularioDePlano: View {
    @Environment(\.cores) private var cores
    let plano: ManutencaoRemota.Plano?
    let salvando: Bool
    let erro: String?
    let aoCancelar: () -> Void
    let aoEnviar: ([String: ValorJson]) -> Void

    @State private var titulo = ""
    @State private var periodicidade: PeriodicidadeDeManutencao = .mensal
    @State private var inicio = DataCivil(.now).br
    @State private var observacoes = ""
    @State private var ativo = true
    @State private var local: String?
    @State private var preparado = false

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                SecaoDeGestao(titulo: plano == nil ? "Novo plano preventivo" : "Editar plano")
                CampoDeGestao(rotulo: "O que fazer", valor: $titulo, dica: "Limpeza do condensador", limite: 160)
                Text("De quanto em quanto tempo").font(FonteDeGestao.rotulo).foregroundStyle(cores.tinta2)
                FluxoDeChips {
                    ForEach(PeriodicidadeDeManutencao.allCases, id: \.self) { p in
                        ChipDeGestao(texto: p.rotulo, escolhido: periodicidade == p) { periodicidade = p }
                    }
                }
                CampoDeGestao(rotulo: "Primeira realização", valor: $inicio, dica: "dd/mm/aaaa", teclado: .numbersAndPunctuation)
                CampoDeGestao(rotulo: "Observações (opcional)", valor: $observacoes, dica: "Empresa contratada, telefone", linhas: 2, limite: 1000)
                if plano != nil {
                    Toggle("Plano ativo", isOn: $ativo)
                        .font(FonteDeGestao.cabecalho)
                        .tint(cores.acento)
                        .frame(minHeight: Medidas.alvoDeToque)
                }
                if let mensagem = local ?? erro { AvisoDeGestao(texto: mensagem, tom: .critico) }
                HStack(spacing: Medidas.espacoCurto) {
                    BotaoDaLinha(texto: "Cancelar", aoTocar: aoCancelar)
                    BotaoDaLinha(texto: salvando ? "Salvando…" : "Salvar plano", primario: true, habilitado: !salvando) { enviar() }
                }
            }
        }
        .onAppear {
            guard !preparado else { return }
            preparado = true
            if let plano {
                titulo = plano.titulo
                periodicidade = PeriodicidadeDeManutencao.de(plano.periodicidade) ?? .mensal
                inicio = DataCivil(iso: plano.inicio)?.br ?? inicio
                observacoes = plano.observacoes
                ativo = plano.ativo
            }
        }
    }

    private func enviar() {
        let limpo = titulo.trimmingCharacters(in: .whitespacesAndNewlines)
        guard limpo.count >= 2 else { local = RegraDeManutencao.mensagem("PLANO_TITULO_OBRIGATORIO"); return }
        guard let data = DataCivil(br: inicio) else { local = RegraDeManutencao.mensagem("PLANO_INICIO_OBRIGATORIO"); return }
        local = nil
        var corpo: [String: ValorJson] = [
            "titulo": .texto(limpo), "periodicidade": .texto(periodicidade.rawValue), "inicio": .texto(data.iso),
            "observacoes": .texto(observacoes.trimmingCharacters(in: .whitespacesAndNewlines))
        ]
        if plano != nil { corpo["ativo"] = .logico(ativo) }
        aoEnviar(corpo)
    }
}

private struct FormularioDeCalibracao: View {
    let hoje: DataCivil
    let salvando: Bool
    let erro: String?
    let aoCancelar: () -> Void
    let aoEnviar: ([String: ValorJson]) -> Void

    @State private var data = DataCivil(.now).br
    @State private var instrumento = ""
    @State private var padrao = ""
    @State private var desvio = ""
    @State private var tolerancia = "1,0"
    @State private var validade = "12"
    @State private var local: String?

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                SecaoDeGestao(titulo: "Registrar calibração")
                CampoDeGestao(rotulo: "Data da calibração", valor: $data, dica: "dd/mm/aaaa", teclado: .numbersAndPunctuation)
                CampoDeGestao(rotulo: "Instrumento (opcional)", valor: $instrumento, dica: "Termômetro espeto TP-101", limite: 160)
                CampoDeGestao(rotulo: "Padrão de referência", valor: $padrao, dica: "Termômetro padrão RBC, certificado 4471", limite: 300)
                // Três campos lado a lado não cabem com a letra aumentada: empilham.
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: Medidas.espacoCurto) { camposNumericos }
                    VStack(alignment: .leading, spacing: Medidas.espaco) { camposNumericos }
                }
                TextoDeApoio(texto: "Desvio é a diferença entre o instrumento e o padrão; use sinal de menos quando o instrumento marca abaixo. É preciso internet para enviar.")
                if let mensagem = local ?? erro { AvisoDeGestao(texto: mensagem, tom: .critico) }
                HStack(spacing: Medidas.espacoCurto) {
                    BotaoDaLinha(texto: "Cancelar", aoTocar: aoCancelar)
                    BotaoDaLinha(texto: salvando ? "Salvando…" : "Registrar", primario: true, habilitado: !salvando) { enviar() }
                }
            }
        }
    }

    @ViewBuilder
    private var camposNumericos: some View {
        CampoDeGestao(rotulo: "Desvio (°C)", valor: $desvio, dica: "0,3", teclado: .numbersAndPunctuation)
        CampoDeGestao(rotulo: "Tolerância (± °C)", valor: $tolerancia, teclado: .decimalPad)
        CampoDeGestao(rotulo: "Validade (meses)", valor: $validade, teclado: .numberPad)
    }

    private func enviar() {
        let em = DataCivil(br: data), d = FormatoDeGestao.numero(desvio), t = FormatoDeGestao.numero(tolerancia)
        let m = Int(validade.trimmingCharacters(in: .whitespaces))
        if let codigo = RegraDeManutencao.erroNaCalibracao(padrao: padrao, desvioC: d, toleranciaC: t, validadeMeses: m, calibradoEm: em, hoje: hoje) {
            local = RegraDeManutencao.mensagem(codigo); return
        }
        guard let em, let d, let t, let m else { return }
        local = nil
        aoEnviar([
            "calibradoEm": .texto(em.iso), "instrumento": .texto(instrumento.trimmingCharacters(in: .whitespacesAndNewlines)),
            "padraoDeReferencia": .texto(padrao.trimmingCharacters(in: .whitespacesAndNewlines)),
            "desvioC": .numero(d), "toleranciaC": .numero(t), "validadeMeses": .inteiro(m)
        ])
    }
}
