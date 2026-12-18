package com.dokkanbot

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.dokkanbot.core.Agente
import com.dokkanbot.core.Grabadora
import com.dokkanbot.core.Pantalla
import com.dokkanbot.core.Parada
import com.dokkanbot.core.Registro
import com.dokkanbot.core.Reproductor
import com.dokkanbot.core.Resultado
import com.dokkanbot.core.Rutina
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Lanza y para el trabajo del bot en segundo plano. Lo comparten el panel flotante y la pantalla principal. */
object Motor {
    private val main = Handler(Looper.getMainLooper())
    private val parada = Parada()
    private val lineas = ArrayDeque<String>()
    private val oyentes = mutableSetOf<() -> Unit>()

    @Volatile
    private var hilo: Thread? = null

    @Volatile
    var pasoActual: Int = 0
        private set

    val ocupado: Boolean get() = hilo?.isAlive == true

    fun registro(): List<String> = synchronized(lineas) { lineas.toList() }

    fun escuchar(f: () -> Unit) = main.post { oyentes += f }
    fun dejarDeEscuchar(f: () -> Unit) = main.post { oyentes -= f }

    fun log(texto: String) {
        val hora = SimpleDateFormat("HH:mm:ss", Locale.ROOT).format(Date())
        synchronized(lineas) {
            lineas.addLast("$hora $texto")
            while (lineas.size > 300) lineas.removeFirst()
        }
        if (texto.startsWith("▶ ") || texto.startsWith("• ")) pasoActual++
        avisar()
    }

    private fun avisar() = main.post { oyentes.toList().forEach { it() } }

    fun parar() {
        if (ocupado) log("■ Parando…")
        parada.parar()
    }

    private fun lanzar(nombre: String, trabajo: () -> Unit): Boolean {
        if (ocupado) {
            log("Ya hay una tarea en marcha. Párala antes.")
            return false
        }
        if (BotService.instancia?.grabando == true) {
            log("Estás grabando una rutina. Guárdala o cancélala antes.")
            return false
        }
        parada.reiniciar()
        pasoActual = 0
        hilo = Thread({
            try {
                trabajo()
            } catch (e: Exception) {
                log("❌ Error: ${e.message ?: e.javaClass.simpleName}")
            } finally {
                avisar()
            }
        }, nombre).apply { start() }
        avisar()
        return true
    }

    private fun agente(ctx: Context, pantalla: Pantalla, grabadora: Grabadora? = null): Agente? {
        val a = Ajustes(ctx)
        if (a.claveApi.isBlank()) return null
        return Agente(
            pantalla = pantalla,
            cliente = Agente.cliente(a.claveApi, a.urlApi),
            modelo = a.modelo,
            esfuerzo = a.esfuerzo,
            maxPasos = a.maxPasos,
            registro = Registro { log(it) },
            parada = parada,
            alActuar = grabadora?.let { g -> { c, ac -> g.anotar(c, ac) } },
        )
    }

    private fun informar(ctx: Context, r: Resultado) {
        val coste = Ajustes(ctx).modelo.coste(r)
        log("${if (r.exito) "✅" else "⚠"} ${r.resumen}")
        log("   ${r.pasos} pasos · ~${"%.3f".format(coste)} $ aprox.")
    }

    /** Hace una tarea con Claude. Si [grabar], la guarda como rutina para repetirla gratis. */
    fun hacerTarea(ctx: Context, pantalla: Pantalla, tarea: String, grabar: Boolean): Boolean {
        val app = ctx.applicationContext
        val grabadora = if (grabar) Grabadora() else null
        val ag = agente(app, pantalla, grabadora)
        if (ag == null) {
            log("Falta la clave de la API de Claude. Ábrela en la app DokkanBot → Ajustes.")
            return false
        }
        Ajustes(app).ultimaTarea = tarea
        return lanzar("agente") {
            log("🚀 Tarea: $tarea")
            val r = ag.ejecutar(tarea)
            informar(app, r)
            if (grabadora != null) {
                if (r.exito && grabadora.cuantos() > 0) {
                    val f = Almacen(app).guardar(grabadora.rutina(tarea.take(60), tarea))
                    log("💾 Rutina guardada (${grabadora.cuantos()} pasos): ${f.nameWithoutExtension}")
                } else {
                    log("No guardo la rutina porque la tarea no terminó bien.")
                }
            }
        }
    }

    fun repetir(ctx: Context, pantalla: Pantalla, rutina: Rutina): Boolean {
        val app = ctx.applicationContext
        val opciones = Ajustes(app).opcionesRepeticion()
        val ayuda = agente(app, pantalla)?.let { ag -> { t: String -> ag.ejecutar(t).also { informar(app, it) } } }
        return lanzar("rutina") {
            val r = Reproductor(pantalla, Registro { log(it) }, parada, ayuda).ejecutar(rutina, opciones)
            log("🏁 $r")
        }
    }
}
