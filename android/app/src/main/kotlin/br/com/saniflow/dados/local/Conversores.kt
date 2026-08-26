package br.com.saniflow.dados.local

import androidx.room.TypeConverter
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset

/**
 * Conversores do Room.
 *
 * `Instant` vira epoch em milissegundos e `LocalDateTime` vira segundos em UTC —
 * nunca texto formatado. Guardar data como texto legível parece prático até o
 * aparelho trocar de fuso durante uma visita interestadual e a ordenação por
 * data deixar de bater com a ordem real dos fatos.
 *
 * A distinção entre os dois tipos é intencional. Instante de registro é um ponto
 * na linha do tempo e usa `Instant`. Manipulação e validade são data e hora de
 * parede — a etiqueta diz "vence 22/11" e isso não muda porque o celular
 * atravessou uma fronteira de fuso — e usam `LocalDateTime`.
 */
class Conversores {

    @TypeConverter
    fun instantParaLong(valor: Instant?): Long? = valor?.toEpochMilli()

    @TypeConverter
    fun longParaInstant(valor: Long?): Instant? = valor?.let(Instant::ofEpochMilli)

    @TypeConverter
    fun dataHoraParaLong(valor: LocalDateTime?): Long? = valor?.toEpochSecond(ZoneOffset.UTC)

    @TypeConverter
    fun longParaDataHora(valor: Long?): LocalDateTime? =
        valor?.let { LocalDateTime.ofEpochSecond(it, 0, ZoneOffset.UTC) }

    @TypeConverter
    fun dataParaLong(valor: LocalDate?): Long? = valor?.toEpochDay()

    @TypeConverter
    fun longParaData(valor: Long?): LocalDate? = valor?.let(LocalDate::ofEpochDay)

    /**
     * Lista de texto separada por barra vertical.
     *
     * Os valores guardados aqui são identificadores e nomes de enumeração, que
     * não contêm o separador. A verificação existe para que, se um dia contiverem,
     * a falha apareça na gravação e não como dado silenciosamente truncado.
     */
    @TypeConverter
    fun listaParaTexto(valor: List<String>?): String? = valor?.let { lista ->
        require(lista.none { it.contains(SEPARADOR) }) {
            "Valor com separador reservado não pode ir para coluna de lista"
        }
        lista.joinToString(SEPARADOR)
    }

    @TypeConverter
    fun textoParaLista(valor: String?): List<String>? =
        valor?.let { if (it.isEmpty()) emptyList() else it.split(SEPARADOR) }

    private companion object {
        const val SEPARADOR = "|"
    }
}
