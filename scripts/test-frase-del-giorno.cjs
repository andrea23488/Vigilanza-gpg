const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { createRequire } = require('node:module');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const percorso = require.resolve('../passatempo/calendarioFrasi.js');
const modulo = { exports: {} };
const sorgente = ts.transpileModule(readFileSync(percorso, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;
runInNewContext(sorgente, { exports: modulo.exports, require: createRequire(percorso) });
const { fraseDelGiorno, prossimaMezzanotteItaliana } = modulo.exports;

test('366 frasi distinte e disponibili senza rete', () => {
  const archivio = require('../passatempo/frasario.json');
  assert.equal(archivio.length, 366);
  assert.equal(new Set(archivio).size, 366);
  assert.ok(archivio.every((frase) => frase === frase.trim() && frase.length >= 35 && frase.length <= 135));
  const anno = Array.from({ length: 366 }, (_, indice) =>
    fraseDelGiorno(Date.UTC(2028, 0, indice + 1, 12)).frase);
  assert.deepEqual(anno, archivio);
});

test('Il 29 febbraio ha una frase dedicata e le altre date restano stabili', () => {
  const frase = (anno, mese, giorno) => fraseDelGiorno(Date.UTC(anno, mese - 1, giorno, 12)).frase;
  assert.equal(frase(2027, 2, 28), frase(2028, 2, 28));
  assert.equal(frase(2027, 3, 1), frase(2028, 3, 1));
  assert.notEqual(frase(2028, 2, 29), frase(2028, 2, 28));
  assert.notEqual(frase(2028, 2, 29), frase(2028, 3, 1));
});

test('Mezzanotte di Roma con ora solare, legale, transizioni e cambio di anno', () => {
  const casi = [
    ['2027-01-04T10:00:00Z', '2027-01-04T23:00:00Z'],
    ['2027-08-03T10:00:00Z', '2027-08-03T22:00:00Z'],
    ['2027-03-27T23:00:00Z', '2027-03-28T22:00:00Z'],
    ['2027-10-30T22:00:00Z', '2027-10-31T23:00:00Z'],
    ['2027-12-31T21:00:00Z', '2027-12-31T23:00:00Z'],
    ['2028-02-28T21:00:00Z', '2028-02-28T23:00:00Z'],
  ];
  for (const [prima, dopo] of casi) {
    const mezzanotte = Date.parse(dopo);
    assert.equal(prossimaMezzanotteItaliana(Date.parse(prima)), mezzanotte);
    assert.equal(prossimaMezzanotteItaliana(mezzanotte - 1), mezzanotte);
    assert.notEqual(fraseDelGiorno(mezzanotte - 1).frase, fraseDelGiorno(mezzanotte).frase);
  }
  assert.equal(fraseDelGiorno(Date.parse('2027-12-31T23:00:00Z')).data, 'sabato 1 gennaio 2028');
});
