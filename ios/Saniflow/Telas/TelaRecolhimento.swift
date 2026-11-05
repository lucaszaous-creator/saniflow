import SwiftData
import SwiftUI
import SaniflowKit

/// Recolhimento (recall), item 15: do insumo ou do lote ao que foi produzido
/// com ele, em todas as unidades guardadas no aparelho.
///
/// Espelha `TelaRecolhimento.kt`. A regra é a do núcleo (`Recall`): lote →
/// produto → ficha técnica → insumos, com todas as versões da ficha. "Iniciar
/// recolhimento" dá baixa com motivo Recolhimento nos lotes marcados, pela
/// mesma fila das outras baixas, e o registro sai pela folha de
/// compartilhamento. Só a responsável técnica e a nutricionista iniciam; a
/// consulta fica para quem abre a tela.
///
/// `loteId` abre a partir de um lote: mostra o que entrou nele e já considera a
/// produção desde uma semana antes dele.
struct TelaRecolhimento: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    var loteId: Id?

    @State private var dados: Repositorio.DadosDoRecolhimento?
    @State private var fornecedores: [String] = []
    @State private var insumo = ""
    @State private var janela: JanelaDoRecolhimento = .trinta
    @State private var desdeOLote: DataCivil?
    @State private var fornecedor = ""
    @State private var loteDoFornecedor = ""
    @State private var motivo = ""
    @State private var desmarcados: Set<String> = []
    @State private var confirmando = false
    @State private var resultado: RelatorioDeRecolhimento?

    private var hoje: DataCivil { DataCivil(.now) }
    private var podeRecolher: Bool {
        sessao.autenticado && (sessao.perfil == .responsavelTecnica || sessao.perfil == .nutricionista)
    }
    private var origem: LoteNoRecall? { loteId.flatMap { id in dados?.lotes.first { $0.id == id.valor } } }
    private var inicio: DataCivil? { JanelaDoRecolhimento.inicio(janela: janela, desdeOLote: desdeOLote, hoje: hoje) }
    private var atingidos: [LoteAtingido] {
        guard let dados, !insumo.trimmingCharacters(in: .whitespaces).isEmpty else { return [] }
        return Recall.porInsumo(insumo, de: inicio, ate: nil, lotes: dados.lotes, fichas: dados.fichas, insumos: dados.insumos, hoje: hoje)
    }
    private var marcados: [LoteAtingido] { atingidos.filter { $0.situacao.selecionavel && !desmarcados.contains($0.lote.id) } }
    private var motivoValido: Bool { motivo.trimmingCharacters(in: .whitespacesAndNewlines).count >= 10 }

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Recolhimento", subtitulo: "Do insumo aos lotes produzidos com ele")
            if let dados {
                conteudo(dados)
                    .padding(.horizontal, Medidas.margem)
                    .padding(.bottom, Medidas.espacoLongo)
                    .larguraDeLeitura()
            } else {
                EstadoVazio(titulo: "Lendo os lotes", detalhe: "Consultando os registros deste aparelho.")
            }
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
        .alert(tituloDaConfirmacao, isPresented: $confirmando) {
            Button(botaoDaConfirmacao, role: .destructive) { recolher() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text(mensagemDaConfirmacao)
        }
    }

    private var tituloDaConfirmacao: String {
        marcados.count == 1 ? "Recolher 1 lote?" : "Recolher \(marcados.count) lotes?"
    }

    private var botaoDaConfirmacao: String {
        marcados.count == 1 ? "Recolher 1 lote" : "Recolher \(marcados.count) lotes"
    }

    private var mensagemDaConfirmacao: String {
        let loteTexto = loteDoFornecedor.isEmpty ? "" : "lote \(loteDoFornecedor)"
        let origem: [String] = [insumo, fornecedor, loteTexto].filter { !$0.isEmpty }
        let unidades: [String] = Set(marcados.map { $0.lote.nomeDaUnidade }).sorted()
        let aviso = "Cada lote recebe baixa com motivo Recolhimento, em seu nome e com a hora de agora. A baixa não se desfaz."
        return origem.joined(separator: " · ") + "\n" + unidades.joined(separator: ", ") + "\n\n" + aviso
    }

    @ViewBuilder
    private func conteudo(_ dados: Repositorio.DadosDoRecolhimento) -> some View {
        VStack(alignment: .leading, spacing: Medidas.espaco) {
            if let resultado { cartaoDoResultado(resultado) } else if !insumo.isEmpty { resumo }

            if let origem { cartaoDaOrigem(origem, dados: dados) }

            let rastreaveis = Recall.insumosRastreaveis(fichas: dados.fichas, insumos: dados.insumos)
            SecaoDeGestao(titulo: "Insumo", detalhe: rastreaveis.isEmpty
                          ? "Nenhum insumo leva a lotes: o recolhimento precisa de fichas com ingredientes ligadas aos produtos." : nil)
            if !rastreaveis.isEmpty {
                FluxoDeChips {
                    ForEach(rastreaveis, id: \.self) { nome in
                        ChipDeGestao(texto: nome, escolhido: Recall.chave(nome) == Recall.chave(insumo)) { escolher(nome) }
                    }
                }
            }

            SecaoDeGestao(titulo: "Produção considerada",
                          detalhe: desdeOLote.map { "Desde \($0.br), uma semana antes do lote de origem." })
            FluxoDeChips {
                ForEach(JanelaDoRecolhimento.allCases, id: \.self) { j in
                    ChipDeGestao(texto: j.rotulo, escolhido: desdeOLote == nil && janela == j) {
                        janela = j; desdeOLote = nil
                    }
                }
            }

            if fornecedores.isEmpty {
                CampoDeGestao(rotulo: "Fornecedor (opcional)", valor: $fornecedor, limite: 160)
            } else {
                Text("Fornecedor (opcional)").font(FonteDeGestao.rotulo).foregroundStyle(cores.tinta2)
                FluxoDeChips {
                    ForEach(fornecedores, id: \.self) { nome in
                        ChipDeGestao(texto: nome, escolhido: fornecedor == nome) { fornecedor = fornecedor == nome ? "" : nome }
                    }
                }
            }
            CampoDeGestao(rotulo: "Lote do fornecedor (opcional)", valor: $loteDoFornecedor, dica: "Como está na embalagem", limite: 80)

            if !insumo.isEmpty { lotesAtingidos }
        }
    }

    // MARK: - Partes

    /// O cartão escuro: o tamanho do recolhimento antes de decidir.
    private var resumo: some View {
        let unidades = Set(atingidos.map(\.lote.unidadeId)).count
        let semBaixa = atingidos.filter(\.situacao.selecionavel).count
        return CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text(insumo)
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                    .fixedSize(horizontal: false, vertical: true)
                Text(atingidos.isEmpty
                     ? "Nenhum lote produzido com este insumo no período."
                     : "\(atingidos.count) \(atingidos.count == 1 ? "lote" : "lotes") em \(unidades) \(unidades == 1 ? "unidade" : "unidades"); \(semBaixa) ainda sem baixa.")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                if semBaixa > 0 { SeloNoite(texto: "\(marcados.count) \(marcados.count == 1 ? "marcado" : "marcados")") }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func cartaoDoResultado(_ r: RelatorioDeRecolhimento) -> some View {
        CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text("Recolhimento \(r.referencia)")
                    .font(FonteDeGestao.secao)
                    .foregroundStyle(Color.white)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text((r.recolhidos.count == 1 ? "1 lote recolhido" : "\(r.recolhidos.count) lotes recolhidos")
                     + (r.falhas.isEmpty ? "" : (r.falhas.count == 1 ? ", 1 não gravado" : ", \(r.falhas.count) não gravados"))
                     + ". A baixa segue para o servidor na próxima sincronização.")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                ForEach(r.falhas) { a in
                    Text("\(a.lote.codigo) · \(a.lote.nomeDaUnidade): sem permissão nesta unidade ou lote já baixado")
                        .font(FonteDeGestao.miudo)
                        .foregroundStyle(cores.coral)
                        .fixedSize(horizontal: false, vertical: true)
                }
                ShareLink(item: r.texto, subject: Text("Recolhimento \(r.referencia)")) {
                    Label("Compartilhar registro", systemImage: "square.and.arrow.up")
                        .font(FonteDeGestao.botao)
                        .foregroundStyle(Color.white)
                        .frame(maxWidth: .infinity, minHeight: Medidas.alvoDeToque)
                        .background(cores.acento, in: RoundedRectangle(cornerRadius: Medidas.raio2, style: .continuous))
                }
            }
        }
    }

    private func cartaoDaOrigem(_ lote: LoteNoRecall, dados: Repositorio.DadosDoRecolhimento) -> some View {
        let composicao = Recall.composicao(lote, fichas: dados.fichas, insumos: dados.insumos)
        return Cartao {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text("Lote").font(FonteDeGestao.cabecalho).foregroundStyle(cores.tinta)
                        Text(lote.codigo).font(FonteDeGestao.mono).foregroundStyle(cores.tinta)
                    }
                    Text(lote.nomeDoProduto).font(FonteDeGestao.secao).foregroundStyle(cores.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                    TextoDeApoio(texto: "\(lote.nomeDaUnidade) · produzido em \(lote.manipuladoEm.br)")
                }
                // "Lote L-0412, Purê de batata, Vila Nova · produzido em …" numa leitura só.
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
                if composicao.fichas.isEmpty {
                    TextoDeApoio(texto: "O produto deste lote não tem ficha técnica ligada, então os ingredientes não são conhecidos. Ligue uma ficha ao produto para rastrear por insumo.")
                } else {
                    TextoDeApoio(texto: "Ficha: \(composicao.fichas.joined(separator: ", ")). Toque num ingrediente para ver os outros lotes produzidos com ele.")
                    FluxoDeChips {
                        ForEach(composicao.insumos, id: \.self) { nome in
                            ChipDeGestao(texto: nome, escolhido: Recall.chave(nome) == Recall.chave(insumo)) { escolher(nome) }
                        }
                    }
                }
                TextoDeApoio(texto: "O app ainda não registra lote usado como ingrediente de outra produção: o rastreio segue pela ficha técnica.")
            }
        }
    }

    @ViewBuilder
    private var lotesAtingidos: some View {
        SecaoDeGestao(titulo: "Lotes produzidos com \(insumo)")
        if atingidos.isEmpty {
            TextoDeApoio(texto: "Nenhum lote produzido com este insumo no período.")
        } else {
            Cartao(preenchimento: 0) {
                ForEach(Array(atingidos.enumerated()), id: \.element.id) { indice, a in
                    if indice > 0 { Regua() }
                    LinhaDoLoteAtingido(atingido: a, marcado: !desmarcados.contains(a.lote.id),
                                        podeMarcar: podeRecolher && a.situacao.selecionavel) { marcar in
                        if marcar { desmarcados.remove(a.lote.id) } else { desmarcados.insert(a.lote.id) }
                    }
                }
            }
        }
        if atingidos.contains(where: \.situacao.selecionavel) {
            if podeRecolher {
                CampoDeGestao(rotulo: "Motivo do recolhimento", valor: $motivo,
                              dica: "Ex.: fabricante recolheu o lote 4471 do leite", linhas: 2,
                              erro: !motivo.isEmpty && !motivoValido ? "Descreva com pelo menos 10 caracteres." : nil, limite: 600)
                TextoDeApoio(texto: "Cada lote marcado recebe baixa com motivo Recolhimento, sai das validades e entra no relatório de perdas.")
                BotaoPrimario(texto: marcados.count == 1 ? "Iniciar recolhimento (1 lote)" : "Iniciar recolhimento (\(marcados.count) lotes)",
                              habilitado: !marcados.isEmpty && motivoValido) { confirmando = true }
            } else {
                TextoDeApoio(texto: "Só a responsável técnica ou a nutricionista iniciam o recolhimento.")
            }
        }
    }

    // MARK: - Ações

    private func escolher(_ nome: String) {
        insumo = nome
        desmarcados = []
        resultado = nil
    }

    private func carregar() {
        let lidos = Repositorio(contexto: contexto, sessao: sessao).dadosDoRecolhimento()
        dados = lidos
        fornecedores = CopiasDeGestao.fornecedores(escopo: banco.escopo).ler()?.dados.map(\.nome) ?? []
        if desdeOLote == nil, let id = loteId, let lote = lidos.lotes.first(where: { $0.id == id.valor }) {
            desdeOLote = lote.manipuladoEm.somandoDias(-7)
        }
    }

    private func recolher() {
        let escolhidos = marcados
        guard !escolhidos.isEmpty, motivoValido else { return }
        let agora = Date.now
        let dia = DataCivil(agora)
        let partes = Calendar.brasileiro.dateComponents([.hour, .minute], from: agora)
        let referencia = Recall.referencia(dia: dia, hora: partes.hour ?? 0, minuto: partes.minute ?? 0)
        let textoDoFornecedor = [fornecedor, loteDoFornecedor.isEmpty ? "" : "lote \(loteDoFornecedor.trimmingCharacters(in: .whitespaces))"]
            .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: ", ")
        let observacao = Recall.observacaoDaBaixa(referencia: referencia, insumo: insumo,
                                                  fornecedor: textoDoFornecedor.isEmpty ? nil : textoDoFornecedor, motivo: motivo)
        let feito = Repositorio(contexto: contexto, sessao: sessao)
            .recolher(escolhidos.map(\.lote), observacao: observacao, autoria: sessao.autoria(em: agora))
        let recolhidos = Set(feito.recolhidos.map(\.id))
        let marcadosIds = Set(escolhidos.map(\.lote.id))
        resultado = RelatorioDeRecolhimento(
            referencia: referencia, insumo: insumo,
            fornecedor: fornecedor.isEmpty ? nil : fornecedor,
            loteDoFornecedor: loteDoFornecedor.trimmingCharacters(in: .whitespaces).isEmpty ? nil : loteDoFornecedor,
            periodo: inicio.map { "de \($0.br) até hoje" } ?? "todo o histórico do aparelho",
            decididoPor: sessao.nome, registroProfissional: sessao.registroProfissional,
            decididoEm: FormatoDeGestao.dataEHora(agora), motivo: motivo,
            recolhidos: escolhidos.filter { recolhidos.contains($0.lote.id) },
            falhas: escolhidos.filter { !recolhidos.contains($0.lote.id) },
            naoMarcados: atingidos.filter { $0.situacao.selecionavel && !marcadosIds.contains($0.lote.id) },
            foraDeUso: atingidos.filter { !$0.situacao.selecionavel }
        )
        motivo = ""
        desmarcados = []
        carregar()
    }
}

