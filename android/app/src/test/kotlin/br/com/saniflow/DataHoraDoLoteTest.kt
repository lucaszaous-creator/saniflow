package br.com.saniflow

import br.com.saniflow.dados.rede.dataHoraDoLote
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDateTime

class DataHoraDoLoteTest {
    @Test fun isoZPertoDaMeiaNoiteNaoUsaUpdatedAtNemFusoDoAparelho() {
        assertEquals(LocalDateTime.of(2026, 10, 2, 20, 30), dataHoraDoLote("2026-10-03T00:30:00Z", "America/Manaus"))
        assertEquals(LocalDateTime.of(2026, 10, 2, 21, 30), dataHoraDoLote("2026-10-03T00:30:00Z", "America/Sao_Paulo"))
    }
    @Test fun offsetEFractionalSecondsPreservamInstanteNoParser() {
        assertEquals(LocalDateTime.of(2026, 10, 2, 21, 30, 15, 123_456_000), dataHoraDoLote("2026-10-03T02:30:15.123456+02:00", "America/Sao_Paulo"))
    }
    @Test fun localEDataCivilContinuamLiteraisDaUnidade() {
        assertEquals(LocalDateTime.of(2026, 10, 3, 0, 30), dataHoraDoLote("2026-10-03T00:30", "America/Manaus"))
        assertEquals(LocalDateTime.of(2026, 10, 3, 0, 0), dataHoraDoLote("2026-10-03", "America/Manaus"))
    }
    @Test fun datasInvalidasNaoGanhamFallbackInventado() {
        for (data in listOf("2026-02-30", "2026-10-03T25:00", "2026-10-03T00:00:00wat", "", "2026-10-03T00:00:00+99:00")) {
            assertTrue(data, runCatching { dataHoraDoLote(data, "America/Manaus") }.isFailure)
        }
        assertTrue(runCatching { dataHoraDoLote("2026-10-03", "invalido") }.isFailure)
    }
}
