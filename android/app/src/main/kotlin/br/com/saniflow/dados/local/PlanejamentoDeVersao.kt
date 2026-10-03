package br.com.saniflow.dados.local

/** Versiona a sequência criada neste aparelho, sem adotar versão de um conflito remoto. */
object PlanejamentoDeVersao {
    data class Predecessora(val tipo: String, val base: Long?)
    fun proxima(tipo: String, cadastroColapsavel: Boolean, versaoLida: Long?, anteriores: List<Predecessora>): Long? {
        if (tipo == "CRIACAO") return 0
        if (anteriores.isEmpty()) return versaoLida
        if (cadastroColapsavel && tipo == "ATUALIZACAO") {
            return if (anteriores.any { it.tipo == "CRIACAO" }) 1 else anteriores.first().base
        }
        val anterior = anteriores.last()
        return if (anterior.tipo == "CRIACAO") 1 else anterior.base?.plus(1)
    }
}
