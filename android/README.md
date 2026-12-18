# 🐉 DokkanBot (app Android)

App para el móvil con un agente que **ve la pantalla y toca por ti** en Dragon Ball Z Dokkan Battle.
Todo funciona en el propio móvil: no hace falta PC, root ni ADB.

Hecha para **Android puro y actual**: compilada para **Android 17** (API 37), con diseño **Material 3 /
Material You** (toma los colores de tu fondo de pantalla, con modo claro y oscuro). Funciona desde Android 11.

## Cómo funciona

- **Ver y tocar:** usa el *servicio de accesibilidad* de Android (Android 11 o superior). Con él la app
  hace capturas de pantalla y envía toques y deslizamientos.
- **Pensar:** cada captura se envía a la API de Claude (Anthropic), que decide el siguiente toque.
  Así puede hacer tareas escritas con tus palabras: *"juega la fase que tengo seleccionada"*,
  *"recoge los regalos"*…
- **Grabar a mano (gratis, sin Claude):** en la burbuja, *Grabar a mano*. Juegas normal y una capa invisible
  apunta cada toque (con una captura de lo que había debajo) y se lo pasa al juego con un pequeño retraso.
  *◀ Atrás* graba el botón Atrás; *Guardar* crea la rutina. No necesita clave de API.
- **Repetir gratis (rutinas):** si marcas *Guardar como rutina*, la app apunta dónde tocó Claude y
  guarda un trocito de la pantalla alrededor de cada toque. Después repite la tarea buscando esos
  botones en la pantalla, **sin gastar API**. Si se atasca (p. ej. en un combate, que nunca sale igual),
  puede pedir ayuda a Claude, tocar un punto fijo o parar, según elijas.
- **Panel flotante:** una burbuja 🐉 encima del juego. Tócala para abrir el menú; mientras trabaja
  se pone roja y muestra el número de pasos: tócala para parar. No sale en las capturas.

## Instalar

1. Descarga `DokkanBot.apk` (en *Releases* del repositorio o en los artefactos de la acción
   "App DokkanBot (Android)") e instálalo. Android pedirá permiso para instalar apps de fuera de Play.
2. Abre DokkanBot → **Activar el servicio** → *Apps descargadas* → DokkanBot → activar.
   - En Android 13 o superior puede salir **«Ajuste restringido»**: ve a Ajustes → Apps → DokkanBot →
     menú ⋮ → **«Permitir ajustes restringidos»** y vuelve a activarlo.
3. (Opcional) Pega tu **clave de la API de Claude**. Sin clave puedes grabar a mano y repetir rutinas gratis.
   La API se paga por uso y es independiente de Claude Pro/Max. La clave se crea en
   <https://console.anthropic.com> → API Keys y se guarda solo en el móvil.
4. Recomendado: **Quitar límites de batería** (Info de la app → Batería → *Sin restricciones*), para que
   Android no cierre el servicio en sesiones largas.
5. Pulsa **Abrir Dokkan Battle** y toca la burbuja 🐉: *Grabar a mano* (gratis) o escribe una tarea para Claude.

## Cuánto cuesta

Cada paso envía una captura reducida (~1.000 tokens) más el historial (con caché, que lo abarata).
Orientativo: una tarea de 40 pasos cuesta unos céntimos con *Haiku 5.5*, y bastante más con *Opus 5.5*,
que es el más listo. El registro de la app muestra el coste aproximado de cada tarea. Las rutinas
guardadas no cuestan nada salvo cuando piden ayuda a Claude.

## Seguridad

- El agente tiene prohibido gastar **Dragon Stones**, invocar, comprar, vender o combinar cartas,
  o tocar ajustes de la cuenta, salvo que la tarea lo pida expresamente. Sus reglas están en
  `core/src/main/kotlin/com/dokkanbot/core/Conocimiento.kt`. Aun así, vigílalo las primeras veces.
- Solo actúa cuando le pides una tarea, y para al tocar la burbuja roja o **■ Parar**.
- **🔌 Apagar DokkanBot** (en la burbuja o en la app) para todo, quita la burbuja, desactiva el servicio
  de accesibilidad y cierra la app. Para volver a usarla hay que activar el servicio otra vez.
- ⚠️ Usar bots puede ir contra las condiciones de Bandai Namco y la cuenta podría ser sancionada. Bajo tu responsabilidad.

## Código

| Carpeta | Qué hay |
|---|---|
| `core/` | Lógica sin Android (se prueba en el PC): `Agente.kt` (bucle con Claude), `Rutina.kt` (grabar y repetir), `Imagen.kt` (buscar botones en la pantalla), `Conocimiento.kt` (lo que sabe del juego). Pruebas en `core/src/test`. |
| `app/` | La app: `BotService.kt` (accesibilidad: capturas y toques), `PanelFlotante.kt`, `MainActivity.kt` (ajustes), `Motor.kt` (lanza y para tareas). |

```bash
cd android
./gradlew :core:test           # pruebas
./gradlew :app:assembleDebug   # APK en app/build/outputs/apk/debug/
```

Necesita JDK 17+ y el SDK de Android (plataforma 37). Usa Gradle 9 y AGP 9 (que ya incluye Kotlin). Para publicar una versión: sube la etiqueta
`bot-vX.Y.Z` y GitHub deja el APK en *Releases*.

### Firma del APK (para poder actualizar sin desinstalar)

Android solo deja instalar una versión nueva encima si va firmada con la misma clave. La clave **no** está
en el repositorio (es público, y con ella cualquiera podría hacer una "actualización" falsa que heredase el
permiso de accesibilidad). Para que GitHub firme siempre igual, crea una clave una vez y guárdala como secreto:

```bash
keytool -genkeypair -keystore dokkanbot.keystore -alias dokkanbot -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=DokkanBot"
base64 -w0 dokkanbot.keystore   # Windows (PowerShell): [Convert]::ToBase64String([IO.File]::ReadAllBytes("dokkanbot.keystore"))
```

En GitHub → Settings → Secrets and variables → Actions, crea `DOKKANBOT_KEYSTORE_B64` (el texto en base64)
y `DOKKANBOT_KEYSTORE_PASSWORD` (la contraseña que elegiste). Guarda el `.keystore` en un sitio seguro.
