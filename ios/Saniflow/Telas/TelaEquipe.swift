import SwiftData
import SwiftUI
import SaniflowKit

/// Equipe e carteira.
///
/// O site promete "nutricionistas, permissões por unidade e portal para o próprio
/// estabelecimento consultar os relatórios". Esta tela mostra quem é quem e o que
/// cada perfil alcança — e é de leitura, de propósito: mudar permissão de outra
/// pessoa a partir de um celular na cozinha, sem trilha nem confirmação, é como
/// uma conta de estagiário acaba assinando relatório técnico.
///
/// A permissão continua sendo escrita no painel, com registro. Aqui ela é
/// conferida, que é o que quem está em campo precisa fazer.
struct TelaEquipe: View {
    @Environment(\.modelContext) private var contexto
    @Environment(\.cores) private var cores

    @State private var profissionais: [Profissional] = []
    @State private var unidades: [Unidade] = []

    var body: some View {
        VStack(spacing: 0) {
            CabecalhoDeTela(
                titulo: "Equipe e carteira",
                subtitulo: "Perfis, permissões por unidade e portal do cliente"
            )

            ScrollView {
                LazyVStack(spacing: 0) {
                    HStack(spacing: Medidas.espacoCurto) {
                        CartaoDeMetrica(
                            rotulo: "Pessoas",
                            valor: "\(profissionais.filter(\.ativo).count)"
                        )
                        CartaoDeMetrica(
                            rotulo: "Nutricionistas",
                            valor: "\(profissionais.filter { $0.perfil == .nutricionista }.count)"
                        )
                        CartaoDeMetrica(
                            rotulo: "Unidades",
                            valor: "\(unidades.filter(\.ativa).count)"
                        )
                    }
                    .padding(.horizontal, Medidas.margem)
                    .padding(.vertical, Medidas.espaco)

                    Regua(forte: true)

                    if profissionais.isEmpty {
                        EstadoVazio(
                            titulo: "Carteira ainda não sincronizada",
                            detalhe: "As pessoas da equipe chegam com a primeira sincronização depois da entrada."
                        )
                    } else {
                        ForEach(profissionais) { pessoa in
                            CartaoDePessoa(pessoa: pessoa, unidades: unidades)
                            Regua()
                        }
                    }
                }
            }
        }
        .background(cores.papel)
        .navigationBarHidden(true)
        .task { carregar() }
        .refreshable { carregar() }
    }

    private func carregar() {
        let repositorio = Repositorio(contexto: contexto)
        unidades = repositorio.unidades()
        profissionais = repositorio.carteira().sorted { a, b in
            a.ativo == b.ativo ? a.nome < b.nome : a.ativo
        }
    }
}

private struct CartaoDePessoa: View {
    @Environment(\.cores) private var cores
    let pessoa: Profissional
    let unidades: [Unidade]

    var body: some View {
        VStack(alignment: .leading, spacing: Medidas.espaco) {
            HStack(alignment: .center, spacing: Medidas.espaco) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(pessoa.nome)
                        .font(Tipografia.cabecalhoDeLinha)
                        .foregroundStyle(pessoa.ativo ? cores.tinta : cores.tinta3)
                        .lineLimit(2)
                    Text([pessoa.email, pessoa.registroProfissional].compactMap { $0 }.joined(separator: " · "))
                        .font(Tipografia.corpoMenor)
                        .foregroundStyle(cores.tinta3)
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
                Selo(texto: pessoa.ativo ? pessoa.perfil.rotulo.lowercased() : "inativa", tom: tom)
            }

            VStack(alignment: .leading, spacing: 4) {
                RotuloMono("Alcance")
                Text(alcance)
                    .font(Tipografia.corpoMenor)
                    .foregroundStyle(cores.tinta2)
                    .lineLimit(3)
            }

            VStack(alignment: .leading, spacing: 6) {
                RotuloMono("Módulos")
                // Grade adaptativa porque são nove selos: em linha única eles
                // sairiam da tela no aparelho estreito, e cortar o nome de um
                // módulo esconde justamente a informação que a tela existe para
                // dar.
                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: 96), spacing: 6, alignment: .leading)],
                    alignment: .leading,
                    spacing: 6
                ) {
                    ForEach(Modulo.allCases, id: \.self) { modulo in
                        Selo(
                            texto: modulo.rotulo.lowercased(),
                            tom: pessoa.podeUsar(modulo) ? .ok : .neutro
                        )
                    }
                }
            }

            if pessoa.perfil.somenteLeitura {
                Text("Portal do cliente: consulta relatórios da própria unidade e não registra nada.")
                    .font(Tipografia.monoMiudo)
                    .foregroundStyle(cores.tinta3)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Medidas.margem)
        .padding(.vertical, Medidas.espaco)
    }

    private var tom: TomDeSelo {
        if !pessoa.ativo { return .neutro }
        switch pessoa.perfil {
        case .nutricionista: return .ok
        case .cliente: return .info
        default: return .neutro
        }
    }

    /// `Vila Nova, Centro e mais 2`.
    ///
    /// Não há mais atalho de carteira inteira: quem enxerga tudo enxerga porque
    /// recebeu todas as unidades, e a tela mostra isso nome por nome. Um perfil
    /// que alcançasse a carteira por definição esconderia justamente o que esta
    /// tela existe para responder — quem vê o quê.
    private var alcance: String {
        guard !pessoa.unidades.isEmpty else { return "Nenhuma unidade atribuída." }

        let nomes = pessoa.unidades
            .map { id in unidades.first { $0.id == id }?.nome ?? "unidade fora da carteira" }
            .sorted()
        // Três nomes cabem em duas linhas no aparelho mais estreito que o
        // produto atende.
        let limite = 3
        guard nomes.count > limite else { return nomes.joined(separator: ", ") }
        return nomes.prefix(limite).joined(separator: ", ") + " e mais \(nomes.count - limite)"
    }
}
