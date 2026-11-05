import SwiftData
import SwiftUI
import SaniflowKit

/// Modelos de visita da organização. Espelha `TelaModelosDeVisita.kt`.
///
/// Uma linha por modelo, na versão mais recente. Quem cria e edita é a RT ou a
/// nutricionista, a mesma regra das fichas técnicas; a equipe da cozinha só usa
/// modelos publicados, na hora de iniciar a visita.
struct TelaModelosDeVisita: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var atuais: [Roteiro] = []
    @State private var podeGerir = false

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                CabecalhoDeTela(titulo: "Modelos de visita", subtitulo: "Roteiros da organização, com versões")

                CartaoNoite {
                    HStack(alignment: .firstTextBaseline, spacing: Medidas.espacoLongo) {
                        contagem(atuais.filter { $0.situacao == .publicado }.count, "publicados")
                        contagem(atuais.filter { $0.situacao == .rascunho }.count, "rascunhos")
                        contagem(atuais.filter { $0.situacao == .arquivado }.count, "arquivados")
                    }
                }
                .accessibilityElement(children: .combine)
                .padding(.horizontal, Medidas.margem)

                if podeGerir {
                    NavigationLink(value: Rota.Destino.editorDeModelo(.novo)) {
                        Text("Novo modelo")
                            .font(FonteRelativa.botao)
                            .foregroundStyle(Color.white)
                            .frame(maxWidth: .infinity)
                            .frame(minHeight: Medidas.alvoDeToque)
                            .background(cores.acento, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
                            .shadow(color: cores.acento.opacity(0.35), radius: 10, x: 0, y: 8)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("modelos.novo")
                    .padding(.horizontal, Medidas.margem)
                    .padding(.top, Medidas.espaco)
                    Text("Para partir da RDC 216, abra o modelo do sistema e toque em Duplicar.")
                        .font(FonteRelativa.miudo)
                        .foregroundStyle(cores.tinta3)
                        .padding(.horizontal, Medidas.margem)
                        .padding(.top, 6)
                }

                Text("Modelos")
                    .font(FonteRelativa.secao)
                    .foregroundStyle(cores.tinta)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.horizontal, Medidas.margem)
                    .padding(.top, Medidas.espacoLongo)
                    .padding(.bottom, Medidas.espacoCurto)

                if atuais.isEmpty {
                    EstadoVazio(titulo: "Nenhum modelo neste aparelho", detalhe: "Sincronize para receber os modelos da organização.")
                }
                ForEach(atuais) { roteiro in
                    NavigationLink(value: Rota.Destino.modelo(roteiro.id)) {
                        Cartao {
                            HStack(alignment: .top, spacing: Medidas.espaco) {
                                QuadroDeIcone(icone: "checklist")
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(roteiro.nome)
                                        .font(FonteRelativa.cabecalhoDeLinha)
                                        .foregroundStyle(cores.tinta)
                                    Text(ModelosNaTela.detalhe(roteiro))
                                        .font(FonteRelativa.miudo)
                                        .foregroundStyle(cores.tinta3)
                                }
                                Spacer(minLength: 0)
                                SeloDeModelo(roteiro: roteiro)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("modelo.\(roteiro.id.valor)")
                    .padding(.horizontal, Medidas.margem)
                    .padding(.bottom, Medidas.espaco)
                }
                Spacer(minLength: 96)
            }
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .navigationBarTitleDisplayMode(.inline)
        .task { carregar() }
        .refreshable { carregar() }
    }

    private func contagem(_ valor: Int, _ rotulo: String) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("\(valor)").font(FonteRelativa.titulo).foregroundStyle(Color.white)
            Text(rotulo).font(FonteRelativa.miudo).foregroundStyle(cores.noiteTexto)
        }
    }

    private func carregar() {
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        atuais = ModelosDeVisita.atuais(repositorio.todosOsModelos())
        podeGerir = sessao.perfil.veCusto && repositorio.podeGerirModelos(unidadeId: sessao.unidadeAtual, autoria: sessao.autoria())
    }
}

