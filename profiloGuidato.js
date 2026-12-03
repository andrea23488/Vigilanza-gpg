import { nomeProfiloValido, normalizzaNomeProfilo } from './supabase/functions/_shared/identitaProfilo';

export const RUOLI_PROFILO = ['Guardia Particolare Giurata', 'Operatore Fiduciario'];
const testiFacoltativi = ['ruolo', 'azienda', 'sede', 'codice_gpg'];
const testo = valore => typeof valore === 'string' ? valore.trim() : '';

export function codiceRichiestoNelProfilo(ruolo) {
  return /\bgpg\b|guardia particolare giurata/iu.test(ruolo || '');
}

export function percentualeProfilo(profilo) {
  const campi = [nomeProfiloValido(profilo?.nome), nomeProfiloValido(profilo?.cognome),
    ...['ruolo', 'azienda', 'sede', 'foto_url'].map(campo => Boolean(testo(profilo?.[campo])))];
  if (codiceRichiestoNelProfilo(profilo?.ruolo)) campi.push(Boolean(testo(profilo?.codice_gpg)));
  return Math.round(100 * campi.filter(Boolean).length / campi.length);
}

export function avviaConfigurazioneProfilo(metadata) {
  return metadata?.configurazione_profilo_v1 === true;
}

export function bozzaProfiloGuidato(profilo, metadata) {
  const bozza = {};
  for (const campo of ['nome', 'cognome']) {
    const valore = nomeProfiloValido(profilo?.[campo]) ? profilo[campo] : metadata?.[campo];
    bozza[campo] = nomeProfiloValido(valore) ? normalizzaNomeProfilo(valore) : '';
  }
  for (const campo of testiFacoltativi) bozza[campo] = testo(profilo?.[campo]);
  return bozza;
}

export function modificheProfiloGuidato(bozza, salvato, iniziale, campiModificati) {
  const nome = normalizzaNomeProfilo(bozza.nome);
  const cognome = normalizzaNomeProfilo(bozza.cognome);
  if (!nomeProfiloValido(nome) || !nomeProfiloValido(cognome)) {
    throw new Error('Inserisci un nome e un cognome validi.');
  }

  const modifiche = { nome, cognome };
  for (const campo of testiFacoltativi) {
    const valore = testo(bozza[campo]);
    if (campiModificati.has(campo) || (iniziale && !salvato?.[campo] && valore)) modifiche[campo] = valore;
  }
  return modifiche;
}
