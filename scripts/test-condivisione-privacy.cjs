const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function caricaModulo(percorso, nomi, dipendenze = {}) {
  let sorgente = fs.readFileSync(percorso, 'utf8')
    .replace(/^import .*?;\n/gms, '')
    .replaceAll('export async function ', 'async function ')
    .replaceAll('export function ', 'function ')
    .replaceAll('export const ', 'const ');
  sorgente += `\nmodule.exports = { ${nomi.join(', ')} };`;
  const sandbox = {
    module: { exports: {} }, exports: {}, console, Set, Map, Date,
    ...dipendenze,
  };
  vm.runInNewContext(sorgente, sandbox, { filename: percorso });
  return sandbox.module.exports;
}

async function main() {
  const condivisione = caricaModulo('turniCondivisiApi.js', [
    'POSTAZIONE_NON_INDICATA',
    'valoreOperativitaStorica',
    'postazioneTurnoCondiviso',
  ]);

  // La sede esplicita vince sempre sul vecchio campo operatività.
  assert.equal(condivisione.postazioneTurnoCondiviso({
    indirizzo_servizio: 'ITA Airways – Fiumicino',
    luogo: 'Piantonamento',
  }), 'ITA Airways – Fiumicino');
  assert.equal(condivisione.postazioneTurnoCondiviso({
    indirizzo_servizio: 'Roma EUR', luogo: 'Ronda notturna',
  }), 'Roma EUR');

  // Un luogo storico plausibile resta compatibile; l'operatività no.
  assert.equal(condivisione.postazioneTurnoCondiviso({
    luogo: 'Aeroporto di Fiumicino',
  }), 'Aeroporto di Fiumicino');
  for (const operativita of [
    'Ronda', 'ronda notturna', 'Piantonamento',
    'piantonamento diurno', 'Servizio', 'Turno',
  ]) {
    assert.equal(condivisione.postazioneTurnoCondiviso({ luogo: operativita }),
      condivisione.POSTAZIONE_NON_INDICATA);
  }
  assert.equal(condivisione.postazioneTurnoCondiviso({}),
    'Postazione non indicata');

  const servizio = caricaModulo('servizioApi.js', [
    'CAMPI_COLLEGHI_IN_SERVIZIO', 'minimizzaRigaCollegaInServizio',
  ]);
  assert.equal(servizio.CAMPI_COLLEGHI_IN_SERVIZIO,
    'user_id, collega_id, giorno, mese, anno, inizio_utente, fine_utente, inizio_collega, fine_collega');
  const minimizzata = servizio.minimizzaRigaCollegaInServizio({
    user_id: 'u1', collega_id: 'u2', giorno: 25, mese: 9, anno: 2026,
    inizio_utente: '06:00', fine_utente: '14:00',
    inizio_collega: '07:00', fine_collega: '15:00',
    email: 'non-deve-uscire@example.test', campo_futuro: 'segreto',
  });
  assert.deepEqual(Object.keys(minimizzata), [
    'user_id', 'collega_id', 'giorno', 'mese', 'anno',
    'inizio_utente', 'fine_utente', 'inizio_collega', 'fine_collega',
  ]);
  assert.equal('email' in minimizzata, false);
  assert.equal('campo_futuro' in minimizzata, false);
  assert.doesNotMatch(fs.readFileSync('servizioApi.js', 'utf8'), /\.select\(['"]\*['"]\)/);

  console.log('Test condivisione e privacy superati.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
