import PDFKit
import UIKit
import SaniflowKit

/// Relatório de visita em PDF, gerado no aparelho.
///
/// Gerar no iPhone, e não no servidor, é o que permite entregar o documento antes
/// de a nutricionista chegar ao carro — que é literalmente a promessa do site. O
/// servidor regera o mesmo relatório quando a visita sincroniza, a partir do mesmo
/// objeto de domínio, para que a versão arquivada não dependa da fonte instalada
/// no aparelho de quem fez a vistoria.
enum RelatorioEmPdf {

    // A4 em pontos, 72 dpi.
    private static let largura: CGFloat = 595
    private static let altura: CGFloat = 842
    private static let margem: CGFloat = 42

    private static let tinta = UIColor(red: 0x0D / 255, green: 0x12 / 255, blue: 0x11 / 255, alpha: 1)
    private static let tinta2 = UIColor(red: 0x4A / 255, green: 0x54 / 255, blue: 0x51 / 255, alpha: 1)
    private static let tinta3 = UIColor(red: 0x79 / 255, green: 0x82 / 255, blue: 0x7F / 255, alpha: 1)
    private static let verde = UIColor(red: 0x0B / 255, green: 0x6B / 255, blue: 0x4C / 255, alpha: 1)
    private static let vermelho = UIColor(red: 0xA3 / 255, green: 0x20 / 255, blue: 0x17 / 255, alpha: 1)
    private static let ambar = UIColor(red: 0x8A / 255, green: 0x5A / 255, blue: 0x00 / 255, alpha: 1)
    private static let linha = UIColor(red: 0xE2 / 255, green: 0xE6 / 255, blue: 0xE3 / 255, alpha: 1)

    private static let titulo = UIFont.systemFont(ofSize: 20, weight: .bold)
    private static let secao = UIFont.systemFont(ofSize: 11, weight: .semibold)
    private static let corpo = UIFont.systemFont(ofSize: 9)
    private static let miudo = UIFont.monospacedSystemFont(ofSize: 7.5, weight: .regular)
    private static let subtitulo = UIFont.systemFont(ofSize: 10)

