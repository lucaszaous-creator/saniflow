import SwiftUI
import UIKit
import XCTest
import SaniflowKit

/// As Live Activities desenhadas pelo código que vai na extensão.
///
/// As vistas de `SaniflowWidgets/AoVivo/VistasAoVivo.swift` são compiladas
/// também neste alvo (`project.yml`), e aqui o `ImageRenderer` as desenha em
/// @3x, com o estado de amostra de cada estágio. É o mesmo código que o sistema
/// recebe da extensão; o que não vem dele é a moldura — o cartão arredondado
/// da tela de bloqueio e o contorno preto da ilha são aproximações do que o
/// sistema desenha em volta.
///
/// As imagens vão anexadas ao resultado do teste (`.keepAlways`) e saem como
/// artefato no disparo manual com `capturas_ios` (docs/avisos-capturas.md).
/// Fora dele, o teste confere que cada vista desenha no tamanho esperado — uma
/// vista que deixa de desenhar no aplicativo também deixaria na extensão.
///
/// A cena é a mesma do Android: frango desfiado, de 65 °C a 4 °C em duas horas
/// desde as 14:30, no fuso do simulador. A contagem sai parada no instante da
/// cena (`aoVivo: false`); no aparelho, ela é o relógio do sistema.
@MainActor
final class CapturasDoAoVivoTests: XCTestCase {

    /// Largura da Live Activity na tela de bloqueio de um iPhone de 393 pt.
    private let larguraDoBloqueio: CGFloat = 361
    /// Largura da Dynamic Island expandida no mesmo iPhone.
    private let larguraDaIlha: CGFloat = 371

    private func as_(_ hora: Int, _ minuto: Int) -> Date {
        let hoje = Calendar.current.dateComponents([.year, .month, .day], from: Date())
        var partes = hoje
        partes.hour = hora
        partes.minute = minuto
        return Calendar.current.date(from: partes) ?? Date()
    }

    private var atributos: AtributosDeResfriamento {
        AtributosDeResfriamento(
            resfriamentoId: "resf-capturas",
            nomeDoProduto: "Frango desfiado",
            codigoDoLote: "L-2511-04",
            temperaturaAlvo: 4,
            nomeDaUnidade: "Cozinha Central"
        )
    }

    private var limite: Date { as_(16, 30) }

    /// Os quatro estágios que a página mostra, como o `GerenteDeAtividades` os publica.
    private var cenas: [(nome: String, estado: AtributosDeResfriamento.ContentState, agora: Date)] {
        [
            ("no-prazo", AtributosDeResfriamento.ContentState(
                temperaturaAtual: 21, progresso: 44.0 / 61.0, limite: limite,
                previsaoDeChegada: as_(16, 11)
            ), as_(15, 43)),
            ("perto-do-limite", AtributosDeResfriamento.ContentState(
                temperaturaAtual: 30, progresso: 35.0 / 61.0, limite: limite,
                previsaoDeChegada: as_(17, 15)
            ), as_(16, 5)),
            ("fora-do-prazo", AtributosDeResfriamento.ContentState(
                temperaturaAtual: 30, progresso: 35.0 / 61.0, limite: limite,
                estourado: true, previsaoDeChegada: as_(17, 15)
            ), as_(16, 42)),
            ("concluido", AtributosDeResfriamento.ContentState(
                temperaturaAtual: 3.8, progresso: 1, limite: limite,
                concluido: true, concluidoEm: as_(16, 18)
            ), as_(16, 19))
        ]
    }

    private let registrar = URL(string: "bopra://resfriamento/resf-capturas")

    func testTelaDeBloqueioEmCadaEstagio() throws {
        for cena in cenas {
            let vista = AoVivoResfriamentoBloqueio(
                atributos: atributos, estado: cena.estado, agora: cena.agora, aoVivo: false, registrar: registrar
            )
            .frame(width: larguraDoBloqueio)
            .background(
                RoundedRectangle(cornerRadius: 24, style: .continuous).fill(AoVivoPaleta.noite)
            )
            try desenhar(vista, nome: "ios-bloqueio-\(cena.nome)", largura: larguraDoBloqueio)
        }
    }

