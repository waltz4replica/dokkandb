package com.dokkanbot.core

import com.anthropic.client.AnthropicClient
import com.anthropic.client.okhttp.AnthropicOkHttpClient
import com.anthropic.core.JsonValue
import com.anthropic.errors.AnthropicIoException
import com.anthropic.errors.AnthropicServiceException
import com.anthropic.errors.RateLimitException
import com.anthropic.errors.UnauthorizedException
import com.anthropic.models.beta.AnthropicBeta
import com.anthropic.models.beta.messages.BetaBase64ImageSource
import com.anthropic.models.beta.messages.BetaCacheControlEphemeral
import com.anthropic.models.beta.messages.BetaClearToolUses20250919Edit
import com.anthropic.models.beta.messages.BetaContentBlockParam
import com.anthropic.models.beta.messages.BetaContextManagementConfig
import com.anthropic.models.beta.messages.BetaImageBlockParam
import com.anthropic.models.beta.messages.BetaMessageParam
import com.anthropic.models.beta.messages.BetaOutputConfig
import com.anthropic.models.beta.messages.BetaStopReason
import com.anthropic.models.beta.messages.BetaTextBlockParam
import com.anthropic.models.beta.messages.BetaTool
import com.anthropic.models.beta.messages.BetaToolResultBlockParam
import com.anthropic.models.beta.messages.MessageCreateParams
import java.util.Base64

/** Una acción del agente, en píxeles reales de la pantalla. */
data class Accion(
    val tipo: String,          // tocar | deslizar | mantener | atras | esperar
    val x: Int = 0,
    val y: Int = 0,
    val x2: Int = 0,
    val y2: Int = 0,
    val ms: Long = 0,
    val motivo: String = "",
)

data class Resultado(
    val exito: Boolean,
    val resumen: String,
    val pasos: Int,
    val tokensEntrada: Long = 0,
    val tokensSalida: Long = 0,
    val tokensCache: Long = 0,
)

enum class ModeloClaude(val id: String, val nombre: String, val precioEntrada: Double, val precioSalida: Double) {
    OPUS("claude-opus-5-5", "Claude Opus 5.5 (el más listo)", 4.0, 20.0),
    SONNET("claude-sonnet-5-5", "Claude Sonnet 5.5 (equilibrado)", 2.0, 10.0),
    HAIKU("claude-haiku-5-5", "Claude Haiku 5.5 (el más barato)", 0.10, 0.50),
    ;

    /** Coste aproximado en dólares (las lecturas de caché cuestan una décima parte). */
    fun coste(r: Resultado): Double =
        (r.tokensEntrada * precioEntrada + r.tokensCache * precioEntrada * 0.1 + r.tokensSalida * precioSalida) / 1e6
}

/**
 * Agente que ve la pantalla y la toca para cumplir una tarea.
 * Bucle: captura → Claude elige una herramienta → se ejecuta → captura nueva → … hasta 'terminar'.
 */