    static func gerar(_ relatorio: RelatorioDeVisita) -> URL? {
        let formato = UIGraphicsPDFRendererFormat()
        formato.documentInfo = [
            kCGPDFContextTitle as String: "Relatório de visita técnica · \(relatorio.nomeDaUnidade)",
            kCGPDFContextAuthor as String: relatorio.profissional,
            kCGPDFContextCreator as String: "Bopra"
        ]

        let renderizador = UIGraphicsPDFRenderer(
            bounds: CGRect(x: 0, y: 0, width: largura, height: altura), format: formato
        )

        let dados = renderizador.pdfData { contexto in
            var y = margem
            var pagina = 1
            contexto.beginPage()

            func quebrarSePreciso(_ alturaNecessaria: CGFloat) {
                guard y + alturaNecessaria > altura - margem - 24 else { return }
                rodape(pagina)
                contexto.beginPage()
                pagina += 1
                y = margem
            }

            // ── Cabeçalho ─────────────────────────────────────────────────
            escrever("Relatório de visita técnica", em: CGPoint(x: margem, y: y), fonte: titulo, cor: tinta)
            y += 30
            escrever(relatorio.nomeDaUnidade, em: CGPoint(x: margem, y: y), fonte: secao, cor: tinta)
            y += 14
            escrever(
                "\(FormatoBr.completo(relatorio.realizadaEm)) · \(relatorio.nomeDoRoteiro)",
                em: CGPoint(x: margem, y: y), fonte: subtitulo, cor: tinta2
            )
            y += 12
            escrever(
                [relatorio.profissional, relatorio.registroProfissional]
                    .compactMap { $0 }.joined(separator: " · "),
                em: CGPoint(x: margem, y: y), fonte: subtitulo, cor: tinta2
            )
            y += 22

            // ── Score ─────────────────────────────────────────────────────
            escrever(
                "\(relatorio.score.percentual)%",
                em: CGPoint(x: margem, y: y),
                fonte: UIFont.monospacedDigitSystemFont(ofSize: 34, weight: .semibold),
                cor: relatorio.score.percentual >= 85 ? verde : vermelho
            )
            escrever("Conformidade", em: CGPoint(x: margem + 92, y: y + 4), fonte: corpo, cor: tinta2)
            escrever(relatorio.variacao, em: CGPoint(x: margem + 92, y: y + 16), fonte: subtitulo, cor: tinta2)
            escrever(
                "\(relatorio.score.conformes) conformes · \(relatorio.score.naoConformes) não conformes · "
                    + "\(relatorio.score.naoSeAplica) N/A",
                em: CGPoint(x: margem + 92, y: y + 30), fonte: miudo, cor: tinta3
            )
            y += 52
            regua(em: y)
            y += 18

            // ── Não conformidades ─────────────────────────────────────────
            if !relatorio.naoConformidadesAbertas.isEmpty {
                escrever(
                    "Não conformidades e plano de ação",
                    em: CGPoint(x: margem, y: y), fonte: secao, cor: tinta
                )
                y += 16

                for (gravidade, itens) in relatorio.porGravidade() {
                    for apontamento in itens {
                        quebrarSePreciso(46)

                        let cor = switch gravidade {
                        case .alta: vermelho
                        case .media: ambar
                        case .baixa: tinta3
                        }
                        cor.setFill()
                        UIBezierPath(rect: CGRect(x: margem, y: y, width: 3, height: 30)).fill()

                        var linhaY = y
                        for parte in quebrar(
                            apontamento.descricao,
                            largura: largura - 2 * margem - 14,
                            fonte: corpo
                        ) {
                            escrever(parte, em: CGPoint(x: margem + 10, y: linhaY), fonte: corpo, cor: tinta2)
                            linhaY += 11
                        }

                        var detalhe = "\(gravidade.rotulo) · prazo \(FormatoBr.data(apontamento.prazo))"
                        detalhe += " · responsável \(apontamento.responsavel)"
                        if !apontamento.anexos.isEmpty {
                            detalhe += " · \(apontamento.anexos.count) foto(s)"
                        }
                        escrever(detalhe, em: CGPoint(x: margem + 10, y: linhaY), fonte: miudo, cor: tinta3)
                        y = linhaY + 16
                    }
                }
                regua(em: y)
                y += 18
            }

            // ── Itens por bloco ───────────────────────────────────────────
            for bloco in relatorio.blocos {
                quebrarSePreciso(30)
                escrever(bloco.nome, em: CGPoint(x: margem, y: y), fonte: secao, cor: tinta)
                escrever(
                    "\(bloco.score.percentual)%",
                    em: CGPoint(x: largura - margem - 26, y: y), fonte: secao, cor: tinta
                )
                y += 14

                for item in bloco.itens {
                    quebrarSePreciso(16)

                    let marca = switch item.resposta {
                    case .conforme: "C"
                    case .naoConforme: "NC"
                    case .naoSeAplica: "N/A"
                    case .registrado: "REG"
                    case nil: "—"
                    }
                    let cor = switch item.resposta {
                    case .naoConforme: vermelho
                    case .conforme: verde
                    default: tinta3
                    }

                    escrever(marca, em: CGPoint(x: margem, y: y), fonte: miudo, cor: cor)
                    escrever(item.titulo, em: CGPoint(x: margem + 26, y: y), fonte: corpo, cor: tinta2)

                    if let valor = item.valor {
                        y += 10
                        quebrarSePreciso(12)
                        let medido = item.faixa.map { "\(valor) · aceito: \($0)" } ?? valor
                        escrever(medido, em: CGPoint(x: margem + 26, y: y), fonte: miudo, cor: tinta3)
                    }

                    if let comentario = item.comentario {
                        y += 10
                        quebrarSePreciso(12)
                        escrever(comentario, em: CGPoint(x: margem + 26, y: y), fonte: miudo, cor: tinta3)
                    }
                    y += 13
                }
                y += 8
            }

            // ── Assinatura ────────────────────────────────────────────────
            if let assinatura = relatorio.assinatura {
                quebrarSePreciso(120)
                regua(em: y)
                y += 18
                escrever("Recebimento do relatório", em: CGPoint(x: margem, y: y), fonte: secao, cor: tinta)
                y += 16

                if let dados = assinatura.tracadoPng, let imagem = UIImage(data: dados) {
                    let larguraDaAssinatura: CGFloat = 180
                    let alturaDaAssinatura = larguraDaAssinatura * imagem.size.height / max(imagem.size.width, 1)
                    imagem.draw(
                        in: CGRect(x: margem, y: y, width: larguraDaAssinatura, height: alturaDaAssinatura)
                    )
                    y += alturaDaAssinatura + 6
                }

                linha.setStroke()
                let traco = UIBezierPath()
                traco.move(to: CGPoint(x: margem, y: y))
                traco.addLine(to: CGPoint(x: margem + 180, y: y))
                traco.lineWidth = 0.7
                traco.stroke()
                y += 6

                escrever(
                    [assinatura.nomeDeQuemRecebeu, assinatura.cargo]
                        .compactMap { $0 }.joined(separator: " · "),
                    em: CGPoint(x: margem, y: y), fonte: corpo, cor: tinta2
                )
                y += 11
                escrever(
                    "Assinado em \(FormatoBr.completo(assinatura.coletadaEm))",
                    em: CGPoint(x: margem, y: y), fonte: miudo, cor: tinta3
                )
                y += 18
            }

            quebrarSePreciso(40)
            escrever(
                "A Bopra organiza, registra e evidencia as informações exigidas pela legislação sanitária.",
                em: CGPoint(x: margem, y: y), fonte: miudo, cor: tinta3
            )
            y += 10
            escrever(
                "A responsabilidade técnica pelas decisões e pela operação permanece do profissional habilitado.",
                em: CGPoint(x: margem, y: y), fonte: miudo, cor: tinta3
            )

            rodape(pagina)
        }

        let arquivo = Anexos.pastaDeRelatorios
            .appending(path: "visita-\(relatorio.visitaId.valor).pdf")
        do {
            try dados.write(to: arquivo, options: .atomic)
            return arquivo
        } catch {
            return nil
        }
    }

