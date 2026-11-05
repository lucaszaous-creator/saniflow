import SwiftData
import SwiftUI
import SaniflowKit

/// Plano APPCC da unidade ativa (docs/plano-ondas-1-4.md, item 16), só leitura.
///
/// Espelha `TelaPlanoAppcc.kt`. Montado no aparelho pelo mesmo gerador do
/// portal e do Android (`PlanoAppcc`, com `site/portal/dados/appcc.json`), a
/// partir das fichas, dos insumos, dos produtos e dos equipamentos guardados
/// localmente: funciona sem rede. A validação e a assinatura da responsável
/// técnica ficam no portal, que guarda o PDF assinado em Documentos; aqui o
/// plano sai "Pendente de validação", para levar à visita e conferir no local.
/// Só a gestão (RT e nutricionista) abre: `EntradasDeGestao`.
struct TelaPlanoAppcc: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores
    @Environment(Sessao.self) private var sessao

    @State private var plano: PlanoAppcc?
    @State private var falha: String?
    @State private var carregou = false
    @State private var abertas: Set<String> = []

    var body: some View {
        ScrollView {
            CabecalhoDeGestao(titulo: "Plano APPCC", subtitulo: plano?.unidade.nome ?? "Unidade ativa") {
                if plano != nil { Selo(texto: "Pendente de validação", tom: .atencao) }
            }
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                if sessao.unidadeAtual == nil {
                    EstadoVazio(titulo: "Escolha uma unidade",
                                detalhe: "O plano APPCC é montado para a unidade ativa. Escolha a unidade no Início.")
                } else if let falha {
                    EstadoVazio(titulo: "Plano indisponível", detalhe: falha)
                } else if let plano {
                    ConteudoDoPlanoAppcc(plano: plano, abertas: $abertas)
                } else if !carregou {
                    EstadoVazio(titulo: "Montando o plano", detalhe: "Lendo as fichas, os produtos e os equipamentos deste aparelho.")
                }
            }
            .padding(.horizontal, Medidas.margem)
            .padding(.bottom, Medidas.espacoLongo)
            .larguraDeLeitura()
        }
        .background(cores.papel2)
        .toolbar(.hidden, for: .navigationBar)
        .task { carregar() }
        .refreshable { carregar() }
    }

    private func carregar() {
        defer { carregou = true }
        guard let unidade = sessao.unidadeAtual else { plano = nil; return }
        do {
            let catalogo = try CatalogosEmpacotados.appcc()
            plano = Repositorio(contexto: contexto, sessao: sessao)
                .planoAppcc(daUnidade: unidade, nome: sessao.nomeDaUnidadeAtual, catalogo: catalogo)
            falha = nil
        } catch {
            plano = nil
            falha = "Não foi possível montar o plano com os dados deste aparelho. Atualize o aplicativo e tente de novo."
        }
    }
}

/// O plano montado: resumo, pendências, famílias, etapas e avisos.
private struct ConteudoDoPlanoAppcc: View {
    @Environment(\.cores) private var cores
    let plano: PlanoAppcc
    @Binding var abertas: Set<String>

    private var nomeDaEtapa: [String: String] {
        var nomes: [String: String] = [:]
        for e in plano.etapas { nomes[e.id] = e.nome + (e.numero.map { " (\($0))" } ?? "") }
        return nomes
    }