/// Textos de modelo comuns à lista e ao detalhe.
enum ModelosNaTela {
    static func detalhe(_ roteiro: Roteiro) -> String {
        (["versão \(roteiro.versao)", "\(roteiro.itens.count) itens"] + (roteiro.doSistema ? ["do sistema"] : []))
            .joined(separator: " · ")
    }

    /// Tipo, gravidade e norma do item, na linha do detalhe.
    static func resumoDoItem(_ item: ItemDeRoteiro) -> String {
        var partes = [resumoDoTipo(item)]
        if !item.tipo.informativo { partes.append("gravidade \(item.gravidadePadrao.rotulo.lowercased())") }
        if let norma = item.normaReferencia { partes.append(norma) }
        return partes.joined(separator: " · ")
    }

    /// Como o item é respondido, em poucas palavras: `Número · 0 a 5 °C`.
    static func resumoDoTipo(_ item: ItemDeRoteiro) -> String {
        switch item.tipo {
        case .numero:
            let faixa = item.faixa
            let unidade = faixa?.unidade.map { " \($0)" } ?? ""
            switch (faixa?.minimo, faixa?.maximo) {
            case let (min?, max?): return "Número · \(numero(min)) a \(numero(max))\(unidade)"
            case let (min?, nil): return "Número · a partir de \(numero(min))\(unidade)"
            case let (nil, max?): return "Número · até \(numero(max))\(unidade)"
            default: return "Número"
            }
        case .multiplaEscolha:
            return "Escolha · " + item.opcoes.map { $0.conforme ? $0.rotulo : "\($0.rotulo) (não conforme)" }.joined(separator: ", ")
        case .simNao:
            return item.naoConformeQuandoSim ? "Sim / não · sim é não conforme" : "Sim / não · não é não conforme"
        default:
            return item.tipo.rotulo
        }
    }

    private static func numero(_ v: Double) -> String {
        v.truncatingRemainder(dividingBy: 1) == 0 ? String(Int64(v)) : String(v).replacingOccurrences(of: ".", with: ",")
    }
}

struct SeloDeModelo: View {
    let roteiro: Roteiro

    var body: some View {
        Selo(
            texto: roteiro.doSistema ? "sistema" : roteiro.situacao.rotulo.lowercased(),
            tom: tom,
            descricao: roteiro.doSistema ? "modelo do sistema" : "situação: \(roteiro.situacao.rotulo.lowercased())"
        )
    }

    private var tom: TomDeSelo {
        switch roteiro.situacao {
        case .publicado: roteiro.doSistema ? .info : .ok
        case .rascunho: .atencao
        case .arquivado: .neutro
        }
    }
}

/// Detalhe de um modelo: os itens e o que a situação permite fazer.
struct TelaModeloDeVisita: View {
    let roteiroId: Id

    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var roteiro: Roteiro?
    @State private var todos: [Roteiro] = []
    @State private var podeGerir = false
    @State private var aguardaEnvio = false
    @State private var mensagem: String?
    @State private var erro = false