/// Linha do lote atingido: marcar (quem pode recolher) e abrir o rastreio.
private struct LinhaDoLoteAtingido: View {
    @Environment(\.cores) private var cores
    let atingido: LoteAtingido
    let marcado: Bool
    let podeMarcar: Bool
    let aoMarcar: (Bool) -> Void

    var body: some View {
        HStack(alignment: .center, spacing: Medidas.espacoCurto) {
            if podeMarcar {
                Button { aoMarcar(!marcado) } label: {
                    Image(systemName: marcado ? "checkmark.square.fill" : "square")
                        .font(.system(size: 24, weight: .regular))
                        .foregroundStyle(marcado ? cores.acento : cores.tinta3)
                        .frame(width: Medidas.alvoDeToque, height: Medidas.alvoDeToque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Recolher o lote \(atingido.lote.codigo)")
                .accessibilityValue(marcado ? "marcado" : "desmarcado")
            }
            NavigationLink {
                TelaRastreio(loteId: Id(atingido.lote.id))
            } label: {
                HStack(spacing: Medidas.espacoCurto) {
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(atingido.lote.codigo).font(FonteDeGestao.mono).foregroundStyle(cores.tinta)
                            Text(atingido.lote.nomeDoProduto).font(FonteDeGestao.cabecalho).foregroundStyle(cores.tinta)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        Text("\(atingido.lote.nomeDaUnidade) · produzido \(atingido.lote.manipuladoEm.diaEMes) · validade \(atingido.lote.venceEm.diaEMes)")
                            .font(FonteDeGestao.miudo).foregroundStyle(cores.tinta3)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(atingido.fichas.joined(separator: ", "))
                            .font(FonteDeGestao.miudo).foregroundStyle(cores.tinta3)
                            .fixedSize(horizontal: false, vertical: true)
                        Selo(texto: atingido.situacao.rotulo, tom: tom)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(cores.tinta4)
                        .accessibilityHidden(true)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Abre o rastreio do lote")
        }
        .padding(.leading, podeMarcar ? Medidas.espacoCurto : Medidas.margem)
        .padding(.trailing, Medidas.margem)
        .padding(.vertical, 10)
        .frame(minHeight: Medidas.alvoDeToque)
    }

    private var tom: TomDeSelo {
        switch atingido.situacao {
        case .ativo: .ok
        case .vencido: .critico
        case .recolhido: .atencao
        case .baixado: .neutro
        }
    }
}
