import SwiftUI
import SaniflowKit

/// Mural de avisos da consultoria (item 11).
///
/// Espelha `TelaMural.kt`. A gestão publica e encerra avisos no portal; aqui a
/// equipe e o cliente leem e confirmam com "Li e entendi", e a gestão vê quem
/// já leu. O último mural fica guardado no aparelho para ser lido sem sinal;
/// confirmar precisa de internet, porque o servidor grava a hora e confere se
/// o aviso não mudou desde que a pessoa o leu.
struct TelaMural: View {
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao
    @Environment(BancoLocal.self) private var banco

    @State private var copia: CopiaLocal<MuralRemoto>.Copia?
    @State private var aviso: String?
    @State private var carregou = false
    @State private var enviando: Set<String> = []
    @State private var erros: [String: String] = [:]

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Mural", subtitulo: "Avisos da consultoria")
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if let aviso { AvisoDeGestao(texto: aviso, tom: .atencao) }
                if let copia {
                    let avisos = copia.dados.ordenados
                    if avisos.isEmpty {
                        EstadoVazio(titulo: "Nenhum aviso em vigor",
                                    detalhe: copia.dados.gestao
                                        ? "Publique avisos no portal, em Mural. A equipe e os clientes confirmam a leitura aqui no app."
                                        : "Quando a consultoria publicar um aviso para a sua unidade, ele aparece aqui.")
                    } else {
                        resumo(copia)
                        ForEach(avisos) { a in
                            CartaoDoAviso(aviso: a, gestao: copia.dados.gestao, enviando: enviando.contains(a.id), erro: erros[a.id]) {
                                confirmar(a)
                            }
                        }
                    }
                } else if !carregou {
                    EstadoVazio(titulo: "Carregando o mural", detalhe: "Buscando os avisos da sua unidade.")
                }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { await atualizar() }
        .refreshable { await atualizar() }
    }

    /// O cartão escuro: o que falta confirmar, ou como a gestão publica.
    private func resumo(_ copia: CopiaLocal<MuralRemoto>.Copia) -> some View {
        let faltam = copia.dados.naoLidos
        return CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text(copia.dados.gestao
                     ? "Leitura da equipe"
                     : (faltam == 0 ? "Tudo lido" : (faltam == 1 ? "1 aviso para confirmar" : "\(faltam) avisos para confirmar")))
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                Text(copia.dados.gestao
                     ? "Publique e encerre avisos no portal. Cada cartão mostra quem já confirmou."
                     : "A consultoria vê quem já leu cada aviso.")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                SeloNoite(texto: "Atualizado em \(copia.rotuloDaAtualizacao)")
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func atualizar() async {
        let local = CopiasDeGestao.mural(escopo: banco.escopo)
        if copia == nil { copia = local.ler() }
        guard let api = ApiSaniflow.daConta(sessao) else {
            carregou = true
            if copia == nil {
                aviso = sessao.emDemonstracao ? "Na demonstração não há avisos publicados." : "Entre com sua conta para ver o mural."
            }
            return
        }
        do {
            let mural = try await api.baixarMural()
            if let guardada = try? local.guardar(mural) {
                copia = guardada
            } else {
                copia = CopiaLocal<MuralRemoto>.Copia(atualizadaEm: .now, dados: mural)
            }
            aviso = nil
        } catch {
            aviso = copia == nil
                ? "Sem conexão. O mural aparece depois da primeira vez com internet."
                : "Sem conexão: mostrando o último mural baixado. Para confirmar a leitura é preciso internet."
        }
        carregou = true
    }

    private func confirmar(_ a: AvisoDoMural) {
        guard !enviando.contains(a.id) else { return }
        guard let api = ApiSaniflow.daConta(sessao) else {
            erros[a.id] = sessao.emDemonstracao
                ? "Na demonstração a leitura não é registrada. Entre com sua conta para confirmar."
                : "Entre com sua conta para confirmar a leitura."
            return
        }
        enviando.insert(a.id)
        erros[a.id] = nil
        Task {
            do {
                let leitura = try await api.confirmarLeitura(id: a.id, versao: a.versao)
                let local = CopiasDeGestao.mural(escopo: banco.escopo)
                if let atual = copia {
                    let marcado = atual.dados.marcandoLido(leitura)
                    copia = (try? local.guardar(marcado, em: atual.atualizadaEm))
                        ?? CopiaLocal<MuralRemoto>.Copia(atualizadaEm: atual.atualizadaEm, dados: marcado)
                }
            } catch {
                erros[a.id] = ApiSaniflow.fraseDeFalha(error, semRede: "Sem conexão. Confirme a leitura quando o sinal voltar.")
                // Aviso alterado ou encerrado: traz a versão atual para a pessoa ler de novo.
                if let falha = error as? ApiSaniflow.FalhaComMensagem, [400, 409].contains(falha.status) { await atualizar() }
            }
            enviando.remove(a.id)
        }
    }
}

