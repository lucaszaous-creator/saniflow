import SwiftData
import SwiftUI
import SaniflowKit

/// Estado e escritas do plano de ação, fora da `View` para os testes usarem.
///
/// Espelha `ModeloDePlanoDeAcao` do Android: atribuir a ação (com 5W2H),
/// registrar a execução, verificar a eficácia e excluir o apontamento lançado
/// por engano, cada um com a permissão do perfil.
@Observable
@MainActor
final class ModeloDoPlanoDeAcao {

    enum Etapa: Hashable { case atribuir, executar, verificar }

    struct Edicao: Identifiable, Hashable {
        let apontamento: NaoConformidade
        let etapa: Etapa
        var id: String { apontamento.id.valor + "\(etapa)" }
    }

    private(set) var apontamentos: [NaoConformidade] = []
    private(set) var podeAtualizar = false
    private(set) var podeVerificar = false
    /// Custo é campo financeiro: só quem vê custo informa (G17).
    private(set) var podeInformarCusto = false
    var filtro: FiltroDoPlano

    private let repositorio: Repositorio
    private let sessao: Sessao

    init(repositorio: Repositorio, sessao: Sessao, soAtrasadas: Bool = false) {
        self.repositorio = repositorio
        self.sessao = sessao
        self.filtro = soAtrasadas ? .atrasadas : .abertas
    }

    var visiveis: [NaoConformidade] { apontamentos.filter { filtro.aceita($0, hoje: .now) } }
    var abertas: Int { apontamentos.filter(\.aberta).count }
    var atrasadas: Int { apontamentos.filter { $0.atrasada(hoje: .now) }.count }
    var aVerificar: Int { apontamentos.filter { $0.aberta && $0.situacaoAcao == .emVerificacao }.count }

    func carregar() {
        guard let unidade = sessao.unidadeAtual else { apontamentos = []; return }
        apontamentos = repositorio.todasAsNaoConformidades(daUnidade: unidade)
        let autoria = sessao.autoria()
        podeAtualizar = repositorio.podeAtualizarAcao(em: unidade, autoria: autoria)
        podeVerificar = repositorio.podeVerificarAcao(em: unidade, autoria: autoria)
        podeInformarCusto = sessao.perfil.veCusto && !sessao.perfil.somenteLeitura
    }

    /// A ação que a etapa atual pede, ou `nil` quando não há o que fazer aqui.
    func etapa(de nc: NaoConformidade) -> Etapa? {
        guard nc.aberta else { return nil }
        switch nc.situacaoAcao {
        case .pendente: return podeAtualizar ? .atribuir : nil
        case .emAndamento: return podeAtualizar ? .executar : nil
        case .emVerificacao: return podeVerificar ? .verificar : nil
        case .concluida: return nil
        }
    }

    /// Salva a etapa e devolve a frase de confirmação. A recusa sobe como erro.
    func salvar(
        _ edicao: Edicao, texto: String, responsavel: String = "", prazo: Date = .now, eficaz: Bool = true,
        detalhes: Acao5W2H.Detalhes = Acao5W2H.Detalhes()
    ) throws -> String {
        guard let unidade = sessao.unidadeAtual else {
            throw RecusaNoAparelho(mensagem: "Escolha uma unidade antes de continuar.")
        }
        let id = edicao.apontamento.id
        let autoria = sessao.autoria()
        let mensagem: String
        switch edicao.etapa {
        case .atribuir:
            try repositorio.atribuirAcaoCorretiva(apontamentoId: id, unidadeId: unidade, descricao: texto, responsavel: responsavel,
                                                  prazo: prazo, detalhes: detalhes, podeInformarCusto: podeInformarCusto, autoria: autoria)
            mensagem = "Ação atribuída e salva neste aparelho."
        case .executar:
            try repositorio.registrarExecucaoDaAcao(apontamentoId: id, unidadeId: unidade, descricao: texto, autoria: autoria)
            mensagem = "Execução registrada; aguarda verificação técnica."
        case .verificar:
            try repositorio.verificarEficaciaDaAcao(apontamentoId: id, unidadeId: unidade, eficaz: eficaz, evidencia: texto, autoria: autoria)
            mensagem = eficaz ? "Eficácia confirmada; não conformidade concluída." : "Ação devolvida para nova execução."
        }
        carregar()
        return mensagem
    }

