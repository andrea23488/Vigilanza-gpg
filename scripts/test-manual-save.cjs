const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),babel=require('@babel/core');
const source=fs.readFileSync(process.env.APP_UNDER_TEST || 'App.js','utf8');
const ast=babel.parseSync(source,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}});
const root=ast.program.body.find(n=>n.type==='ExportDefaultDeclaration').declaration;
const original=name=>{const n=root.body.body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);assert.ok(n,name);return source.slice(n.start,n.end);};
const clone=x=>JSON.parse(JSON.stringify(x));
const row=(id,day,start='06:00',end='14:00')=>({id,anno:2026,mese:11,giorno:day,tipo:'turno',inizio:start,fine:end,ore:8,extra:1});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function harness(rows=[],options={}){
  let db=clone(rows);const calls=[],alerts=[];
  const e={OFFLINE_TEST:false,isFiduciario:false,saving:false,editingId:null,tipo:'turno',
    inizio:'14:00',fine:'22:00',giorno:7,mese:10,anno:2026,luogo:'Piantonamento',indirizzoServizio:'Sito sintetico',localitaMeteoTurno:'',
    minutiAggiuntiviRetribuiti:'0',extra:'0',modalitaExtraGpg:'automatico',oreExtraGpg:'0',minutiExtraGpg:'0',riposoLavorato:false,
    oreOrdinarieGiornaliereNumero:7,promemoriaTurnoMinuti:0,turni:clone(rows),
    console:{log(){},warn(){}},Alert:{alert:(...args)=>{if(!options.silentAlert)alerts.push(args);}},
    setEsitoSalvataggioManuale:value=>e.esitoSalvataggioManuale=value,setSaving:value=>e.saving=value,
    setTurni:update=>e.turni=typeof update==='function'?update(e.turni):update,
    setEditingId:value=>e.editingId=value,setScreen:value=>e.screen=value,
    programmaPromemoriaTurno:async()=>{},
    creaTurnoUtente:async payload=>{
      calls.push(['POST',clone(payload)]);if(options.gate)await options.gate.promise;
      if(options.error)throw options.error;
      if(options.empty)return null;
      const saved={...payload,id:100};db.push(saved);return clone(saved);
    },
    aggiornaTurnoUtente:async(id,payload)=>{calls.push(['PATCH',id]);const i=db.findIndex(t=>t.id===id);assert.ok(i>=0);db[i]={...db[i],...payload};return clone(db[i]);},
    caricaTurni:async()=>{calls.push(['GET']);if(options.failRefresh)return null;e.turni=clone(db);return clone(db);},
  };
  vm.createContext(e);
  for(const file of ['turniCalcoli.js','straordinariManuali.js','straordinariGpg.js','turniRete.js']){
    const code=fs.readFileSync(file,'utf8').replace(/^import .*;\n/gm,'').replace(/export (function|async function|class|const) /g,'$1 ');
    vm.runInContext(code,e);
  }
  vm.runInContext(['fasciaTurno','creaPayload','inserisciTurno','aggiornaTurno','salvaGiornata'].map(original).join('\n'),e);
  return {e,calls,alerts,db:()=>db};
}
test('regressione: conflitti solo storici non impediscono un nuovo turno in altra data',async()=>{
  const h=harness([row(1,1),row(2,1,'12:00','18:00')]);await h.e.salvaGiornata();
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);assert.equal(h.db().length,3);
});
test('regressione: operazione occupata rende esplicito il return senza inviare',async()=>{
  const h=harness();h.e.saving=true;await h.e.salvaGiornata();
  assert.equal(h.calls.length,0);assert.match(h.e.esitoSalvataggioManuale||'',/Operazione già in corso/);
});
test('errore backend visibile anche se gli alert nativi non vengono visualizzati',async()=>{
  const error=Object.assign(Error('errore sintetico'),{codice:'BACKEND',status:403,postgrestCode:'42501'});
  const h=harness([],{error,silentAlert:true});await h.e.salvaGiornata();
  assert.match(h.e.esitoSalvataggioManuale||'',/HTTP 403.*42501/);assert.equal(h.e.turni.length,0);assert.equal(h.e.saving,false);
});
test('POST pendente: nessuna riga o successo anticipato, poi aggiornamento confermato',async()=>{
  const gate=deferred(),h=harness([],{gate}),pending=h.e.salvaGiornata();
  assert.equal(h.e.turni.length,0);assert.ok(!h.alerts.some(a=>a[0]==='Salvato ✅'));assert.equal(h.e.saving,true);
  gate.resolve();await pending;assert.equal(h.e.turni.length,1);assert.equal(h.e.turni[0].id,100);
  assert.ok(h.alerts.some(a=>a[0]==='Salvato ✅'));assert.equal(h.e.saving,false);
});
test('turni multipli compatibili preservati senza sovrascrittura',async()=>{
  const existing=[row(1,7),row(2,7,'22:00','06:00')],h=harness(existing);await h.e.salvaGiornata();
  assert.equal(h.db().length,3);assert.deepEqual(h.db().slice(0,2),existing);
});
test('duplicati, sovrapposizioni e notturni del giorno precedente non inviano POST',async()=>{
  for(const rows of [[row(1,7,'14:00','22:00')],[row(1,7,'16:00','20:00')],[row(1,6,'22:00','16:00')]]){
    const h=harness(rows);await h.e.salvaGiornata();assert.equal(h.calls.length,0);assert.equal(h.alerts.at(-1)[0],'Turni sovrapposti');
  }
});
test('modifica esclude se stessa ma preserva gli altri servizi',async()=>{
  const h=harness([row(1,7),row(2,7,'22:00','06:00')]);h.e.editingId=1;await h.e.salvaGiornata();
  assert.equal(h.calls[0][0],'PATCH');assert.equal(h.db().length,2);assert.equal(h.db()[1].id,2);
});
test('orari mancanti e validazione payload non inviano richieste',async()=>{
  const h=harness();h.e.inizio='';await h.e.salvaGiornata();assert.equal(h.calls.length,0);assert.equal(h.e.saving,false);
  const invalid=harness();invalid.e.modalitaExtraGpg='manuale';invalid.e.oreExtraGpg='99';await invalid.e.salvaGiornata();
  assert.equal(invalid.calls.length,0);assert.ok(!invalid.alerts.some(a=>a[0]==='Salvato ✅'));
});
test('risposta vuota, rete e timeout non producono successi',async()=>{
  for(const options of [{empty:true},{error:Object.assign(Error('Rete non disponibile'),{codice:'RETE'})},{error:Object.assign(Error('Tempo scaduto'),{codice:'TIMEOUT'})}]){
    const h=harness([],options);await h.e.salvaGiornata();assert.equal(h.e.turni.length,0);assert.equal(h.e.saving,false);
    assert.ok(!h.alerts.some(a=>a[0]==='Salvato ✅'));
  }
});
test('refresh fallito dopo POST conserva il record confermato e avvisa',async()=>{
  const h=harness([],{failRefresh:true});await h.e.salvaGiornata();assert.equal(h.e.turni.length,1);
  assert.match(h.alerts.at(-1)[1],/salvato.*non è stato possibile aggiornare/);
});
test('evento Salva reale chiude la tastiera e invoca il salvataggio una volta',()=>{
  const branch=root.body.body.find(n=>n.type==='IfStatement'&&/screen\s*===\s*'edit'/.test(source.slice(n.test.start,n.test.end)));
  let handler;function walk(n){if(!n||typeof n!=='object')return;if(n.type==='JSXElement'&&n.openingElement.name.name==='TouchableOpacity'){
    const attrs=n.openingElement.attributes;if(attrs.some(a=>a.name?.name==='style'&&source.slice(a.start,a.end).includes('styles.saveButton')))handler=attrs.find(a=>a.name?.name==='onPress').value.expression;
  }for(const v of Object.values(n))if(Array.isArray(v))v.forEach(walk);else if(v&&typeof v==='object')walk(v);}
  walk(branch);assert.ok(handler);const calls=[],e={Keyboard:{dismiss:()=>calls.push('dismiss')},salvaGiornata:()=>calls.push('save')};
  vm.runInNewContext('this.press='+source.slice(handler.start,handler.end),e);e.press();assert.deepEqual(calls,['dismiss','save']);
});
