const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { test } = require('node:test');
const root = process.env.SFIDE_TEST_ROOT || path.resolve(__dirname, '..');
const dependencies = process.env.SFIDE_DEPS_ROOT || root;
const babel = require(path.join(dependencies, 'node_modules/@babel/core'));
const jsx = require(path.join(dependencies, 'node_modules/@babel/plugin-transform-react-jsx'));
const diagnosticContext={exports:{},setTimeout,clearTimeout};
vm.runInNewContext(babel.transformSync(fs.readFileSync(path.join(root,'games/multiplayerDiagnostics.js'),'utf8'),{plugins:['@babel/plugin-transform-modules-commonjs'],babelrc:false,configFile:false}).code,diagnosticContext);
const diagnosticTools=diagnosticContext.exports;
const source = fs.readFileSync(path.join(root, 'games/GiocoColleghiScreen.js'), 'utf8');
const code = babel.transformSync(source.replace(/^import[\s\S]*?;\n/gm, '').replace('export default function', 'function') + '\nmodule.exports = GiocoColleghiScreen;', { plugins: [jsx], configFile: false, babelrc: false }).code;
const pending = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; };
function mount(gioco, overrides = {}) {
  let slots = [], effects = [], cursor = 0, queue = [], tree, dirty = true, unmounted = false, back, exits = 0;
  let loads = 0;
  const calls = [], alerts = [];
  const row = { id: 'p', gioco, sfidante_id: 'me', sfidato_id: 'other', stato: 'in_attesa', versione: 0 };
  const collega = { stato: 'accettato', altro_user_id: 'other', profilo: { nome: 'Mario', cognome: 'Rossi', foto_url: 'https://test.invalid/avatar' } };
  const props = {
    gioco, utenteId: 'me', onBack: () => exits++, onPartitaVisibile() {},
    giochiOnline: { partite: [row], aggiorna() {} },
    ...overrides.props,
  };
  const deps = {
    ...diagnosticTools,
    testoTema: (_, color) => color,
    caricaColleghi: async () => { loads++; return [collega, { stato: 'in_attesa', altro_user_id: 'pending' }]; },
    caricaPartitaGioco: async () => row,
    creaSfidaGioco: async () => { calls.push('sfida'); return { creata: true, partita: row }; },
    gestisciPartitaGioco: async (_, azione) => { calls.push(azione); return { ...row, stato: 'annullata' }; },
    azioneCarteGioco: async () => { calls.push('carte'); },
    opzioniScopaOnline: () => [],
    ...overrides,
  };
  const React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }) };
  const sandbox = { module: { exports: {} }, React, ...deps, console, AbortController, setTimeout, clearTimeout,
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => {
        if (unmounted) throw Error('update after unmount');
        const next = typeof value === 'function' ? value(slots[i]) : value;
        if (!Object.is(next, slots[i])) dirty = true;
        slots[i] = next;
      }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial }; },
    useEffect(fn, values) {
      const i = cursor++, old = effects[i];
      if (!old || !values || values.some((v, j) => !Object.is(v, old.values?.[j]))) {
        queue.push(() => { old?.cleanup?.(); effects[i] = { values, cleanup: fn() }; });
      }
    },
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
    BackHandler: { addEventListener: (_, cb) => { back = cb; return { remove() {} }; } },
    Alert: { alert: (...args) => alerts.push(args) },
    Ionicons: 'Icon', NapoletanaCard: 'Card', StyleSheet: { create: obj => obj },
  };
  for (const name of ['View', 'Text', 'Pressable', 'ScrollView', 'ActivityIndicator', 'SafeAreaView', 'Image', 'TextInput']) sandbox[name] = name;
  vm.runInNewContext(code, sandbox);
  function render() {
    cursor = 0;
    dirty = false;
    tree = sandbox.module.exports(props);
    const q = queue; queue = []; q.forEach(fn => fn());
  }
  async function flush() { for (let i = 0; i < 10; i++) { await new Promise(setImmediate); if (dirty) render(); } }
  function nodes(node) {
    if (!node || typeof node !== 'object') return [];
    return [node, ...node.children.flatMap(x => nodes(x))];
  }
  function text(node) { return typeof node === 'string' ? node : node?.children?.map(text).join(' ') || ''; }
  function button(label) {
    const found = nodes(tree).find(n => n.type === 'Pressable' && (text(n).trim() === label || n.props.accessibilityLabel === label));
    assert.ok(found, `button ${label}`);
    return found;
  }
  render();
  return { flush, button, aggiornaFeed: () => { props.giochiOnline.partite = [...props.giochiOnline.partite]; render(); }, nodes: () => nodes(tree), text: () => text(tree), back: () => back(), calls, alerts,
    get loads() { return loads; }, get exits() { return exits; }, unmount() { effects.forEach(e => e?.cleanup?.()); unmounted = true; } };
}