    var body: some View {
        ScrollView {
            if let roteiro {
                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    CartaoNoite {
                        Text(roteiro.nome)
                            .font(FonteRelativa.secao)
                            .foregroundStyle(Color.white)
                            .accessibilityAddTraits(.isHeader)
                        Text(ModelosNaTela.detalhe(roteiro))
                            .font(FonteRelativa.corpoMenor)
                            .foregroundStyle(cores.noiteTexto)
                            .padding(.top, 2)
                        SeloNoite(texto: roteiro.doSistema ? "sistema" : roteiro.situacao.rotulo.lowercased())
                            .padding(.top, Medidas.espaco)
                    }
                    .accessibilityElement(children: .combine)
                    if aguardaEnvio {
                        Text("Alteração salva no aparelho; sobe na próxima sincronização.")
                            .font(FonteRelativa.miudo).foregroundStyle(cores.atencao)
                    }
                    if let mensagem {
                        Text(mensagem)
                            .font(FonteRelativa.corpoMenor)
                            .foregroundStyle(erro ? cores.critico : cores.ok)
                    }
                    acoes(roteiro)
                    ForEach(blocos(roteiro), id: \.nome) { bloco in
                        Text(bloco.nome)
                            .font(FonteRelativa.secao)
                            .foregroundStyle(cores.tinta)
                            .accessibilityAddTraits(.isHeader)
                            .padding(.top, Medidas.espacoCurto)
                        Cartao(preenchimento: 0) {
                            ForEach(Array(bloco.itens.enumerated()), id: \.element.id) { indice, item in
                                if indice > 0 { Regua() }
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(item.ordem). \(item.titulo)")
                                        .font(FonteRelativa.cabecalhoDeLinha).foregroundStyle(cores.tinta)
                                    Text(ModelosNaTela.resumoDoItem(item))
                                        .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
                                }
                                .padding(.horizontal, Medidas.margem)
                                .padding(.vertical, 10)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .accessibilityElement(children: .combine)
                            }
                        }
                    }
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
            } else {
                EstadoVazio(titulo: "Modelo indisponível", detalhe: "Este modelo não está mais neste aparelho.")
            }
        }
        .background(cores.papel2)
        .navigationTitle("Modelo de visita")
        .navigationBarTitleDisplayMode(.inline)
        .task { carregar() }
    }

    @ViewBuilder
    private func acoes(_ roteiro: Roteiro) -> some View {
        if podeGerir {
            if ModelosDeVisita.podeEditarItens(roteiro) {
                NavigationLink("Editar rascunho", value: Rota.Destino.editorDeModelo(.editar(roteiro.id)))
                    .modifier(EstiloDeLinkDeAcao(primario: true))
                BotaoSecundario(texto: "Publicar") { mudar(roteiro, para: .publicado) }
            }
            if roteiro.situacao == .arquivado && !roteiro.doSistema {
                BotaoSecundario(texto: "Desarquivar") { mudar(roteiro, para: .publicado) }
            }
            if ModelosDeVisita.podeCriarNovaVersao(roteiro, todos) {
                NavigationLink("Criar nova versão", value: Rota.Destino.editorDeModelo(.novaVersao(roteiro.id)))
                    .modifier(EstiloDeLinkDeAcao(primario: true))
                BotaoSecundario(texto: "Arquivar") { mudar(roteiro, para: .arquivado) }
            }
            NavigationLink("Duplicar", value: Rota.Destino.editorDeModelo(.duplicar(roteiro.id)))
                .modifier(EstiloDeLinkDeAcao(primario: false))
                .accessibilityIdentifier("modelo.duplicar")
        } else {
            Text("Somente a responsável técnica ou a nutricionista altera modelos.")
                .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
        }
    }

    private struct Bloco { let nome: String; let itens: [ItemDeRoteiro] }

    /// Blocos na ordem do primeiro item de cada um, como no Android.
    private func blocos(_ roteiro: Roteiro) -> [Bloco] {
        var ordem: [String] = []
        var porBloco: [String: [ItemDeRoteiro]] = [:]
        for item in roteiro.itens.sorted(by: { $0.ordem < $1.ordem }) {
            if porBloco[item.bloco] == nil { ordem.append(item.bloco) }
            porBloco[item.bloco, default: []].append(item)
        }
        return ordem.map { Bloco(nome: $0, itens: porBloco[$0] ?? []) }
    }

    private func carregar() {
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        todos = repositorio.todosOsModelos()
        roteiro = todos.first { $0.id == roteiroId }
        podeGerir = sessao.perfil.veCusto && repositorio.podeGerirModelos(unidadeId: sessao.unidadeAtual, autoria: sessao.autoria())
        aguardaEnvio = repositorio.modeloAguardaEnvio(roteiroId)
    }

    private func mudar(_ roteiro: Roteiro, para: SituacaoDoRoteiro) {
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        switch repositorio.mudarSituacaoDoModelo(roteiro.id, para: para, unidadeId: sessao.unidadeAtual, autoria: sessao.autoria()) {
        case .salvo:
            erro = false
            mensagem = "Modelo \(para.rotulo.lowercased()). A alteração sobe na próxima sincronização."
            Task { await Sincronizacao(repositorio: repositorio, sessao: sessao).enviarPendentes() }
        case .semPermissao:
            erro = true
            mensagem = "Seu perfil não pode alterar modelos de visita."
        case let .invalido(mensagens):
            erro = true
            mensagem = mensagens.joined(separator: " ")
        }
        carregar()
    }
}

