package com.dokkanbot.core

import com.fasterxml.jackson.databind.ObjectMapper
import java.util.Base64
import kotlin.math.roundToInt

/**
 * Rutinas: Claude hace la tarea una vez y la app la graba. Después se repite sin usar la API:
 * de cada toque se guarda un trozo de la pantalla alrededor del dedo ("parche") y, al repetir,
 * se espera a ver ese trozo en la pantalla para volver a tocarlo.
 */
class Paso(
    val accion: Accion,
    val parche: Gris?,      // trozo de pantalla (en la imagen en grises) donde se tocó
    val px: Int,            // esquina del parche en la imagen en grises
    val py: Int,
    val anchoGris: Int,     // tamaño de la imagen en grises al grabar
    val altoGris: Int,
)

class Rutina(val nombre: String, val tarea: String, val pasos: List<Paso>) {
    fun aJson(): String {
        val m = ObjectMapper()
        val raiz = m.createObjectNode()
        raiz.put("version", 1)
        raiz.put("nombre", nombre)
        raiz.put("tarea", tarea)
        val arr = raiz.putArray("pasos")
        for (p in pasos) {
            val o = arr.addObject()
            val a = p.accion
            o.put("tipo", a.tipo); o.put("x", a.x); o.put("y", a.y); o.put("x2", a.x2); o.put("y2", a.y2)
            o.put("ms", a.ms); o.put("motivo", a.motivo)
            o.put("px", p.px); o.put("py", p.py); o.put("anchoGris", p.anchoGris); o.put("altoGris", p.altoGris)
            p.parche?.let {
                o.put("pw", it.ancho); o.put("ph", it.alto)
                o.put("parche", Base64.getEncoder().encodeToString(it.aBytes()))
            }
        }
        return m.writerWithDefaultPrettyPrinter().writeValueAsString(raiz)
    }

    companion object {
        fun deJson(texto: String): Rutina {
            val raiz = ObjectMapper().readTree(texto)
            val pasos = raiz.path("pasos").map { o ->
                val parche = if (o.has("parche")) {
                    Gris.deBytes(o["pw"].asInt(), o["ph"].asInt(), Base64.getDecoder().decode(o["parche"].asText()))
                } else {
                    null
                }
                Paso(
                    Accion(
                        o["tipo"].asText(), o.path("x").asInt(), o.path("y").asInt(), o.path("x2").asInt(),
                        o.path("y2").asInt(), o.path("ms").asLong(), o.path("motivo").asText(""),
                    ),
                    parche, o.path("px").asInt(), o.path("py").asInt(), o.path("anchoGris").asInt(1), o.path("altoGris").asInt(1),
                )
            }
            return Rutina(raiz.path("nombre").asText("Rutina"), raiz.path("tarea").asText(""), pasos)
        }
    }
}

/** Convierte un toque del usuario (inicio, fin y duración) en una acción. */
object Gestos {
    fun clasificar(x0: Int, y0: Int, x1: Int, y1: Int, ms: Long, umbralPx: Int, motivo: String = ""): Accion {
        val dx = (x1 - x0).toDouble()
        val dy = (y1 - y0).toDouble()
        val quieto = Math.hypot(dx, dy) < umbralPx
        return when {
            quieto && ms < 500 -> Accion("tocar", x0, y0, motivo = motivo)
            // Mantener pulsado = deslizar sin moverse, con la misma duración que hizo el usuario
            quieto -> Accion("deslizar", x0, y0, x0, y0, ms.coerceIn(500, 3000), motivo)
            else -> Accion("deslizar", x0, y0, x1, y1, ms.coerceIn(100, 3000), motivo)
        }
    }
}

/** Va guardando lo que hace el agente (o el usuario, en la grabación manual) para convertirlo en rutina. */
class Grabadora(private val ladoParche: Int = 28) {
    private val pasos = mutableListOf<Paso>()

    fun anotar(c: Captura, a: Accion) {
        if (a.tipo == "esperar") {
            pasos += Paso(a, null, 0, 0, c.gris.ancho, c.gris.alto)
            return
        }
        if (a.tipo == "atras") {
            pasos += Paso(a, null, 0, 0, c.gris.ancho, c.gris.alto)
            return
        }
        val (gx, gy) = c.realAGris(a.x, a.y)
        var lado = ladoParche
        var parche: Gris
        var x0: Int
        var y0: Int
        // Si el trozo es casi liso (fondo), se agranda para que tenga algo reconocible.
        while (true) {
            x0 = (gx - lado / 2).coerceIn(0, maxOf(0, c.gris.ancho - lado))
            y0 = (gy - lado / 2).coerceIn(0, maxOf(0, c.gris.alto - lado))
            parche = c.gris.recortar(x0, y0, lado, lado)
            if (parche.desviacion() >= 8.0 || lado >= ladoParche * 2) break
            lado += ladoParche / 2
        }
        pasos += Paso(a, if (parche.desviacion() >= 5.0) parche else null, x0, y0, c.gris.ancho, c.gris.alto)
    }

    fun cuantos() = pasos.size

    fun rutina(nombre: String, tarea: String) = Rutina(nombre, tarea, pasos.toList())
}

enum class Atasco(val texto: String) {
    CLAUDE("Preguntar a Claude"),
    TOCAR_PUNTO("Tocar el punto de combate"),
    PARAR("Parar"),
}

