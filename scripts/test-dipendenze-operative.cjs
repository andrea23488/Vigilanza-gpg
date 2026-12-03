const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function load(file,imports){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,{exports,require:k=>{assert.ok(k in imports,'Import inatteso '+k);return imports[k];},console});return exports;}
const identita = require('../supabase/functions/_shared/identitaProfilo.js');
const model=load('notificheOperative.js',{'./supabase/functions/_shared/identitaProfilo':identita});
test('richieste ricevute separate: profilo e identita preservati, esclusi accettati e richieste inviate',()=>{
 const received={id:'r',stato:'in_attesa',ricevuta:true,altro_user_id:'B',profilo:{nome:'Mario',cognome:'Rossi'},created_at:'2026-10-01'};
 const rows=[received,{id:'sent',stato:'in_attesa',ricevuta:false},{id:'ok',stato:'accettato',ricevuta:true}];
 const result=model.riepilogoRichiesteColleghi(rows);
 assert.deepEqual(Object.keys(result),['richiesta-collega:r']);
 assert.equal(result['richiesta-collega:r'].collega,received);
 assert.equal(result['richiesta-collega:r'].nomeMittente,'Mario Rossi');
 assert.equal(model.contaNotificheOperative([{letta:false},{letta:true}],rows),2);
 assert.equal(model.contaNotificheOperative([],[]),0);
});
function mockDb({fail=false,noSession=false}={}){
 const calls=[];const chain={};let single=false;
 for(const name of ['insert','select','single','eq','order','update'])chain[name]=(...args)=>{calls.push([name,...args]);if(name==='single')single=true;return chain;};
 chain.then=(yes,no)=>Promise.resolve({data:single?{id:'c'}:[{id:'c'}],error:fail?new Error('rete consegna'):null}).then(yes,no);
 const supabase={auth:{getSession:async()=>({data:{session:noSession?null:{user:{id:'A'}}}})},from:table=>{assert.equal(table,'consegne_servizio');calls.push(['from',table]);return chain;},functions:{invoke:(name,body)=>{calls.push(['push',name,body]);return Promise.resolve({error:null});}}};
 return{calls,api:load('consegneApi.js',{'./supabase':{supabase}})};
}
test('consegna: payload e push dedicata invariati, nessuna query messaggi',async()=>{
 const {api,calls}=mockDb();await api.inviaConsegna('B',{data:'2026-10-01',daFare:'Controllo'});
 const payload=calls.find(c=>c[0]==='insert')[1];
 assert.equal(payload.mittente_id,'A');assert.equal(payload.destinatario_id,'B');
 assert.equal(payload.da_fare,'Controllo');assert.equal(payload.letta,false);
 assert.equal(calls.filter(c=>c[0]==='push').length,1);
 assert.equal(calls.find(c=>c[0]==='push')[2].body.tipo,'consegna');
});
test('ricezione e lettura consegna limitate all’account corrente',async()=>{
 const {api,calls}=mockDb();const rows=await api.caricaConsegneRicevute();assert.equal(rows[0].id,'c');await api.segnaConsegnaComeLetta('c');
 assert.equal(calls.filter(c=>c[0]==='from').length,2);
 assert.equal(calls.filter(c=>c[0]==='eq'&&c[1]==='destinatario_id'&&c[2]==='A').length,2);
 assert.ok(calls.some(c=>c[0]==='update'&&c[1].letta===true));
});
test('errori consegne propagati, sessione assente blocca scritture',async()=>{
 const bad=mockDb({fail:true});await assert.rejects(bad.api.inviaConsegna('B',{}),/rete consegna/);
 assert.equal(bad.calls.some(c=>c[0]==='push'),false);
 const absent=mockDb({noSession:true});await assert.rejects(absent.api.inviaConsegna('B',{}),/autenticato/);assert.equal(absent.calls.length,0);
});
test('servizi operativi non importano la chat; centro notifiche e badge non leggono messaggi',()=>{
 for(const file of ['consegneApi.js','notificheOperative.js'])assert.doesNotMatch(fs.readFileSync(file,'utf8'),/chatApi|\.from\('messaggi'\)/);
 const app=fs.readFileSync('App.js','utf8');
 const monitor=fs.readFileSync('useRichiesteColleghi.js','utf8');
 assert.doesNotMatch(monitor,/caricaRiepilogoConversazioni|\.from\('messaggi'\)/);
 assert.match(monitor,/caricaColleghi/);
 assert.match(app,/riepilogoRichiesteColleghi\(colleghi\)/);
 const render=app.slice(app.indexOf("  if (screen === 'centroNotifiche') {"),app.indexOf("  if (screen ===",app.indexOf("  if (screen === 'centroNotifiche') {")+10));
 assert.doesNotMatch(render,/segnaMessaggiComeLetti|setScreen\('chatCollega'\)|riepilogoChat/);
 assert.match(render,/segnaConsegnaComeLetta/);assert.match(render,/apriRichiesta\(n.richiestaId/);
 assert.match(render,/richiesteVisibili.map/);
 assert.doesNotMatch(app,/contaMessaggiNonLetti/);
});
test('vecchie destinazioni chat non apribili neppure tramite navigazione generica',()=>{
 const s=fs.readFileSync('App.js','utf8');const a=s.indexOf('  const setScreen = '),b=s.indexOf('\n  };',a)+5;
 const calls=[];vm.runInNewContext(s.slice(a,b)+"; ['listaChat','chatCollega','chatArchiviate','colleghi','calendar','giochi'].forEach(setScreen);",{setScreenAttiva:v=>calls.push(v)});
 assert.deepEqual(calls,['colleghi','calendar','giochi']);
 assert.doesNotMatch(fs.readFileSync('HomeScreen.js','utf8'),/row\('Chat'/);
 assert.doesNotMatch(fs.readFileSync('socialOptions.ts','utf8'),/id: 'chat'/);
});
test('banner privati e gioco silenziati; consegne e tap utili preservati',async()=>{
 let handler,tap;const opened=[];
 const Notifications={setNotificationHandler:h=>handler=h,addNotificationResponseReceivedListener:fn=>{tap=fn;return{remove(){}};},getLastNotificationResponseAsync:async()=>({notification:{request:{content:{data:{tipo:'chat'}}}}})};
 const api=load('pushNotifications.js',{'expo-notifications':Notifications,'expo-constants':{},'react-native':{Platform:{OS:'ios'}},'./supabase':{supabase:{}}});
 const stop=api.ascoltaTapNotifiche(d=>opened.push(d.tipo));
 for(const tipo of ['chat','messaggio','messaggio_privato','consegna','sfida_gioco','turno_gioco']){
  const result=await handler.handleNotification({request:{content:{data:{tipo}}}});
  assert.ok(Object.values(result).every(v=>v===(!['chat','messaggio','messaggio_privato','sfida_gioco','turno_gioco'].includes(tipo))));
  tap({notification:{request:{content:{data:{tipo}}}}});
 }
 assert.deepEqual(opened,['consegna','sfida_gioco','turno_gioco']);stop();
});

test('pulizia selettiva delle push già consegnate su iOS e Android', async () => {
  for (const OS of ['ios', 'android']) {
    const dismissed = [];
    let onStateChange;
    let removed = false;
    const pending = ['chat', 'messaggio', 'messaggio_privato', 'consegna', 'sfida_gioco', 'turno_gioco', undefined];
    const notifications = {
      setNotificationHandler() {},
      getPresentedNotificationsAsync: async () => pending.map((tipo, i) => ({
        request: { identifier: String(i), content: { data: { tipo } } },
      })),
      dismissNotificationAsync: async id => { dismissed.push(id); },
    };
    const AppState = {
      addEventListener(event, callback) {
        assert.equal(event, 'change');
        onStateChange = callback;
        return { remove() { removed = true; } };
      },
    };
    const api = load('pushNotifications.js', {
      'expo-notifications': notifications, 'expo-constants': {},
      'react-native': { AppState, Platform: { OS } }, './supabase': { supabase: {} },
    });
    const stop = api.rimuoviNotifichePrivateConsegnate();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(dismissed.splice(0), ['0', '1', '2']);
    onStateChange('background');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(dismissed, []);
    onStateChange('active');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(dismissed, ['0', '1', '2']);
    stop();
    assert.equal(removed, true);
  }
});

test('tap da avvio e da listener viene consegnato una sola volta e la chat resta filtrata', async () => {
  let listener;
  const opened = [];
  const response = (identifier, tipo) => ({ notification: { request: { identifier, content: {
    data: { tipo, richiestaId: '4', destinatarioId: 'fixture' },
  } } } });
  const nuova = response('fixture-richiesta', 'richiesta_collega');
  const Notifications = {
    setNotificationHandler() {},
    addNotificationResponseReceivedListener(fn) { listener = fn; return { remove() {} }; },
    getLastNotificationResponseAsync: async () => nuova,
  };
  const api = load('pushNotifications.js', {
    'expo-notifications': Notifications, 'expo-constants': {}, 'react-native': {}, './supabase': { supabase: {} },
  });
  const stop = api.ascoltaTapNotifiche(data => opened.push([data.tipo, data.richiestaId]));
  listener(nuova);
  await Promise.resolve();
  listener(response('fixture-accettata', 'collega_accettato'));
  listener(response('fixture-privata', 'chat'));
  stop();
  listener(response('fixture-dopo-stop', 'richiesta_collega'));
  assert.deepEqual(opened, [['richiesta_collega', '4'], ['collega_accettato', '4']]);
});

test('permesso push negato su iOS e Android non registra token', async () => {
  for (const OS of ['ios', 'android']) {
    const calls = [];
    const Notifications = {
      setNotificationHandler() {}, AndroidImportance: { HIGH: 4 },
      setNotificationChannelAsync: async channel => { calls.push(channel); },
      getPermissionsAsync: async () => ({ status: 'denied' }),
      requestPermissionsAsync: async () => ({ status: 'denied' }),
      getExpoPushTokenAsync: async () => { assert.fail('registrazione token con permesso negato'); },
    };
    const api = load('pushNotifications.js', {
      'expo-notifications': Notifications, 'expo-constants': { expoConfig: { extra: { remotePushEnabled:true } } },
      'react-native': { Platform: { OS } },
      './supabase': { supabase: {
        auth: { getSession: async () => ({ data: { session: { user: { id: 'fixture' } } } }) },
        rpc() { assert.fail('RPC con permesso negato'); },
      } },
    });
    assert.equal(await api.registraPushDispositivo(), null);
    assert.deepEqual(calls, OS === 'android' ? ['default'] : []);
  }
});