    func testIlhaExpandida() throws {
        for cena in cenas where cena.nome != "perto-do-limite" {
            let vista = VStack(spacing: 8) {
                HStack(alignment: .top) {
                    AoVivoResfriamentoIlhaEsquerda(atributos: atributos)
                    Spacer(minLength: 12)
                    AoVivoResfriamentoIlhaDireita(atributos: atributos, estado: cena.estado, agora: cena.agora)
                }
                AoVivoResfriamentoIlhaBase(
                    atributos: atributos, estado: cena.estado, agora: cena.agora, aoVivo: false, registrar: registrar
                )
            }
            .padding(.horizontal, 18)
            .padding(.top, 16)
            .padding(.bottom, 18)
            .frame(width: larguraDaIlha)
            .background(RoundedRectangle(cornerRadius: 44, style: .continuous).fill(Color.black))
            try desenhar(vista, nome: "ios-ilha-expandida-\(cena.nome)", largura: larguraDaIlha)
        }
    }

    func testIlhaCompactaEMinima() throws {
        for cena in cenas where cena.nome != "concluido" {
            let compacta = HStack {
                AoVivoResfriamentoCompactoEsquerda()
                Spacer(minLength: 0)
                AoVivoResfriamentoCompactoDireita(
                    atributos: atributos, estado: cena.estado, agora: cena.agora, aoVivo: false
                )
            }
            .padding(.horizontal, 12)
            .frame(width: 250, height: 37)
            .background(Capsule().fill(Color.black))
            try desenhar(compacta, nome: "ios-ilha-compacta-\(cena.nome)", largura: 250)

            let minima = AoVivoResfriamentoMinimo(atributos: atributos, estado: cena.estado, agora: cena.agora)
                .frame(width: 37, height: 37)
                .background(Circle().fill(Color.black))
            try desenhar(minima, nome: "ios-ilha-minima-\(cena.nome)", largura: 37)
        }
    }

    func testVisitaNaTelaDeBloqueio() throws {
        let atributos = AtributosDeVisita(
            visitaId: "visita-capturas", nomeDaUnidade: "Escola Municipal 14", nomeDoRoteiro: "Boas práticas · RDC 216"
        )
        let estados: [(String, AtributosDeVisita.ContentState)] = [
            ("em-andamento", AtributosDeVisita.ContentState(itensRespondidos: 28, totalDeItens: 40)),
            ("relatorio-enviado", AtributosDeVisita.ContentState(itensRespondidos: 40, totalDeItens: 40, score: 92, relatorioEnviado: true))
        ]
        for (nome, estado) in estados {
            let vista = AoVivoVisitaBloqueio(atributos: atributos, estado: estado)
                .frame(width: larguraDoBloqueio)
                .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(AoVivoPaleta.noite))
            try desenhar(vista, nome: "ios-bloqueio-visita-\(nome)", largura: larguraDoBloqueio)
        }
    }

    /// Desenha em @3x, confere o tamanho e anexa o PNG ao resultado.
    private func desenhar<V: View>(_ vista: V, nome: String, largura: CGFloat) throws {
        let renderizador = ImageRenderer(content: vista.environment(\.colorScheme, .dark))
        renderizador.scale = 3
        let imagem = try XCTUnwrap(renderizador.uiImage, "\(nome) não desenhou")
        XCTAssertEqual(imagem.size.width, largura, accuracy: 0.5, nome)
        XCTAssertGreaterThan(imagem.size.height, 0, nome)
        // A Live Activity tem 160 pt de altura no máximo; acima disso o sistema corta.
        if nome.hasPrefix("ios-bloqueio") {
            XCTAssertLessThanOrEqual(imagem.size.height, 160, "\(nome) passa da altura da tela de bloqueio")
        }

        let png = try XCTUnwrap(imagem.pngData(), nome)
        let anexo = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        anexo.name = "\(nome).png"
        anexo.lifetime = .keepAlways
        add(anexo)
    }
}
