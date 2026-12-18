package com.dokkanbot

import android.content.Context
import com.dokkanbot.core.Atasco
import com.dokkanbot.core.ModeloClaude
import com.dokkanbot.core.OpcionesRepeticion
import com.dokkanbot.core.Rutina
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Ajustes guardados en el móvil (solo los ve esta app). */
class Ajustes(ctx: Context) {
    private val p = ctx.applicationContext.getSharedPreferences("ajustes", Context.MODE_PRIVATE)

    var claveApi: String
        get() = p.getString("clave", "") ?: ""
        set(v) = p.edit().putString("clave", v.trim()).apply()

    /** Solo para pruebas: dirección de un servidor falso en lugar de la API real. */
    val urlApi: String get() = p.getString("urlApi", "") ?: ""

    var modelo: ModeloClaude
        get() = runCatching { ModeloClaude.valueOf(p.getString("modelo", "OPUS")!!) }.getOrDefault(ModeloClaude.OPUS)
        set(v) = p.edit().putString("modelo", v.name).apply()

    var esfuerzo: String
        get() = p.getString("esfuerzo", "medium") ?: "medium"
        set(v) = p.edit().putString("esfuerzo", v).apply()

    var maxPasos: Int
        get() = p.getInt("maxPasos", 60)
        set(v) = p.edit().putInt("maxPasos", v.coerceIn(5, 500)).apply()

    var siAtasco: Atasco
        // Sin elegir nada: Claude si hay clave; si no, el punto fijo (gratis).
        get() = runCatching { Atasco.valueOf(p.getString("atasco", null)!!) }
            .getOrDefault(if (claveApi.isBlank()) Atasco.TOCAR_PUNTO else Atasco.CLAUDE)
        set(v) = p.edit().putString("atasco", v.name).apply()

    /** Punto que se toca en los combates si se elige esa opción (porcentaje de la pantalla). */
    var puntoXPct: Int
        get() = p.getInt("puntoX", 50)
        set(v) = p.edit().putInt("puntoX", v.coerceIn(0, 100)).apply()

    var puntoYPct: Int
        get() = p.getInt("puntoY", 55)
        set(v) = p.edit().putInt("puntoY", v.coerceIn(0, 100)).apply()

    var atascoSeg: Int
        get() = p.getInt("atascoSeg", 15)
        set(v) = p.edit().putInt("atascoSeg", v.coerceIn(3, 600)).apply()

    var ultimaTarea: String
        get() = p.getString("ultimaTarea", "") ?: ""
        set(v) = p.edit().putString("ultimaTarea", v).apply()

    var vueltas: Int
        get() = p.getInt("vueltas", 5)
        set(v) = p.edit().putInt("vueltas", v.coerceIn(1, 999)).apply()

    fun opcionesRepeticion() = OpcionesRepeticion(
        vueltas = vueltas,
        atascoMs = atascoSeg * 1000L,
        siAtasco = siAtasco,
        puntoX = puntoXPct / 100.0,
        puntoY = puntoYPct / 100.0,
    )
}

/** Rutinas grabadas, como archivos JSON dentro de la app. */
class Almacen(ctx: Context) {
    private val dir = File(ctx.applicationContext.filesDir, "rutinas").apply { mkdirs() }

    fun lista(): List<File> = dir.listFiles { f -> f.extension == "json" }?.sortedByDescending { it.lastModified() } ?: emptyList()

    fun cargar(f: File): Rutina = Rutina.deJson(f.readText())

    fun guardar(r: Rutina): File {
        val fecha = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date())
        val base = r.nombre.lowercase().replace(Regex("[^a-z0-9áéíóúñ]+"), "-").trim('-').take(40).ifEmpty { "rutina" }
        val f = File(dir, "$base-$fecha.json")
        f.writeText(r.aJson())
        return f
    }

    fun borrar(f: File) = f.delete()
}