    var body: some View {
        resumo
        if !plano.pendencias.isEmpty {
            SecaoDeGestao(titulo: "O que falta para o plano ficar completo",
                          detalhe: "Corrija no cadastro (fichas, produtos, equipamentos ou unidade) e o plano se atualiza.")
            ForEach(Array(plano.pendencias.enumerated()), id: \.offset) { _, p in
                CartaoDePendenciaDoDocumento(dado: p.tipo == "dado", texto: p.texto,
                                             rotuloDaConferencia: "Para a responsável técnica conferir")
            }
        }
        if !plano.familias.isEmpty {
            SecaoDeGestao(titulo: "Fluxos por família de preparação")
            ForEach(plano.familias, id: \.chave) { familia in
                cartaoDaFamilia(familia)
            }
        }
        SecaoDeGestao(titulo: "Etapas, perigos e controles",
                      detalhe: "Toque na etapa para ver limite, monitoramento, ação corretiva e registro.")
        ForEach(plano.etapas) { etapa in
            CartaoDaEtapaDoPlano(etapa: etapa, aberta: abertas.contains(etapa.id)) {
                withAnimation(.easeOut(duration: 0.15)) {
                    if abertas.contains(etapa.id) { abertas.remove(etapa.id) } else { abertas.insert(etapa.id) }
                }
            }
        }
        VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
            TextoDeApoio(texto: plano.registrosGerais)
            TextoDeApoio(texto: plano.revisao)
            ForEach(Array(plano.avisos.enumerated()), id: \.offset) { _, aviso in TextoDeApoio(texto: aviso) }
        }
        .padding(.top, Medidas.espacoCurto)
    }

    /// O cartão escuro da tela: o tamanho do plano e de onde ele saiu.
    private var resumo: some View {
        let pccs = plano.pccs.count
        let produtos = plano.produtos.count
        let textoDosPccs = pccs == 1 ? "ponto crítico de controle" : "pontos críticos de controle"
        let textoDosProdutos = produtos == 1 ? "preparação ou produto" : "preparações e produtos"
        let titulo = "\(plano.etapas.count) etapas, \(pccs) \(textoDosPccs) e \(produtos) \(textoDosProdutos)."
        return CartaoNoite {
            VStack(alignment: .leading, spacing: Medidas.espacoCurto) {
                Text(titulo)
                    .font(FonteDeGestao.secao)
                    .tracking(Tipografia.apertado(22))
                    .foregroundStyle(Color.white)
                    .fixedSize(horizontal: false, vertical: true)
                Text("Proposta montada das fichas técnicas, dos equipamentos e dos produtos desta unidade. A responsável técnica confere no local, valida e assina pelo portal; o PDF assinado fica em Documentos.")
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.noiteTexto)
                    .fixedSize(horizontal: false, vertical: true)
                if let normaSp = plano.normaSp {
                    Text("Norma de SP aplicada: \(normaSp).")
                        .font(FonteDeGestao.miudo)
                        .foregroundStyle(cores.noiteTexto)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !plano.pendenciasDeDados.isEmpty {
                    SeloNoite(texto: faltas(plano.pendenciasDeDados.count))
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func faltas(_ n: Int) -> String { n == 1 ? "1 dado falta no cadastro" : "\(n) dados faltam no cadastro" }

    private func cartaoDaFamilia(_ familia: PlanoAppcc.Familia) -> some View {
        let etapas = familia.fluxo.map { nomeDaEtapa[$0] ?? $0 }
        return Cartao {
            VStack(alignment: .leading, spacing: 4) {
                Text(familia.nome)
                    .font(FonteDeGestao.cabecalho)
                    .foregroundStyle(cores.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                TextoDeApoio(texto: familia.produtos.joined(separator: ", "))
                Text(etapas.joined(separator: " → "))
                    .font(FonteDeGestao.corpoMenor)
                    .foregroundStyle(cores.tinta2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        // A seta é desenho: o VoiceOver lê "depois de" entre as etapas.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(familia.nome). \(familia.produtos.joined(separator: ", ")). Fluxo: \(etapas.joined(separator: ", depois "))")
    }
}

/// Uma etapa do plano: nome, classificação e, aberta, o resto da linha do plano.
private struct CartaoDaEtapaDoPlano: View {
    @Environment(\.cores) private var cores
    let etapa: PlanoAppcc.Etapa
    let aberta: Bool
    let aoTocar: () -> Void

    private var ondeAparece: String { etapa.comumACozinha ? "Comum à cozinha" : etapa.produtos.joined(separator: ", ") }

    private var classificacao: String { etapa.pcc ? (etapa.numero ?? "PCC") : "PC" }

    /// "PCC 2" vira "ponto crítico de controle 2"; a sigla sozinha não diz nada a quem ouve.
    private var descricaoDaClassificacao: String {
        guard etapa.pcc else { return "ponto de controle" }
        let numero = (etapa.numero ?? "").replacingOccurrences(of: "PCC", with: "").trimmingCharacters(in: .whitespaces)
        return numero.isEmpty ? "ponto crítico de controle" : "ponto crítico de controle \(numero)"
    }

    var body: some View {
        Cartao {
            VStack(alignment: .leading, spacing: Medidas.espaco) {
                cabecalho
                DetalheDeGestao(rotulo: "Perigos", valor: perigos)
                DetalheDeGestao(rotulo: "Limite crítico", valor: limites)
                if aberta { detalhes }
            }
        }
    }

    private var cabecalho: some View {
        Button(action: aoTocar) {
            HStack(alignment: .center, spacing: Medidas.espaco) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(etapa.nome)
                        .font(FonteDeGestao.cabecalho)
                        .foregroundStyle(cores.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(ondeAparece)
                        .font(FonteDeGestao.miudo)
                        .foregroundStyle(cores.tinta3)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                Selo(texto: classificacao, tom: etapa.pcc ? .info : .neutro, descricao: descricaoDaClassificacao)
                Image(systemName: aberta ? "chevron.up" : "chevron.down")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(cores.tinta4)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: Medidas.alvoDeToque - 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isHeader)
        .accessibilityValue(aberta ? "aberta" : "fechada")
        .accessibilityHint(aberta ? "Fecha os detalhes da etapa" : "Mostra monitoramento, ação corretiva e registro")
    }

    @ViewBuilder
    private var detalhes: some View {
        let m = etapa.monitoramento
        DetalheDeGestao(rotulo: "Medida de controle", valor: etapa.medidaDeControle)
        DetalheDeGestao(rotulo: "Classificação", valor: "\(etapa.decisao.respostas) \(etapa.decisao.porque)")
        DetalheDeGestao(rotulo: "Monitoramento",
                        valor: "\(m.oque)\nComo: \(m.como)\nFrequência: \(m.frequencia)\nQuem: \(m.responsavel)\nNo Bopra: \(m.noBopra)")
        DetalheDeGestao(rotulo: "Ação corretiva", valor: etapa.acaoCorretiva)
        DetalheDeGestao(rotulo: "Verificação", valor: etapa.verificacao)
        DetalheDeGestao(rotulo: "Registro", valor: etapa.registro)
        if !etapa.aConfirmar.isEmpty {
            DetalheDeGestao(rotulo: "A conferir", valor: etapa.aConfirmar.joined(separator: "\n"))
        }
    }

    private var perigos: String {
        etapa.perigos.map { "\($0.rotuloDoTipo): \($0.descricao)" }.joined(separator: "\n")
    }

    private var limites: String {
        let linhas = etapa.limites.map { l in
            "\(l.valor) · \(l.descricao) (\(l.fonte)\(l.aPartirDe.map { ", a partir de \($0)" } ?? ""))"
        }
        return linhas.isEmpty ? "Sem limite numérico na norma: a RT define." : linhas.joined(separator: "\n")
    }
}

/// Pendência do plano ou do manual: falta no cadastro (crítico) ou é para a RT.
struct CartaoDePendenciaDoDocumento: View {
    @Environment(\.cores) private var cores
    let dado: Bool
    let texto: String
    let rotuloDaConferencia: String

    var body: some View {
        Cartao(fundo: dado ? cores.criticoFundo : nil, borda: dado ? cores.criticoBorda : nil) {
            VStack(alignment: .leading, spacing: 4) {
                Text(dado ? "Falta no cadastro" : rotuloDaConferencia)
                    .font(FonteDeGestao.rotulo)
                    .foregroundStyle(dado ? cores.critico : cores.tinta3)
                Text(texto)
                    .font(FonteDeGestao.corpo)
                    .foregroundStyle(cores.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