private struct CartaoDoAviso: View {
    @Environment(\.cores) private var cores
    let aviso: AvisoDoMural
    let gestao: Bool
    let enviando: Bool
    let erro: String?
    let aoConfirmar: () -> Void

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: Medidas.espacoCurto) {
                        titulo
                        Spacer(minLength: 0)
                        if aviso.importante { Selo(texto: "Importante", tom: .atencao) }
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        titulo
                        if aviso.importante { Selo(texto: "Importante", tom: .atencao) }
                    }
                }
                // "Nova rotina de higiene das mãos, Importante" numa leitura só, como título.
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
                TextoDeApoio(texto: [
                    aviso.unidadeNome ?? "Todas as unidades",
                    "publicado em \(FormatoDeGestao.quando(iso: aviso.publicadoEm))",
                    aviso.autorNome.isEmpty ? nil : "por \(aviso.autorNome)",
                    aviso.validoAte.map { "válido até \(FormatoDeGestao.dataBr($0))" }
                ].compactMap { $0 }.joined(separator: " · "))
                Text(aviso.texto)
                    .font(FonteDeGestao.corpo)
                    .foregroundStyle(cores.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                if gestao {
                    let lista = aviso.leitura ?? []
                    let lidos = lista.filter { $0.lidoEm != nil }.count
                    Text(lista.isEmpty ? "Ninguém recebe este aviso ainda."
                         : "\(lidos) de \(lista.count) \(lista.count == 1 ? "pessoa confirmou" : "pessoas confirmaram") a leitura")
                        .font(FonteDeGestao.rotulo)
                        .foregroundStyle(cores.tinta2)
                    let faltam = lista.filter { $0.lidoEm == nil }.map(\.nome)
                    if !faltam.isEmpty { TextoDeApoio(texto: "Ainda não leram: " + faltam.joined(separator: ", ")) }
                } else if let lidoEm = aviso.lidoEm {
                    HStack(spacing: 6) {
                        Image(systemName: "checkmark.circle").foregroundStyle(cores.ok).accessibilityHidden(true)
                        Text("Você confirmou a leitura em \(FormatoDeGestao.quando(iso: lidoEm)).")
                            .font(FonteDeGestao.rotulo)
                            .foregroundStyle(cores.ok)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                } else {
                    BotaoPrimario(texto: enviando ? "Enviando…" : "Li e entendi", habilitado: !enviando, aoTocar: aoConfirmar)
                    TextoDeApoio(texto: "Confirmar precisa de internet. A consultoria vê quem já leu.")
                }
                if let erro { TextoDeApoio(texto: erro, tom: .critico) }
            }
        }
    }

    private var titulo: some View {
        Text(aviso.titulo)
            .font(FonteDeGestao.cabecalho)
            .foregroundStyle(cores.tinta)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }
}
