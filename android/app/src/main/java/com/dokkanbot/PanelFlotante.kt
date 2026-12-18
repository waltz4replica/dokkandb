package com.dokkanbot

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.PixelFormat
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.LinearLayout
import android.widget.TextView
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
import com.google.android.material.chip.Chip
import com.google.android.material.color.DynamicColors
import com.google.android.material.color.MaterialColors
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.textfield.TextInputEditText
import kotlin.math.abs

/**
 * Panel que flota encima del juego: una burbuja que se abre en un menú (Material 3).
 * Usa una ventana de accesibilidad, así que no necesita el permiso de "mostrar sobre otras apps".
 */
@SuppressLint("ClickableViewAccessibility", "SetTextI18n", "InflateParams")
class PanelFlotante(private val servicio: BotService) : Ocultable {

    // Contexto con el tema de la app y los colores de Material You.
    private val ctx: Context = DynamicColors.wrapContextIfAvailable(ContextThemeWrapper(servicio, R.style.Theme_DokkanBot))
    private val wm = servicio.getSystemService(WindowManager::class.java)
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
        y = (160 * ctx.resources.displayMetrics.density).toInt()
    }

    private val raiz: View = LayoutInflater.from(ctx).inflate(R.layout.panel_flotante, null)
    private val burbuja: MaterialCardView = raiz.findViewById(R.id.burbuja)
    private val textoBurbuja: TextView = raiz.findViewById(R.id.textoBurbuja)
    private val menu: View = raiz.findViewById(R.id.menu)
    private val estado: TextView = raiz.findViewById(R.id.estado)
    private val tarea: TextInputEditText = raiz.findViewById(R.id.tarea)
    private val grabar: MaterialSwitch = raiz.findViewById(R.id.grabar)
    private val listaRutinas: LinearLayout = raiz.findViewById(R.id.listaRutinas)
    private val desplazable: View = raiz.findViewById(R.id.desplazable)
    private val contenidoMenu: View = raiz.findViewById(R.id.contenidoMenu)
    private var abierto = false
    private var puesto = false
    private var pausado = false
    private var confirmarApagado = false

    private val alCambiar: () -> Unit = { refrescar() }

    private fun color(attr: Int) = MaterialColors.getColor(ctx, attr, 0)

    init {
        arrastrable(burbuja) { if (Motor.ocupado) Motor.parar() else abrir(!abierto) }

        raiz.findViewById<MaterialButton>(R.id.btnCerrar).setOnClickListener { abrir(false) }
        tarea.setText(ajustes.ultimaTarea)
        tarea.setOnTouchListener { _, e ->
            if (e.action == MotionEvent.ACTION_DOWN) teclado(true)
            false
        }

        val rapidas = mapOf(
            R.id.chipFase to "Juega la fase que tengo seleccionada hasta terminarla (elige amigo, empieza, completa el tablero y los combates) y vuelve a la pantalla de elegir amigo.",
            R.id.chipRegalos to "Ve a la bandeja de regalos (Regalos/Presents) y recoge todos los regalos. No gastes piedras.",
            R.id.chipDialogos to "Pasa todos los diálogos y pantallas de recompensa que salgan hasta volver al menú.",
        )
        rapidas.forEach { (id, texto) -> raiz.findViewById<Chip>(id).setOnClickListener { tarea.setText(texto) } }

        raiz.findViewById<MaterialButton>(R.id.btnClaude).setOnClickListener { empezarTarea() }
        raiz.findViewById<MaterialButton>(R.id.btnRutinas).setOnClickListener {
            listaRutinas.visibility = if (listaRutinas.visibility == View.VISIBLE) View.GONE else View.VISIBLE
            refrescarRutinas()
            ajustarAltura()
        }
        raiz.findViewById<MaterialButton>(R.id.btnParar).setOnClickListener { Motor.parar() }
        raiz.findViewById<MaterialButton>(R.id.btnGrabarMano).setOnClickListener {
            abrir(false)
            servicio.empezarGrabacionManual()
        }
        // Apagar pide un segundo toque para confirmar (en una ventana flotante no hay diálogos).
        val apagar = raiz.findViewById<MaterialButton>(R.id.btnApagar)
        apagar.setOnClickListener {
            if (confirmarApagado) {
                servicio.apagar()
            } else {
                confirmarApagado = true
                apagar.text = "🔌  Toca otra vez para apagar y cerrar"
                apagar.postDelayed({
                    confirmarApagado = false
                    apagar.text = "🔌  Apagar DokkanBot"
                }, 4000)
            }
        }
    }

    /** Quita el panel de la vista mientras se graba a mano (para que no se grabe por error). */
    fun pausar(si: Boolean) {
        pausado = si
        esconder(si)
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
    override fun esconder(si: Boolean) {
        if (!puesto) return
        if (pausado && !si) return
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
        ajustarAltura()
    }

    /** Si el menú no cabe en la pantalla, limita su altura y se puede desplazar. */
    private fun ajustarAltura() {
        contenidoMenu.post {
            val max = (servicio.resources.displayMetrics.heightPixels * 0.72).toInt() - params.y.coerceAtLeast(0) / 2
            val lp = desplazable.layoutParams
            val deseada = if (contenidoMenu.height > max) max else android.view.ViewGroup.LayoutParams.WRAP_CONTENT
            if (lp.height != deseada) {
                lp.height = deseada
                desplazable.layoutParams = lp
            }
        }
    }

    /** El cuadro de texto necesita que la ventana pueda recibir el teclado; el resto del tiempo no. */
    private fun teclado(si: Boolean) {
        params.flags = if (si) {
            params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE.inv()
        } else {
            params.flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        }
        if (puesto) wm.updateViewLayout(raiz, params)
        if (!si) servicio.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(tarea.windowToken, 0)
    }

    private fun empezarTarea() {
        val t = tarea.text?.toString()?.trim().orEmpty()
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
        val nota = TextView(ctx).apply {
            setTextAppearance(com.google.android.material.R.style.TextAppearance_Material3_BodySmall)
            setTextColor(color(com.google.android.material.R.attr.colorOnSurfaceVariant))
            text = if (archivos.isEmpty()) {
                "No hay rutinas. Activa «Guardar como rutina» y haz una tarea con Claude."
            } else {
                "Vueltas: ${ajustes.vueltas} (se cambia en la app)"
            }
        }
        listaRutinas.addView(nota)
        archivos.take(8).forEach { f ->
            val b = MaterialButton(ctx, null, androidx.appcompat.R.attr.borderlessButtonStyle).apply {
                text = "▶  ${f.nameWithoutExtension}"
                isAllCaps = false
                textAlignment = View.TEXT_ALIGNMENT_VIEW_START
                maxLines = 2
                setOnClickListener {
                    val r = runCatching { almacen.cargar(f) }.getOrElse {
                        Motor.log("No pude leer la rutina: ${it.message}")
                        return@setOnClickListener
                    }
                    if (Motor.repetir(ctx, servicio.pantalla, r)) abrir(false)
                }
            }
            listaRutinas.addView(b)
        }
    }

    private fun refrescar() {
        val ocupado = Motor.ocupado
        textoBurbuja.text = if (ocupado) "■ ${Motor.pasoActual}" else "🐉"
        textoBurbuja.textSize = if (ocupado) 15f else 24f
        val (fondo, texto) = if (ocupado) {
            color(androidx.appcompat.R.attr.colorError) to color(com.google.android.material.R.attr.colorOnError)
        } else {
            color(com.google.android.material.R.attr.colorPrimaryContainer) to color(com.google.android.material.R.attr.colorOnPrimaryContainer)
        }
        burbuja.setCardBackgroundColor(ColorStateList.valueOf(fondo))
        textoBurbuja.setTextColor(texto)
        estado.text = Motor.registro().takeLast(4).joinToString("\n") { it.substringAfter(' ') }
    }

    /** Permite mover la burbuja arrastrándola; un toque corto ejecuta [alTocar]. */
    private fun arrastrable(v: View, alTocar: () -> Unit) {
        val umbral = 6 * ctx.resources.displayMetrics.density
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
                    if (abs(dx) > umbral || abs(dy) > umbral) movido = true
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
