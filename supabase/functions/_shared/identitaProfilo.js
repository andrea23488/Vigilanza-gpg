const SEGNAPOSTO = new Set([
  'anonimo', 'anonima', 'utente', 'collega', 'nome', 'cognome', 'test', 'unknown',
  'sconosciuto', 'sconosciuta', 'nessuno', 'nessuna', 'null', 'undefined', 'n/a',
]);

export const CODICE_PROFILO_INCOMPLETO = 'PROFILO_INCOMPLETO';

export function normalizzaNomeProfilo(valore) {
  return typeof valore === 'string' ? valore.normalize('NFC').trim().replace(/\s+/gu, ' ') : '';
}

export function nomeProfiloValido(valore) {
  const nome = normalizzaNomeProfilo(valore);
  return nome.length <= 80 && !SEGNAPOSTO.has(nome.toLowerCase())
    && /^\p{L}[\p{L}\p{M}]*(?:[ '’.-]\p{L}[\p{L}\p{M}]*)*\.?$/u.test(nome);
}

export function nomeCompletoProfilo(profilo) {
  return nomeProfiloValido(profilo?.nome) && nomeProfiloValido(profilo?.cognome)
    ? [profilo.nome, profilo.cognome].map(normalizzaNomeProfilo).join(' ')
    : '';
}
