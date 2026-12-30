# Próxima versión
<!-- Novedades que están en la beta y todavía no en la versión estable.
Escríbelas como lista ("- ..."). Al pasar la beta a estable (release.mjs stable --from-beta)
pasan a CHANGELOG.md y este archivo se vacía. Ver RELEASING.md. -->
- **🛡 Guía de eventos difíciles** (Zona Roja, Supreme Magnificent Battle, Super Battle Road y demás eventos de desafío):
  - En **Eventos**, los que tienen guía llevan un 🛡 y se abren dentro de la app (botón «🛡 Con guía» para verlos todos).
  - Cada evento muestra sus **fases** con el rival, la dificultad, un resumen («2 formas · hasta 8 ataques · −70% daño») y las Dragon Stones de sus misiones.
  - En cada fase, **«Qué necesitas para ganar»**, sacado de los datos del rival: qué tipo le pega más y cuál evitar, a qué es inmune (y qué cartas no sirven por eso), si anula la esquiva, cuánto daño reduce, cuántas veces ataca, si anula los golpes flojos, si se hace más fuerte con los turnos o los golpes… Cada consejo lleva el efecto que ayuda (Reduce el daño, Guardia, Acumula ATK…): al tocarlo salen las cartas que lo tienen.
  - **Misiones de la fase** en español, con sus Dragon Stones. Las que piden una categoría tienen el botón **«Montar equipo»**, que monta el mejor equipo de esa categoría con tus cartas.
  - **Rivales:** cada forma con su vida, ATK, DEF, reducción de daño, ataques por turno, inmunidades, habilidades (en español), cuánto pega su súper ataque y qué hace cada turno.
  - Solo salen las fases de dificultad **Super 2 o más** (y solo esas dificultades): los eventos que no tienen ninguna no llevan guía.
  - Los datos salen de DokkanStats y los va leyendo el PC poco a poco: alguna fase puede tardar en tener datos.
