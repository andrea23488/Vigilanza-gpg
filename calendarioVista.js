// Geometria e gesti della griglia approvata, senza logica di turni o salvataggi.
export function celleMeseCalendario(anno, mese) {
  const count = new Date(anno, mese + 1, 0).getDate();
  const offset = (new Date(anno, mese, 1).getDay() + 6) % 7;
  const length = Math.ceil((count + offset) / 7) * 7;
  return Array.from({ length }, (_, i) => i >= offset && i < offset + count ? i - offset + 1 : null);
}
export function trascinamentoCalendario(dx, dy) {
  return Math.abs(dx) >= 18 && Math.abs(dx) > Math.abs(dy) * 1.5;
}
export function swipeCalendario(dx, dy) {
  return Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx < 0 ? 1 : -1) : 0;
}

// Il campo storico “Sede / indirizzo del servizio” è condiviso da editor e Turni rapidi.
// In griglia mostriamo solo la parte nominale, se distinguibile dal testo libero.
export function nomePostazioneCalendario(turno) {
  if (turno?.tipo !== 'turno' || typeof turno.indirizzo_servizio !== 'string') return '';

  const nome = turno.indirizzo_servizio.trim().split(/[,;·\r\n]|\s+[–—-]\s+/u)[0].trim();
  if (!nome) return '';

  const strada = /(?:^|\s)(?:via|viale|piazza|piazzale|corso|vicolo|largo|strada|contrada|traversa|lungomare|borgo|località|frazione|v\.le|p\.zza|p\.le|c\.so|s\.[ps]\.?)(?:\s|$)/iu;
  const identificativo = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|\b(?:postazione|posto|sede|id|uuid)\s*[_:#-]\s*[\w-]+|\b(?:id|uuid)\s+[\w-]+|\b[0-9a-f]{16,}\b|\b\d{5,}\b|https?:\/\/|www\.|@/iu;
  const civico = /(?:^|\s)\d{1,4}(?:\s*\/\s*[a-z\d]+)?(?:\s|$)/iu;
  if (strada.test(nome) || identificativo.test(nome) || civico.test(nome) || !/\p{L}/u.test(nome)) return '';

  return nome.replace(/\s+/gu, ' ');
}
