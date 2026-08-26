import Foundation

/// Código de lote sequencial no formato que sai impresso na etiqueta: `L-2608-07`.
///
/// `L` fixo, dia e mês da manipulação, e um sequencial diário por unidade. O
/// sequencial é atribuído pelo aparelho, não pelo servidor, porque a etiquetagem
/// precisa funcionar sem sinal. Para não colidir quando dois aparelhos da mesma
/// cozinha imprimem ao mesmo tempo, cada um recebe uma faixa na sincronização.
public enum GeradorDeLote {

    private static let formato = try! NSRegularExpression(pattern: "^L-(\\d{2})(\\d{2})-(\\d{2,3})$")

    public static func gerar(data: Date, sequencial: Int, calendario: Calendar = .brasileiro) -> String? {
        guard (1...999).contains(sequencial) else { return nil }
        let partes = calendario.dateComponents([.day, .month], from: data)
        let largura = sequencial > 99 ? 3 : 2
        return String(
            format: "L-%02d%02d-%0\(largura)d",
            partes.day ?? 0, partes.month ?? 0, sequencial
        )
    }

    /// Extrai o sequencial de um código já emitido, ou `nil` se o código não for do formato.
    public static func sequencial(de codigo: String) -> Int? {
        let texto = codigo.trimmingCharacters(in: .whitespaces).uppercased()
        let faixa = NSRange(texto.startIndex..., in: texto)
        guard let resultado = formato.firstMatch(in: texto, range: faixa),
              let intervalo = Range(resultado.range(at: 3), in: texto)
        else { return nil }
        return Int(texto[intervalo])
    }

    /// Confere se o código tem o formato do produto. Usado ao ler um QR de outra origem.
    public static func valido(_ codigo: String) -> Bool {
        let texto = codigo.trimmingCharacters(in: .whitespaces).uppercased()
        return formato.firstMatch(in: texto, range: NSRange(texto.startIndex..., in: texto)) != nil
    }

    /// Próximo sequencial do dia, a partir dos códigos já emitidos na unidade.
    public static func proximoSequencial(codigosDoDia: [String]) -> Int {
        (codigosDoDia.compactMap(sequencial(de:)).max() ?? 0) + 1
    }
}

/// Faixa de sequenciais reservada para um aparelho no dia.
///
/// Sem sinal, dois aparelhos não conseguem combinar o próximo número. A
/// sincronização entrega faixas disjuntas e o aparelho consome a sua até esgotar.
public struct FaixaDeSequencial: Hashable, Codable, Sendable {
    public let data: Date
    public let inicio: Int
    public let fim: Int
    public let proximo: Int

    public init?(data: Date, inicio: Int, fim: Int, proximo: Int? = nil) {
        guard (1...999).contains(inicio), (inicio...999).contains(fim) else { return nil }
        self.data = data
        self.inicio = inicio
        self.fim = fim
        self.proximo = proximo ?? inicio
    }

    public var esgotada: Bool { proximo > fim }
    public var restantes: Int { max(0, fim - proximo + 1) }

    /// Consome um número da faixa. Devolve `nil` quando a faixa acabou.
    public func consumir(calendario: Calendar = .brasileiro) -> (codigo: String, restante: FaixaDeSequencial)? {
        guard !esgotada,
              let codigo = GeradorDeLote.gerar(data: data, sequencial: proximo, calendario: calendario),
              let restante = FaixaDeSequencial(data: data, inicio: inicio, fim: fim, proximo: proximo + 1)
        else { return nil }
        return (codigo, restante)
    }
}
