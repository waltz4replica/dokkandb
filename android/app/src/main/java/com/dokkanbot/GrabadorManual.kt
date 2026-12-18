package com.dokkanbot

import android.annotation.SuppressLint
import android.graphics.PixelFormat
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.TextView
import com.dokkanbot.core.Accion
import com.dokkanbot.core.Gestos
import com.dokkanbot.core.Grabadora
import com.dokkanbot.core.aplicar
import com.google.android.material.button.MaterialButton
import com.google.android.material.color.DynamicColors
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs

/**
 * Grabación manual (gratis): una capa invisible cubre la pantalla y recoge cada toque del usuario.
 * Para cada toque: hace una captura (el juego aún no ha recibido el toque, así que se ve la pantalla
 * de antes), apunta el trozo de pantalla donde tocó y le pasa el toque al juego.
 */
@SuppressLint("ClickableViewAccessibility", "InflateParams", "SetTextI18n")
class GrabadorManual(
    private val servicio: BotService,
    private val alTerminar: () -> Unit,
) {
    private val ctx = DynamicColors.wrapContextIfAvailable(ContextThemeWrapper(servicio, R.style.Theme_DokkanBot))
    private val wm = servicio.getSystemService(WindowManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val trabajo = Executors.newSingleThreadExecutor()
    private val grabadora = Grabadora()
    private val densidad = ctx.resources.displayMetrics.density

    @Volatile
    private var ocupado = false
    private var activo = false

    // Capa invisible a pantalla completa que recibe los toques
    private val capa = View(ctx)
    private val paramsCapa = WindowManager.LayoutParams(
        WindowManager.LayoutParams.MATCH_PARENT,
        WindowManager.LayoutParams.MATCH_PARENT,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
        PixelFormat.TRANSLUCENT,
    ).apply {
        layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
    }

    // Barra con el contador y los botones (encima de la capa)
    private val barra: View = LayoutInflater.from(ctx).inflate(R.layout.barra_grabacion, null)
    private val texto: TextView = barra.findViewById(R.id.textoGrabando)
    private val paramsBarra = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        y = (40 * densidad).toInt()
    }

    private fun ocultarVentana(v: View, p: WindowManager.LayoutParams, si: Boolean) {
        if (!activo) return
        v.visibility = if (si) View.INVISIBLE else View.VISIBLE
        p.flags = if (si) p.flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        else p.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE.inv()
        wm.updateViewLayout(v, p)
    }

    private val ocultable = Ocultable { si ->
        ocultarVentana(capa, paramsCapa, si)
        ocultarVentana(barra, paramsBarra, si)
    }

    fun empezar() {
        wm.addView(capa, paramsCapa)
        wm.addView(barra, paramsBarra)
        activo = true
        servicio.registrar(ocultable)
        escucharToques()
        barra.findViewById<MaterialButton>(R.id.btnGrabAtras).setOnClickListener {
            registrar(Accion("atras", motivo = "Atrás"))
        }
        barra.findViewById<MaterialButton>(R.id.btnGrabGuardar).setOnClickListener { guardar() }
        barra.findViewById<MaterialButton>(R.id.btnGrabCancelar).setOnClickListener {
            Motor.log("Grabación cancelada.")
            cancelar()
        }
        moverBarra()
        Motor.log("⏺ Grabando: juega normal. Cada toque se apunta y llega al juego con un pequeño retraso.")
        actualizar()
    }

    /** Recoge un gesto completo (bajar el dedo → levantarlo) y lo convierte en acción. */
    private fun escucharToques() {
        var x0 = 0f
        var y0 = 0f
        var t0 = 0L
        capa.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    x0 = e.rawX; y0 = e.rawY; t0 = SystemClock.uptimeMillis()
                }
                MotionEvent.ACTION_UP -> {
                    val n = grabadora.cuantos() + 1
                    val a = Gestos.clasificar(
                        x0.toInt(), y0.toInt(), e.rawX.toInt(), e.rawY.toInt(),
                        SystemClock.uptimeMillis() - t0, (12 * densidad).toInt(), "Toque $n",
                    )
                    registrar(a)
                }
            }
            true
        }
    }

    private fun registrar(a: Accion) {
        if (ocupado) return // aún se está pasando el toque anterior al juego
        ocupado = true
        actualizar()
        trabajo.execute {
            try {
                val c = servicio.pantalla.capturar()
                grabadora.anotar(c, a)
                aplicar(servicio.pantalla, a)
            } catch (e: Exception) {
                Motor.log("No pude grabar ese toque: ${e.message}")
            } finally {
                ocupado = false
                main.post { actualizar() }
            }
        }
    }

    private fun actualizar() {
        texto.text = if (ocupado) "⏳ ${grabadora.cuantos()}" else "⏺ ${grabadora.cuantos()}"
    }

    private fun guardar() {
        if (ocupado) return
        if (grabadora.cuantos() == 0) {
            Motor.log("No hay toques grabados.")
            cancelar()
            return
        }
        val fecha = SimpleDateFormat("dd-MM HH:mm", Locale.ROOT).format(Date())
        val r = grabadora.rutina("Manual $fecha", "Repetir lo mismo que hizo el usuario en esta rutina grabada a mano")
        val f = Almacen(ctx).guardar(r)
        Motor.log("💾 Rutina guardada (${grabadora.cuantos()} pasos): ${f.nameWithoutExtension}")
        cancelar()
    }

    fun cancelar() {
        if (!activo) return
        servicio.olvidar(ocultable)
        activo = false
        runCatching { wm.removeView(capa) }
        runCatching { wm.removeView(barra) }
        trabajo.shutdown()
        alTerminar()
    }

    /** Arrastrar el contador mueve la barra, por si tapa algún botón del juego. */
    private fun moverBarra() {
        var ry = 0f
        var py = 0
        texto.setOnTouchListener { _, e ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> { ry = e.rawY; py = paramsBarra.y }
                MotionEvent.ACTION_MOVE -> {
                    val dy = e.rawY - ry
                    if (abs(dy) > 4 * densidad) {
                        paramsBarra.y = (py + dy.toInt()).coerceAtLeast(0)
                        wm.updateViewLayout(barra, paramsBarra)
                    }
                }
            }
            true
        }
    }
}
