package br.com.saniflow.core.appcc

/**
 * Leitor de JSON mínimo, só para o catálogo do APPCC e os casos de teste.
 *
 * O núcleo não tem dependência além da biblioteca padrão do Kotlin (o iOS
 * reimplementa o que está aqui), e trazer uma biblioteca de JSON para ler um
 * arquivo que o próprio repositório escreve não se paga. Objetos preservam a
 * ordem das chaves: a ordem dos alergênicos no catálogo é a ordem do plano.
 *
 * Devolve `Map<String, Any?>`, `List<Any?>`, `String`, `Double`, `Boolean` ou `null`.
 */
internal object JsonSimples {

    fun ler(texto: String): Any? {
        val leitor = Leitor(texto)
        val valor = leitor.valor()
        leitor.espacos()
        require(leitor.fim()) { "JSON com conteúdo depois do fim, posição ${leitor.pos}" }
        return valor
    }

    private class Leitor(val s: String) {
        var pos = 0

        fun fim() = pos >= s.length

        fun espacos() {
            while (pos < s.length && s[pos].isWhitespace()) pos++
        }

        fun valor(): Any? {
            espacos()
            require(pos < s.length) { "JSON terminou antes da hora" }
            return when (val c = s[pos]) {
                '{' -> objeto()
                '[' -> lista()
                '"' -> texto()
                't' -> palavra("true", true)
                'f' -> palavra("false", false)
                'n' -> palavra("null", null)
                else -> if (c == '-' || c.isDigit()) numero() else error("Caractere inesperado '$c' na posição $pos")
            }
        }

        private fun palavra(p: String, v: Any?): Any? {
            require(s.startsWith(p, pos)) { "Esperava $p na posição $pos" }
            pos += p.length
            return v
        }

        private fun objeto(): Map<String, Any?> {
            val mapa = LinkedHashMap<String, Any?>()
            pos++
            espacos()
            if (s[pos] == '}') { pos++; return mapa }
            while (true) {
                espacos()
                val chave = texto()
                espacos()
                require(s[pos] == ':') { "Esperava ':' na posição $pos" }
                pos++
                mapa[chave] = valor()
                espacos()
                when (s[pos++]) {
                    ',' -> continue
                    '}' -> return mapa
                    else -> error("Esperava ',' ou '}' na posição ${pos - 1}")
                }
            }
        }

        private fun lista(): List<Any?> {
            val itens = ArrayList<Any?>()
            pos++
            espacos()
            if (s[pos] == ']') { pos++; return itens }
            while (true) {
                itens += valor()
                espacos()
                when (s[pos++]) {
                    ',' -> continue
                    ']' -> return itens
                    else -> error("Esperava ',' ou ']' na posição ${pos - 1}")
                }
            }
        }

        private fun texto(): String {
            require(s[pos] == '"') { "Esperava texto na posição $pos" }
            pos++
            val sb = StringBuilder()
            while (true) {
                val c = s[pos++]
                when (c) {
                    '"' -> return sb.toString()
                    '\\' -> {
                        when (val e = s[pos++]) {
                            '"' -> sb.append('"'); '\\' -> sb.append('\\'); '/' -> sb.append('/')
                            'b' -> sb.append('\b'); 'f' -> sb.append('\u000C'); 'n' -> sb.append('\n')
                            'r' -> sb.append('\r'); 't' -> sb.append('\t')
                            'u' -> { sb.append(s.substring(pos, pos + 4).toInt(16).toChar()); pos += 4 }
                            else -> error("Escape inválido '\\$e'")
                        }
                    }
                    else -> sb.append(c)
                }
            }
        }

        private fun numero(): Double {
            val inicio = pos
            if (s[pos] == '-') pos++
            while (pos < s.length && (s[pos].isDigit() || s[pos] in ".eE+-")) pos++
            return s.substring(inicio, pos).toDouble()
        }
    }
}

// Acesso tipado aos mapas lidos, com mensagem clara quando o catálogo foge do formato.
@Suppress("UNCHECKED_CAST")
internal fun Map<String, Any?>.obj(chave: String): Map<String, Any?> =
    this[chave] as? Map<String, Any?> ?: error("Campo '$chave' ausente ou não é objeto")

@Suppress("UNCHECKED_CAST")
internal fun Map<String, Any?>.objOuNulo(chave: String): Map<String, Any?>? = this[chave] as? Map<String, Any?>

@Suppress("UNCHECKED_CAST")
internal fun Map<String, Any?>.lista(chave: String): List<Any?> = this[chave] as? List<Any?> ?: emptyList()

@Suppress("UNCHECKED_CAST")
internal fun Map<String, Any?>.objetos(chave: String): List<Map<String, Any?>> = lista(chave).map { it as Map<String, Any?> }

internal fun Map<String, Any?>.textos(chave: String): List<String> = lista(chave).map { it as String }

internal fun Map<String, Any?>.texto(chave: String): String = this[chave] as? String ?: error("Campo '$chave' ausente ou não é texto")

internal fun Map<String, Any?>.textoOuNulo(chave: String): String? = this[chave] as? String

internal fun Map<String, Any?>.numeroOuNulo(chave: String): Double? = (this[chave] as? Number)?.toDouble()