class Agente(
    private val pantalla: Pantalla,
    private val cliente: AnthropicClient,
    private val modelo: ModeloClaude = ModeloClaude.OPUS,
    private val esfuerzo: String = "medium",
    private val maxPasos: Int = 60,
    private val pausaTrasAccionMs: Long = 1200,
    private val registro: Registro = Registro { println(it) },
    private val parada: Parada = Parada(),
    /** Se llama con la captura previa y la acción, antes de ejecutarla (sirve para grabar rutinas). */
    private val alActuar: ((Captura, Accion) -> Unit)? = null,
) {
    companion object {
        /** [urlBase] solo sirve para pruebas (un servidor falso); normalmente se deja vacío. */
        fun cliente(apiKey: String, urlBase: String = ""): AnthropicClient =
            AnthropicOkHttpClient.builder().apiKey(apiKey).apply { if (urlBase.isNotBlank()) baseUrl(urlBase) }.build()

        private fun herramienta(nombre: String, descripcion: String, props: Map<String, Any>, requeridos: List<String>): BetaTool {
            val todas = linkedMapOf<String, Any>("motivo" to mapOf("type" to "string", "description" to "Por qué haces esto (breve)."))
            todas.putAll(props)
            return BetaTool.builder()
                .name(nombre)
                .description(descripcion)
                .strict(true)
                .inputSchema(
                    BetaTool.InputSchema.builder()
                        .properties(JsonValue.from(todas))
                        .putAdditionalProperty("required", JsonValue.from(listOf("motivo") + requeridos))
                        .putAdditionalProperty("additionalProperties", JsonValue.from(false))
                        .build(),
                )
                .build()
        }

        private val ENTERO = mapOf("type" to "integer")

        val HERRAMIENTAS: List<BetaTool> = listOf(
            herramienta("tocar", "Toca un punto de la pantalla (coordenadas de la última captura).",
                mapOf("x" to ENTERO, "y" to ENTERO), listOf("x", "y")),
            herramienta("deslizar", "Desliza el dedo de (x1,y1) a (x2,y2). Sirve para desplazar listas o arrastrar.",
                mapOf("x1" to ENTERO, "y1" to ENTERO, "x2" to ENTERO, "y2" to ENTERO,
                    "ms" to mapOf("type" to "integer", "description" to "Duración en ms (100-3000).")),
                listOf("x1", "y1", "x2", "y2", "ms")),
            herramienta("mantener", "Mantiene pulsado un punto (p. ej. para ver detalles).",
                mapOf("x" to ENTERO, "y" to ENTERO), listOf("x", "y")),
            herramienta("atras", "Pulsa el botón Atrás de Android.", emptyMap(), emptyList()),
            herramienta("esperar", "Espera unos segundos (animaciones, cargas) y luego mira la pantalla.",
                mapOf("segundos" to mapOf("type" to "number", "description" to "Entre 0.5 y 30.")), listOf("segundos")),
            herramienta("terminar", "Termina la tarea. Úsalo cuando esté hecha o no se pueda continuar.",
                mapOf("exito" to mapOf("type" to "boolean"), "resumen" to mapOf("type" to "string")),
                listOf("exito", "resumen")),
        )

        fun bloqueImagen(c: Captura): BetaImageBlockParam = BetaImageBlockParam.builder()
            .source(
                BetaBase64ImageSource.builder()
                    .data(Base64.getEncoder().encodeToString(c.png))
                    .mediaType(BetaBase64ImageSource.MediaType.IMAGE_PNG)
                    .build(),
            )
            .build()
    }

    private fun peticion(mensajes: List<BetaMessageParam>): MessageCreateParams = MessageCreateParams.builder()
        .model(modelo.id)
        .maxTokens(8000)
        .systemOfBetaTextBlockParams(
            listOf(
                BetaTextBlockParam.builder()
                    .text(Conocimiento.SYSTEM_PROMPT)
                    .cacheControl(BetaCacheControlEphemeral.builder().build())
                    .build(),
            ),
        )
        .tools(HERRAMIENTAS.map { com.anthropic.models.beta.messages.BetaToolUnion.ofBetaTool(it) })
        .messages(mensajes)
        .outputConfig(BetaOutputConfig.builder().effort(BetaOutputConfig.Effort.of(esfuerzo)).build())
        // Si el modelo rechaza la petición, la API la reintenta con otro modelo.
        .addBeta(AnthropicBeta.SERVER_SIDE_FALLBACK_2026_07_01)
        .fallbacksDefault()
        // Borra capturas antiguas cuando la conversación crece mucho.
        .addBeta(AnthropicBeta.CONTEXT_MANAGEMENT_2025_06_27)
        .contextManagement(
            BetaContextManagementConfig.builder()
                .addEdit(BetaClearToolUses20250919Edit.builder().build())
                .build(),
        )
        .build()

    @Suppress("UNCHECKED_CAST")
    private fun leerArgs(v: JsonValue): Map<String, Any?> =
        (v.convert(Map::class.java) as? Map<String, Any?>) ?: emptyMap()

    private fun num(m: Map<String, Any?>, k: String): Double = (m[k] as? Number)?.toDouble() ?: 0.0

    /** Ejecuta una herramienta. Devuelve el texto para Claude. */
    private fun ejecutar(nombre: String, a: Map<String, Any?>, c: Captura): String {
        val motivo = a["motivo"]?.toString() ?: ""
        fun real(kx: String, ky: String) = c.pngAReal(num(a, kx).toInt(), num(a, ky).toInt())
        val accion = when (nombre) {
            "tocar" -> real("x", "y").let { Accion("tocar", it.first, it.second, motivo = motivo) }
            "mantener" -> real("x", "y").let { Accion("mantener", it.first, it.second, motivo = motivo) }
            "deslizar" -> {
                val (x1, y1) = real("x1", "y1")
                val (x2, y2) = real("x2", "y2")
                Accion("deslizar", x1, y1, x2, y2, num(a, "ms").toLong().coerceIn(100, 3000), motivo)
            }
            "atras" -> Accion("atras", motivo = motivo)
            "esperar" -> Accion("esperar", ms = (num(a, "segundos") * 1000).toLong().coerceIn(500, 30000), motivo = motivo)
            else -> return "Herramienta desconocida: $nombre"
        }
        alActuar?.invoke(c, accion)
        aplicar(pantalla, accion)
        parada.dormir(if (accion.tipo == "esperar") accion.ms else pausaTrasAccionMs)
        return if (accion.tipo == "esperar") "Esperé ${accion.ms / 1000.0} s." else "Hecho."
    }

    fun ejecutar(tarea: String): Resultado {
        var captura = pantalla.capturar()
        val mensajes = mutableListOf<BetaMessageParam>(
            BetaMessageParam.ofUserOfContentBlockParams(
                    listOf(
                        BetaContentBlockParam.ofText(BetaTextBlockParam.builder().text("Tarea: $tarea\n\nEsta es la pantalla ahora mismo.").build()),
                        BetaContentBlockParam.ofImage(bloqueImagen(captura)),
                    ),
                ),
        )
        var tin = 0L
        var tout = 0L
        var tcache = 0L
        var reintentos = 0

        var paso = 0
        while (paso < maxPasos) {
            paso++
            if (parada.activa) return Resultado(false, "Parado por el usuario.", paso - 1, tin, tout, tcache)

            val resp = try {
                cliente.beta().messages().create(peticion(mensajes))
            } catch (e: UnauthorizedException) {
                return Resultado(false, "La clave de la API de Claude no es válida.", paso - 1, tin, tout, tcache)
            } catch (e: RateLimitException) {
                registro.log("Límite de uso de la API: espero 20 s…")
                paso--
                if (++reintentos > 5) return Resultado(false, "La API sigue limitada; prueba más tarde.", paso, tin, tout, tcache)
                parada.dormir(20_000)
                continue
            } catch (e: AnthropicServiceException) {
                return Resultado(false, "Error de la API (${e.statusCode()}): ${e.message}", paso - 1, tin, tout, tcache)
            } catch (e: AnthropicIoException) {
                registro.log("Sin conexión con la API: reintento en 10 s…")
                paso--
                if (++reintentos > 5) return Resultado(false, "Sin conexión a internet.", paso, tin, tout, tcache)
                parada.dormir(10_000)
                continue
            }
            reintentos = 0
            tin += resp.usage().inputTokens()
            tout += resp.usage().outputTokens()
            tcache += resp.usage().cacheReadInputTokens().orElse(0L)
            mensajes.add(resp.toParam())

            if (resp.stopReason().orElse(null) == BetaStopReason.REFUSAL) {
                return Resultado(false, "El modelo se negó a seguir con la tarea.", paso, tin, tout, tcache)
            }

            resp.content().forEach { b ->
                b.text().ifPresent { t -> if (t.text().isNotBlank()) registro.log("🤖 ${t.text().trim()}") }
            }
            val usos = resp.content().mapNotNull { it.toolUse().orElse(null) }

            if (usos.isEmpty()) {
                val aviso = if (resp.stopReason().orElse(null) == BetaStopReason.MAX_TOKENS) {
                    "Te cortaste. Elige una sola acción."
                } else {
                    "Usa una herramienta (o 'terminar')."
                }
                captura = pantalla.capturar()
                mensajes.add(
                    BetaMessageParam.ofUserOfContentBlockParams(
                        listOf(
                            BetaContentBlockParam.ofText(BetaTextBlockParam.builder().text("$aviso Pantalla actual:").build()),
                            BetaContentBlockParam.ofImage(bloqueImagen(captura)),
                        ),
                    ),
                )
                continue
            }

            val resultados = mutableListOf<Pair<String, Pair<String, Boolean>>>()
            var fin: Resultado? = null
            for (uso in usos) {
                val args = leerArgs(uso._input())
                if (uso.name() == "terminar") {
                    fin = Resultado(args["exito"] == true, args["resumen"]?.toString() ?: "", paso, tin, tout, tcache)
                    resultados += uso.id() to ("Fin." to false)
                    continue
                }
                val vista = args.filterKeys { it != "motivo" }
                registro.log("▶ $paso: ${uso.name()} $vista — ${args["motivo"] ?: ""}")
                resultados += try {
                    uso.id() to (ejecutar(uso.name(), args, captura) to false)
                } catch (e: Exception) {
                    uso.id() to ("No se pudo ejecutar: ${e.message}" to true)
                }
            }

            // La captura nueva va con el último resultado, para que Claude vea el efecto.
            val nueva = if (fin == null) runCatching { pantalla.capturar() }.getOrNull() else null
            if (nueva != null) captura = nueva
            val bloques = resultados.mapIndexed { i, (id, r) ->
                val b = BetaToolResultBlockParam.builder().toolUseId(id).isError(r.second)
                if (i == resultados.lastIndex && nueva != null) {
                    b.contentOfBlocks(
                        listOf(
                            BetaToolResultBlockParam.Content.Block.ofText(BetaTextBlockParam.builder().text(r.first).build()),
                            BetaToolResultBlockParam.Content.Block.ofImage(bloqueImagen(nueva)),
                        ),
                    )
                } else {
                    b.content(r.first)
                }
                BetaContentBlockParam.ofToolResult(b.build())
            }
            mensajes.add(BetaMessageParam.ofUserOfContentBlockParams(bloques))
            if (fin != null) return fin
        }
        return Resultado(false, "Llegué al límite de $maxPasos pasos.", maxPasos, tin, tout, tcache)
    }
}

/** Ejecuta una acción en la pantalla (la usan el agente y el reproductor de rutinas). */
fun aplicar(p: Pantalla, a: Accion) {
    when (a.tipo) {
        "tocar" -> p.tocar(a.x, a.y)
        "mantener" -> p.mantener(a.x, a.y)
        "deslizar" -> p.deslizar(a.x, a.y, a.x2, a.y2, a.ms)
        "atras" -> p.atras()
        "esperar" -> Unit
    }
}
