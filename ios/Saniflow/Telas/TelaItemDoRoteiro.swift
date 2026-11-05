import SwiftData
import SwiftUI
import SaniflowKit

/// Item do roteiro — conforme, não conforme ou N/A, com evidência anexa.
///
/// Os três botões ocupam a largura inteira e têm altura de alvo grande. Esta é a
/// tela em que a pessoa está de luva, no meio do salão, e um toque errado aqui
/// distorce o score da unidade.
struct TelaItemDoRoteiro: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    let visitaId: Id
    let itemId: Id

    @State private var item: ItemDeRoteiro?
    @State private var resposta: RespostaDeVisita?
    @State private var comentario = ""
    @State private var proximoItem: Id?
    @State private var posicaoNoBloco = 0
    @State private var totalDoBloco = 0
    @State private var somenteLeitura = false
    @State private var abrindoApontamento = false
    /// Valor digitado em item numérico ou de texto, antes de gravar.
    @State private var valorDigitado = ""
    @State private var erroDoValor: String?

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: item?.bloco ?? "Item do roteiro",
                subtitulo: "\(posicaoNoBloco)/\(totalDoBloco)"
            ) {
                if let resposta {
                    Selo(texto: resposta.resposta.rotulo.lowercased(), tom: tom(de: resposta.resposta))
                }
            }

            if let item {
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                            (
                                Text("\(item.ordem). ").foregroundStyle(cores.tinta3)
                                    + Text(item.texto).foregroundStyle(cores.tinta)
                            )
                            .font(Tipografia.corpo)

                            if let norma = item.normaReferencia { RotuloMono(norma) }
                        }
                        .padding(Medidas.margem)

                        Regua(forte: true)

                        respostaDoTipo(item)
                            .padding(Medidas.margem)

                        if !item.permiteNaoSeAplica {
                            Text("Este item não aceita N/A: a exigência se aplica a qualquer serviço de alimentação.")
                                .font(Tipografia.miudo)
                                .foregroundStyle(cores.tinta3)
                                .padding(.horizontal, Medidas.margem)
                        }

                        Regua()

                        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                            RotuloMono("Comentário")
                            CampoDeTextoSimples(valor: $comentario, dica: "Observação sobre o item, opcional", linhas: 4)

                            if resposta?.resposta == .naoConforme, item.exigeFotoQuandoNaoConforme {
                                Text("Este item exige foto quando não conforme. A visita não encerra sem a evidência.")
                                    .font(Tipografia.miudo)
                                    .foregroundStyle(cores.atencao)
                                    .padding(12)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(cores.atencaoFundo, in: RoundedRectangle(cornerRadius: Medidas.raio2))
                            }
                        }
                        .padding(Medidas.margem)

                        VStack(spacing: Medidas.espacoCurto) {
                            if resposta?.resposta == .naoConforme {
                                BotaoPrimario(texto: "Abrir apontamento com foto") {
                                    abrindoApontamento = true
                                }
                            }
                            if let proximoItem {
                                NavigationLink {
                                    TelaItemDoRoteiro(visitaId: visitaId, itemId: proximoItem)
                                } label: {
                                    Text("Próximo item")
                                        .font(Tipografia.botao)
                                        .foregroundStyle(.white)
                                        .padding(.vertical, 10)
                                        .frame(maxWidth: .infinity)
                                        .frame(minHeight: Medidas.alvoDeToque)
                                        .background(cores.acento, in: RoundedRectangle(cornerRadius: Medidas.raio2))
                                }
                            }
                        }
                        .padding(.horizontal, Medidas.margem)
                        .padding(.bottom, Medidas.espacoLongo)
                    }
                    .larguraDeLeitura()
                }
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .navigationDestination(isPresented: $abrindoApontamento) {
            TelaApontamento(visitaId: visitaId, itemId: itemId)
        }
        .task { carregar() }
    }

    @ViewBuilder
    private func botao(
        _ texto: String, _ marca: String, _ valor: RespostaDeItem,
        _ cor: Color, _ fundo: Color
    ) -> some View {
        let escolhido = resposta?.resposta == valor

        Button { responder(valor) } label: {
            VStack(spacing: 2) {
                // Ícone de traço do sistema, e não símbolo Unicode: cresce com
                // o texto e não depende da fonte ter o glifo.
                Image(systemName: marca)
                    .font(Tipografia.secao.weight(.semibold))
                    .accessibilityHidden(true)
                Text(texto).font(Tipografia.miudo)
                    .multilineTextAlignment(.center)
            }
            .foregroundStyle(escolhido ? cor : cores.tinta2)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity)
            .frame(minHeight: Medidas.alvoDeToqueGrande)
            .background(escolhido ? fundo : cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2))
            .overlay(
                RoundedRectangle(cornerRadius: Medidas.raio2)
                    .stroke(escolhido ? cor : cores.linha, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .disabled(somenteLeitura)
        .accessibilityLabel(valor == .naoConforme ? "Não conforme" : valor == .naoSeAplica ? "Não se aplica" : texto)
        .accessibilityAddTraits(escolhido ? .isSelected : [])
    }

    /// Cada tipo de item tem o seu jeito de responder, mas todos terminam na
    /// mesma resposta, classificada pelo domínio (`RespostaTipada`).
    @ViewBuilder
    private func respostaDoTipo(_ item: ItemDeRoteiro) -> some View {
        switch item.tipo {
        case .conformidade:
            HStack(spacing: Medidas.espacoCurto) {
                botao("Conforme", "checkmark", .conforme, cores.ok, cores.okFundo)
                botao("Não conf.", "xmark", .naoConforme, cores.critico, cores.criticoFundo)
                if item.permiteNaoSeAplica {
                    botao("N/A", "minus", .naoSeAplica, cores.tinta3, cores.papel3)
                }
            }

        case .simNao:
            HStack(spacing: Medidas.espacoCurto) {
                botaoDeValor("Sim", RespostaTipada.sim, item)
                botaoDeValor("Não", RespostaTipada.nao, item)
                if item.permiteNaoSeAplica {
                    botao("N/A", "minus", .naoSeAplica, cores.tinta3, cores.papel3)
                }
            }

        case .multiplaEscolha:
            VStack(spacing: Medidas.espacoCurto) {
                ForEach(item.opcoes, id: \.rotulo) { opcao in
                    botaoDeValor(opcao.rotulo, opcao.rotulo, item)
                }
                if item.permiteNaoSeAplica {
                    botao("N/A", "minus", .naoSeAplica, cores.tinta3, cores.papel3)
                }
            }

        case .numero, .texto:
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                if let faixa = item.faixa?.rotulo(), !faixa.isEmpty {
                    RotuloMono("Aceito: \(faixa)")
                }
                CampoDeTextoSimples(
                    valor: $valorDigitado,
                    dica: item.tipo == .numero ? "Valor medido, como 4,5" : "Registro do item",
                    linhas: item.tipo == .texto ? 4 : 1,
                    numerico: item.tipo == .numero
                )
                .disabled(somenteLeitura)
                if let erroDoValor {
                    Text(erroDoValor).font(Tipografia.miudo).foregroundStyle(cores.critico)
                }
                if let resposta, resposta.resposta != .naoSeAplica {
                    Text(resposta.resposta == .naoConforme ? "Fora da faixa: não conforme." : resposta.resposta.rotulo)
                        .font(Tipografia.miudo)
                        .foregroundStyle(resposta.resposta == .naoConforme ? cores.critico : cores.tinta3)
                }
                HStack(spacing: Medidas.espacoCurto) {
                    BotaoSecundario(texto: "Registrar", habilitado: !somenteLeitura) {
                        registrarValor(item, valorDigitado)
                    }
                    if item.permiteNaoSeAplica {
                        botao("N/A", "minus", .naoSeAplica, cores.tinta3, cores.papel3)
                    }
                }
            }

        case .foto:
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text("Este item pede uma foto como registro. A visita não encerra sem ela.")
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.tinta3)
                BotaoSecundario(texto: "Registrar com foto", habilitado: !somenteLeitura) {
                    registrarValor(item, nil)
                    abrindoApontamento = true
                }
            }
        }
    }

    @ViewBuilder
    private func botaoDeValor(_ texto: String, _ valor: String, _ item: ItemDeRoteiro) -> some View {
        let escolhido = resposta?.valor == valor
        let cor = escolhido && resposta?.resposta == .naoConforme ? cores.critico : cores.ok
        let fundo = escolhido && resposta?.resposta == .naoConforme ? cores.criticoFundo : cores.okFundo

        Button { registrarValor(item, valor) } label: {
            Text(texto)
                .font(Tipografia.botao)
                .foregroundStyle(escolhido ? cor : cores.tinta2)
                .multilineTextAlignment(.center)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity)
                .frame(minHeight: Medidas.alvoDeToque)
                .background(escolhido ? fundo : cores.papel, in: RoundedRectangle(cornerRadius: Medidas.raio2))
                .overlay(
                    RoundedRectangle(cornerRadius: Medidas.raio2)
                        .stroke(escolhido ? cor : cores.linha, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .disabled(somenteLeitura)
    }

    private func registrarValor(_ item: ItemDeRoteiro, _ bruto: String?) {
        switch RespostaTipada.classificar(item, bruto) {
        case let .invalida(mensagem):
            erroDoValor = mensagem
        case let .valida(classificada, valor):
            erroDoValor = nil
            responder(classificada, valor: valor)
        }
    }

    private func tom(de resposta: RespostaDeItem) -> TomDeSelo {
        switch resposta {
        case .conforme: .ok
        case .naoConforme: .critico
        case .naoSeAplica, .registrado: .neutro
        }
    }

    private func carregar() {
        let repositorio = Repositorio(contexto: contexto)
        guard let local = repositorio.visita(visitaId),
              let roteiro = repositorio.roteiro(Id(local.roteiroId)),
              let alvo = (roteiro.itens + local.dominio.itensExtras).first(where: { $0.id == itemId })
        else { return }

        item = alvo
        resposta = local.dominio.respostas[itemId]
        comentario = resposta?.comentario ?? ""
        if alvo.tipo == .numero || alvo.tipo == .texto, valorDigitado.isEmpty {
            valorDigitado = alvo.tipo == .numero
                ? (resposta?.valor ?? "").replacingOccurrences(of: ".", with: ",")
                : (resposta?.valor ?? "")
        }
        somenteLeitura = local.encerradaEm != nil || Id(local.donoId) != sessao.profissionalId

        let doBloco = roteiro.itens(doBloco: alvo.bloco)
        posicaoNoBloco = (doBloco.firstIndex { $0.id == itemId } ?? 0) + 1
        totalDoBloco = doBloco.count

        let ordenados = roteiro.itens.sorted { $0.ordem < $1.ordem }
        if let indice = ordenados.firstIndex(where: { $0.id == itemId }), indice + 1 < ordenados.count {
            proximoItem = ordenados[indice + 1].id
        }
    }

    private func responder(_ valor: RespostaDeItem, valor bruto: String? = nil) {
        Repositorio(contexto: contexto).responder(
            visitaId: visitaId,
            itemId: itemId,
            resposta: valor,
            valor: bruto,
            comentario: comentario.isEmpty ? nil : comentario,
            anexos: resposta?.anexos ?? [],
            autoria: sessao.autoria()
        )
        carregar()
        if valor == .naoConforme { abrindoApontamento = true }
    }
}

/// Apontamento de não conformidade.
///
/// A foto sai da câmera e recebe carimbo de data, hora e coordenada gravado nos
/// pixels antes de ser guardada. O que vai para o relatório já nasce datado e
/// localizado, e continua assim depois de passar por qualquer aplicativo de
/// mensagem.
struct TelaApontamento: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(\.dismiss) private var fechar

    let visitaId: Id
    let itemId: Id?

    @State private var captura = CapturaComCarimbo()
    @State private var descricao = ""
    @State private var responsavel = ""
    @State private var gravidade: Gravidade = .media
    @State private var prazo = Date.now
    @State private var anexos: [Anexo] = []
    @State private var previa: [UIImage] = []
    @State private var abrindoCamera = false
    @State private var avisoDeLocalizacao: String?
    @State private var salvando = false

    private var tomDaGravidade: TomDeSelo {
        switch gravidade {
        case .alta: .critico
        case .media: .atencao
        case .baixa: .neutro
        }
    }

    private var podeSalvar: Bool {
        !descricao.isEmpty && !responsavel.isEmpty && !salvando
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Apontamento",
                subtitulo: "Foto com data, hora e coordenada gravadas"
            ) {
                // A gravidade escolhida fica no cabeçalho, como no mockup: é ela
                // que define o prazo, e quem revisa o apontamento depois lê
                // primeiro o quanto isso é grave.
                Selo(texto: gravidade.rotulo.lowercased(), tom: tomDaGravidade)
            }

            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    secaoDeEvidencia
                    Regua(forte: true)
                    secaoDeCampos
                    secaoDeAcoes
                }
                .larguraDeLeitura()
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .fullScreenCover(isPresented: $abrindoCamera) {
            CameraDoSistema { imagem in Task { await anexar(imagem) } }
                .ignoresSafeArea()
        }
        .task { preparar() }
    }

    private var secaoDeEvidencia: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            RotuloMono("Evidência")

            if previa.isEmpty {
                Button { abrindoCamera = true } label: {
                    Text("Tocar para fotografar")
                        .font(Tipografia.botao)
                        .foregroundStyle(cores.tinta3)
                        .frame(maxWidth: .infinity)
                        .frame(height: 180)
                        .background(cores.papel3, in: RoundedRectangle(cornerRadius: Medidas.raio2))
                        .overlay(
                            RoundedRectangle(cornerRadius: Medidas.raio2)
                                .stroke(cores.linha, lineWidth: 1)
                        )
                }
                .buttonStyle(.plain)
            } else {
                ForEach(Array(previa.enumerated()), id: \.offset) { indice, imagem in
                    Image(uiImage: imagem)
                        .resizable()
                        .scaledToFill()
                        .frame(height: 200)
                        .clipShape(RoundedRectangle(cornerRadius: Medidas.raio2))

                    if indice < anexos.count {
                        Text(rodapeDoAnexo(anexos[indice]))
                            .font(Tipografia.monoMiudo)
                            .foregroundStyle(cores.tinta3)
                    }
                }
                BotaoSecundario(texto: "Adicionar outra foto") { abrindoCamera = true }
            }

            if let avisoDeLocalizacao {
                Text(avisoDeLocalizacao).font(Tipografia.miudo).foregroundStyle(cores.atencao)
            }
        }
        .padding(Medidas.margem)
    }

    private var secaoDeCampos: some View {
        VStack(alignment: .leading, spacing: Medidas.espacoLongo) {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                RotuloMono("Item")
                CampoDeTextoSimples(valor: $descricao, dica: "O que foi encontrado", linhas: 2)
            }

            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                RotuloMono("Gravidade")
                SeletorDeOpcoes(
                    opcoes: Gravidade.allCases,
                    escolhida: gravidade,
                    rotulo: \.rotulo
                ) { opcao in
                    gravidade = opcao
                    prazo = EncerramentoDaVisita.prazoSugerido(gravidade: opcao, hoje: .now)
                }
            }

            VStack(alignment: .leading, spacing: 2) {
                LinhaDeValor(rotulo: "Prazo", valor: FormatoBr.data(prazo))
                Text("Sugerido pela gravidade escolhida")
                    .font(Tipografia.monoMiudo)
                    .foregroundStyle(cores.tinta3)
            }

            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                RotuloMono("Responsável")
                CampoDeTextoSimples(
                    valor: $responsavel, dica: "Quem responde pela correção no estabelecimento"
                )
            }
        }
        .padding(Medidas.margem)
    }

    private var secaoDeAcoes: some View {
        VStack(spacing: Medidas.espacoCurto) {
            BotaoPrimario(texto: "Salvar apontamento", habilitado: podeSalvar) { salvar() }

            if !podeSalvar && !salvando {
                Text("Descrição e responsável são obrigatórios: sem eles o plano de ação não pode ser cobrado.")
                    .font(Tipografia.miudo)
                    .foregroundStyle(cores.tinta3)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, Medidas.margem)
        .padding(.bottom, Medidas.espacoLongo)
    }

    private func rodapeDoAnexo(_ anexo: Anexo) -> String {
        var partes = ["FOTO · " + FormatoBr.curto(anexo.capturadoEm)]
        if let onde = anexo.onde { partes.append(onde.rotulo) }
        return partes.joined(separator: " · ")
    }

    private func cor(de gravidade: Gravidade) -> Color {
        switch gravidade {
        case .alta: cores.critico
        case .media: cores.atencao
        case .baixa: cores.tinta3
        }
    }

    private func fundo(de gravidade: Gravidade) -> Color {
        switch gravidade {
        case .alta: cores.criticoFundo
        case .media: cores.atencaoFundo
        case .baixa: cores.papel3
        }
    }

    private func preparar() {
        prazo = EncerramentoDaVisita.prazoSugerido(gravidade: gravidade, hoje: .now)
        captura.pedirPermissaoDeLocalizacao()

        guard let itemId,
              let local = Repositorio(contexto: contexto).visita(visitaId),
              let roteiro = Repositorio(contexto: contexto).roteiro(Id(local.roteiroId)),
              let item = roteiro.itens.first(where: { $0.id == itemId })
        else { return }

        if descricao.isEmpty { descricao = item.titulo }
        gravidade = item.gravidadePadrao
        prazo = EncerramentoDaVisita.prazoSugerido(gravidade: item.gravidadePadrao, hoje: .now)
    }

    private func anexar(_ imagem: UIImage) async {
        let onde = await captura.coordenadaAtual()

        guard let resultado = captura.carimbar(
            imagem, onde: onde, rotuloDaUnidade: sessao.nomeDaUnidadeAtual
        ) else { return }

        anexos.append(resultado.anexo)
        previa.append(resultado.imagem)
        avisoDeLocalizacao = onde == nil
            ? "Sem sinal de GPS: a foto foi carimbada com data e hora, sem coordenada."
            : nil
    }

    private func salvar() {
        salvando = true
        let repositorio = Repositorio(contexto: contexto)

        repositorio.apontar(
            visitaId: visitaId,
            itemId: itemId,
            descricao: descricao,
            gravidade: gravidade,
            prazo: prazo,
            responsavel: responsavel,
            anexos: anexos,
            autoria: sessao.autoria(onde: anexos.compactMap(\.onde).first)
        )

        // A foto também fica anexada à resposta do item, para o relatório mostrar
        // a evidência ao lado da linha que a originou.
        if let itemId, !anexos.isEmpty {
            repositorio.responder(
                visitaId: visitaId,
                itemId: itemId,
                resposta: .naoConforme,
                comentario: descricao,
                anexos: anexos,
                autoria: sessao.autoria()
            )
        }

        salvando = false
        fechar()
    }
}
