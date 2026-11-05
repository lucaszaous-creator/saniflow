import SwiftData
import SwiftUI
import SaniflowKit

/// Fila de impressão — o lote de produção acompanhado ao vivo.
///
/// A tela imprime: ao abrir, envia à impressora o que falta do trabalho, item a
/// item, e cada etiqueta que sai fica registrada no lote. Pausar segura o
/// próximo item; retomar continua de onde parou, sem reimprimir o que saiu.
struct TelaFilaDeImpressao: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(\.dismiss) private var fechar
    @Environment(Sessao.self) private var sessao

    let trabalhoId: Id

    @State private var trabalho: TrabalhoDeImpressao?
    @State private var imprimindo = false
    @State private var erro: String?
    private let relogio = Timer.publish(every: 2, on: .main, in: .common).autoconnect()

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Fila de impressão", subtitulo: trabalho?.impressora) {
                if let trabalho {
                    Selo(
                        texto: "\(trabalho.percentual)%",
                        tom: trabalho.concluido ? .ok : .info,
                        descricao: trabalho.concluido ? "Impressão concluída" : "\(trabalho.percentual)% impresso"
                    )
                }
            }

            if let trabalho {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        VStack(alignment: .leading, spacing: Medidas.espaco) {
                            Destaque(
                                rotulo: trabalho.nome,
                                valor: "\(trabalho.emitidas)",
                                complemento: "/\(trabalho.totalDeEtiquetas)",
                                apoio: "etiquetas emitidas"
                            )

                            BarraDeProgresso(
                                progresso: trabalho.progresso,
                                cor: trabalho.concluido ? cores.ok : cores.acento
                            )
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(Medidas.margem)

                        Regua(forte: true)

                        ForEach(trabalho.itens) { item in
                            LinhaDeLista(
                                titulo: item.descricao,
                                detalhe: item.erro
                                    ?? "\(item.emitidas) de \(item.quantidade) · \(item.situacao.rotulo)",
                                marcador: cor(de: item.situacao)
                            ) {
                                Text("\(item.emitidas)/\(item.quantidade)")
                                    .font(Tipografia.monoMiudo)
                                    .foregroundStyle(cores.tinta3)
                                    .accessibilityHidden(true)
                            }
                            .accessibilityElement(children: .combine)
                            Regua()
                        }

                        acoes(trabalho)
                    }
                    .larguraDeLeitura()
                }
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .onReceive(relogio) { _ in carregar() }
        .task {
            carregar()
            await imprimir()
        }
    }

    @ViewBuilder
    private func acoes(_ trabalho: TrabalhoDeImpressao) -> some View {
        VStack(spacing: Medidas.espacoCurto) {
            if trabalho.concluido {
                Text("Lote concluído. As etiquetas emitidas já estão no controle de validade.")
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                BotaoPrimario(texto: "Voltar") { fechar() }
            } else if trabalho.pausado || (!imprimindo && erro != nil) {
                if let erro {
                    Text(erro)
                        .font(Tipografia.corpoMenor)
                        .foregroundStyle(cores.critico)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                BotaoPrimario(texto: "Retomar impressão") {
                    pausar(false)
                    Task { await imprimir() }
                }
                .accessibilityIdentifier("fila.retomar")
                BotaoSecundario(texto: "Voltar") { fechar() }
            } else {
                BotaoSecundario(texto: "Pausar") { pausar(true) }
                BotaoSecundario(texto: "Voltar") { fechar() }
            }

            let comErro = trabalho.itens.filter { $0.erro != nil }
            if !comErro.isEmpty {
                Text(
                    "Falha em \(comErro.count) item(ns). O que já saiu está registrado; retomar "
                        + "continua de onde parou, sem reimprimir o que foi emitido."
                )
                .font(Tipografia.miudo)
                .foregroundStyle(cores.critico)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(Medidas.margem)
    }

    private func cor(de situacao: SituacaoDeItemDeImpressao) -> Color {
        switch situacao {
        case .concluido: cores.ok
        case .imprimindo: cores.acento
        case .erro: cores.critico
        case .naFila: cores.linha
        }
    }

    private func carregar() {
        trabalho = Repositorio(contexto: contexto).trabalho(trabalhoId)?.dominio
    }

    /// Envia o que falta do trabalho à impressora em que ele foi criado (ou à
    /// padrão, se aquela saiu da lista).
    @MainActor
    private func imprimir() async {
        guard !imprimindo else { return }
        let repositorio = Repositorio(contexto: contexto)
        guard let linha = repositorio.trabalho(trabalhoId), !linha.pausado, !linha.dominio.concluido else { return }
        let impressoras = repositorio.impressoras()
        guard let impressora = impressoras.first(where: { $0.nome == linha.impressora }) ?? impressoras.first(where: \.padrao) else {
            erro = "A impressora deste trabalho não está mais configurada. Escolha uma em Impressoras."
            return
        }
        let fila = FilaDeImpressao(repositorio: repositorio)
        guard let canal = fila.canal(para: impressora) else {
            erro = "O endereço da impressora não é válido. Confira em Impressoras."
            return
        }
        imprimindo = true
        erro = nil
        await fila.executar(
            trabalhoId: trabalhoId, canal: canal, modelo: impressora.dominio,
            nomeDaUnidade: sessao.nomeDaUnidadeAtual, autoria: sessao.autoria()
        )
        imprimindo = false
        erro = fila.erro
        impressora.ultimoUsoEm = .now
        repositorio.salvar()
        carregar()
    }

    private func pausar(_ pausado: Bool) {
        let repositorio = Repositorio(contexto: contexto)
        FilaDeImpressao(repositorio: repositorio).pausar(trabalhoId: trabalhoId, pausado: pausado)
        carregar()
    }
}

/// Impressoras.
///
/// A varredura lista o que está anunciando por Bluetooth LE agora, e o aplicativo
/// reconhece o modelo pelo nome para escolher o dialeto — ZPL, ESC/POS, CPCL ou
/// EPL. Modelo desconhecido não é recusado: cai em ESC/POS e fica marcado como
/// não homologado, porque travar a cozinha por causa de um nome inesperado é pior
/// que imprimir com o dialeto mais comum do mercado.
struct TelaImpressoras: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var busca = ImpressoraBluetooth(identificador: nil, descricao: "busca")
    @State private var guardadas: [ImpressoraLocal] = []
    @State private var enderecoDeRede = ""
    @State private var dialetoDeRede = Dialeto.zpl
    @State private var erroDeRede: String?

    private func secao(_ titulo: String) -> some View {
        Text(titulo)
            .font(Tipografia.cabecalhoDeLinha)
            .foregroundStyle(cores.tinta)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(titulo: "Impressoras", subtitulo: "Bluetooth LE ou Wi-Fi")

            ScrollView {
                LazyVStack(spacing: 0) {
                    if !guardadas.isEmpty {
                        secao("Configuradas")
                            .padding(.horizontal, Medidas.margem)
                            .padding(.vertical, Medidas.espaco)

                        ForEach(guardadas, id: \.identificador) { impressora in
                            // Tocar escolhe a impressora padrão, a que o Etiquetar usa.
                            Button { tornarPadrao(impressora) } label: {
                                LinhaDeLista(
                                    titulo: impressora.nome,
                                    detalhe: "\((Dialeto(rawValue: impressora.dialeto) ?? .escPos).rotulo) · "
                                        + "\((Transporte(rawValue: impressora.transporte) ?? .bluetoothLE).rotulo) · \(impressora.larguraMaximaEmMm) mm",
                                    marcador: impressora.padrao ? cores.acento : nil
                                ) {
                                    if impressora.padrao { Selo(texto: "padrão", tom: .ok) }
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityHint(impressora.padrao ? "Impressora padrão" : "Usar como padrão")
                            .accessibilityAddTraits(impressora.padrao ? .isSelected : [])
                            // Cada cozinha usa a impressora que tem: a linguagem vem do
                            // manual dela, e a mesma etiqueta é traduzida para ela.
                            Menu {
                                ForEach(Dialeto.allCases, id: \.self) { dialeto in
                                    Button(dialeto.rotulo) { trocarLinguagem(impressora, para: dialeto) }
                                }
                            } label: {
                                Text("Linguagem: \((Dialeto(rawValue: impressora.dialeto) ?? .escPos).rotulo)")
                                    .font(Tipografia.miudo)
                                    .foregroundStyle(cores.acento)
                                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                            }
                            .accessibilityHint("Troca a linguagem da \(impressora.nome)")
                            .padding(.horizontal, Medidas.margem)
                            Regua()
                        }
                    }

                    VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                        secao("Impressora na rede Wi-Fi")
                        Text("Para impressora sem Bluetooth LE: o endereço dela na rede da cozinha, como aparece na folha de configuração (porta 9100).")
                            .font(Tipografia.miudo)
                            .foregroundStyle(cores.tinta3)
                        CampoDeTextoSimples(valor: $enderecoDeRede, dica: "192.168.0.50")
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .accessibilityLabel("Endereço da impressora na rede")
                        Menu {
                            ForEach(Dialeto.allCases, id: \.self) { dialeto in
                                Button(dialeto.rotulo) { dialetoDeRede = dialeto }
                            }
                        } label: {
                            Text("Linguagem: \(dialetoDeRede.rotulo)")
                                .font(Tipografia.miudo)
                                .foregroundStyle(cores.acento)
                                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        }
                        if let erroDeRede {
                            Text(erroDeRede).font(Tipografia.miudo).foregroundStyle(cores.critico)
                        }
                        BotaoSecundario(texto: "Guardar impressora de rede") { guardarDeRede() }
                    }
                    .padding(Medidas.margem)

                    Regua()

                    VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                        secao("Ao alcance por Bluetooth LE")
                        BotaoSecundario(
                            texto: busca.procurando ? "Procurando…" : "Procurar impressoras"
                        ) { busca.procurar() }
                    }
                    .padding(Medidas.margem)

                    Regua()

                    if busca.encontradas.isEmpty {
                        EstadoVazio(
                            titulo: busca.procurando ? "Procurando" : "Nada encontrado ainda",
                            detalhe: busca.procurando
                                ? "Deixe a impressora ligada e por perto."
                                : "Toque em procurar para listar as impressoras ao alcance."
                        )
                    } else {
                        ForEach(busca.encontradas) { encontrada in
                            Button { usar(encontrada) } label: {
                                LinhaDeLista(
                                    titulo: encontrada.nome,
                                    detalhe: encontrada.modelo?.dialeto.rotulo ?? "dialeto desconhecido"
                                ) {
                                    Selo(
                                        texto: encontrada.homologada ? "homologada" : "não homologada",
                                        tom: encontrada.homologada ? .ok : .atencao
                                    )
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityHint("Guarda esta impressora")
                            Regua()
                        }
                    }

                    VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                        secao("Modelos homologados")
                        ForEach(ModeloDeImpressora.homologados, id: \.nome) { modelo in
                            Text("· \(modelo.nome) — \(modelo.dialeto.rotulo), \(modelo.larguraMaximaEmMm) mm")
                                .font(Tipografia.miudo)
                                .foregroundStyle(cores.tinta2)
                        }
                        Text(
                            "ZPL nas Zebra de mesa; EPL ou PPLB nas Argox e na Elgin L42 Pro; ESC/POS nas térmicas "
                                + "de cupom; CPCL nas portáteis Zebra. Homologar um modelo exige a impressora física em mãos."
                        )
                        .font(Tipografia.miudo)
                        .foregroundStyle(cores.tinta3)
                    }
                    .padding(Medidas.margem)
                }
                .larguraDeLeitura()
            }
        }
        .background(cores.papel)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
    }

    private func carregar() {
        guardadas = Repositorio(contexto: contexto).impressoras()
    }

    private func tornarPadrao(_ impressora: ImpressoraLocal) {
        let repositorio = Repositorio(contexto: contexto)
        for existente in repositorio.impressoras() { existente.padrao = existente.identificador == impressora.identificador }
        repositorio.salvar()
        sessao.definirImpressoraPadrao(impressora.identificador)
        carregar()
    }

    /// Impressora de rede: o identificador é o endereço, que o canal usa direto.
    private func guardarDeRede() {
        let endereco = enderecoDeRede.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !endereco.isEmpty, !endereco.contains(" "), !endereco.contains("/"),
              ImpressoraDeRede(host: endereco, descricao: endereco) != nil else {
            erroDeRede = "Informe o endereço da impressora, como 192.168.0.50."
            return
        }
        erroDeRede = nil
        let modelo = ModeloDeImpressora.generica(dialetoDeRede)
        let repositorio = Repositorio(contexto: contexto)
        for existente in repositorio.impressoras() { existente.padrao = false }
        if let existente = repositorio.impressoras().first(where: { $0.identificador == endereco }) {
            existente.dialeto = dialetoDeRede.rawValue
            existente.padrao = true
        } else {
            repositorio.contexto.insert(
                ImpressoraLocal(
                    identificador: endereco,
                    nome: "Impressora de rede \(endereco)",
                    fabricante: modelo.fabricante,
                    modelo: modelo.modelo,
                    dialeto: dialetoDeRede.rawValue,
                    pontosPorMilimetro: modelo.pontosPorMilimetro,
                    larguraMaximaEmMm: modelo.larguraMaximaEmMm,
                    transporte: Transporte.wifi.rawValue,
                    padrao: true
                )
            )
        }
        repositorio.salvar()
        sessao.definirImpressoraPadrao(endereco)
        enderecoDeRede = ""
        carregar()
    }

    private func trocarLinguagem(_ impressora: ImpressoraLocal, para dialeto: Dialeto) {
        impressora.dialeto = dialeto.rawValue
        Repositorio(contexto: contexto).salvar()
        carregar()
    }

    private func usar(_ encontrada: ImpressoraBluetooth.ImpressoraEncontrada) {
        // Nome que não diz a marca: ESC/POS, o mais comum; a linguagem se troca depois.
        let modelo = encontrada.modelo ?? ModeloDeImpressora.generica(.escPos)
        let repositorio = Repositorio(contexto: contexto)

        for existente in repositorio.impressoras() { existente.padrao = false }

        repositorio.contexto.insert(
            ImpressoraLocal(
                identificador: encontrada.id.uuidString,
                nome: encontrada.nome,
                fabricante: modelo.fabricante,
                modelo: modelo.modelo,
                dialeto: modelo.dialeto.rawValue,
                pontosPorMilimetro: modelo.pontosPorMilimetro,
                larguraMaximaEmMm: modelo.larguraMaximaEmMm,
                transporte: Transporte.bluetoothLE.rawValue,
                padrao: true
            )
        )
        repositorio.salvar()
        sessao.definirImpressoraPadrao(encontrada.id.uuidString)
        carregar()
    }
}
