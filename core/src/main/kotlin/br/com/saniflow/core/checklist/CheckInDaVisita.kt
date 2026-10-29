package br.com.saniflow.core.checklist

import java.util.Locale
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.roundToLong
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Check-in e check-out da visita com localização (G7 de
 * docs/varredura-concorrentes-2026-10-28.md).
 *
 * O app grava o ponto (latitude, longitude e a precisão informada pelo aparelho)
 * quando a visita começa e quando é encerrada. É informativo: sem permissão ou
 * sem sinal a visita segue igual, e a linha diz "sem localização". Não há
 * acompanhamento durante a visita, só os dois pontos.
 *
 * Distância até a unidade só quando a unidade tem coordenada cadastrada (hoje o
 * cadastro não tem; ver as decisões do proprietário). Nenhum endereço é enviado
 * a serviço de geocodificação.
 *
 * A mesma frase sai da API para o portal (api/src/checkin.js), conferida por
 * core/src/test/resources/checkin-casos.json.
 */
data class PontoDaVisita(val latitude: Double, val longitude: Double, val precisaoM: Double? = null)

object CheckInDaVisita {

    private const val RAIO_DA_TERRA_M = 6_371_008.8

    /** Distância em metros pela fórmula de haversine; basta para dezenas de metros a poucos quilômetros. */
    fun distanciaEmMetros(a: PontoDaVisita, latitude: Double, longitude: Double): Double {
        val f1 = Math.toRadians(a.latitude)
        val f2 = Math.toRadians(latitude)
        val df = Math.toRadians(latitude - a.latitude)
        val dl = Math.toRadians(longitude - a.longitude)
        val h = sin(df / 2) * sin(df / 2) + cos(f1) * cos(f2) * sin(dl / 2) * sin(dl / 2)
        return 2 * RAIO_DA_TERRA_M * asin(sqrt(h.coerceIn(0.0, 1.0)))
    }

    /** `15 m`, `980 m`, `1,3 km`. */
    fun metros(valor: Double): String {
        val m = valor.roundToLong()
        if (m < 1000) return "$m m"
        val decimos = (valor / 100.0).roundToLong()
        return "${decimos / 10},${decimos % 10} km"
    }

    /**
     * `Check-in 08:12 · ±15 m · a 40 m da unidade`; sem coordenada da unidade,
     * `Check-in 08:12 · ±15 m`; sem ponto, `Check-in 08:12 · sem localização`.
     * `rotulo` é `Check-in` ou `Check-out`; `hora` já vem no fuso da unidade.
     */
    fun frase(rotulo: String, hora: String, ponto: PontoDaVisita?, unidadeLatitude: Double? = null, unidadeLongitude: Double? = null): String {
        if (ponto == null) return "$rotulo $hora · sem localização"
        val partes = mutableListOf("$rotulo $hora")
        ponto.precisaoM?.let { partes += "±${metros(it)}" }
        if (unidadeLatitude != null && unidadeLongitude != null) {
            partes += "a ${metros(distanciaEmMetros(ponto, unidadeLatitude, unidadeLongitude))} da unidade"
        }
        return partes.joinToString(" · ")
    }

    /** Link simples para abrir o ponto no OpenStreetMap, sem script de terceiros na página. */
    fun linkDoMapa(ponto: PontoDaVisita): String {
        val lat = String.format(Locale.US, "%.5f", ponto.latitude)
        val lon = String.format(Locale.US, "%.5f", ponto.longitude)
        return "https://www.openstreetmap.org/?mlat=$lat&mlon=$lon#map=18/$lat/$lon"
    }

    /** O par vem completo e dentro da faixa; precisão, se houver, entre 0 e 100 km. Igual ao banco. */
    fun pontoValido(latitude: Double?, longitude: Double?, precisaoM: Double?): Boolean =
        latitude != null && longitude != null && latitude in -90.0..90.0 && longitude in -180.0..180.0 &&
            (precisaoM == null || precisaoM in 0.0..100_000.0)
}
