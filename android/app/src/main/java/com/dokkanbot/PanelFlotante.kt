package com.dokkanbot

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.math.abs

/**
 * Panel que flota encima del juego: una bola pequeña que se abre en un menú.
 * Usa una ventana de accesibilidad, así que no necesita el permiso de "mostrar sobre otras apps".
 */
@SuppressLint("ClickableViewAccessibility", "SetTextI18n")
class PanelFlotante(private val servicio: BotService) {

    private val ctx: Context = servicio
    private val wm = ctx.getSystemService(WindowManager::class.java)
    private val ajustes = Ajustes(ctx)
    private val almacen = Almacen(ctx)

    private val params = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.TOP or Gravity.START
        x = 0
        y = dp(160)
    }

    private val raiz = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
    private val bola = TextView(ctx)
    private val menu = LinearLayout(ctx)
    private val estado = TextView(ctx)
    private val tarea = EditText(ctx)
    private val grabar = CheckBox(ctx)
    private val listaRutinas = LinearLayout(ctx)
    private var abierto = false
    private var puesto = false

    private val alCambiar: () -> Unit = { refrescar() }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), ctx.resources.displayMetrics).toInt()

    private fun fondo(color: Int, radio: Int) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radio).toFloat()
    }

    private fun boton(texto: String, accion: () -> Unit) = Button(ctx).apply {
        text = texto
        isAllCaps = false
        textSize = 14f
        setOnClickListener { accion() }
    }

    init {
        // --- Bola (panel cerrado) ---
        bola.apply {
            text = "🐉"
            textSize = 22f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            background = fondo(Color.argb(220, 255, 122, 0), 28)
            layoutParams = LinearLayout.LayoutParams(dp(56), dp(56))
        }
        arrastrable(bola) {
            if (Motor.ocupado) Motor.parar() else abrir(!abierto)
        }

        // --- Menú (panel abierto) ---
        menu.apply {
            orientation = LinearLayout.VERTICAL
            background = fondo(Color.argb(235, 25, 25, 35), 16)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(dp(280), ViewGroup.LayoutParams.WRAP_CONTENT)
            visibility = View.GONE
        }
        val titulo = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        titulo.addView(TextView(ctx).apply {
            text = "DokkanBot"
            setTextColor(Color.rgb(255, 170, 60))
            textSize = 17f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        titulo.addView(boton("✕") { abrir(false) })
        menu.addView(titulo)

        estado.apply {
            setTextColor(Color.rgb(220, 220, 220))
            textSize = 12f
            maxLines = 5
        }
        menu.addView(estado)

        tarea.apply {
            hint = "¿Qué quieres que haga?"
            setText(ajustes.ultimaTarea)
            setTextColor(Color.WHITE)
            setHintTextColor(Color.GRAY)
            textSize = 14f
            minLines = 2
            maxLines = 4
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            setOnTouchListener { _, e ->
                if (e.action == MotionEvent.ACTION_DOWN) teclado(true)
                false
            }
        }
        menu.addView(tarea)

        // Tareas rápidas: rellenan el cuadro de texto
        val rapidas = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        listOf(
            "Fase" to "Juega la fase que tengo seleccionada hasta terminarla (elige amigo, empieza, completa el tablero y los combates) y vuelve a la pantalla de elegir amigo.",
            "Regalos" to "Ve a la bandeja de regalos (Regalos/Presents) y recoge todos los regalos. No gastes piedras.",
            "Diálogos" to "Pasa todos los diálogos y pantallas de recompensa que salgan hasta volver al menú.",
        ).chunked(3).forEach { fila ->
            val f = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
            fila.forEach { (nombre, texto) ->
                f.addView(boton(nombre) { tarea.setText(texto) }.apply {
                    textSize = 12f
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
            }
            rapidas.addView(f)
        }
        menu.addView(rapidas)

        grabar.apply {
            text = "Guardar como rutina (para repetirla gratis)"
            setTextColor(Color.rgb(220, 220, 220))
            textSize = 13f
        }
        menu.addView(grabar)

        menu.addView(boton("▶ Hacerlo con Claude") { empezarTarea() })
        menu.addView(boton("🔁 Repetir una rutina…") {
            listaRutinas.visibility = if (listaRutinas.visibility == View.VISIBLE) View.GONE else View.VISIBLE
            refrescarRutinas()
        })
        listaRutinas.apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        menu.addView(ScrollView(ctx).apply {
            addView(listaRutinas)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        })
        menu.addView(boton("■ Parar") { Motor.parar() })

        raiz.addView(bola)
        raiz.addView(menu)
    }

    fun mostrar() {
        if (puesto) return
        wm.addView(raiz, params)
        puesto = true
        Motor.escuchar(alCambiar)
        refrescar()
    }

    fun quitar() {
        Motor.dejarDeEscuchar(alCambiar)
        if (puesto) runCatching { wm.removeView(raiz) }
        puesto = false
    }

    /** Esconde el panel durante capturas y toques para que no salga en la imagen ni intercepte el dedo. */
    fun esconder(si: Boolean) {
        if (!puesto) return
        raiz.visibility = if (si) View.INVISIBLE else View.VISIBLE
        params.flags = if (si) {
            params.flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        } else {
            params.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE.inv()
        }
        wm.updateViewLayout(raiz, params)
    }

    private fun abrir(si: Boolean) {
        abierto = si
        menu.visibility = if (si) View.VISIBLE else View.GONE
        if (!si) teclado(false)
        refrescar()
    }

    /** El cuadro de texto necesita que la ventana pueda recibir el teclado; el resto del tiempo no. */
    private fun teclado(si: Boolean) {
        params.flags = if (si) {
            params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv()
        } else {
            params.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        }
        if (puesto) wm.updateViewLayout(raiz, params)
        if (!si) ctx.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(tarea.windowToken, 0)
    }

    private fun empezarTarea() {
        val t = tarea.text.toString().trim()
        if (t.isEmpty()) {
            Motor.log("Escribe primero qué quieres que haga.")
            return
        }
        teclado(false)
        if (Motor.hacerTarea(ctx, servicio.pantalla, t, grabar.isChecked)) abrir(false)
    }

    private fun refrescarRutinas() {
        listaRutinas.removeAllViews()
        val archivos = almacen.lista()
        if (archivos.isEmpty()) {
            listaRutinas.addView(TextView(ctx).apply {
                text = "No hay rutinas. Marca «Guardar como rutina» y haz una tarea con Claude."
                setTextColor(Color.LTGRAY)
                textSize = 12f
            })
            return
        }
        listaRutinas.addView(TextView(ctx).apply {
            text = "Vueltas: ${ajustes.vueltas} (cámbialo en la app)"
            setTextColor(Color.LTGRAY)
            textSize = 12f
        })
        archivos.take(8).forEach { f ->
            listaRutinas.addView(boton("▶ ${f.nameWithoutExtension}") {
                val r = runCatching { almacen.cargar(f) }.getOrElse {
                    Motor.log("No pude leer la rutina: ${it.message}")
                    return@boton
                }
                if (Motor.repetir(ctx, servicio.pantalla, r)) abrir(false)
            }.apply { textSize = 12f })
        }
    }

    private fun refrescar() {
        val ocupado = Motor.ocupado
        bola.text = if (ocupado) "■${Motor.pasoActual}" else "🐉"
        bola.textSize = if (ocupado) 15f else 22f
        bola.background = fondo(if (ocupado) Color.argb(230, 200, 30, 30) else Color.argb(220, 255, 122, 0), 28)
        estado.text = Motor.registro().takeLast(5).joinToString("\n") { it.substringAfter(' ') }
    }

    /** Permite mover la bola arrastrándola; un toque corto ejecuta [alTocar]. */
    private fun arrastrable(v: View, alTocar: () -> Unit) {
        var x0 = 0f
        var y0 = 0f
        var px = 0
        var py = 0
        var movido = false
        v.setOnTouchListener { _, e ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> {
                    x0 = e.rawX; y0 = e.rawY; px = params.x; py = params.y; movido = false
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = e.rawX - x0
                    val dy = e.rawY - y0
                    if (abs(dx) > dp(6) || abs(dy) > dp(6)) movido = true
                    if (movido) {
                        params.x = px + dx.toInt()
                        params.y = py + dy.toInt()
                        wm.updateViewLayout(raiz, params)
                    }
                }
                MotionEvent.ACTION_UP -> if (!movido) alTocar()
            }
            true
        }
    }
}