    func excluir(_ nc: NaoConformidade) throws -> String {
        try repositorio.excluirApontamento(nc.id, autoria: sessao.autoria())
        carregar()
        return "Apontamento excluído. A exclusão sobe na próxima sincronização."
    }
}

/// Plano de ação da unidade atual.
///
/// É a aba «Ações» da responsável técnica e da nutricionista e uma tela
/// empilhada em «Mais» para os demais perfis. `soAtrasadas` abre direto no
/// filtro que o alerta do Início contou. Espelha `TelaPlanoDeAcao.kt`.
struct TelaPlanoDeAcao: View {
    var naRaiz = false
    var soAtrasadas = false

    @Environment(\.modelContext) private var contexto
    @Environment(Sessao.self) private var sessao

    var body: some View {
        ConteudoDoPlanoDeAcao(
            modelo: ModeloDoPlanoDeAcao(repositorio: Repositorio(contexto: contexto, sessao: sessao), sessao: sessao,
                                        soAtrasadas: soAtrasadas),
            naRaiz: naRaiz
        )
    }
}

private struct ConteudoDoPlanoDeAcao: View {
    @State var modelo: ModeloDoPlanoDeAcao
    let naRaiz: Bool

    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @State private var edicao: ModeloDoPlanoDeAcao.Edicao?
    @State private var excluindo: NaoConformidade?
    @State private var aviso: String?
    @State private var historicoAberto: Set<Id> = []

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                CabecalhoDeTela(
                    titulo: "Ações corretivas",
                    subtitulo: sessao.nomeDaUnidadeAtual.isEmpty ? "Não conformidades e verificação" : sessao.nomeDaUnidadeAtual
                )

