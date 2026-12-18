package com.dokkanbot.core

import com.anthropic.client.okhttp.AnthropicOkHttpClient
import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Pantalla falsa: un "móvil" de 1080x2400 cuyo contenido cambia al tocar botones. */
class PantallaFalsa(var gris: Gris, val ancho: Int = 1080, val alto: Int = 2400) : Pantalla {
    val acciones = mutableListOf<String>()
    var alTocar: (Int, Int) -> Unit = { _, _ -> }

    override fun capturar(): Captura {
        val (w, h) = Medidas.reducir(ancho, alto, Medidas.LADO_LARGO_PNG)
        return Captura(ancho, alto, byteArrayOf(1, 2, 3), w, h, gris)
    }

    override fun tocar(x: Int, y: Int) {
        acciones += "tocar $x $y"
        alTocar(x, y)
    }

    override fun deslizar(x1: Int, y1: Int, x2: Int, y2: Int, ms: Long) {
        acciones += "deslizar $x1 $y1 $x2 $y2 $ms"
    }

    override fun mantener(x: Int, y: Int) {
        acciones += "mantener $x $y"
    }

    override fun atras() {
        acciones += "atras"
    }
}

/** Fondo con ruido y un "botón" con dibujo en una posición. Gris de 180x400 (como un móvil 1080x2400). */
fun escena(semilla: Long, botones: List<Pair<Int, Int>>, desplazamiento: Int = 0): Gris {
    val w = 180
    val h = 400
    val rnd = Random(semilla)
    val px = IntArray(w * h) { 40 + rnd.nextInt(10) }
    val dibujo = Random(99)
    val patron = IntArray(20 * 12) { if (dibujo.nextBoolean()) 230 else 90 }
    for ((bx, by) in botones) {
        for (j in 0 until 12) for (i in 0 until 20) {
            val x = bx + i + desplazamiento
            val y = by + j
            if (x in 0 until w && y in 0 until h) px[y * w + x] = patron[j * 20 + i]
        }
    }
    return Gris(w, h, px)
}

class PruebasCore {

    @Test
    fun `el buscador encuentra un boton movido`() {
        val original = escena(1, listOf(80 to 300))
        val parche = original.recortar(75, 295, 30, 22)
        val movida = escena(2, listOf(80 to 300), desplazamiento = 6)
        val e = assertNotNull(Buscador.buscar(movida, parche, 75, 295, 20))
        assertTrue(e.puntuacion > 0.9, "puntuación ${e.puntuacion}")
        assertEquals(81, e.x)
        assertEquals(295, e.y)
        // En una pantalla sin el botón no hay buena coincidencia
        val vacia = escena(3, emptyList())
        val nada = Buscador.buscar(vacia, parche, 75, 295, 20)
        assertTrue(nada == null || nada.puntuacion < 0.5)
    }

    @Test
    fun `el agente habla con la API, toca en pixeles reales y termina`() {
        val cuerpos = mutableListOf<String>()
        val cabeceras = mutableListOf<String>()
        val respuestas = ArrayDeque(
            listOf(
                """{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5-5",
                "content":[{"type":"text","text":"Toco Empezar."},
                {"type":"tool_use","id":"tu_1","name":"tocar","input":{"motivo":"botón Empezar","x":288,"y":640}}],
                "stop_reason":"tool_use","stop_sequence":null,"usage":{"input_tokens":1000,"output_tokens":50}}""",
                """{"id":"msg_2","type":"message","role":"assistant","model":"claude-opus-5-5",
                "content":[{"type":"tool_use","id":"tu_2","name":"terminar","input":{"motivo":"listo","exito":true,"resumen":"Fase empezada"}}],
                "stop_reason":"tool_use","stop_sequence":null,"usage":{"input_tokens":2000,"output_tokens":30,"cache_read_input_tokens":900}}""",
            ),
        )
        val servidor = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        servidor.createContext("/") { ex ->
            cuerpos += ex.requestBody.readBytes().decodeToString()
            cabeceras += ex.requestHeaders.getFirst("anthropic-beta") ?: ""
            val r = respuestas.removeFirst().toByteArray()
            ex.responseHeaders.add("content-type", "application/json")
            ex.sendResponseHeaders(200, r.size.toLong())
            ex.responseBody.use { it.write(r) }
        }
        servidor.start()
        try {
            val cliente = AnthropicOkHttpClient.builder()
                .apiKey("prueba")
                .baseUrl("http://127.0.0.1:${servidor.address.port}")
                .maxRetries(0)
                .build()
            val pantalla = PantallaFalsa(escena(1, emptyList()))
            val grabadora = Grabadora()
            val res = Agente(
                pantalla, cliente, pausaTrasAccionMs = 0,
                alActuar = { c, a -> grabadora.anotar(c, a) },
            ).ejecutar("Empieza la fase")

            assertTrue(res.exito)
            assertEquals("Fase empezada", res.resumen)
            assertEquals(3000, res.tokensEntrada)
            assertEquals(900, res.tokensCache)
            // La captura enviada es 576x1280; el móvil es 1080x2400 → escala 1.875
            assertEquals(listOf("tocar 540 1200"), pantalla.acciones)
            assertEquals(1, grabadora.cuantos())

            val m = ObjectMapper()
            val primero = m.readTree(cuerpos[0])
            assertEquals("claude-opus-5-5", primero["model"].asText())
            assertEquals("default", primero["fallbacks"].asText())
            assertEquals("medium", primero["output_config"]["effort"].asText())
            assertEquals(6, primero["tools"].size())
            assertTrue(primero["tools"].all { it["strict"].asBoolean() })
            assertEquals("image", primero["messages"][0]["content"][1]["type"].asText())
            assertTrue(cabeceras[0].contains("server-side-fallback-2026-07-01"))
            assertTrue(cabeceras[0].contains("context-management-2025-06-27"))
            // Segunda petición: historial completo + resultado de la herramienta con la captura nueva
            val segundo = m.readTree(cuerpos[1])
            val msgs = segundo["messages"]
            assertEquals(3, msgs.size())
            assertEquals("assistant", msgs[1]["role"].asText())
            val resultado = msgs[2]["content"][0]
            assertEquals("tool_result", resultado["type"].asText())
            assertEquals("tu_1", resultado["tool_use_id"].asText())
            assertEquals("image", resultado["content"][1]["type"].asText())
        } finally {
            servidor.stop(0)
        }
    }

