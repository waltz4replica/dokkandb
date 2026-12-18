package com.dokkanbot

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import com.dokkanbot.core.Captura
import com.dokkanbot.core.Gris
import com.dokkanbot.core.Medidas
import com.dokkanbot.core.Pantalla
import android.app.ActivityManager
import android.os.Process
import java.io.ByteArrayOutputStream
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Una ventana flotante que se esconde durante capturas y toques. */
fun interface Ocultable {
    fun esconder(si: Boolean)
}

/**
 * Servicio de accesibilidad: es lo que permite a la app ver la pantalla (capturas) y tocarla
 * (gestos) sin root ni PC. También muestra el panel flotante encima del juego.
 */
class BotService : AccessibilityService() {

    companion object {
        @Volatile
        var instancia: BotService? = null
            private set
    }

    private val main = Handler(Looper.getMainLooper())
    private val ejecutor = Executors.newSingleThreadExecutor()
    private var panel: PanelFlotante? = null
    private var grabador: GrabadorManual? = null
    private val ocultables = CopyOnWriteArraySet<Ocultable>()
    val pantalla: Pantalla = PantallaAndroid()

    val grabando: Boolean get() = grabador != null

    fun registrar(o: Ocultable) = ocultables.add(o)
    fun olvidar(o: Ocultable) = ocultables.remove(o)

    override fun onServiceConnected() {
        instancia = this
        panel = PanelFlotante(this).also { registrar(it); it.mostrar() }
        Motor.log("Servicio activado. Toca la burbuja flotante para empezar.")
    }

    /** Graba una rutina con los toques del propio usuario (gratis, sin Claude). */
    fun empezarGrabacionManual() {
        if (Motor.ocupado || grabador != null) {
            Motor.log("Ya hay algo en marcha. Páralo antes.")
            return
        }
        panel?.pausar(true)
        grabador = GrabadorManual(this) {
            grabador = null
            panel?.pausar(false)
        }.also { it.empezar() }
    }

    /** Para todo, quita el panel, apaga el servicio y cierra la app por completo. */
    fun apagar() {
        Motor.parar()
        grabador?.cancelar()
        panel?.quitar()
        panel = null
        Motor.log("🔌 DokkanBot apagado.")
        getSystemService(ActivityManager::class.java).appTasks.forEach { runCatching { it.finishAndRemoveTask() } }
        disableSelf() // desactiva el servicio de accesibilidad (hay que volver a activarlo para usarlo)
        main.postDelayed({ Process.killProcess(Process.myPid()) }, 400)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    override fun onDestroy() {
        Motor.parar()
        grabador?.cancelar()
        panel?.quitar()
        panel = null
        instancia = null
        ejecutor.shutdownNow()
        super.onDestroy()
    }

    /** Ejecuta [bloque] con el panel escondido y sin recibir toques (para que no salga en capturas ni estorbe). */
    private fun <T> sinPanel(bloque: () -> T): T {
        enPrincipal { ocultables.forEach { it.esconder(true) } }
        Thread.sleep(90) // da tiempo a que se redibuje la pantalla
        try {
            return bloque()
        } finally {
            enPrincipal { ocultables.forEach { it.esconder(false) } }
        }
    }

    private fun enPrincipal(f: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            f()
            return
        }
        val l = CountDownLatch(1)
        main.post { try { f() } finally { l.countDown() } }
        l.await(2, TimeUnit.SECONDS)
    }

    private inner class PantallaAndroid : Pantalla {

        override fun capturar(): Captura = sinPanel {
            var bmp: Bitmap? = null
            var error = 0
            for (intento in 1..5) {
                val l = CountDownLatch(1)
                takeScreenshot(Display.DEFAULT_DISPLAY, ejecutor, object : TakeScreenshotCallback {
                    override fun onSuccess(r: ScreenshotResult) {
                        val hb = r.hardwareBuffer
                        bmp = Bitmap.wrapHardwareBuffer(hb, r.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false)
                        hb.close()
                        l.countDown()
                    }

                    override fun onFailure(code: Int) {
                        error = code
                        l.countDown()
                    }
                })
                l.await(5, TimeUnit.SECONDS)
                if (bmp != null) break
                Thread.sleep(400) // Android limita las capturas a unas pocas por segundo
            }
            val img = bmp ?: throw IllegalStateException("No se pudo capturar la pantalla (código $error)")
            procesar(img).also { img.recycle() }
        }

        private fun procesar(img: Bitmap): Captura {
            val (wp, hp) = Medidas.reducir(img.width, img.height, Medidas.LADO_LARGO_PNG)
            val peq = Bitmap.createScaledBitmap(img, wp, hp, true)
            val png = ByteArrayOutputStream().use { s -> peq.compress(Bitmap.CompressFormat.PNG, 100, s); s.toByteArray() }
            peq.recycle()

            val (wg, hg) = Medidas.reducir(img.width, img.height, Medidas.LADO_LARGO_GRIS)
            val mini = Bitmap.createScaledBitmap(img, wg, hg, true)
            val argb = IntArray(wg * hg)
            mini.getPixels(argb, 0, wg, 0, 0, wg, hg)
            mini.recycle()
            return Captura(img.width, img.height, png, wp, hp, Gris.deArgb(wg, hg, argb))
        }

        private fun gesto(path: Path, ms: Long) = sinPanel {
            val l = CountDownLatch(1)
            var ok = false
            val g = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(path, 0, ms.coerceAtLeast(1)))
                .build()
            main.post {
                val enviado = dispatchGesture(g, object : GestureResultCallback() {
                    override fun onCompleted(d: GestureDescription?) { ok = true; l.countDown() }
                    override fun onCancelled(d: GestureDescription?) { l.countDown() }
                }, null)
                if (!enviado) l.countDown()
            }
            l.await(ms + 3000, TimeUnit.MILLISECONDS)
            if (!ok) throw IllegalStateException("Android canceló el toque")
        }

        override fun tocar(x: Int, y: Int) =
            gesto(Path().apply { moveTo(x.toFloat(), y.toFloat()) }, 60)

        override fun mantener(x: Int, y: Int) =
            gesto(Path().apply { moveTo(x.toFloat(), y.toFloat()) }, 900)

        override fun deslizar(x1: Int, y1: Int, x2: Int, y2: Int, ms: Long) =
            gesto(Path().apply { moveTo(x1.toFloat(), y1.toFloat()); lineTo(x2.toFloat(), y2.toFloat()) }, ms)

        override fun atras() {
            enPrincipal { performGlobalAction(GLOBAL_ACTION_BACK) }
            Thread.sleep(150)
        }
    }
}