                CartaoNoite {
                    Text("\(modelo.abertas)")
                        .font(FonteRelativa.numero)
                        .foregroundStyle(Color.white)
                    Text(modelo.abertas == 1 ? "ação em aberto" : "ações em aberto")
                        .font(FonteRelativa.corpoMenor)
                        .foregroundStyle(cores.noiteTexto)
                    HStack(spacing: Medidas.espacoCurto) {
                        SeloNoite(texto: modelo.atrasadas == 1 ? "1 atrasada" : "\(modelo.atrasadas) atrasadas")
                        SeloNoite(texto: "\(modelo.aVerificar) a verificar")
                    }
                    .padding(.top, Medidas.espaco)
                }
                .accessibilityElement(children: .combine)
                .padding(.horizontal, Medidas.margem)

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Medidas.espacoCurto) {
                        ForEach(FiltroDoPlano.allCases, id: \.self) { filtro in
                            FichaDeFiltro(texto: filtro.rotulo, escolhida: modelo.filtro == filtro) { modelo.filtro = filtro }
                                .accessibilityIdentifier("plano.filtro.\(filtro.rawValue)")
                        }
                    }
                    .padding(.horizontal, Medidas.margem)
                    .padding(.vertical, Medidas.espaco)
                }

                if let aviso {
                    Text(aviso)
                        .font(FonteRelativa.corpoMenor)
                        .foregroundStyle(cores.ok)
                        .padding(.horizontal, Medidas.margem)
                        .padding(.bottom, Medidas.espacoCurto)
                        .accessibilityIdentifier("plano.aviso")
                }

                if modelo.apontamentos.isEmpty {
                    EstadoVazio(titulo: "Nenhuma ação corretiva", detalhe: "As ações registradas nas visitas aparecem aqui.")
                } else if modelo.visiveis.isEmpty {
                    EstadoVazio(titulo: "Nenhuma ação nesta seleção", detalhe: "Consulte outro estágio do plano.")
                }

                ForEach(modelo.visiveis) { nc in
                    cartao(nc)
                        .padding(.horizontal, Medidas.margem)
                        .padding(.bottom, Medidas.espaco)
                }
                Spacer(minLength: 96)
            }
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(naRaiz ? .hidden : .visible, for: .navigationBar)
        .navigationBarTitleDisplayMode(.inline)
        .task { modelo.carregar() }
        .refreshable { modelo.carregar() }
        .sheet(item: $edicao) { atual in
            DialogoDaAcao(edicao: atual, podeInformarCusto: modelo.podeInformarCusto) { texto, responsavel, prazo, eficaz, detalhes in
                aviso = try modelo.salvar(atual, texto: texto, responsavel: responsavel, prazo: prazo, eficaz: eficaz, detalhes: detalhes)
            }
        }
        .confirmationDialog(
            "Excluir apontamento?",
            isPresented: Binding(get: { excluindo != nil }, set: { if !$0 { excluindo = nil } }),
            titleVisibility: .visible
        ) {
            Button("Excluir apontamento", role: .destructive) {
                guard let alvo = excluindo else { return }
                excluindo = nil
                do { aviso = try modelo.excluir(alvo) } catch { aviso = error.localizedDescription }
            }
            Button("Cancelar", role: .cancel) { excluindo = nil }
        } message: {
            Text("Use só para apontamento lançado por engano. Ele sai do plano e a exclusão fica registrada na trilha.")
        }
    }

    private func cartao(_ nc: NaoConformidade) -> some View {
        Cartao {
            HStack(alignment: .top, spacing: Medidas.espaco) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(nc.descricao)
                        .font(FonteRelativa.cabecalhoDeLinha)
                        .foregroundStyle(cores.tinta)
                    (Text("\(nc.gravidade.rotulo) · prazo ")
                        + Text(FormatoBr.data(nc.prazo)).font(FonteRelativa.mono)
                        + Text(nc.aberta ? (nc.atrasada(hoje: .now) ? " · atrasada" : " · aberta") : " · encerrada"))
                        .font(FonteRelativa.miudo)
                        .foregroundStyle(nc.atrasada(hoje: .now) ? cores.critico : cores.tinta3)
                }
                Spacer(minLength: 0)
                // Prazo vencido vale mais que a etapa, como no Android e no filtro.
                if nc.atrasada(hoje: .now) {
                    Selo(texto: "Atrasada", tom: .critico)
                } else {
                    Selo(texto: nc.situacaoAcao.rotulo, tom: tom(nc.situacaoAcao))
                }
            }
            // Descrição, gravidade, prazo e etapa numa leitura só; os botões seguem separados.
            .accessibilityElement(children: .combine)
            linhaDeDetalhe("Responsável", nc.responsavel)
                .padding(.top, Medidas.espacoCurto)
            if Acao5W2H.temDetalhes(nc) {
                Text("Plano 5W2H")
                    .font(FonteRelativa.rotulo)
                    .foregroundStyle(cores.tinta)
                    .padding(.top, Medidas.espacoCurto)
                    .accessibilityAddTraits(.isHeader)
                ForEach(Acao5W2H.resumo(nc), id: \.self) { campo in linhaDeDetalhe(campo.rotulo, campo.valor) }
            }
            if nc.acaoCorretiva != nil || nc.execucaoDescricao != nil || nc.resultadoEficacia != nil {
                Button(historicoAberto.contains(nc.id) ? "Recolher histórico" : "Ver histórico da ação") {
                    if historicoAberto.contains(nc.id) { historicoAberto.remove(nc.id) } else { historicoAberto.insert(nc.id) }
                }
                .font(FonteRelativa.botao)
                .foregroundStyle(cores.acento)
                .frame(minHeight: 44)
                .accessibilityValue(historicoAberto.contains(nc.id) ? "aberto" : "fechado")
                if historicoAberto.contains(nc.id) {
                    if let acao = nc.acaoCorretiva { linhaDeDetalhe("Ação definida", acao) }
                    if let execucao = nc.execucaoDescricao { linhaDeDetalhe("Execução registrada", execucao) }
                    if let resultado = nc.resultadoEficacia {
                        linhaDeDetalhe("Verificação · \(resultado.rotulo)", nc.verificacaoDescricao ?? "")
                    }
                }
            }
            acoes(nc)
        }
        .accessibilityIdentifier("plano.apontamento.\(nc.id.valor)")
    }

    @ViewBuilder
    private func acoes(_ nc: NaoConformidade) -> some View {
        if let etapa = modelo.etapa(de: nc) {
            BotaoPrimario(texto: titulo(da: etapa)) {
                aviso = nil
                edicao = ModeloDoPlanoDeAcao.Edicao(apontamento: nc, etapa: etapa)
            }
            .accessibilityIdentifier("plano.acao.\(nc.id.valor)")
            .padding(.top, Medidas.espaco)
        } else if nc.aberta && nc.situacaoAcao == .emVerificacao {
            Text("Aguardando verificação da responsável técnica ou nutricionista.")
                .font(FonteRelativa.miudo)
                .foregroundStyle(cores.tinta3)
                .padding(.top, Medidas.espacoCurto)
        } else if nc.aberta && !modelo.podeAtualizar {
            Text("Seu acesso permite consultar o plano desta unidade.")
                .font(FonteRelativa.miudo)
                .foregroundStyle(cores.tinta3)
                .padding(.top, Medidas.espacoCurto)
        }
        // Gestão (RT e nutricionista) pode tirar um apontamento lançado por engano.
        if modelo.podeVerificar {
            Button("Excluir apontamento") { excluindo = nc }
                .font(FonteRelativa.botao)
                .foregroundStyle(cores.critico)
                .frame(minHeight: 44)
                .accessibilityHint("Pede confirmação antes de excluir")
        }
    }

    private func linhaDeDetalhe(_ rotulo: String, _ valor: String) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(rotulo).font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
            Text(valor).font(FonteRelativa.corpoMenor).foregroundStyle(cores.tinta2)
        }
        .padding(.top, 4)
        .accessibilityElement(children: .combine)
    }

    private func titulo(da etapa: ModeloDoPlanoDeAcao.Etapa) -> String {
        switch etapa {
        case .atribuir: "Definir ação corretiva"
        case .executar: "Registrar execução"
        case .verificar: "Verificar eficácia"
        }
    }

    private func tom(_ situacao: SituacaoDaAcaoCorretiva) -> TomDeSelo {
        switch situacao {
        case .pendente: .atencao
        case .emAndamento: .info
        case .emVerificacao: .critico
        case .concluida: .ok
        }
    }
}

