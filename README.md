# DokkanDB (móvil)

App web instalable (PWA) para Android con la base de datos de **Dragon Ball Z Dokkan Battle**.
Se actualiza sola y funciona sin conexión. Publicada en https://waltz4replica.github.io/dokkandb/

## De dónde salen los datos

| Datos | Fuente | Quién lo actualiza | Archivo |
|---|---|---|---|
| Cartas LR / UR / SSR (con EZA, SEZA y transformaciones) | [DOKKAN.FYI](https://dokkan.fyi) — datos sacados del juego | GitHub, cada 3 h | `data/cards.json` |
| Noticias del juego | DOKKAN.FYI | GitHub, cada 3 h | `data/extra.json` |
| Banners, tier list y eventos activos | [DokkanStats](https://dokkanstats.com) | **Este PC**, cada 3 h y al iniciar sesión | `data/extra.json` |
| Fases, rivales y misiones de los eventos de desafío (Zona Roja, Supreme Magnificent Battle, Super Battle Road…) | DokkanStats | **Este PC**, cada 3 h (unas 80 páginas cada vez; cada rival se lee una sola vez) | `data/events/<id>.json` y `data/events/index.json` |

- DokkanStats bloquea los servidores de GitHub, por eso esa parte va desde el PC (tarea del PC: temporizador de systemd en Linux o tarea "DokkanDB - actualizar datos" en Windows). Si el PC está apagado, la app sigue mostrando los últimos datos subidos.
- Todas las fuentes permiten la lectura automática en su `robots.txt`. Se lee despacio (1 página por segundo).
- DokkanDB.com y dokkaninfo.com no se usan: la primera solo tiene una API privada y la segunda bloquea los programas automáticos.

## Cómo se mantienen las cartas al día

`scripts/build-cards.mjs` (lo ejecuta `.github/workflows/scrape.yml`):

- **Primera vez / `--full`:** recorre el listado de personajes de DOKKAN.FYI, lee la ficha (`.md`) de cada LR/UR/SSR y sus transformaciones, y toma las fechas de EZA/SEZA de su línea temporal. ~30 min.
- **Cada 3 horas:** mira las primeras páginas del listado y la línea temporal, lee solo las cartas nuevas o con EZA/SEZA nuevo, y repasa 60 cartas antiguas para recoger correcciones (todas cada 2-3 días).
- Si se corta a medias, guarda lo pendiente en `data/cards-state.json` y sigue en la siguiente ejecución.
- La app solo descarga `cards.json` cuando cambia `data/cards-meta.json`.

Para relanzar la carga completa: GitHub → Actions → "Actualizar cartas…" → *Run workflow* → marcar "Volver a leer todas las cartas".

## Versiones

Hay dos canales: **estable** (https://waltz4replica.github.io/dokkandb/, rama `main`) y **beta**
(https://waltz4replica.github.io/dokkandb/beta/, rama `beta`). Las versiones se publican con
`node scripts/release.mjs` (Linux y Windows); el plan completo (cuándo, cómo, comprobaciones y cómo volver atrás) está en
[RELEASING.md](RELEASING.md). El historial está en [CHANGELOG.md](CHANGELOG.md) y en
[Releases](https://github.com/waltz4replica/dokkandb/releases).

## Estructura

| Archivo | Qué hace |
|---|---|
| `index.html`, `css/app.css` | Interfaz |
| `js/app.js` | Pantallas y navegación. Para añadir una función nueva: crea una vista en `views`, añade su ruta en `ROUTES` y, si quieres, una pestaña en `index.html`. |
| `js/sync.js` | Sincronización en el móvil (cartas, banners, extra) |
| `js/wiki.js` | Foto de reserva de cada carta (la de la wiki), por si falla la principal |
| `js/effects.js`, `js/advice.js` | Leen la pasiva de cada carta: sus efectos («Qué hace») y la «Guía rápida» (pruebas en `tests/effects-check.mjs` y `tests/advice-check.mjs`) |
| `js/version.js` | Versión de la app y canal (estable o beta) |
| `js/db.js` | Base de datos local del móvil (IndexedDB) |
| `js/events.js` | Guía de eventos difíciles: lee los datos de cada rival (`data/events/`) y saca «Qué necesitas para ganar», misiones y habilidades en español (pruebas en `tests/events-check.mjs`) |
| `js/campaigns.js` | Grandes campañas del año (aniversario, GDC, TDC, Black Friday…): sus fechas de años anteriores, cuándo toca la próxima y si los banners o noticias ya la muestran (pruebas en `tests/campaigns-check.mjs`). Las fechas se revisan a mano cada año. |
| `js/power.js` | Cuánto pega y aguanta cada carta: estadísticas, pasiva (mejoras básicas, por orbe, las que se acumulan), reducción de daño, guardia, esquiva, críticos, ataques adicionales y súper ataque; y contra un jefe concreto, el daño que hace y recibe. Lo usan «Equipo para este combate» (fases) y «Completar» (pruebas en `tests/power-check.mjs`). |
| `js/teams.js` | Lógica del creador de equipos: habilidad de líder, links, rotación, sugerencias (pruebas en `tests/teams-check.mjs`) |
| `sw.js` | Modo sin conexión y caché de imágenes. Su `VERSION` la pone `scripts/release.mjs`. |
| `scripts/release.mjs`, `NEXT.md` | Publicar versiones (ver [RELEASING.md](RELEASING.md)) |
| `.github/workflows/deploy.yml` | Monta la web: estable en la raíz y beta en `/beta/` |
| `scripts/fyi.mjs` | Lector de DOKKAN.FYI (fichas, listado, línea temporal) |
| `scripts/build-cards.mjs` | Genera `data/cards.json` |
| `scripts/scrapers.mjs`, `scripts/scrape.mjs` | Tier list, eventos y noticias → `data/extra.json` |
| `scripts/scrape-events.mjs` | Fases, rivales y misiones de los eventos de desafío → `data/events/` (`MAX_PAGES=1000 node scripts/scrape-events.mjs` lo lee todo de una vez, ~10 min) |
| `scripts/update-from-pc.sh`, `scripts/install-task.sh` | Tarea de Linux (temporizador de systemd) que sube la tier list y los eventos |
| `scripts/update-from-pc.ps1`, `scripts/install-task.ps1` | Lo mismo como tarea de Windows |

Si una web cambia su diseño, el lector a corregir está en `scripts/fyi.mjs` o `scripts/scrapers.mjs`.

## Probar en el PC

```bash
npm start
```

Abre http://localhost:5173

Comprobaciones de los lectores (con páginas guardadas):

```bash
node tests/fyi-check.mjs <carpeta-con-paginas>
```

## Tarea que sube los datos desde el PC

Usa solo una de las dos, en el PC que esté encendido más a menudo. Antes: `gh auth login` y `gh auth setup-git`.

- **Linux:** `scripts/install-task.sh` (temporizador de systemd cada 3 h y al arrancar). Ver: `systemctl --user list-timers`. Quitar: `systemctl --user disable --now dokkandb-actualizar.timer`
- **Windows:** `powershell -ExecutionPolicy Bypass -File scripts\install-task.ps1`
- Registro: `logs/update.log`

App de fans, sin relación con Bandai Namco ni Akatsuki.
