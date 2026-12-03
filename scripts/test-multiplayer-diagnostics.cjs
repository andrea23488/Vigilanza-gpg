const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),babel=require('@babel/core');
const {mount,pending,diagnosticTools:d}=require('./test-sfide-colleghi.cjs');
const tick=()=>new Promise(setImmediate);
const row=gioco=>({id:'p',gioco,sfidante_id:'me',sfidato_id:'other',stato:'in_attesa'});
function clock(){let id=0;const timers=new Map();return {timers,setTimer:fn=>{timers.set(++id,fn);return id;},clearTimer:id=>timers.delete(id),expire(){for(const[id,fn]of [...timers]){timers.delete(id);fn();}}};}
test('classificazione: autenticazione, permessi, tabelle, RPC, Realtime e rete',()=>{
  for(const [phase,error,type] of [
    ['AUTH',{status:401},'AUTENTICAZIONE'],['AUTH',{name:'AuthRetryableFetchError',message:'SECRET'},'RETE'],['COLLEGHI',{code:'42501'},'PERMESSI'],
    ['COLLEGHI',{code:'42P01'},'TABELLA'],['PARTITE',{code:'PGRST205'},'TABELLA'],
    ['CREA',{code:'PGRST202'},'RPC'],['INIZIALIZZA',{code:'42883'},'RPC'],
    ['REALTIME',Error('SECRET CHANNEL TOKEN'),'REALTIME'],['PARTITE',TypeError('Network request failed SECRET'),'RETE'],
  ])assert.equal(d.diagnosticaMultiplayer(phase,error).categoria,type);
});
test('nessun dato remoto o personale in codici, messaggi o errori diagnostici',async()=>{
  const secret='SECRET JWT EMAIL example@test.invalid https://secret.invalid';
  for(const code of ['PGRST205',secret]){
    const error=Object.assign(Error(secret),{code,details:secret,hint:secret,url:secret,token:secret});
    const diagnostic=d.diagnosticaMultiplayer(secret,error);
    assert.ok(!JSON.stringify(diagnostic).includes(secret));assert.ok(!d.testoDiagnosticoMultiplayer(diagnostic).includes('example@'));
    const session=d.creaSessioneDiagnostica();await assert.rejects(session.run('PARTITE',()=>Promise.reject(error)),e=>!JSON.stringify(e).includes(secret));session.close();
  }
});
test('deadline: fine attesa, esito incerto solo per scritture, nessuna ripetizione',async()=>{
  for(const write of [false,true]){const c=clock(),session=d.creaSessioneDiagnostica(c),wait=pending();let calls=0;
    const promise=session.run('CREA',()=>{calls++;return wait.promise;},{scrittura:write});const check=assert.rejects(promise,e=>e.diagnostica.categoria==='TIMEOUT'&&e.diagnostica.incerto===write);
    await tick();c.expire();await check;assert.equal(calls,1);assert.equal(c.timers.size,0);wait.resolve({id:'late'});await tick();assert.equal(calls,1);session.close();}
});
test('chiusura: timer rimossi, errore annullato, risultati tardivi ignorati',async()=>{
  const c=clock(),session=d.creaSessioneDiagnostica(c),wait=pending();const operation=session.run('AUTH',()=>wait.promise);
  const check=assert.rejects(operation,e=>e.diagnostica.categoria==='ANNULLATO');await tick();session.close();await check;assert.equal(c.timers.size,0);wait.resolve('PRIVATE USER');await tick();
});
test('nessuna richiesta parte se la schermata viene chiusa prima del microtask',async()=>{
  const session=d.creaSessioneDiagnostica();let calls=0;const op=session.run('CREA',()=>{calls++;return{};},{scrittura:true});
  const check=assert.rejects(op);session.close();await check;assert.equal(calls,0);
});
test('risposta sfida: null, formato errato e partecipanti inattesi non sono successi',()=>{
  for(const data of [null,{},row('briscola'),{...row('scopa'),sfidato_id:'wrong'}])assert.throws(()=>d.verificaPartitaMultiplayer(data,'CREA','scopa',{sfidato_id:'other'}));
  assert.equal(d.verificaPartitaMultiplayer(row('scopa'),'CREA','scopa',{sfidato_id:'other'}).id,'p');
});
function apiCon(supabase, logs) {
  const sandbox = { exports: {}, console: { warn: (...args) => logs.push(args) }, require: () => ({ supabase }) };
  vm.runInNewContext(babel.transformSync(fs.readFileSync('giochiMultiplayerApi.js', 'utf8'), {
    plugins: ['@babel/plugin-transform-modules-commonjs'], configFile: false, babelrc: false,
  }).code, sandbox);
  return sandbox.exports;
}
test('notifiche solo per sfide create e log privi dei dettagli remoti', async () => {
  const logs = [], invii = [];
  let creata = false;
  const api = apiCon({
    rpc: async () => ({ data: { creata, partita: { ...row('scopa'), versione: 0 } } }),
    functions: { invoke: async (_, payload) => {
      invii.push(payload.body);
      return { error: Error('SECRET JWT EMAIL') };
    } },
  }, logs);
  await api.creaSfidaGioco('scopa', 'other');
  assert.equal(invii.length, 0);
  creata = true;
  await api.creaSfidaGioco('scopa', 'other');
  await tick();
  assert.equal(invii[0].versione, 0);
  assert.match(JSON.stringify(logs), /Push partita non disponibile/);
  assert.doesNotMatch(JSON.stringify(logs), /SECRET/);
});
test('riconnessione Realtime rilegge le partite; chiusura rifiutata omette dati sensibili', async () => {
  const logs = [], filtri = [];
  let onStatus, letture = 0;
  const channel = {
    on(_, filtro) { filtri.push(filtro.filter); return this; },
    subscribe(cb) { onStatus = cb; return this; },
  };
  const api = apiCon({ channel: () => channel, removeChannel: async () => { throw Error('SECRET'); } }, logs);
  const stop = api.osservaPartiteGioco('me', () => letture++);
  onStatus('SUBSCRIBED');
  onStatus('CHANNEL_ERROR');
  onStatus('SUBSCRIBED');
  assert.deepEqual(filtri, ['sfidante_id=eq.me', 'sfidato_id=eq.me']);
  assert.equal(letture, 2);
  stop();
  await tick();
  assert.match(JSON.stringify(logs), /Chiusura Realtime/);
  assert.doesNotMatch(JSON.stringify(logs), /SECRET/);
});