class OpcionesRepeticion(
    val vueltas: Int = 5,
    val umbral: Double = 0.88,
    val intervaloMs: Long = 900,
    /** Sin reconocer nada durante este tiempo se considera atasco. */
    val atascoMs: Long = 15_000,
    val siAtasco: Atasco = Atasco.CLAUDE,
    /** Punto a tocar durante los combates (fracción del ancho y alto de la pantalla). */
    val puntoX: Double = 0.5,
    val puntoY: Double = 0.55,
    /** Tiempo máximo seguido sin reconocer nada antes de rendirse. */
    val atascoMaximoMs: Long = 8 * 60_000,
    /** Cuánto puede haberse movido un botón respecto a la grabación (en la imagen en grises). */
    val radio: Int = 40,
)

/** Repite una rutina grabada. */
class Reproductor(
    private val pantalla: Pantalla,
    private val registro: Registro = Registro { println(it) },
    private val parada: Parada = Parada(),
    /** Lanza el agente de Claude con una tarea; null si no hay clave de API. */
    private val agente: ((String) -> Resultado)? = null,
    private val reloj: () -> Long = System::currentTimeMillis,
) {
    fun ejecutar(r: Rutina, o: OpcionesRepeticion): String {
        if (r.pasos.isEmpty()) return "La rutina está vacía."
        var idx = 0
        var vuelta = 0
        var ultimoAvance = reloj()
        var puedeCiego = true   // un paso sin parche se ejecuta justo después del anterior
        registro.log("🔁 «${r.nombre}»: ${r.pasos.size} pasos, ${o.vueltas} vueltas")

        while (!parada.activa) {
            val c = pantalla.capturar()

            val paso = r.pasos[idx]
            val elegido: Pair<Int, Encontrado?>? = if (paso.parche == null && puedeCiego) {
                idx to null
            } else {
                buscarSiguiente(r, idx, c, o)
            }

            if (elegido != null) {
                val (k, e) = elegido
                val p = r.pasos[k]
                val a = desplazar(p, e, c)
                registro.log("• ${k + 1}/${r.pasos.size} ${a.tipo}${if (e != null) " (%.2f)".format(e.puntuacion) else ""} ${a.motivo}")
                aplicar(pantalla, a)
                parada.dormir(if (a.tipo == "esperar") a.ms.coerceAtMost(10_000) else o.intervaloMs)
                ultimoAvance = reloj()
                puedeCiego = true
                idx = k + 1
                if (idx >= r.pasos.size) {
                    vuelta++
                    registro.log("✔ Vuelta $vuelta/${o.vueltas}")
                    if (vuelta >= o.vueltas) return "Hecho: $vuelta vueltas."
                    idx = 0
                }
                continue
            }
            puedeCiego = false

            val quieto = reloj() - ultimoAvance
            if (quieto > o.atascoMaximoMs) return "Parado: llevo demasiado tiempo sin reconocer la pantalla."
            if (quieto > o.atascoMs) {
                when (o.siAtasco) {
                    Atasco.PARAR -> return "Parado: no reconozco la pantalla (paso ${idx + 1})."
                    Atasco.TOCAR_PUNTO -> {
                        val x = (c.anchoReal * o.puntoX).roundToInt()
                        val y = (c.altoReal * o.puntoY).roundToInt()
                        pantalla.tocar(x, y)
                    }
                    Atasco.CLAUDE -> {
                        val ag = agente ?: return "Atascado y no hay clave de Claude. Elige «Punto fijo» en «Si se atasca» o añade una clave."
                        val siguiente = r.pasos.drop(idx).firstOrNull { it.accion.motivo.isNotBlank() }?.accion?.motivo ?: ""
                        registro.log("⚠ Atascado en el paso ${idx + 1}: pido ayuda a Claude")
                        val res = ag(
                            "Estoy repitiendo esta tarea: «${r.tarea}». La repetición automática se ha atascado. " +
                                "Haz lo necesario (por ejemplo, terminar el combate o cerrar avisos) hasta llegar al " +
                                "punto en que el siguiente paso sería: «$siguiente». No hagas ese paso: llama a 'terminar' en cuanto lo veas.",
                        )
                        registro.log("Claude: ${res.resumen}")
                        if (!res.exito) return "Parado: Claude no pudo desatascarlo."
                        ultimoAvance = reloj()
                    }
                }
            }
            parada.dormir(o.intervaloMs)
        }
        return "Parado por el usuario tras $vuelta vueltas."
    }

    /** Busca el primer paso reconocible desde idx en adelante (los combates pueden saltarse). */
    private fun buscarSiguiente(r: Rutina, idx: Int, c: Captura, o: OpcionesRepeticion): Pair<Int, Encontrado>? {
        for (k in idx until r.pasos.size) {
            val p = r.pasos[k]
            val parche = p.parche ?: continue
            val fx = c.gris.ancho.toDouble() / p.anchoGris
            val fy = c.gris.alto.toDouble() / p.altoGris
            val e = Buscador.buscar(c.gris, parche, (p.px * fx).roundToInt(), (p.py * fy).roundToInt(), o.radio) ?: continue
            if (e.puntuacion >= o.umbral) return k to e
        }
        return null
    }

    /** Ajusta la acción si el botón aparece un poco movido respecto a la grabación. */
    private fun desplazar(p: Paso, e: Encontrado?, c: Captura): Accion {
        if (e == null) return p.accion
        val fx = c.gris.ancho.toDouble() / p.anchoGris
        val fy = c.gris.alto.toDouble() / p.altoGris
        val (dx, dy) = c.grisAReal(e.x - (p.px * fx).roundToInt(), e.y - (p.py * fy).roundToInt())
        val a = p.accion
        return a.copy(x = a.x + dx, y = a.y + dy, x2 = a.x2 + dx, y2 = a.y2 + dy)
    }
}
