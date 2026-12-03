const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, ...globals });
  return exports;
}

const model = load('richiesteColleghi.js');
const richiesta = (id, created_at = id) => ({
  id, created_at, ricevuta: true, stato: 'in_attesa', profilo: { nome: id },
});
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup(db) {
  const slots = [];
  const listeners = new Set();
  const timers = new Set();
  const effects = [];
  const telegrafo = [];
  let cursore;
  let sporco = false;
  let popup = null;
  let elenco = [];
  const mostra = dialogo => { popup = dialogo; };
  const react = {
    useCallback(callback, deps) {
      const i = cursore++;
      if (!slots[i] || deps.some((d, j) => d !== slots[i].deps[j])) slots[i] = { callback, deps };
      return slots[i].callback;
    },
    useRef(valore) {
      const i = cursore++;
      return slots[i] ||= { current: valore };
    },
    useState(valore) {
      const i = cursore++;
      if (!(i in slots)) slots[i] = valore;
      return [slots[i], next => {
        const value = typeof next === 'function' ? next(slots[i]) : next;
        if (value !== slots[i]) { slots[i] = value; sporco = true; }
      }];
    },
    useEffect(callback, deps) {
      const i = cursore++;
      if (!slots[i] || deps.some((d, j) => d !== slots[i].deps[j])) {
        effects.push(() => {
          slots[i]?.stop?.();
          slots[i] = { deps, stop: callback() };
        });
      }
    },
  };
  const servizi = {
    caricaColleghi: async () => {
      telegrafo.push('lettura');
      if (db.offline) throw Error('rete');
      return db.lista.map(c => ({ ...c }));
    },
    richiediCollegamento: async id => {
      telegrafo.push(['crea', id]);
      return { id: 'nuova', stato: 'in_attesa', altro_user_id: id, ricevuta: false };
    },
    accettaCollega: async id => {
      telegrafo.push(['accetta', id]);
      const r = db.lista.find(c => c.id === id && c.stato === 'in_attesa');
      if (!r) throw Error('La richiesta non è più pendente.');
      r.stato = 'accettato';
      return { ...r };
    },
    rifiutaCollega: async id => {
      telegrafo.push(['rifiuta', id]);
      if (!db.lista.some(c => c.id === id && c.stato === 'in_attesa')) throw Error('La richiesta non è più pendente.');
      db.lista = db.lista.filter(c => c.id !== id);
      return true;
    },
  };
  const hook = load('useRichiesteColleghi.js', {
    require: name => ({
      './supabase/functions/_shared/identitaProfilo': require('../supabase/functions/_shared/identitaProfilo.js'),
      react, 'react-native': { AppState: {
        currentState: 'active', addEventListener: (_, fn) => { listeners.add(fn); return { remove: () => listeners.delete(fn) }; },
      } },
      './PopupColleghi': { usePortaleColleghi: () => mostra },
      './colleghiApi': servizi, './richiesteColleghi': model,
    })[name],
    setInterval: fn => { timers.add(fn); return fn; }, clearInterval: fn => timers.delete(fn),
    console: { log() {} },
  });
  const props = { userId: 'bea', sbloccato: true, palette: {}, identitaSalvata: true,
    onCompletaProfilo: () => telegrafo.push('completa'),
    onLista: next => { elenco = typeof next === 'function' ? next(elenco) : next; } };
  function render() {
    do {
      sporco = false;
      cursore = 0;
      var azioni = hook.useRichiesteColleghi(props);
      effects.splice(0).forEach(fn => fn());
    } while (sporco);
    return azioni;
  }
  return {
    render, props, telegrafo, popup: () => popup, lista: () => elenco,
    appState: stato => { listeners.forEach(fn => fn(stato)); render(); },
    poll: () => timers.forEach(fn => fn()),
    flush: async () => { await tick(); return render(); },
  };
}

