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
for(const gioco of ['scopa','briscola']){
  test(`${gioco}: assenza colleghi è un esito vuoto, non errore multiplayer`,async()=>{
    const h=mount(gioco,{caricaColleghi:async()=>[],caricaPartiteGioco:async()=>[]});await h.flush();
    assert.match(h.text(),/MP-COLLEGHI-VUOTO/);assert.equal(h.alerts.length,0);h.unmount();
  });
  test(`${gioco}: autenticazione fallita impedisce query e non mostra dati sensibili`,async()=>{
    let queries=0;const h=mount(gioco,{mioUserIdGioco:async()=>{throw Object.assign(Error('SECRET JWT'),{status:401});},caricaColleghi:async()=>{queries++;return[];}});await h.flush();
    assert.match(h.text(),/MP-AUTH-AUTENTICAZIONE/);assert.equal(queries,0);assert.ok(!h.text().includes('SECRET'));assert.ok(!JSON.stringify(h.alerts).includes('SECRET'));h.unmount();
  });
  test(`${gioco}: errori colleghi e partite conservano la fase precisa`,async()=>{
    for(const phase of ['COLLEGHI','PARTITE']){
      const key=phase==='COLLEGHI'?'caricaColleghi':'caricaPartiteGioco';
      const h=mount(gioco,{[key]:async()=>{throw Object.assign(Error('PRIVATE DETAILS'),{code:'PGRST205'});}});await h.flush();
      assert.match(h.text(),new RegExp(`MP-${phase}-TABELLA-PGRST205`));assert.ok(!h.text().includes('MP-COLLEGHI-VUOTO'));assert.ok(!h.text().includes('PRIVATE'));h.unmount();
    }
  });
  test(`${gioco}: permessi RLS distinti da tabella assente`,async()=>{
    const h=mount(gioco,{caricaPartiteGioco:async()=>{throw Object.assign(Error('PRIVATE'),{code:'42501',status:403});}});await h.flush();
    assert.match(h.text(),/MP-PARTITE-PERMESSI-42501-HTTP403/);h.unmount();
  });
  test(`${gioco}: caricamento senza risposta scade e consente uscita immediata`,async()=>{
    const c=clock(),h=mount(gioco,{creaSessioneDiagnostica:()=>d.creaSessioneDiagnostica(c),caricaColleghi:()=>new Promise(()=>{})});await h.flush();
    h.button('Torna alla Sala Giochi');c.expire();await h.flush();assert.match(h.text(),/MP-COLLEGHI-TIMEOUT/);
    assert.equal(h.nodes().filter(n=>n.type==='ActivityIndicator').length,0);h.button('Torna alla Sala Giochi').props.onPress();assert.equal(h.exits,1);h.unmount();assert.equal(c.timers.size,0);
  });
  test(`${gioco}: uscita durante caricamento ignora ogni risposta tardiva`,async()=>{
    const wait=pending(),h=mount(gioco,{caricaColleghi:()=>wait.promise});await h.flush();h.button('Torna alla Sala Giochi').props.onPress();assert.equal(h.exits,1);h.unmount();wait.resolve([]);await h.flush();assert.equal(h.alerts.length,0);
  });
  test(`${gioco}: sfida pendente non è dichiarata riuscita prima del backend`,async()=>{
    const wait=pending();let calls=0;const h=mount(gioco,{caricaPartiteGioco:async()=>[],creaSfidaGioco:()=>{calls++;return wait.promise;}});await h.flush();const op=h.button('SFIDA').props.onPress();await h.flush();
    assert.equal(calls,1);assert.doesNotMatch(h.text(),/Aspettiamo|Sfida inviata/);
    wait.resolve(row(gioco));await op;await h.flush();assert.match(h.text(),/Aspettiamo/);h.unmount();
  });
  test(`${gioco}: creazione confermata e GET fallita restano due esiti distinti`,async()=>{
    let reads=0;const h=mount(gioco,{caricaPartiteGioco:async()=>{if(++reads>1)throw Object.assign(Error('SECRET GET'),{code:'42501'});return[];}});
    await h.flush();await h.button('SFIDA').props.onPress();await h.flush();assert.match(h.text(),/Aspettiamo/);
    assert.match(h.text(),/MP-PARTITE-PERMESSI-42501/);assert.match(h.alerts[0][0],/Sfida confermata/);assert.ok(!JSON.stringify(h.alerts).includes('SECRET'));h.unmount();
  });
  test(`${gioco}: RPC assente e risposta nulla sono diagnosticate senza falso successo`,async()=>{
    for(const response of ['rpc','null']){
      const h=mount(gioco,{caricaPartiteGioco:async()=>[],creaSfidaGioco:async()=>{if(response==='rpc')throw Object.assign(Error('SECRET RPC'),{code:'PGRST202'});return null;}});await h.flush();await h.button('SFIDA').props.onPress();await h.flush();
      assert.match(h.text(),response==='rpc'?/MP-CREA-RPC-PGRST202/:/MP-CREA-FORMATO/);assert.doesNotMatch(h.text(),/Aspettiamo|Sfida inviata|SECRET/);h.unmount();
    }
  });
  test(`${gioco}: timeout creazione blocca nuovi invii e ignora successo tardivo`,async()=>{
    const c=clock(),wait=pending();let count=0;
    const h=mount(gioco,{creaSessioneDiagnostica:()=>d.creaSessioneDiagnostica(c),caricaPartiteGioco:async()=>[],creaSfidaGioco:()=>{count++;return wait.promise;}});await h.flush();
    const first=h.button('SFIDA').props.onPress();await h.flush();c.expire();await first;await h.flush();assert.match(h.text(),/MP-CREA-TIMEOUT/);assert.match(h.text(),/Esito da verificare/);
    await h.button('SFIDA').props.onPress();await h.flush();assert.equal(count,1);wait.resolve(row(gioco));await h.flush();assert.doesNotMatch(h.text(),/Aspettiamo|Sfida inviata/);h.unmount();
  });
  test(`${gioco}: errore Realtime visibile, con uscita disponibile`,async()=>{
    let fail;const h=mount(gioco,{sottoscriviPartitaGioco:(id,onData,onError,onStatus)=>{fail=onError;onStatus('SUBSCRIBED');return()=>{};}});await h.flush();await h.button('SFIDA').props.onPress();await h.flush();
    fail(Error('SECRET CHANNEL'));await h.flush();assert.match(h.text(),/MP-REALTIME-REALTIME/);assert.ok(!h.text().includes('SECRET'));h.button('Torna alla Sala Giochi').props.onPress();assert.equal(h.exits,1);h.unmount();
  });
  test(`${gioco}: mancata conferma Realtime scade senza bloccare l’uscita`,async()=>{
    const c=clock(),h=mount(gioco,{creaSessioneDiagnostica:()=>d.creaSessioneDiagnostica(c),sottoscriviPartitaGioco:()=>()=>{}});
    await h.flush();await h.button('SFIDA').props.onPress();await h.flush();c.expire();await h.flush();
    assert.match(h.text(),/MP-REALTIME-TIMEOUT/);h.button('Torna alla Sala Giochi').props.onPress();h.unmount();assert.equal(c.timers.size,0);
  });
  test(`${gioco}: errori sincroni di apertura o chiusura Realtime non impediscono il menu`,async()=>{
    for(const when of ['start','stop']){
      const h=mount(gioco,{sottoscriviPartitaGioco:(id,onData,onError,onStatus)=>{if(when==='start')throw Error('SECRET START');onStatus('SUBSCRIBED');return()=>{throw Error('SECRET STOP');};}});
      await h.flush();await h.button('SFIDA').props.onPress();await h.flush();
      h.button('Torna alla Sala Giochi').props.onPress();assert.equal(h.exits,1);h.unmount();await h.flush();assert.ok(!JSON.stringify(h.alerts).includes('SECRET'));
    }
  });
  test(`${gioco}: RPC inizializzazione assente visibile, senza spinner infinito o errore nascosto`,async()=>{
    const c=clock(),r={...row(gioco),stato:'in_corso',turno_user_id:'me',stato_partita:{}};let writes=0;
    const h=mount(gioco,{creaSessioneDiagnostica:()=>d.creaSessioneDiagnostica(c),creaSfidaGioco:async()=>r,caricaPartiteGioco:async()=>[r],
      creaStatoScopaOnline:()=>({inizializzato:true}),creaStatoBriscolaOnline:()=>({inizializzato:true}),
      inizializzaStatoPartitaGioco:async()=>{writes++;throw Object.assign(Error('SECRET RPC'),{code:'PGRST202'});}});
    await h.flush();await h.button('SFIDA').props.onPress();await h.flush();assert.equal(writes,1);
    assert.match(h.text(),/MP-INIZIALIZZA-RPC-PGRST202/);assert.equal(h.nodes().some(n=>n.type==='ActivityIndicator'),false);
    c.expire();await h.flush();assert.match(h.text(),/MP-INIZIALIZZA-RPC-PGRST202/);assert.equal(writes,1);h.unmount();
  });
  test(`${gioco}: preparazione in attesa dell’altro giocatore ha un limite e un menu`,async()=>{
    const c=clock(),r={...row(gioco),sfidante_id:'other',sfidato_id:'me',stato:'in_corso',turno_user_id:'other',stato_partita:{}};
    const h=mount(gioco,{creaSessioneDiagnostica:()=>d.creaSessioneDiagnostica(c),caricaPartiteGioco:async()=>[r]});await h.flush();
    h.button('In attesa della mossa').props.onPress();await h.flush();c.expire();await h.flush();
    assert.match(h.text(),/MP-INIZIALIZZA-TIMEOUT/);assert.equal(h.nodes().some(n=>n.type==='ActivityIndicator'),false);
    h.button('Torna alla Sala Giochi').props.onPress();assert.equal(h.exits,1);h.unmount();
  });
  test(`${gioco}: uscita durante annullamento è sempre possibile e non dichiara successo`,async()=>{
    const wait=pending(),h=mount(gioco,{annullaSfidaGioco:()=>wait.promise});await h.flush();await h.button('SFIDA').props.onPress();await h.flush();
    const cancel=h.button('ANNULLA SFIDA').props.onPress();await h.flush();h.button('Torna alla Sala Giochi').props.onPress();assert.equal(h.exits,1);h.unmount();wait.resolve({...row(gioco),stato:'annullata'});await cancel;await h.flush();
  });
}
test('log push: solo codici sanitizzati, nessun errore o record originale',async()=>{
  const calls=[],logs=[];const supabase={auth:{getSession:async()=>({data:{session:{user:{id:'me'}}}})},rpc:async()=>({data:row('scopa')}),functions:{invoke:async()=>({error:Object.assign(Error('SECRET TOKEN EMAIL'),{details:'PRIVATE',code:'42501'})})}};
  const sandbox={exports:{},console:{log:(...args)=>logs.push(args)},require:name=>name==='./supabase'?{supabase}:d};
  vm.runInNewContext(babel.transformSync(fs.readFileSync('giochiMultiplayerApi.js','utf8'),{plugins:['@babel/plugin-transform-modules-commonjs'],configFile:false,babelrc:false}).code,sandbox);
  await sandbox.exports.creaSfidaGioco('scopa','other');await tick();assert.equal(logs.length,1);assert.deepEqual(JSON.parse(JSON.stringify(logs)),[['MP-PUSH-PERMESSI-42501']]);
});
test('chiusura canale rifiutata: nessuna rejection non gestita e solo codice sicuro',async()=>{
  const logs=[];const channel={on(){return this;},subscribe(cb){cb('SUBSCRIBED');return this;}};
  const supabase={channel:()=>channel,removeChannel:async()=>{throw Error('SECRET TOKEN');}};
  const sandbox={exports:{},console:{log:(...args)=>logs.push(args)},require:name=>name==='./supabase'?{supabase}:d};
  vm.runInNewContext(babel.transformSync(fs.readFileSync('giochiMultiplayerApi.js','utf8'),{plugins:['@babel/plugin-transform-modules-commonjs'],configFile:false,babelrc:false}).code,sandbox);
  const stop=sandbox.exports.sottoscriviPartitaGioco('p',()=>{},()=>{},()=>{});stop();await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(logs)),[['MP-REALTIME-REALTIME']]);
});
