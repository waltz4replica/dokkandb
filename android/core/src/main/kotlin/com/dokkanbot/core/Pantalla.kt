package com.dokkanbot.core

/**
 * Una captura de pantalla ya preparada.
 * - [png]: la imagen reducida que se envía a Claude ([anchoPng] x [altoPng]).
 * - [gris]: una versión muy pequeña en grises para reconocer botones sin la API.
 * Las coordenadas que usa el bot hacia fuera son siempre píxeles REALES de la pantalla.
 */
class Captura(
    val anchoReal: Int,
    val altoReal: Int,
    val png: ByteArray,
    val anchoPng: Int,
    val altoPng: Int,
    val gris: Gris,
) {
    /** De coordenadas de la imagen enviada a Claude a píxeles reales. */
    fun pngAReal(x: Int, y: Int): Pair<Int, Int> = Pair(
        (x.coerceIn(0, anchoPng - 1) * anchoReal.toDouble() / anchoPng).toInt(),
        (y.coerceIn(0, altoPng - 1) * altoReal.toDouble() / altoPng).toInt(),
    )

    fun realAGris(x: Int, y: Int): Pair<Int, Int> = Pair(
        (x * gris.ancho.toDouble() / anchoReal).toInt().coerceIn(0, gris.ancho - 1),
        (y * gris.alto.toDouble() / altoReal).toInt().coerceIn(0, gris.alto - 1),
    )

    fun grisAReal(x: Int, y: Int): Pair<Int, Int> = Pair(
        (x * anchoReal.toDouble() / gris.ancho).toInt(),
        (y * altoReal.toDouble() / gris.alto).toInt(),
    )
}

/** Lo que el bot necesita del móvil: ver la pantalla y tocarla. En Android lo hace el servicio de accesibilidad. */
interface Pantalla {
    fun capturar(): Captura
    fun tocar(x: Int, y: Int)
    fun deslizar(x1: Int, y1: Int, x2: Int, y2: Int, ms: Long)
    fun mantener(x: Int, y: Int)
    fun atras()
}

/** Para avisar a la interfaz de lo que va pasando. */
fun interface Registro {
    fun log(texto: String)
}

/** Interruptor para parar el bot desde la interfaz. */
class Parada {
    @Volatile
    var activa = false
        private set
    private val lock = Object()

    fun parar() {
        activa = true
        synchronized(lock) { lock.notifyAll() }
    }

    fun reiniciar() {
        activa = false
    }

    /** Espera [ms] milisegundos o hasta que se pulse parar. */
    fun dormir(ms: Long) {
        if (ms <= 0) return
        val fin = System.currentTimeMillis() + ms
        synchronized(lock) {
            while (!activa) {
                val resta = fin - System.currentTimeMillis()
                if (resta <= 0) break
                lock.wait(resta)
            }
        }
    }
}

object Medidas {
    /** Lado largo de la imagen que se envía a Claude: ~950 tokens por captura en un móvil vertical. */
    const val LADO_LARGO_PNG = 1280

    /** Lado largo de la imagen en grises para reconocer botones. */
    const val LADO_LARGO_GRIS = 400

    fun reducir(ancho: Int, alto: Int, ladoLargo: Int): Pair<Int, Int> {
        val f = minOf(1.0, ladoLargo.toDouble() / maxOf(ancho, alto))
        return Pair(maxOf(1, Math.round(ancho * f).toInt()), maxOf(1, Math.round(alto * f).toInt()))
    }
}