test('conferma esplicita, annullamento senza scritture e doppio tap', async () => {
  const h = setup({ lista: [] });
  h.render();
  const azioni = await h.flush();
  azioni.chiediConferma({ user_id: 'a', nome: 'Ada' });
  h.render();
  assert.equal(h.popup().invio, true);
  assert.equal(h.telegrafo.filter(Array.isArray).length, 0);
  h.popup().onChiudi();
  h.render();
  assert.equal(h.popup(), null);

  azioni.chiediConferma({ user_id: 'a', nome: 'Ada' });
  h.render();
  const conferma = h.popup().onConferma;
  await Promise.all([conferma(), conferma()]);
  await h.flush();
  assert.deepEqual(h.telegrafo.filter(Array.isArray), [['crea', 'a']]);
  assert.equal(h.popup(), null);
});

test('popup senza push, attesa per sessione, richiesta mirata e aggiornamenti concorrenti', async () => {
  const db = { lista: [richiesta('seconda', '2026-02-02'), richiesta('prima', '2026-02-01')] };
  const h = setup(db);
  h.props.userId = null;
  h.render();
  assert.equal(h.popup(), null);
  assert.equal(h.telegrafo.length, 0);
  h.props.userId = 'bea';
  h.props.sbloccato = false;
  h.render();
  await h.flush();
  assert.equal(h.popup(), null);
  h.props.sbloccato = true;
  const azioni = h.render();
  assert.equal(h.popup().profilo.nome, 'prima');
  h.popup().onChiudi();
  h.render();
  assert.equal(h.popup().profilo.nome, 'seconda');

  h.appState('background');
  assert.equal(h.popup(), null);
  db.lista[0].stato = 'accettato';
  h.appState('active');
  await h.flush();
  assert.equal(h.popup(), null);
  db.offline = true;
  db.lista.push(richiesta('arrivata mentre aperta', '2026-02-03'));
  h.poll();
  await h.flush();
  assert.equal(h.popup(), null);
  db.offline = false;
  h.poll();
  await h.flush();
  assert.equal(h.popup().profilo.nome, 'arrivata mentre aperta');
  azioni.apriRichiesta('prima', 'altro utente');
  await h.flush();
  assert.equal(h.popup().profilo.nome, 'arrivata mentre aperta');
  azioni.apriRichiesta('prima', 'bea');
  await h.flush();
  assert.equal(h.popup().profilo.nome, 'prima');
  await h.popup().onConferma();
  await h.flush();
  assert.equal(h.lista().find(c => c.id === 'prima').stato, 'accettato');
  assert.equal(h.popup().profilo.nome, 'arrivata mentre aperta');
  h.popup().onChiudi();
  h.render();
  assert.equal(h.popup(), null);

  const riapertura = setup(db);
  riapertura.render();
  await riapertura.flush();
  assert.equal(riapertura.popup().profilo.nome, 'arrivata mentre aperta');
  await riapertura.popup().onRifiuta();
  await riapertura.flush();
  assert.equal(riapertura.popup(), null);
  assert.ok(!db.lista.some(c => c.id === 'arrivata mentre aperta'));
});

test('avviso per il mittente senza identità salvata, ritorno esplicito e nessun invio automatico', async () => {
  const h = setup({ lista: [] });
  h.props.identitaSalvata = false;
  h.render();
  const azioni = await h.flush();
  const collega = { user_id: 'a', nome: 'Ada', cognome: 'Rossi' };
  azioni.chiediConferma(collega);
  h.render();
  assert.equal(h.popup().profiloIncompleto, true);
  h.popup().onChiudi();
  h.render();
  assert.equal(h.popup(), null);

  azioni.chiediConferma(collega);
  h.render();
  h.popup().onCompletaProfilo();
  h.props.identitaSalvata = true;
  const aggiornate = h.render();
  assert.ok(h.telegrafo.includes('completa'));
  assert.ok(!h.telegrafo.some(Array.isArray));
  assert.equal(h.popup(), null);
  aggiornate.chiediConferma(collega);
  h.render();
  assert.equal(h.popup().invio, true);
  await h.popup().onConferma();
  assert.deepEqual(h.telegrafo.filter(Array.isArray), [['crea', 'a']]);
});
