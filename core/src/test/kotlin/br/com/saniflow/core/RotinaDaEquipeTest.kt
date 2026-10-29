package br.com.saniflow.core

import br.com.saniflow.core.appcc.JsonSimples
import br.com.saniflow.core.appcc.lista
import br.com.saniflow.core.appcc.objetos
import br.com.saniflow.core.appcc.texto
import br.com.saniflow.core.appcc.textos
import br.com.saniflow.core.checklist.CheckInDaVisita
import br.com.saniflow.core.checklist.PontoDaVisita
import br.com.saniflow.core.modelo.Turno
import br.com.saniflow.core.rotinas.HorarioDaRotina
import br.com.saniflow.core.rotinas.InicioDeVisita
import br.com.saniflow.core.rotinas.RegraDaRotina
import br.com.saniflow.core.rotinas.RotinaDaEquipe
import java.time.DayOfWeek
import java.time.LocalDateTime
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals

/** Rotinas da equipe (G18) e check-in da visita (G7): as mesmas tabelas que a API confere. */
class RotinaDaEquipeTest {

    @Suppress("UNCHECKED_CAST")
    private fun ler(nome: String) = JsonSimples.ler(checkNotNull(javaClass.getResource("/$nome")).readText()) as Map<String, Any?>
    private val rotinas = ler("rotinas-casos.json")
    private val checkin = ler("checkin-casos.json")

    private fun dias(lista: List<Any?>) = lista.map { DayOfWeek.of((it as Number).toInt()) }.toSet()

    @Suppress("UNCHECKED_CAST")
    private fun rotina(ref: Any?): RotinaDaEquipe {
        val bases = rotinas["rotinas"] as Map<String, Map<String, Any?>>
        val (base, ajuste) = if (ref is String) bases.getValue(ref) to emptyMap() else {
            val m = ref as Map<String, Any?>; bases.getValue(m.texto("base")) to m
        }
        val r = base + ajuste.filterKeys { it != "base" }
        return RotinaDaEquipe(
            id = r.texto("id"), unidadeId = r.texto("unidadeId"), nome = r.texto("nome"), roteiroIds = r.textos("roteiroIds").toSet(),
            horarios = r.objetos("horarios").map { HorarioDaRotina(Turno.valueOf(it.texto("turno")), LocalTime.parse(it.texto("inicio"))) },
            dias = dias(r.lista("dias")), toleranciaMin = (r["toleranciaMin"] as Number).toInt(), ativa = r["ativa"] as Boolean,
            desde = LocalDateTime.parse(r.texto("desde"))
        )
    }

    @Test
    fun `ocorrencias e pendencias iguais aos casos compartilhados`() {
        val casos = rotinas.objetos("casos")
        assertEquals(17, casos.size)
        for (caso in casos) {
            val agora = LocalDateTime.parse(caso.texto("agora"))
            val lista = caso.lista("rotinas").map(::rotina)
            val inicios = caso.objetos("inicios").map { InicioDeVisita(it.texto("unidadeId"), it.texto("roteiroId"), LocalDateTime.parse(it.texto("iniciadaEm"))) }
            val obtido = RegraDaRotina.ocorrencias(lista, inicios, agora).map {
                mapOf("rotinaId" to it.rotina.id, "data" to it.data.toString(), "turno" to it.turno.name, "situacao" to it.situacao.name,
                    "titulo" to it.titulo, "detalhe" to it.detalhe)
            }
            assertEquals(caso.objetos("esperado"), obtido, caso.texto("nome"))
            assertEquals(caso.objetos("esperado").filter { it["situacao"] == "ATRASADA" }.size,
                RegraDaRotina.pendencias(lista, inicios, agora).size, caso.texto("nome"))
        }
    }

    @Test
    fun `rotulo dos dias e horario dentro do turno`() {
        for (caso in rotinas.objetos("dias")) assertEquals(caso.texto("rotulo"), RegraDaRotina.rotuloDosDias(dias(caso.lista("dias"))))
        for (caso in rotinas.objetos("horariosNoTurno")) {
            assertEquals(caso["aceito"] as Boolean, RegraDaRotina.horarioNoTurno(Turno.valueOf(caso.texto("turno")), LocalTime.parse(caso.texto("inicio"))), caso.toString())
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun ponto(m: Any?): PontoDaVisita? = (m as? Map<String, Any?>)?.let {
        PontoDaVisita((it["latitude"] as Number).toDouble(), (it["longitude"] as Number).toDouble(), (it["precisaoM"] as? Number)?.toDouble())
    }

    @Test
    fun `frase do check-in e link do mapa iguais aos do portal`() {
        for (caso in checkin.objetos("frases")) {
            @Suppress("UNCHECKED_CAST") val unidade = caso["unidade"] as Map<String, Any?>?
            val p = ponto(caso["ponto"])
            assertEquals(caso.texto("frase"), CheckInDaVisita.frase(caso.texto("rotulo"), caso.texto("hora"), p,
                (unidade?.get("latitude") as Number?)?.toDouble(), (unidade?.get("longitude") as Number?)?.toDouble()), caso.texto("nome"))
            assertEquals(caso["mapa"], p?.let(CheckInDaVisita::linkDoMapa), caso.texto("nome"))
        }
        for (caso in checkin.objetos("metros")) assertEquals(caso.texto("texto"), CheckInDaVisita.metros((caso["valor"] as Number).toDouble()))
        for (caso in checkin.objetos("pontos")) {
            assertEquals(caso["valido"] as Boolean, CheckInDaVisita.pontoValido((caso["latitude"] as Number?)?.toDouble(),
                (caso["longitude"] as Number?)?.toDouble(), (caso["precisaoM"] as Number?)?.toDouble()), caso.toString())
        }
    }
}