    // MARK: - Desenho

    private static func escrever(_ texto: String, em ponto: CGPoint, fonte: UIFont, cor: UIColor) {
        (texto as NSString).draw(
            at: ponto,
            withAttributes: [.font: fonte, .foregroundColor: cor]
        )
    }

    private static func regua(em y: CGFloat) {
        linha.setStroke()
        let traco = UIBezierPath()
        traco.move(to: CGPoint(x: margem, y: y))
        traco.addLine(to: CGPoint(x: largura - margem, y: y))
        traco.lineWidth = 0.7
        traco.stroke()
    }

    private static func rodape(_ numero: Int) {
        regua(em: altura - margem - 14)
        escrever("Bopra", em: CGPoint(x: margem, y: altura - margem - 8), fonte: miudo, cor: tinta3)

        let texto = "Página \(numero)" as NSString
        let tamanho = texto.size(withAttributes: [.font: miudo])
        texto.draw(
            at: CGPoint(x: largura - margem - tamanho.width, y: altura - margem - 8),
            withAttributes: [.font: miudo, .foregroundColor: tinta3]
        )
    }

    /// Quebra por medida real da fonte, não por contagem de caracteres.
    private static func quebrar(_ texto: String, largura: CGFloat, fonte: UIFont) -> [String] {
        var linhas: [String] = []
        var atual = ""

        for palavra in texto.split(separator: " ") {
            let candidato = atual.isEmpty ? String(palavra) : "\(atual) \(palavra)"
            let medida = (candidato as NSString).size(withAttributes: [.font: fonte]).width

            if medida <= largura {
                atual = candidato
            } else {
                if !atual.isEmpty { linhas.append(atual) }
                atual = String(palavra)
            }
        }
        if !atual.isEmpty { linhas.append(atual) }
        return linhas.isEmpty ? [texto] : linhas
    }
}
