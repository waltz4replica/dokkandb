package com.dokkanbot.core

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** Imagen en escala de grises (0-255), pequeña, para reconocer botones sin usar la API. */
class Gris(val ancho: Int, val alto: Int, val px: IntArray) {
    init {
        require(px.size == ancho * alto) { "Tamaño de píxeles incorrecto" }
    }

    operator fun get(x: Int, y: Int): Int = px[y * ancho + x]

    /** Recorta un trozo (se ajusta a los bordes). */
    fun recortar(x0: Int, y0: Int, w: Int, h: Int): Gris {
        val x = x0.coerceIn(0, ancho - 1)
        val y = y0.coerceIn(0, alto - 1)
        val ww = min(w, ancho - x)
        val hh = min(h, alto - y)
        val out = IntArray(ww * hh)
        for (j in 0 until hh) System.arraycopy(px, (y + j) * ancho + x, out, j * ww, ww)
        return Gris(ww, hh, out)
    }

    /** Desviación típica: los trozos casi lisos no sirven para reconocer nada. */
    fun desviacion(): Double {
        val media = px.average()
        return sqrt(px.sumOf { (it - media) * (it - media) } / px.size)
    }

    /** Cuánto se parecen dos imágenes del mismo tamaño (0 = iguales, 1 = opuestas). */
    fun diferencia(otra: Gris): Double {
        if (otra.ancho != ancho || otra.alto != alto) return 1.0
        var s = 0L
        for (i in px.indices) s += abs(px[i] - otra.px[i])
        return s / (255.0 * px.size)
    }

    fun aBytes(): ByteArray = ByteArray(px.size) { px[it].toByte() }

    companion object {
        fun deBytes(ancho: Int, alto: Int, b: ByteArray) = Gris(ancho, alto, IntArray(b.size) { b[it].toInt() and 0xFF })

        /** Desde píxeles ARGB (como los de un Bitmap de Android). */
        fun deArgb(ancho: Int, alto: Int, argb: IntArray) = Gris(ancho, alto, IntArray(argb.size) {
            val c = argb[it]
            ((c shr 16 and 0xFF) * 77 + (c shr 8 and 0xFF) * 150 + (c and 0xFF) * 29) shr 8
        })
    }
}

data class Encontrado(val x: Int, val y: Int, val puntuacion: Double)

object Buscador {
    /**
     * Busca `plantilla` en `pantalla` por correlación normalizada (como TM_CCOEFF_NORMED de OpenCV).
     * Devuelve la esquina superior izquierda de la mejor coincidencia.
     * Si se da (cx, cy, radio), solo busca la esquina dentro de ese entorno.
     */
    fun buscar(
        pantalla: Gris,
        plantilla: Gris,
        cx: Int? = null,
        cy: Int? = null,
        radio: Int = Int.MAX_VALUE,
    ): Encontrado? {
        val tw = plantilla.ancho
        val th = plantilla.alto
        if (tw > pantalla.ancho || th > pantalla.alto || tw < 2 || th < 2) return null
        val n = tw * th
        val tMedia = plantilla.px.average()
        val t = DoubleArray(n) { plantilla.px[it] - tMedia }
        val tNorma = sqrt(t.sumOf { it * it })
        if (tNorma < 1e-6) return null

        val x0 = if (cx == null) 0 else max(0, cx - radio)
        val y0 = if (cy == null) 0 else max(0, cy - radio)
        val x1 = if (cx == null) pantalla.ancho - tw else min(pantalla.ancho - tw, cx + radio)
        val y1 = if (cy == null) pantalla.alto - th else min(pantalla.alto - th, cy + radio)

        var mejor: Encontrado? = null
        val p = pantalla.px
        val pw = pantalla.ancho
        for (y in y0..y1) for (x in x0..x1) {
            var suma = 0.0
            var suma2 = 0.0
            var cruz = 0.0
            var k = 0
            for (j in 0 until th) {
                val fila = (y + j) * pw + x
                for (i in 0 until tw) {
                    val v = p[fila + i].toDouble()
                    suma += v
                    suma2 += v * v
                    cruz += v * t[k++]
                }
            }
            val varianza = suma2 - suma * suma / n
            if (varianza < 1e-6) continue
            val r = cruz / (sqrt(varianza) * tNorma)
            if (mejor == null || r > mejor.puntuacion) mejor = Encontrado(x, y, r)
        }
        return mejor
    }
}
