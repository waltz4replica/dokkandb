package com.dokkanbot

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.dokkanbot.core.Atasco
import com.dokkanbot.core.ModeloClaude

/** Pantalla principal: activar el servicio, clave de Claude, ajustes y rutinas guardadas. */
@SuppressLint("SetTextI18n")
class MainActivity : Activity() {

    private lateinit var ajustes: Ajustes
    private lateinit var almacen: Almacen
    private lateinit var estadoServicio: TextView
    private lateinit var botonServicio: Button
    private lateinit var rutinas: LinearLayout
    private lateinit var registro: TextView
    private val alCambiar: () -> Unit = { refrescarRegistro() }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun LinearLayout.titulo(t: String) = addView(TextView(context).apply {
        text = t
        textSize = 18f
        setTypeface(typeface, Typeface.BOLD)
        setPadding(0, dp(18), 0, dp(4))
    })

    private fun LinearLayout.texto(t: String, tam: Float = 14f) = TextView(context).apply {
        text = t
        textSize = tam
    }.also { addView(it) }

    private fun LinearLayout.boton(t: String, f: () -> Unit) = Button(context).apply {
        text = t
        isAllCaps = false
        setOnClickListener { f() }
    }.also { addView(it) }

    private fun LinearLayout.numero(etiqueta: String, valor: Int, guardar: (Int) -> Unit) {
        val fila = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
        fila.addView(TextView(context).apply {
            text = etiqueta
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        fila.addView(EditText(context).apply {
            setText(valor.toString())
            inputType = InputType.TYPE_CLASS_NUMBER
            minEms = 3
            setOnFocusChangeListener { _, foco -> if (!foco) text.toString().toIntOrNull()?.let(guardar) }
        })
        addView(fila)
    }

    private fun <T> LinearLayout.opciones(valores: List<Pair<T, String>>, actual: T, guardar: (T) -> Unit) {
        val g = RadioGroup(context)
        valores.forEachIndexed { i, (v, t) ->
            g.addView(RadioButton(context).apply {
                id = View.generateViewId()
                text = t
                isChecked = v == actual
                setOnClickListener { guardar(v) }
            })
        }
        addView(g)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ajustes = Ajustes(this)
        almacen = Almacen(this)

        val c = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(18), dp(18), dp(40))
        }
        setContentView(ScrollView(this).apply { addView(c); fitsSystemWindows = true })

        c.addView(TextView(this).apply {
            text = "🐉 DokkanBot"
            textSize = 26f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.rgb(255, 122, 0))
        })
        c.texto("Un agente que ve tu pantalla y toca por ti en Dokkan Battle. Todo funciona en el móvil.")

        // 1. Servicio
        c.titulo("1. Activar el servicio")
        estadoServicio = c.texto("")
        botonServicio = c.boton("Abrir ajustes de accesibilidad") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
        c.texto(
            "En Accesibilidad → Apps descargadas → DokkanBot → actívalo.\n" +
                "Si sale «Ajuste restringido» (Android 13 o más): Ajustes → Apps → DokkanBot → menú ⋮ " +
                "→ «Permitir ajustes restringidos», y vuelve a intentarlo.",
            12f,
        )
        c.boton("Ver la app en Ajustes (para «ajustes restringidos»)") {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }

        // 2. Claude
        c.titulo("2. Clave de Claude")
        c.texto("Crea una clave en console.anthropic.com → API Keys y pégala aquí. Se guarda solo en este móvil.", 12f)
        val clave = EditText(this).apply {
            hint = "sk-ant-…"
            setText(ajustes.claveApi)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        c.addView(clave)
        c.boton("Guardar clave") {
            ajustes.claveApi = clave.text.toString()
            Toast.makeText(this, "Clave guardada", Toast.LENGTH_SHORT).show()
        }
        c.texto("Modelo", 13f)
        c.opciones(ModeloClaude.entries.map { it to it.nombre }, ajustes.modelo) { ajustes.modelo = it }
        c.texto("Cuánto piensa antes de cada toque", 13f)
        c.opciones(
            listOf("low" to "Poco (más rápido y barato)", "medium" to "Normal", "high" to "Mucho (más lento)"),
            ajustes.esfuerzo,
        ) { ajustes.esfuerzo = it }
        c.numero("Máximo de pasos por tarea", ajustes.maxPasos) { ajustes.maxPasos = it }

        // 3. Rutinas
        c.titulo("3. Rutinas (repetir gratis)")
        c.texto(
            "Marca «Guardar como rutina» al pedir una tarea. La app recuerda dónde tocó Claude y luego " +
                "la repite reconociendo esos botones, sin gastar API.",
            12f,
        )
        c.numero("Vueltas al repetir", ajustes.vueltas) { ajustes.vueltas = it }
        c.numero("Segundos sin reconocer nada = atasco", ajustes.atascoSeg) { ajustes.atascoSeg = it }
        c.texto("Si se atasca (por ejemplo, en un combate):", 13f)
        c.opciones(
            listOf(
                Atasco.CLAUDE to "Pedir ayuda a Claude (gasta API)",
                Atasco.TOCAR_PUNTO to "Tocar un punto fijo (gratis; útil en combates fáciles)",
                Atasco.PARAR to "Parar",
            ),
            ajustes.siAtasco,
        ) { ajustes.siAtasco = it }
        c.numero("Punto fijo: % horizontal", ajustes.puntoXPct) { ajustes.puntoXPct = it }
        c.numero("Punto fijo: % vertical", ajustes.puntoYPct) { ajustes.puntoYPct = it }
        rutinas = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        c.addView(rutinas)

        // 4. Jugar
        c.titulo("4. Jugar")
        c.boton("Abrir Dokkan Battle") { abrirDokkan() }
        c.texto("Dentro del juego, toca la bola naranja 🐉 para pedir una tarea. Mientras trabaja, la bola se pone roja: tócala para parar.", 12f)

        c.titulo("Registro")
        registro = c.texto("", 12f).apply { setTextIsSelectable(true) }

        c.titulo("Aviso")
        c.texto(
            "Usar bots puede ir contra las condiciones de Bandai Namco y tu cuenta podría ser sancionada. " +
                "Úsalo bajo tu responsabilidad. El bot tiene prohibido gastar Dragon Stones, invocar o vender cartas " +
                "salvo que se lo pidas expresamente, pero vigílalo las primeras veces.",
            12f,
        )
    }

    override fun onResume() {
        super.onResume()
        val activo = BotService.instancia != null
        estadoServicio.text = if (activo) "✅ Servicio activo" else "❌ Servicio desactivado"
        estadoServicio.setTextColor(if (activo) Color.rgb(30, 150, 60) else Color.rgb(200, 40, 40))
        botonServicio.text = if (activo) "Ajustes de accesibilidad" else "Activar el servicio"
        refrescarRutinas()
        Motor.escuchar(alCambiar)
        refrescarRegistro()
    }

    override fun onPause() {
        Motor.dejarDeEscuchar(alCambiar)
        currentFocus?.clearFocus() // guarda los números que se estén editando
        super.onPause()
    }

    private fun refrescarRegistro() {
        registro.text = Motor.registro().takeLast(40).joinToString("\n").ifEmpty { "(vacío)" }
    }

    private fun refrescarRutinas() {
        rutinas.removeAllViews()
        val lista = almacen.lista()
        if (lista.isEmpty()) {
            rutinas.addView(TextView(this).apply { text = "Todavía no hay rutinas guardadas."; textSize = 12f })
        }
        lista.forEach { f ->
            val fila = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            val pasos = runCatching { almacen.cargar(f).pasos.size }.getOrDefault(0)
            fila.addView(TextView(this).apply {
                text = "${f.nameWithoutExtension} ($pasos pasos)"
                textSize = 13f
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            fila.addView(Button(this).apply {
                text = "Borrar"
                isAllCaps = false
                setOnClickListener {
                    AlertDialog.Builder(this@MainActivity)
                        .setMessage("¿Borrar la rutina «${f.nameWithoutExtension}»?")
                        .setPositiveButton("Borrar") { _, _ -> almacen.borrar(f); refrescarRutinas() }
                        .setNegativeButton("Cancelar", null)
                        .show()
                }
            })
            rutinas.addView(fila)
        }
    }

    private fun abrirDokkan() {
        val paquetes = listOf("com.bandainamcogames.dbzdokkanww", "jp.co.bandainamcogames.BNGI0211")
        for (p in paquetes) {
            val i = packageManager.getLaunchIntentForPackage(p) ?: continue
            startActivity(i)
            return
        }
        Toast.makeText(this, "No encuentro Dokkan Battle instalado", Toast.LENGTH_LONG).show()
    }
}