/// Link de navegação com a cara dos botões do padrão.
private struct EstiloDeLinkDeAcao: ViewModifier {
    @Environment(\.cores) private var cores
    let primario: Bool

    func body(content: Content) -> some View {
        content
            .font(FonteRelativa.botao)
            .foregroundStyle(primario ? Color.white : cores.tinta)
            .frame(maxWidth: .infinity)
            .frame(minHeight: Medidas.alvoDeToque)
            .background(primario ? cores.acento : cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous)
                .stroke(primario ? cores.acento : cores.linhaForte, lineWidth: 1))
            .buttonStyle(.plain)
    }
}

/// Editor de modelo: nome, segmento e itens. Espelha `TelaEditorDeModelo.kt`.
///
/// Rascunho salvo continua com o mesmo id; nova versão e cópia nascem com id
/// próprio. Publicar grava e publica de uma vez.
struct TelaEditorDeModelo: View {
    let edicao: Rota.EdicaoDeModelo

    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(\.dismiss) private var dismiss
    @Environment(Sessao.self) private var sessao

    @State private var rascunho: RascunhoDeRoteiro?
    @State private var erros: [ErroDeRoteiro] = []
    @State private var mensagem: String?
    @State private var salvo = false

    var body: some View {
        ScrollView {
            if let rascunho = Binding($rascunho) {
                VStack(alignment: .leading, spacing: Medidas.espaco) {
                    CabecalhoDeTela(titulo: titulo, subtitulo: rascunho.wrappedValue.versao > 1 ? "Versão \(rascunho.wrappedValue.versao)" : nil)
                        .padding(.horizontal, -Medidas.margem)
                    CampoDeFormulario(rotulo: "Nome do modelo", valor: rascunho.nome, dica: "Visita mensal · cozinha",
                                      erro: erro("nome"), identificador: "editor.nome")
                    Text("Segmento").font(FonteRelativa.rotulo).foregroundStyle(cores.tinta2)
                        .accessibilityHidden(true)
                    Picker("Segmento", selection: rascunho.segmento) {
                        Text("Todos os segmentos").tag(Segmento?.none)
                        ForEach(Segmento.allCases, id: \.self) { Text($0.rotulo).tag(Segmento?.some($0)) }
                    }
                    .pickerStyle(.menu)
                    .tint(cores.acento)
                    .frame(minHeight: 44)

                    Text("Itens")
                        .font(FonteRelativa.secao)
                        .foregroundStyle(cores.tinta)
                        .accessibilityAddTraits(.isHeader)
                        .padding(.top, Medidas.espacoCurto)
                    Text("A ordem dos blocos segue o primeiro item de cada bloco.")
                        .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
                    // Por id, e não por posição: remover um item não pode deixar
                    // um campo ligado ao item vizinho.
                    ForEach(rascunho.itens) { $item in
                        let indice = rascunho.wrappedValue.itens.firstIndex { $0.id == item.id } ?? 0
                        EditorDeItem(item: $item, indice: indice, total: rascunho.wrappedValue.itens.count,
                                     erro: { erro("item:\(indice):\($0)") },
                                     aoMover: { mover(item.id, $0) },
                                     aoRemover: { remover(item.id) })
                    }
                    BotaoSecundario(texto: "Adicionar item") {
                        let bloco = self.rascunho?.itens.last?.bloco ?? ""
                        self.rascunho?.itens.append(RascunhoDeItem(bloco: bloco))
                    }
                    if let geral = erros.first(where: { $0.campo == "versao" || $0.campo == "itens" })?.mensagem ?? mensagem {
                        Text(geral).font(FonteRelativa.corpoMenor).foregroundStyle(salvo ? cores.ok : cores.critico)
                    }
                    BotaoPrimario(texto: "Publicar", habilitado: !salvo) { salvar(publicar: true) }
                        .accessibilityIdentifier("editor.publicar")
                    BotaoSecundario(texto: "Salvar rascunho", habilitado: !salvo) { salvar(publicar: false) }
                        .accessibilityIdentifier("editor.rascunho")
                }
                .padding(Medidas.margem)
                .larguraDeLeitura()
            } else {
                EstadoVazio(titulo: "Modelo indisponível", detalhe: "Sincronize e abra o modelo novamente.")
            }
        }
        .background(cores.papel2)
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
        .task { if rascunho == nil { preparar() } }
    }

