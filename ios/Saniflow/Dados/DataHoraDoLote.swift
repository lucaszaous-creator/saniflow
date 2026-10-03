import Foundation

/// Datas locais seguem o calendário do lote; Z/offset já identifica o instante.
enum DataHoraDoLote {
    static func interpretar(_ texto: String, timeZone: String) throws -> Date {
        guard let fuso = TimeZone(identifier: timeZone) else { throw ImportadorDeSnapshot.Falha.campo("timeZone") }
        let regex = try NSRegularExpression(pattern: "^(\\d{4})-(\\d{2})-(\\d{2})(?:T(\\d{2}):(\\d{2})(?::(\\d{2})(?:\\.(\\d{1,9}))?)?(Z|[+-]\\d{2}:\\d{2})?)?$")
        let intervalo = NSRange(texto.startIndex..., in: texto)
        guard let resultado = regex.firstMatch(in: texto, range: intervalo) else { throw ImportadorDeSnapshot.Falha.campo("dataLote") }
        func parte(_ indice: Int) -> String? {
            guard let r = Range(resultado.range(at: indice), in: texto) else { return nil }; return String(texto[r])
        }
        let ano = Int(parte(1) ?? "") ?? 0, mes = Int(parte(2) ?? "") ?? 0, dia = Int(parte(3) ?? "") ?? 0
        let hora = Int(parte(4) ?? "0") ?? -1, minuto = Int(parte(5) ?? "0") ?? -1, segundo = Int(parte(6) ?? "0") ?? -1
        guard (1...9999).contains(ano), (1...12).contains(mes), (0...23).contains(hora),
              (0...59).contains(minuto), (0...59).contains(segundo) else { throw ImportadorDeSnapshot.Falha.campo("dataLote") }
        // Confere dia/mês em UTC antes de interpretar offset ou horário civil.
        var calendario = Calendar(identifier: .gregorian); calendario.timeZone = TimeZone(secondsFromGMT: 0)!
        guard let civil = calendario.date(from: DateComponents(year: ano, month: mes, day: dia, hour: hora, minute: minuto, second: segundo)),
              calendario.component(.day, from: civil) == dia, calendario.component(.month, from: civil) == mes
        else { throw ImportadorDeSnapshot.Falha.campo("dataLote") }
        if parte(8) != nil {
            if let offset = parte(8), offset != "Z" {
                let horas = Int(offset.dropFirst().prefix(2)) ?? 99
                let minutos = Int(offset.suffix(2)) ?? 99
                guard horas <= 18, minutos <= 59, horas < 18 || minutos == 0 else { throw ImportadorDeSnapshot.Falha.campo("dataLote") }
            }
            let completo = parte(6) == nil ? String(texto.dropLast((parte(8) ?? "").count)) + ":00" + (parte(8) ?? "") : texto
            let iso = ISO8601DateFormatter(); iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let data = iso.date(from: completo) { return data }
            iso.formatOptions = [.withInternetDateTime]
            if let data = iso.date(from: completo) { return data }
            throw ImportadorDeSnapshot.Falha.campo("dataLote")
        }
        calendario.timeZone = fuso
        let fracao = parte(7).map { Double("0." + $0) ?? 0 } ?? 0
        guard let local = calendario.date(from: DateComponents(year: ano, month: mes, day: dia, hour: hora, minute: minuto, second: segundo)),
              calendario.component(.day, from: local) == dia, calendario.component(.hour, from: local) == hora,
              calendario.component(.minute, from: local) == minuto
        else { throw ImportadorDeSnapshot.Falha.campo("dataLote") }
        return local.addingTimeInterval(fracao)
    }
}
