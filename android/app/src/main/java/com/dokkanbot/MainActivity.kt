package com.dokkanbot

import android.annotation.SuppressLint
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.view.LayoutInflater
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.dokkanbot.core.Atasco
import com.dokkanbot.core.ModeloClaude
import com.google.android.material.button.MaterialButton
import com.google.android.material.button.MaterialButtonToggleGroup
import com.google.android.material.chip.Chip
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.slider.Slider
import com.google.android.material.textfield.TextInputEditText

/** Pantalla principal: activar el servicio, clave de Claude, ajustes y rutinas guardadas. */
@SuppressLint("SetTextI18n")
class MainActivity : AppCompatActivity() {

    private lateinit var ajustes: Ajustes
    private lateinit var almacen: Almacen
    private val alCambiar: () -> Unit = { refrescarRegistro() }

    private fun <T : View> v(id: Int): T = findViewById(id)

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        ajustes = Ajustes(this)
        almacen = Almacen(this)

        // Pantalla de borde a borde: deja sitio a la barra de estado y a la de navegación.
        val contenido = v<View>(R.id.contenido)
        ViewCompat.setOnApplyWindowInsetsListener(v(R.id.raiz)) { _, ins ->
            val b = ins.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            contenido.updatePadding(top = b.top, bottom = b.bottom + (24 * resources.displayMetrics.density).toInt())
            ins
        }

        // 1. Servicio
        v<MaterialButton>(R.id.btnServicio).setOnClickListener {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
        v<MaterialButton>(R.id.btnInfoApp).setOnClickListener {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:$packageName".toUri()))
        }

        // 2. Claude
        val clave = v<TextInputEditText>(R.id.clave)
        clave.setText(ajustes.claveApi)
        v<MaterialButton>(R.id.btnGuardarClave).setOnClickListener {
            ajustes.claveApi = clave.text?.toString().orEmpty()
            clave.clearFocus()
            Toast.makeText(this, "Clave guardada", Toast.LENGTH_SHORT).show()
        }

        val modelos = mapOf(R.id.mOpus to ModeloClaude.OPUS, R.id.mSonnet to ModeloClaude.SONNET, R.id.mHaiku to ModeloClaude.HAIKU)
        val textoModelo = v<TextView>(R.id.textoModelo)
        segmentado(R.id.grupoModelo, modelos, ajustes.modelo) {
            ajustes.modelo = it
            textoModelo.text = it.nombre
        }
        textoModelo.text = ajustes.modelo.nombre

        segmentado(R.id.grupoEsfuerzo, mapOf(R.id.eLow to "low", R.id.eMedium to "medium", R.id.eHigh to "high"), ajustes.esfuerzo) {
            ajustes.esfuerzo = it
        }

        deslizador(R.id.sliderPasos, R.id.etiquetaPasos, ajustes.maxPasos, { "Máximo de pasos por tarea: $it" }) { ajustes.maxPasos = it }

        // 3. Rutinas
        deslizador(R.id.sliderVueltas, R.id.etiquetaVueltas, ajustes.vueltas, { "Vueltas al repetir: $it" }) { ajustes.vueltas = it }
        deslizador(R.id.sliderAtasco, R.id.etiquetaAtasco, ajustes.atascoSeg, { "Atasco si no reconoce nada en $it s" }) { ajustes.atascoSeg = it }

        val textoAtasco = v<TextView>(R.id.textoAtasco)
        val bloquePunto = v<View>(R.id.bloquePunto)
        fun explicarAtasco(a: Atasco) {
            textoAtasco.text = when (a) {
                Atasco.CLAUDE -> "Claude termina el combate o cierra el aviso y la rutina sigue (gasta API)."
                Atasco.TOCAR_PUNTO -> "Toca un punto fijo una y otra vez (gratis). Útil en combates fáciles."
                Atasco.PARAR -> "La rutina se detiene."
            }
            bloquePunto.visibility = if (a == Atasco.TOCAR_PUNTO) View.VISIBLE else View.GONE
        }
        segmentado(R.id.grupoAtasco, mapOf(R.id.aClaude to Atasco.CLAUDE, R.id.aPunto to Atasco.TOCAR_PUNTO, R.id.aParar to Atasco.PARAR), ajustes.siAtasco) {
            ajustes.siAtasco = it
            explicarAtasco(it)
        }
        explicarAtasco(ajustes.siAtasco)

        val etiquetaPunto = v<TextView>(R.id.etiquetaPunto)
        fun textoPunto() { etiquetaPunto.text = "Punto fijo: ${ajustes.puntoXPct}% horizontal · ${ajustes.puntoYPct}% vertical" }
        deslizador(R.id.sliderPuntoX, null, ajustes.puntoXPct, { "" }) { ajustes.puntoXPct = it; textoPunto() }
        deslizador(R.id.sliderPuntoY, null, ajustes.puntoYPct, { "" }) { ajustes.puntoYPct = it; textoPunto() }
        textoPunto()

        // 4. Jugar
        v<MaterialButton>(R.id.btnDokkan).setOnClickListener { abrirDokkan() }
        v<MaterialButton>(R.id.btnApagar).setOnClickListener {
            MaterialAlertDialogBuilder(this)
                .setTitle("¿Apagar DokkanBot?")
                .setMessage("Para cualquier tarea o grabación, quita la burbuja, desactiva el servicio de accesibilidad y cierra la app. Para volver a usarla tendrás que activar el servicio otra vez.")
                .setPositiveButton("Apagar") { _, _ ->
                    val s = BotService.instancia
                    if (s != null) s.apagar() else { Motor.parar(); finishAndRemoveTask() }
                }
                .setNegativeButton("Cancelar", null)
                .show()
        }
        v<MaterialButton>(R.id.btnBateria).setOnClickListener {
            // Para que Android no cierre el servicio en segundo plano durante sesiones largas.
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:$packageName".toUri()))
            Toast.makeText(this, "Batería → «Sin restricciones»", Toast.LENGTH_LONG).show()
        }
    }