    @Test
    fun `una rutina grabada se repite sin la API y se guarda en JSON`() {
        // Pantalla A: botón en (40,100) → lleva a B. Pantalla B: botón en (100,300) → vuelve a A.
        val a = escena(1, listOf(40 to 100))
        val b = escena(2, listOf(100 to 300))
        val pantalla = PantallaFalsa(a)
        val c0 = pantalla.capturar()
        // Centros de los botones en píxeles reales (gris 180x400 → real 1080x2400, factor 6)
        val tocarA = Accion("tocar", (40 + 10) * 6, (100 + 6) * 6, motivo = "Empezar")
        val tocarB = Accion("tocar", (100 + 10) * 6, (300 + 6) * 6, motivo = "OK")
        val g = Grabadora()
        g.anotar(c0, tocarA)
        pantalla.gris = b
        g.anotar(pantalla.capturar(), tocarB)
        val rutina = Rutina.deJson(g.rutina("Prueba", "Repetir").aJson())
        assertEquals(2, rutina.pasos.size)

        // Al repetir, la pantalla B sale un poco desplazada (5 px en gris = 30 px reales)
        pantalla.gris = a
        pantalla.acciones.clear()
        pantalla.alTocar = { x, _ ->
            pantalla.gris = if (pantalla.gris === a) escena(5, listOf(100 to 300), desplazamiento = 5) else a
        }
        val r = Reproductor(pantalla).ejecutar(rutina, OpcionesRepeticion(vueltas = 3, intervaloMs = 0, siAtasco = Atasco.PARAR))
        assertEquals("Hecho: 3 vueltas.", r)
        assertEquals(6, pantalla.acciones.size)
        assertEquals("tocar 300 636", pantalla.acciones[0])
        assertEquals("tocar 690 1836", pantalla.acciones[1])
    }

    @Test
    fun `si se atasca y se elige parar, para`() {
        val pantalla = PantallaFalsa(escena(1, listOf(40 to 100)))
        val g = Grabadora()
        g.anotar(pantalla.capturar(), Accion("tocar", 300, 636))
        val rutina = g.rutina("x", "y")
        pantalla.gris = escena(7, emptyList())
        var t = 0L
        val r = Reproductor(pantalla, reloj = { t += 5_000; t })
            .ejecutar(rutina, OpcionesRepeticion(intervaloMs = 0, atascoMs = 10_000, siAtasco = Atasco.PARAR))
        assertTrue(r.startsWith("Parado: no reconozco"), r)
        assertTrue(pantalla.acciones.isEmpty())
    }

    @Test
    fun `los gestos del usuario se convierten en acciones`() {
        assertEquals(Accion("tocar", 100, 200), Gestos.clasificar(100, 200, 104, 203, 120, 20))
        assertEquals(Accion("deslizar", 100, 200, 100, 200, 900), Gestos.clasificar(100, 200, 102, 201, 900, 20))
        assertEquals(Accion("deslizar", 100, 900, 100, 300, 350), Gestos.clasificar(100, 900, 100, 300, 350, 20))
    }
}
