// Backup card pictures from the Dokkan Wiki (dbz-dokkanbattle.fandom.com). The cards' data and main
// pictures come from DOKKAN.FYI (data/cards.json); when a picture fails to load, the app tries the
// wiki's copy of the same card (see `data-fallback` in app.js).

export const WIKI = 'https://dbz-dokkanbattle.fandom.com';

/** URL of a wiki file (image), optionally resized. */
export function fileUrl(name, width) {
  if (!name) return '';
  const clean = name.replace(/^File:/i, '').trim().replace(/ /g, '_');
  return `${WIKI}/wiki/Special:FilePath/${encodeURIComponent(clean)}${width ? `?width=${width}` : ''}`;
}

/** The wiki's small picture of a card, from its image id (1034030…). */
export const cardThumb = (id) => (id ? fileUrl(`Card ${id} thumb.png`) : '');