    private fun <T> segmentado(grupo: Int, opciones: Map<Int, T>, actual: T, guardar: (T) -> Unit) {
        val g = v<MaterialButtonToggleGroup>(grupo)
        opciones.entries.firstOrNull { it.value == actual }?.let { g.check(it.key) }
        g.addOnButtonCheckedListener { _, id, marcado -> if (marcado) opciones[id]?.let(guardar) }
    }

    private fun deslizador(id: Int, etiqueta: Int?, valor: Int, texto: (Int) -> String, guardar: (Int) -> Unit) {
        val s = v<Slider>(id)
        val e = etiqueta?.let { v<TextView>(it) }
        s.value = valor.toFloat().coerceIn(s.valueFrom, s.valueTo).let { x ->
            s.valueFrom + Math.round((x - s.valueFrom) / s.stepSize.coerceAtLeast(1f)) * s.stepSize.coerceAtLeast(1f)
        }
        e?.text = texto(s.value.toInt())
        s.addOnChangeListener { _, x, _ ->
            e?.text = texto(x.toInt())
            guardar(x.toInt())
        }
    }

    override fun onResume() {
        super.onResume()
        val activo = BotService.instancia != null
        v<Chip>(R.id.estadoServicio).text = if (activo) "✅  Activo" else "⛔  Desactivado"
        v<MaterialButton>(R.id.btnServicio).text = if (activo) "Ajustes de accesibilidad" else "Activar el servicio"
        refrescarRutinas()
        Motor.escuchar(alCambiar)
        refrescarRegistro()
    }

    override fun onPause() {
        Motor.dejarDeEscuchar(alCambiar)
        super.onPause()
    }

    private fun refrescarRegistro() {
        v<TextView>(R.id.registro).text = Motor.registro().takeLast(40).joinToString("\n").ifEmpty { "(vacío)" }
    }

    private fun refrescarRutinas() {
        val lista = v<LinearLayout>(R.id.listaRutinas)
        lista.removeAllViews()
        val archivos = almacen.lista()
        if (archivos.isEmpty()) {
            lista.addView(TextView(this).apply {
                text = "Todavía no hay rutinas guardadas."
                setTextAppearance(com.google.android.material.R.style.TextAppearance_Material3_BodySmall)
            })
        }
        val inflador = LayoutInflater.from(this)
        archivos.forEach { f ->
            val fila = inflador.inflate(R.layout.fila_rutina, lista, false)
            val pasos = runCatching { almacen.cargar(f).pasos.size }.getOrDefault(0)
            fila.findViewById<TextView>(R.id.nombreRutina).text = f.nameWithoutExtension
            fila.findViewById<TextView>(R.id.detalleRutina).text = "$pasos pasos"
            fila.findViewById<MaterialButton>(R.id.btnBorrar).setOnClickListener {
                MaterialAlertDialogBuilder(this)
                    .setTitle("¿Borrar la rutina?")
                    .setMessage(f.nameWithoutExtension)
                    .setPositiveButton("Borrar") { _, _ -> almacen.borrar(f); refrescarRutinas() }
                    .setNegativeButton("Cancelar", null)
                    .show()
            }
            lista.addView(fila)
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