/// Ficha de filtro: escolhida em acento cheio, as outras em papel com borda.
struct FichaDeFiltro: View {
    @Environment(\.cores) private var cores
    let texto: String
    let escolhida: Bool
    let aoTocar: () -> Void

    var body: some View {
        Button(action: aoTocar) {
            Text(texto)
                .font(FonteRelativa.rotulo)
                .foregroundStyle(escolhida ? Color.white : cores.tinta2)
                .padding(.horizontal, 14)
                .frame(minHeight: 44)
                .background(escolhida ? cores.acento : cores.papel,
                            in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                    .stroke(escolhida ? cores.acento : cores.linhaForte, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(escolhida ? [.isSelected, .isButton] : .isButton)
    }
}

/// Janela de uma etapa da ação: definir (com 5W2H opcional), executar ou verificar.
private struct DialogoDaAcao: View {
    let edicao: ModeloDoPlanoDeAcao.Edicao
    let podeInformarCusto: Bool
    let aoSalvar: (String, String, Date, Bool, Acao5W2H.Detalhes) throws -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.cores) private var cores
    @State private var texto = ""
    @State private var responsavel = ""
    @State private var prazo = Date.now
    @State private var eficaz = true
    @State private var detalhar = false
    @State private var porQue = ""
    @State private var onde = ""
    @State private var como = ""
    @State private var custo = ""
    @State private var erro: String?
    @State private var erroDeCusto: String?

    private var nc: NaoConformidade { edicao.apontamento }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    Text(nc.descricao)
                        .font(FonteRelativa.corpoMenor)
                        .foregroundStyle(cores.tinta2)
                    if edicao.etapa != .atribuir, Acao5W2H.temDetalhes(nc) {
                        Text(Acao5W2H.resumo(nc).map { "\($0.rotulo): \($0.valor)" }.joined(separator: "\n"))
                            .font(FonteRelativa.miudo)
                            .foregroundStyle(cores.tinta3)
                    }
                    if edicao.etapa == .verificar {
                        Text("A execução informada: \(nc.execucaoDescricao ?? "")")
                            .font(FonteRelativa.miudo)
                            .foregroundStyle(cores.tinta3)
                        SeletorDeOpcoes(opcoes: [true, false], escolhida: eficaz,
                                        rotulo: { $0 ? "Eficaz" : "Não eficaz" }) { eficaz = $0 }
                    }
                    rotulo(textoDoCampo)
                    CampoDeTextoSimples(valor: $texto, dica: textoDoCampo, linhas: 3)
                        .accessibilityIdentifier("acao.texto")
                    if edicao.etapa == .atribuir {
                        CampoDeFormulario(rotulo: "Pessoa responsável", valor: $responsavel,
                                          dica: "Nome de quem executará a ação", identificador: "acao.responsavel")
                        DatePicker("Prazo", selection: $prazo, displayedComponents: .date)
                            .font(FonteRelativa.rotulo)
                            .environment(\.locale, Locale(identifier: "pt_BR"))
                            .frame(minHeight: Medidas.alvoDeToque)
                        Button(detalhar ? "Recolher 5W2H" : "Detalhar em 5W2H (opcional)") { detalhar.toggle() }
                            .font(FonteRelativa.botao)
                            .foregroundStyle(cores.acento)
                            .frame(minHeight: 44)
                        if detalhar {
                            rotulo("Por quê / causa raiz")
                            CampoDeTextoSimples(valor: limitado($porQue, Acao5W2H.limitePorQue),
                                                dica: "O que causou a não conformidade", linhas: 2)
                            CampoDeFormulario(rotulo: "Onde", valor: limitado($onde, Acao5W2H.limiteOnde),
                                              dica: "Setor, equipamento ou local")
                            rotulo("Como")
                            CampoDeTextoSimples(valor: limitado($como, Acao5W2H.limiteComo),
                                                dica: "Passos para executar a correção", linhas: 3)
                            if podeInformarCusto {
                                CampoDeFormulario(rotulo: "Quanto (custo estimado)", valor: $custo, dica: "Ex.: 250,00",
                                                  erro: erroDeCusto, apoio: "Em reais. Deixe em branco se não houver custo.",
                                                  teclado: .decimalPad)
                            }
                        }
                    }
                    if let erro {
                        Text(erro)
                            .font(FonteRelativa.corpoMenor)
                            .foregroundStyle(cores.critico)
                            .accessibilityLabel("Erro: \(erro)")
                    }
                    BotaoPrimario(texto: "Salvar", habilitado: podeSalvar, aoTocar: salvar)
                        .accessibilityIdentifier("acao.salvar")
                        .padding(.top, Medidas.espaco)
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
            }
            .background(cores.papel2)
            .navigationTitle(titulo)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
            }
            .onAppear {
                texto = edicao.etapa == .atribuir ? (nc.acaoCorretiva ?? "") : ""
                responsavel = nc.responsavel
                prazo = nc.prazo
                porQue = nc.porQue ?? ""
                onde = nc.onde ?? ""
                como = nc.como ?? ""
                custo = nc.custoEstimadoCentavos.map { String(Acao5W2H.custo($0).dropFirst(3)) } ?? ""
                detalhar = Acao5W2H.temDetalhes(nc)
            }
        }
    }

    private var titulo: String {
        switch edicao.etapa {
        case .atribuir: "Definir ação corretiva"
        case .executar: "Registrar execução"
        case .verificar: "Verificar eficácia"
        }
    }

    private var textoDoCampo: String {
        switch edicao.etapa {
        case .atribuir: "Correção planejada"
        case .executar: "O que foi feito"
        case .verificar: "Evidência da verificação"
        }
    }

    private var podeSalvar: Bool {
        texto.trimmingCharacters(in: .whitespacesAndNewlines).count >= 4
            && (edicao.etapa != .atribuir || responsavel.trimmingCharacters(in: .whitespacesAndNewlines).count >= 3)
    }

    private func rotulo(_ texto: String) -> some View {
        Text(texto).font(FonteRelativa.rotulo).foregroundStyle(cores.tinta2)
    }

    private func limitado(_ valor: Binding<String>, _ limite: Int) -> Binding<String> {
        Binding(get: { valor.wrappedValue }, set: { valor.wrappedValue = String($0.prefix(limite)) })
    }

    private func salvar() {
        erro = nil
        erroDeCusto = nil
        var centavos: Int64?
        if edicao.etapa == .atribuir, podeInformarCusto {
            do { centavos = try Acao5W2H.lerCusto(custo) } catch {
                erroDeCusto = (error as? Acao5W2H.Falha)?.mensagem
                detalhar = true
                return
            }
        }
        // Recolher o 5W2H só esconde os campos; o que foi digitado vai junto.
        let detalhes = edicao.etapa == .atribuir
            ? Acao5W2H.Detalhes(porQue: porQue, onde: onde, como: como, custoEstimadoCentavos: centavos)
            : Acao5W2H.Detalhes()
        do {
            try aoSalvar(texto, responsavel, prazo, eficaz, detalhes)
            dismiss()
        } catch {
            erro = error.localizedDescription
        }
    }
}