    private var titulo: String {
        switch edicao {
        case .novo: "Novo modelo"
        case .editar: "Editar rascunho"
        case .novaVersao: "Nova versão"
        case .duplicar: "Duplicar modelo"
        }
    }

    private func erro(_ campo: String) -> String? { erros.first { $0.campo == campo }?.mensagem }

    private func mover(_ id: Id, _ passo: Int) {
        guard var itens = rascunho?.itens, let indice = itens.firstIndex(where: { $0.id == id }),
              itens.indices.contains(indice + passo) else { return }
        itens.swapAt(indice, indice + passo)
        rascunho?.itens = itens
    }

    private func remover(_ id: Id) {
        rascunho?.itens.removeAll { $0.id == id }
    }

    private func preparar() {
        let todos = Repositorio(contexto: contexto, sessao: sessao).todosOsModelos()
        func achar(_ id: Id) -> Roteiro? { todos.first { $0.id == id } }
        switch edicao {
        case .novo: rascunho = .novo()
        case let .editar(id): rascunho = achar(id).map(RascunhoDeRoteiro.editar)
        case let .novaVersao(id): rascunho = achar(id).map(RascunhoDeRoteiro.novaVersao)
        case let .duplicar(id): rascunho = achar(id).map(RascunhoDeRoteiro.duplicar)
        }
    }

    private func salvar(publicar: Bool) {
        guard let rascunho else { return }
        erros = ValidacaoDeRoteiro.validar(rascunho)
        guard erros.isEmpty else { mensagem = nil; return }
        let repositorio = Repositorio(contexto: contexto, sessao: sessao)
        switch repositorio.salvarModelo(rascunho, publicar: publicar, unidadeId: sessao.unidadeAtual, autoria: sessao.autoria()) {
        case .salvo:
            salvo = true
            mensagem = publicar ? "Modelo publicado. Sobe na próxima sincronização." : "Rascunho salvo neste aparelho."
            Task { await Sincronizacao(repositorio: repositorio, sessao: sessao).enviarPendentes() }
            dismiss()
        case .semPermissao:
            mensagem = "Seu perfil não pode alterar modelos de visita."
        case let .invalido(mensagens):
            mensagem = mensagens.joined(separator: " ")
        }
    }
}

private struct EditorDeItem: View {
    @Binding var item: RascunhoDeItem
    let indice: Int
    let total: Int
    let erro: (String) -> String?
    let aoMover: (Int) -> Void
    let aoRemover: () -> Void

