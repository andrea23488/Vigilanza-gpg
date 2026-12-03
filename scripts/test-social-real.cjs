const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), ts=require('typescript');
const identita = require('../supabase/functions/_shared/identitaProfilo.js');
const app=fs.readFileSync('App.js','utf8');
function load(file,imports){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{exports,require:k=>{if(k==='./supabase/functions/_shared/identitaProfilo')return identita;assert.ok(k in imports,k);return imports[k]}});return exports;}
test('destinazioni Social reali e ritorno Home senza scritture',async()=>{
 const a=app.indexOf("  if (screen === 'social') {"),b=app.indexOf('  /* Home isolata:',a);
 const calls=[];
 const env={screen:'social',paletteHome:{},SocialScreen:'social',ColleghiSocialScreen:'colleghi',React:{createElement:(type,props)=>({type,props})},setScreen:x=>calls.push(x),setOrigineSocial:x=>calls.push(x),aggiornaColleghi:async()=>{},Alert:{alert:()=>{}},colleghi:[],loadingColleghi:false,cercaPaginaColleghi:()=>{},utenteAutenticato:{id:"me"},aggiornaRichieste:async()=>{},chiediConferma:()=>{},testoRicercaCollega:'',setTestoRicercaCollega:()=>{},setCollegaSelezionato:x=>calls.push(x)};
 vm.createContext(env);vm.runInContext(require('@babel/core').transformSync(`function render(){${app.slice(a,b)}}`,{babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx']}).code,env);
 const r=env.render();r.props.onSelect('chat');assert.deepEqual(calls,[]);for(const id of ['shared-shifts','colleague-profiles','find-colleague'])r.props.onSelect(id);
 assert.deepEqual(calls,['calendarioColleghi','profiliSocial','cercaCollegaSocial']);r.props.onBack();assert.deepEqual(calls.slice(-2),[false,'home']);
 env.screen='profiliSocial';let list=env.render();list.props.onProfile({id:'linked'});assert.equal(calls.at(-1),'profiloCollega');list.props.onBack();assert.equal(calls.at(-1),'social');
 env.screen='cercaCollegaSocial';assert.equal(env.render().props.ricerca,true);
});
test('ricerca esistente separata dalle scritture, omonimi mantenuti e nessun collegamento automatico',async()=>{
 const rows=[{user_id:'one',nome:'Mario',cognome:'Rossi',codice_gpg:'A'},{user_id:'two',nome:'Mario',cognome:'Rossi',codice_gpg:'B'}];let count=0;
 const chain={select(){return this},eq(){return this},neq(){return this},ilike(){return this},or(){return this},limit(){count++;return Promise.resolve({data:count===1?[]:rows,error:null})}};
 const supabase={auth:{getSession:async()=>({data:{session:{user:{id:'me'}}}})},from:table=>{assert.equal(table,'profili');return chain}};
 const api=load('colleghiApi.js',{'./supabase':{supabase}});
 const found=await api.cercaColleghi('Mario Rossi');assert.equal(found.length,2);assert.equal(found[0].codice_gpg,'A');assert.equal(found[1].codice_gpg,'B');
 await assert.rejects(api.aggiungiCollega('Mario Rossi'),/più colleghi/);
});
test('UI reale riusa layout approvato, tema globale e azioni dal Social',()=>{
 const social=fs.readFileSync('SocialScreen.tsx','utf8'),ui=fs.readFileSync('ColleghiSocialScreen.js','utf8');
 assert.doesNotMatch(social,/DEMO|useDemoTheme|SocialDemoDetail|homePreview/);
 assert.match(social,/paletteHome \|\| PALETTE_ORIGINALE/);
 assert.match(ui,/c\.stato === 'accettato'/);assert.match(ui,/keyExtractor/);
 assert.match(ui,/request.current/);assert.match(ui,/onAggiungi\(profilo\)/);
 assert.match(ui,/onAccetta\(relazione\)/);assert.match(ui,/onRifiuta\(relazione\)/);
 assert.doesNotMatch(ui,/Gestione colleghi originale|ID:|supabase\.from|inviaMessaggio/);
 for(const marker of ["if (screen === 'calendarioColleghi') {","if (screen === 'colleghi') {"]){const a=app.indexOf(marker);assert.match(app.slice(a,a+1800),/origineSocial \? 'social' : 'home'/);}
});

test('ricerca paginata con parole parziali, esclusioni e valori riservati', async () => {
  const chiamate = [];
  const me = '00000000-0000-4000-8000-000000000001';
  const escluso = '00000000-0000-4000-8000-000000000002';
  const profili = Array.from({ length: 22 }, (_, i) => ({ user_id: String(i) }));
  const db = {
    auth: { getSession: async () => ({ data: { session: { user: { id: me } } } }) },
    from(table) {
      const q = { select() { return this; } };
      for (const metodo of ['or', 'not', 'order']) {
        q[metodo] = (...args) => { chiamate.push([table, metodo, ...args]); return q; };
      }
      q.then = resolve => resolve({ data: [{ bloccante_id: escluso, bloccato_id: me }] });
      q.range = async (start, end) => ({ data: profili.slice(start, end + 1) });
      return q;
    },
  };
  const api = load('colleghiApi.js', { './supabase': { supabase: db } });
  const prima = await api.cercaPaginaColleghi('  rOs    mAr  ');
  assert.equal(prima.risultati.length, 20);
  assert.equal(prima.prossimoOffset, 20);
  assert.ok(chiamate.some(c => c[0] === 'profili' && c[1] === 'not' && c[4] === `(${me},${escluso})`));
  assert.deepEqual(chiamate.filter(c => c[1] === 'or' && c[0] === 'profili').map(c => c[2]), [
    'nome.ilike."%rOs%",cognome.ilike."%rOs%",codice_gpg.ilike."%rOs%"',
    'nome.ilike."%mAr%",cognome.ilike."%mAr%",codice_gpg.ilike."%mAr%"',
  ]);
  assert.deepEqual(chiamate.filter(c => c[1] === 'order').map(c => c[2]), ['cognome', 'nome', 'user_id']);
  const seconda = await api.cercaPaginaColleghi('ROS MAR', prima.prossimoOffset);
  assert.equal(seconda.risultati[0].user_id, '20');
  assert.equal(seconda.prossimoOffset, null);

  chiamate.length = 0;
  await api.cercaPaginaColleghi('GPG_%"(1,2)');
  assert.ok(chiamate.some(c => c[0] === 'profili' && c[1] === 'or' &&
    c[2].includes(String.raw`codice_gpg.ilike."%GPG\\_\\%\"(1,2)%"`)));
});

test('ricerca e collegamento fra due account con la stessa relazione e le notifiche esistenti', async () => {
  const a = '00000000-0000-4000-8000-000000000001';
  const b = '00000000-0000-4000-8000-000000000002';
  const profili = [{ user_id: a, nome: 'Ada', cognome:'Rossi' }, { user_id: b, nome: 'Bea', cognome:'Verdi', codice_gpg: 'GPG 002' }];
  const relazioni = [];
  let utente = a;
  let inserimenti = 0;
  const push = [];
  const supabase = {
    auth: { getSession: async () => ({ data: { session: { user: { id: utente } } } }) },
    functions: { invoke: async (name, { body }) => { push.push([name, body.tipo]); return {}; } },
    from(table) {
      let rows = table === 'profili' ? profili : table === 'colleghi' ? relazioni : [];
      let modifica;
      const q = {
        select() { return this; },
        or() { return this; },
        order() { return this; },
        range: async () => ({ data: rows }),
        not(_, __, valore) { rows = rows.filter(p => !valore.includes(p.user_id)); return this; },
        in(campo, valori) { rows = rows.filter(r => valori.includes(r[campo])); return this; },
        eq(campo, valore) { rows = rows.filter(r => r[campo] === valore); return this; },
        insert(valore) {
          modifica = () => {
            inserimenti++;
            const riga = { id: 'richiesta', ...valore };
            relazioni.push(riga);
            return riga;
          };
          return this;
        },
        update(valore) {
          modifica = () => rows[0] && Object.assign(rows[0], valore);
          return this;
        },
        delete() {
          modifica = () => rows.forEach(riga => relazioni.splice(relazioni.indexOf(riga), 1));
          return this;
        },
        maybeSingle: async () => { const data = rows[0] || null; modifica?.(); return { data }; },
        single: async () => ({ data: modifica?.() || rows[0] }),
        limit: async () => ({ data: rows }),
        then(resolve) { modifica?.(); resolve({ data: rows }); },
      };
      return q;
    },
  };
  const api = load('colleghiApi.js', { './supabase': { supabase } });
  const notifiche = load('notificheOperative.js', {});
  const pagina = await api.cercaPaginaColleghi('gpg 002');
  assert.equal(pagina.risultati.length, 1);
  assert.equal(pagina.risultati[0].user_id, b);
  assert.equal((await api.cercaPaginaColleghi(b)).risultati[0].user_id, b);
  assert.equal((await api.cercaPaginaColleghi(a)).risultati.length, 0);
  assert.equal((await api.cercaPaginaColleghi('10000000-0000-4000-8000-000000000099')).risultati.length, 0);
  await assert.rejects(api.richiediCollegamento(a), /non valido/);
  profili[0].cognome = '';
  await assert.rejects(api.richiediCollegamento(b), { code: 'PROFILO_INCOMPLETO' });
  assert.equal(inserimenti, 0);
  assert.deepEqual(push, []);
  profili[0].cognome = 'Rossi';
  const simultanee = await Promise.allSettled([api.richiediCollegamento(b), api.richiediCollegamento(b)]);
  assert.equal(simultanee.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(inserimenti, 1);
  assert.equal((await api.caricaColleghi())[0].ricevuta, false);
  await assert.rejects(api.richiediCollegamento(b), /già/);

  utente = b;
  const [ricevuta] = await api.caricaColleghi();
  assert.equal(ricevuta.ricevuta, true);
  assert.equal(ricevuta.profilo.nome, 'Ada');
  assert.equal(notifiche.contaNotificheOperative([], [ricevuta]), 1);
  await assert.rejects(api.richiediCollegamento(a), /già/);
  await api.rifiutaCollega(ricevuta.id);
  assert.equal((await api.caricaColleghi()).length, 0);
  assert.deepEqual(push, [['send-push', 'richiesta_collega']]);

  utente = a;
  const inviata = await api.richiediCollegamento(b);
  utente = b;
  await api.accettaCollega(inviata.id);
  const collegati = await api.caricaColleghi();
  assert.equal(collegati[0].stato, 'accettato');
  assert.equal(notifiche.contaNotificheOperative([], collegati), 0);
  utente = a;
  const [collega] = await api.caricaColleghi();
  assert.equal(collega.profilo.nome, 'Bea');
  assert.equal(collega.stato, 'accettato');
  assert.deepEqual(push, [['send-push', 'richiesta_collega'], ['send-push', 'richiesta_collega'], ['send-push', 'collega_accettato']]);
  utente = b;
  await assert.rejects(api.accettaCollega(inviata.id), /non è più pendente/);
  await assert.rejects(api.rifiutaCollega(inviata.id), /non è più pendente/);
  assert.equal(push.length, 3);
});

test('schermata ricerca con debounce, risultati obsoleti ignorati e azioni per stato', async () => {
  const slots = [];
  const effects = [];
  let cursor = 0;
  let timerId = 0;
  const timers = new Map();
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
    },
    useRef(initial) {
      const i = cursor++;
      return slots[i] ||= { current: initial };
    },
    useEffect(callback, deps) {
      const i = cursor++;
      const previous = slots[i];
      if (!previous || deps.some((v, j) => v !== previous.deps[j])) {
        effects.push(() => {
          previous?.stop?.();
          slots[i] = { deps, stop: callback() };
        });
      }
    },
  };
  const native = Object.fromEntries(['ActivityIndicator', 'FlatList', 'Image', 'Pressable', 'RefreshControl', 'Text', 'TextInput', 'View'].map(n => [n, n]));
  native.BackHandler = { addEventListener: () => ({ remove() {} }) };
  native.StyleSheet = { create: styles => styles };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('ColleghiSocialScreen.js', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, {
    exports,
    require: id => ({
      './supabase/functions/_shared/identitaProfilo': identita,
      react, 'react-native': native, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
      '@expo/vector-icons': { Ionicons: 'Ionicons' }, './temi': { PALETTE_ORIGINALE: {} },
    })[id],
    setTimeout: (fn, delay) => { timers.set(++timerId, { fn, delay }); return timerId; },
    clearTimeout: id => timers.delete(id),
  });

  function find(node, predicate) {
    if (Array.isArray(node)) {
      for (const child of node) {
        const match = find(child, predicate);
        if (match) return match;
      }
    } else if (node?.props) {
      return predicate(node) ? node : find(node.props.children, predicate);
    }
  }

  const ricerche = [];
  const azioni = [];
  const props = {
    ricerca: true, colleghi: [], utenteId: 'me', onBack() {}, onAggiorna: async () => {},
    cerca: q => new Promise(resolve => ricerche.push({ q, resolve })),
    onAggiungi: profilo => azioni.push(['aggiungi', profilo.user_id]),
    onAccetta: c => azioni.push(['accetta', c.id]),
    onRifiuta: c => azioni.push(['rifiuta', c.id]),
  };
  function render() {
    cursor = 0;
    const tree = exports.default(props);
    effects.splice(0).forEach(effect => effect());
    return tree;
  }
  function change(text) {
    find(render(), n => n.type === 'TextInput').props.onChangeText(text);
    render();
  }
  function runTimer() {
    const [id, timer] = timers.entries().next().value;
    assert.equal(timer.delay, 350);
    timers.delete(id);
    return timer.fn();
  }
  const flusso = () => find(render(), n => n.type === 'FlatList').props;
  await Promise.resolve();
  change(' B ');
  change(' Be ');
  assert.equal(ricerche.length, 0);
  assert.equal(timers.size, 1);
  const prima = runTimer();
  change('  BeA  ');
  const seconda = runTimer();
  assert.deepEqual(ricerche.map(r => r.q), ['Be', 'BeA']);
  ricerche[1].resolve({ risultati: [{ user_id: 'bea', nome: 'Bea' }], prossimoOffset: null });
  await seconda;
  ricerche[0].resolve({ risultati: [{ user_id: 'obsolete' }], prossimoOffset: null });
  await prima;
  assert.equal(flusso().data[0].profilo.user_id, 'bea');

  const opzioni = () => {
    const lista = flusso();
    return lista.renderItem({ item: lista.data[0] }).props.azioni;
  };
  await opzioni().props.onPress();
  props.colleghi = [{ id: 'r', altro_user_id: 'bea', stato: 'in_attesa', ricevuta: false }];
  assert.equal(opzioni().props.children[0], 'Richiesta inviata');
  props.colleghi[0].ricevuta = true;
  const [accetta, rifiuta] = opzioni().props.children;
  await accetta.props.onPress();
  await rifiuta.props.onPress();
  props.colleghi[0].stato = 'accettato';
  assert.equal(opzioni().props.children[0], 'Già collegato');
  assert.deepEqual(azioni, [['aggiungi', 'bea'], ['accetta', 'r'], ['rifiuta', 'r']]);
});