if (require.main === module) for (const gioco of ['scopa', 'briscola']) {
  test(`${gioco}: colleghi caricati direttamente, ricerca e conferma prima della sfida`, async () => {
    const h = mount(gioco);
    await h.flush();
    assert.equal(h.loads, 1);
    h.button('Sfida un collega').props.onPress();
    await h.flush();
    assert.match(h.text(), /Mario Rossi/);
    assert.ok(h.nodes().some(n => n.type === 'Image'));
    h.nodes().find(n => n.type === 'TextInput').props.onChangeText('collega assente');
    await h.flush();
    assert.match(h.text(), /Nessun collega trovato/);
    h.nodes().find(n => n.type === 'TextInput').props.onChangeText('rossi mario');
    await h.flush();
    h.button('Mario Rossi').props.onPress();
    assert.deepEqual(h.calls, []);
    h.alerts.at(-1)[2].find(b => b.text === 'Conferma').onPress();
    await h.flush();
    assert.deepEqual(h.calls, ['sfida']);
    assert.match(h.text(), /In attesa di accettazione/);
    h.unmount();
  });
  test(`${gioco}: Indietro conserva la sfida pendente e torna alla lista`, async () => {
    const h = mount(gioco, { props: { partitaInizialeId: 'p' } });
    await h.flush();
    assert.match(h.text(), /In attesa di accettazione/);
    assert.equal(h.back(), true);
    await h.flush();
    assert.match(h.text(), /Inviti pendenti/);
    assert.deepEqual(h.calls, []);
    h.back();
    assert.equal(h.exits, 1);
    h.unmount();
  });
  test(`${gioco}: l’attesa di una lettura non impedisce di uscire e ignora la risposta tardiva`, async () => {
    const wait = pending();
    const h = mount(gioco, { caricaColleghi: () => wait.promise });
    h.back();
    assert.equal(h.exits, 1);
    h.unmount();
    wait.resolve([]);
    await h.flush();
  });
  test(`${gioco}: un doppio tocco durante una mossa invia una sola azione`, async () => {
    const wait = pending();
    let mosse = 0;
    const h = mount(gioco, {
      props: { partitaInizialeId: 'p' },
      caricaPartitaGioco: async () => ({
        id: 'p', gioco, stato: 'in_corso', sfidante_id: 'me', sfidato_id: 'other', turno_user_id: 'me',
        versione: 1, stato_partita: { inizializzato: true, carte_collega: 0,
          scope: { me: 0, other: 0 }, mani: { me: [{ id: 'denari-1' }] } },
      }),
      azioneCarteGioco: () => { mosse++; return wait.promise; },
    });
    await h.flush();
    const mano = h.nodes().find(n => n.type === 'Card' && n.props.onPress);
    assert.equal(mano.props.disabled, false);
    mano.props.onPress();
    mano.props.onPress();
    await h.flush();
    assert.equal(mosse, 1);
    wait.resolve();
    await h.flush();
    h.unmount();
  });
}
module.exports = { mount, pending, diagnosticTools };


if (require.main === module) test('una lettura lenta resta valida mentre il feed si aggiorna', async () => {
  const prima = pending();
  const seconda = pending();
  const signals = [];
  const h = mount('briscola', {
    props: { partitaInizialeId: 'p' },
    caricaPartitaGioco: (_id, signal) => {
      signals.push(signal);
      return signals.length === 1 ? prima.promise : seconda.promise;
    },
  });
  await h.flush();
  h.aggiornaFeed();
  h.aggiornaFeed();
  assert.equal(signals.length, 1);
  prima.resolve({ id: 'p', gioco: 'briscola', sfidante_id: 'me', sfidato_id: 'other', stato: 'in_attesa', versione: 0 });
  await h.flush();
  assert.equal(signals.length, 2);
  assert.match(h.text(), /In attesa di accettazione/);
  h.unmount();
  assert.equal(signals[1].aborted, true);
  seconda.resolve(null);
});