    @Environment(\.cores) private var cores

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                HStack(spacing: Medidas.espacoCurto) {
                    Text("Item \(indice + 1)").font(FonteRelativa.secao).foregroundStyle(cores.tinta)
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 0)
                    if indice > 0 { acao("Subir", cores.acento) { aoMover(-1) } }
                    if indice < total - 1 { acao("Descer", cores.acento) { aoMover(1) } }
                    if total > 1 { acao("Remover", cores.critico, aoRemover) }
                }
                CampoDeFormulario(rotulo: "Bloco", valor: $item.bloco, dica: "Higienização", erro: erro("bloco"))
                CampoDeFormulario(rotulo: "Título", valor: $item.titulo, dica: "Piso, parede e teto", erro: erro("titulo"))
                CampoDeFormulario(rotulo: "Texto lido em campo", valor: $item.texto, dica: "O que precisa ser verificado",
                                  erro: erro("texto"), apoio: "Opcional. Sem texto, o título é usado.")
                Text("Tipo de resposta").font(FonteRelativa.rotulo).foregroundStyle(cores.tinta2)
                Picker("Tipo de resposta", selection: $item.tipo) {
                    ForEach(TipoDeItem.allCases, id: \.self) { Text($0.rotulo).tag($0) }
                }
                .pickerStyle(.menu)
                .tint(cores.acento)
                .frame(minHeight: 44)
                detalheDoTipo
                CampoDeFormulario(rotulo: "Norma de referência", valor: $item.normaReferencia, dica: "RDC 216/2004",
                                  erro: erro("norma"), apoio: "Opcional.")
                if !item.tipo.informativo {
                    Text("Gravidade padrão do apontamento").font(FonteRelativa.rotulo).foregroundStyle(cores.tinta2)
                    SeletorDeOpcoes(opcoes: Gravidade.allCases, escolhida: item.gravidadePadrao, rotulo: \.rotulo) { item.gravidadePadrao = $0 }
                    Toggle("Exige foto quando não conforme", isOn: $item.exigeFotoQuandoNaoConforme)
                        .font(FonteRelativa.corpo).tint(cores.acento).frame(minHeight: 44)
                }
                Toggle("Permite “não se aplica”", isOn: $item.permiteNaoSeAplica)
                    .font(FonteRelativa.corpo).tint(cores.acento).frame(minHeight: 44)
            }
        }
    }

    @ViewBuilder
    private var detalheDoTipo: some View {
        switch item.tipo {
        case .numero:
            HStack(alignment: .top, spacing: Medidas.espacoCurto) {
                CampoDeFormulario(rotulo: "Mínimo", valor: $item.minimo, dica: "0", teclado: .numbersAndPunctuation)
                CampoDeFormulario(rotulo: "Máximo", valor: $item.maximo, dica: "5", teclado: .numbersAndPunctuation)
                CampoDeFormulario(rotulo: "Unidade", valor: $item.unidade, dica: "°C", erro: erro("unidade"))
            }
            Text(erro("faixa") ?? "Fora da faixa é não conforme. Os limites entram na faixa; deixe um vazio para só mínimo ou só máximo.")
                .font(FonteRelativa.miudo)
                .foregroundStyle(erro("faixa") == nil ? cores.tinta3 : cores.critico)
        case .multiplaEscolha:
            Text("Opções").font(FonteRelativa.rotulo).foregroundStyle(cores.tinta2)
            CampoDeTextoSimples(valor: $item.opcoes, dica: "Funcionando\nDesligado *", linhas: 4)
            Text(erro("opcoes") ?? "Uma opção por linha. Termine com * a opção não conforme.")
                .font(FonteRelativa.miudo)
                .foregroundStyle(erro("opcoes") == nil ? cores.tinta3 : cores.critico)
        case .simNao:
            Text("Qual resposta é não conforme?").font(FonteRelativa.rotulo).foregroundStyle(cores.tinta2)
            SeletorDeOpcoes(opcoes: [false, true], escolhida: item.naoConformeQuandoSim, rotulo: { $0 ? "Sim" : "Não" }) {
                item.naoConformeQuandoSim = $0
            }
        case .texto, .foto:
            Text("Registro informativo: fica no relatório, fora da nota.")
                .font(FonteRelativa.miudo).foregroundStyle(cores.tinta3)
        case .conformidade:
            EmptyView()
        }
    }

    private func acao(_ texto: String, _ cor: Color, _ aoTocar: @escaping () -> Void) -> some View {
        Button(texto, action: aoTocar)
            .font(FonteRelativa.rotulo)
            .foregroundStyle(cor)
            .frame(minWidth: 44, minHeight: 44)
            // "Subir" sozinho não diz o quê: o VoiceOver lê "Subir o item 3".
            .accessibilityLabel("\(texto) o item \(indice + 1)")
    }
}
