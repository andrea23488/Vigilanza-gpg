const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const babel = require('@babel/core');
const ts = require('typescript');
const identita = require('../supabase/functions/_shared/identitaProfilo.js');

function load(file, imports) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: id => {
    assert.ok(Object.hasOwn(imports, id), id);
    return imports[id];
  } });
  return exports;
}

const model = load('profiloGuidato.js', { './supabase/functions/_shared/identitaProfilo': identita });
const app = fs.readFileSync('App.js', 'utf8');
const ast = babel.parseSync(app, { babelrc:false, configFile:false, parserOpts:{plugins:['jsx']} });
const body = ast.program.body.find(n => n.type === 'ExportDefaultDeclaration').declaration.body.body;
const salva = body.find(n => n.type === 'FunctionDeclaration' && n.id.name === 'salvaConfigurazioneProfilo');

test('identità formale, precompilazione, opzioni e percentuale per professione', () => {
  for (const nome of ['Ada Maria', 'D’Angelo', 'De Luca', 'Élodie', '李', 'Jean-Luc']) {
    assert.equal(identita.nomeProfiloValido(nome), true);
  }
  for (const nome of ['', ' ', 'Anonima', 'nome', 'collega', 'mail@example.invalid', 'a-123', '550e8400-e29b-41d4-a716-446655440000']) {
    assert.equal(identita.nomeProfiloValido(nome), false);
  }
  assert.equal(model.avviaConfigurazioneProfilo({ configurazione_profilo_v1:true }), true);
  assert.equal(model.avviaConfigurazioneProfilo({ nome:'Ada' }), false);

  const base = { nome:'Ada', cognome:'Rossi', azienda:'Azienda', sede:'Roma', foto_url:'foto', ruolo:'Operatore Fiduciario' };
  assert.equal(model.percentualeProfilo(base), 100);
  assert.equal(model.percentualeProfilo({ ...base, ruolo:'Guardia Particolare Giurata' }), 86);
  assert.equal(model.percentualeProfilo({ ...base, ruolo:'GPG', codice_gpg:'G123' }), 100);

  const bozza = model.bozzaProfiloGuidato({ ...base, nome:'Nome' }, { nome:'Èlia' });
  assert.equal(bozza.nome, 'Èlia');
  assert.equal(bozza.cognome, 'Rossi');
  const esistente = model.modificheProfiloGuidato(bozza, base, false, new Set());
  assert.deepEqual({ ...esistente }, { nome:'Èlia', cognome:'Rossi' });
  const nuovo = model.modificheProfiloGuidato({ ...bozza, ruolo:'GPG', codice_gpg:'G123' }, null, true, new Set());
  assert.equal(nuovo.codice_gpg, 'G123');
  assert.throws(() => model.modificheProfiloGuidato({ nome:'Ada', cognome:'' }, null, true, new Set()), /cognome validi/);
});

test('salvataggio parziale usa la tabella del profilo e omette i dati non modificati', async () => {
  const calls = [];
  const query = {
    upsert(payload, opzioni) { calls.push([payload, opzioni]); return this; },
    select() { return this; },
    single: async () => ({ data: { user_id:'a', nome:'Ada', cognome:'Rossi', ruolo:'GPG', in_servizio_dal:2010 } }),
  };
  const api = load('profiliApi.js', {
    './supabase': { supabase: { auth: { getSession: async () => ({ data:{ session:{ user:{ id:'a' } } } }) },
      from: tabella => { assert.equal(tabella, 'profili'); return query; } } },
    'expo-file-system/legacy': {}, 'base64-arraybuffer': {},
  });
  const salvato = await api.salvaProfiloUtente({ nome:'Ada', cognome:'Rossi' }, { parziale:true, utenteAtteso:'a' });
  assert.equal(salvato.in_servizio_dal, 2010);
  assert.deepEqual(Object.keys(calls[0][0]).sort(), ['cognome', 'nome', 'updated_at', 'user_id']);
  assert.equal(calls[0][1].defaultToNull, false);
  await assert.rejects(api.salvaProfiloUtente({ nome:'Errore' }, { parziale:true, utenteAtteso:'b' }), /Sessione cambiata/);
  assert.equal(calls.length, 1);
});

test('primo accesso e ritorno alla ricerca avvengono solo dopo conferma del salvataggio', async () => {
  const eventi = [];
  const env = {
    utenteAutenticato:{ id:'a' }, utenteIdSessioneRef:{ current:'a' }, configurazioneIniziale:true,
    ritornoProfiloGuidato:'cercaCollegaSocial',
    nomeCompletoProfilo: identita.nomeCompletoProfilo, costruisciProfiloUtente:p => p,
    salvaProfiloUtente: async () => { throw Error('rete'); },
    setProfiloSalvato: p => eventi.push(['salvato',p]), applicaStatoProfilo: () => {},
    setConfigurazioneCompletata: id => eventi.push(['fatto',id]), setScreen: pagina => eventi.push(['schermata',pagina]),
    AsyncStorage:{ setItem: async (k,v) => eventi.push([k,v]) },
    supabase:{ auth:{ updateUser: async ({ data }) => eventi.push(['metadata', data.configurazione_profilo_v1]) } },
  };
  vm.runInNewContext(app.slice(salva.start, salva.end), env);
  await assert.rejects(env.salvaConfigurazioneProfilo({ nome:'Ada', cognome:'Rossi' }), /Impossibile salvare/);
  assert.deepEqual(eventi, []);
  env.salvaProfiloUtente = async profilo => ({ ...profilo, user_id:'a' });
  await env.salvaConfigurazioneProfilo({ nome:'Ada', cognome:'Rossi' });
  assert.ok(eventi.some(e => e[0] === 'vigilanza_profilo_guidato:a' && e[1] === '1'));
  assert.ok(eventi.some(e => e[0] === 'metadata' && e[1] === false));
  assert.deepEqual(eventi.at(-1), ['schermata','home']);
  env.configurazioneIniziale = false;
  await env.salvaConfigurazioneProfilo({ nome:'Ada', cognome:'Rossi' });
  assert.deepEqual(eventi.at(-1), ['schermata','cercaCollegaSocial']);
  assert.equal(eventi.filter(e => e[0] === 'metadata').length, 1);
});
