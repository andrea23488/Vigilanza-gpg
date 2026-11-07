const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),babel=require('@babel/core');
const React=require('react');
const compile=file=>babel.transformSync(fs.readFileSync(file,'utf8'),{babelrc:false,configFile:false,
  plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']}).code;
const clone=value=>JSON.parse(JSON.stringify(value));
const row=(extra={})=>({id:'record-private-987',user_id:'user-private-123',anno:2026,mese:10,giorno:5,
  tipo:'turno',inizio:'06:00:00',fine:'14:00:00',ore:8,extra:0,riposo_lavorato:false,
  luogo:'SECRET PLACE',indirizzo_servizio:'SECRET ADDRESS',nota:'test "slash\\ ,.:()*',optional:null,...extra});
function api(options={}) {
  const calls=[],progress=[];let sessions=0;
  const records=options.records||[row()];
  const session=()=>{
    sessions++;
    if(options.sessionError)throw Error('SECRET TOKEN URL');
    const id=options.switchSession&&sessions>1?'changed':options.userId||'user-private-123';
    return {data:{session:options.noSession?null:{user:{id},access_token:'SECRET JWT'}}};
  };
  const imports={'./supabase':{supabase:{auth:{getSession:async()=>session()}}}};
  const fetch=async(url,request)=>{
    assert.equal(request.method,'GET','diagnostica non può scrivere');
    calls.push({url,method:request.method});
    if(options.network)throw Error('SECRET NETWORK PAYLOAD');
    const q=new URL(url).searchParams;
    const filtered=q.has('id');
    if(options.httpError&&filtered)return{ok:false,status:options.httpError,text:async()=>JSON.stringify({code:options.code||'PGRST100',message:'SECRET SERVER',details:'SECRET DATA'})};
    if(options.malformed)return{ok:true,status:200,text:async()=>'{SECRET MALFORMED'};
    const data=filtered?(options.empty?[]:records.filter(r=>q.get('id')===`eq.${r.id}`).map(r=>({id:r.id,user_id:r.user_id}))):records;
    return{ok:true,status:200,text:async()=>JSON.stringify(data)};
  };
  for(const file of ['turniRete','turniApi']) {
    const ctx={exports:{},require:name=>imports[name],URLSearchParams,AbortController,setTimeout,clearTimeout,fetch,
      process:{env:{EXPO_PUBLIC_SUPABASE_URL:'https://fixture.invalid',EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'SECRET KEY'}}};
    vm.runInNewContext(compile(file+'.js'),ctx);imports['./'+file]=ctx.exports;
  }
  return{calls,progress,run:(args={})=>imports['./turniApi'].diagnosticaEliminazioneTurni({expectedRows:[row()],expectedUserId:'user-private-123',
    onProgress:lines=>progress.push(clone(lines)),...args})};
}
function privateConfig() {
  const config=require('../app.json').expo;
  const result=require('../app.config.js')({config:clone(config)});
  return result;
}
function identity() {
  const c={exports:{}};vm.runInNewContext(compile('privateIphoneDiagnostics.js'),c);return c.exports;
}
test('gate: pannelli solo con identità privata iOS e revisione diagnostica attesa',()=>{
  const f=identity().privateIphoneIdentity,c=privateConfig();
  assert.ok(f(c,'ios','1').includes('iphone-diag-1'));
  assert.equal(f(c,'android','1'),null);
  assert.equal(f({...c,ios:{bundleIdentifier:'com.official'}},'ios','1'),null);
  assert.equal(f({...c,extra:{privateIosRealTest:true}},'ios','1'),null);
  assert.equal(f({...c,extra:{...c.extra,privateIosRealTest:false}},'ios','1'),null);
  const bad=clone(c);bad.extra.privateIphoneDiagnostics={revision:'iphone-diag-1',sourceHash:'SECRET TOKEN',buildId:'https://secret.invalid'};
  const text=f(bad,'ios','PRIVATE NAME');assert.ok(!/SECRET|secret.invalid|PRIVATE NAME/.test(text));
});
test('impronta riproducibile corrisponde ai moduli attuali; build ID assente è esplicito',()=>{
  const c=privateConfig();assert.match(c.extra.privateIphoneDiagnostics.sourceHash,/^[a-f0-9]{16}$/);
  assert.equal(c.extra.privateIphoneDiagnostics.sourceHash,privateConfig().extra.privateIphoneDiagnostics.sourceHash);
  assert.ok(identity().privateIphoneIdentity(c,'ios','1').includes('Build EAS: non disponibile'));
});
test('GET positiva: snapshot, identificativi, tipi e filtri, progressi senza dati personali',async()=>{
  const h=api(),result=await h.run(),text=JSON.stringify([result,h.progress]);
  assert.equal(h.calls.length,2);assert.ok(h.calls.every(c=>c.method==='GET'));
  assert.match(text,/preliminari superati/);assert.match(text,/S1/);assert.match(text,/non verifica policy RLS DELETE/);
  for(const secret of ['SECRET','record-private-987','user-private-123','fixture.invalid'])assert.ok(!text.includes(secret),secret);
  const q=new URL(h.calls[1].url).searchParams;
  assert.equal(q.get('id'),'eq.record-private-987');assert.equal(q.get('user_id'),'eq.user-private-123');
  assert.equal(q.get('optional'),'is.null');assert.equal(q.get('riposo_lavorato'),'eq.false');
  assert.equal(q.get('nota'),'eq.'+row().nota);
  assert.equal(q.get('select'),'id,user_id');assert.equal(q.get('limit'),'2');
  assert.ok(h.progress.length>4);
});
test('blocchi busy/offline/incerto/selezione vuota non effettuano richieste',async()=>{
  for(const flag of ['busy','saving','offline','uncertain']){const h=api();const report=await h.run({preconditions:{[flag]:true}});assert.equal(h.calls.length,0);assert.match(report.join(' '),/Blocco/);}
  for(const args of [{expectedRows:[]},{expectedUserId:null},{expectedRows:Array.from({length:33},()=>row())}]){
    const h=api();assert.match((await h.run(args)).join(' '),/Blocco/);assert.equal(h.calls.length,0);
  }
});
test('sessione assente, incoerente o fallita: niente rete e niente testo grezzo',async()=>{
  for(const options of [{noSession:true},{userId:'other'},{sessionError:true}]){
    const h=api(options),text=(await h.run()).join(' ');assert.equal(h.calls.length,0);assert.ok(!text.includes('SECRET'));
    assert.match(text,/Blocco|Interruzione/);
  }
});
test('snapshot modificato o assente ferma la prova filtri',async()=>{
  for(const records of [[row({ore:9})],[],[row(),row()]]){
    const h=api({records}),text=(await h.run()).join(' ');assert.equal(h.calls.length,1);assert.match(text,/snapshot assente, duplicato o modificato/);
  }
});
test('id, proprietario, tipo e campi obbligatori non validi sono spiegati senza esporre valori',async()=>{
  const missing=row();delete missing.inizio;
  for(const r of [row({id:null}),row({user_id:'other'}),row({tipo:'ferie'}),missing]){
    const h=api({records:[r]}),report=await h.run({expectedRows:[r]});assert.equal(h.calls.length,1);assert.match(report.join(' '),/blocco identificativo/);
  }
});
test('oggetti e array reali non confrontabili: blocco prima della prova GET dei filtri',async()=>{
  for(const value of [{secret:'PRIVATE'},['PRIVATE']]){
    const r=row({payload:value}),h=api({records:[r]});const report=await h.run({expectedRows:[r]});
    assert.equal(h.calls.length,1);assert.match(report.join(' '),/non è confrontabile/);assert.ok(!report.join(' ').includes('PRIVATE'));
  }
});
test('server rifiuta schema o filtri: HTTP e codice validato, nessun corpo remoto',async()=>{
  for(const code of ['PGRST100','42703','SECRET URL https://secret.invalid']){
    const h=api({httpError:400,code}),text=(await h.run()).join(' ');assert.match(text,/HTTP 400/);assert.match(text,/Fase 4/);
    assert.ok(!text.includes('SECRET'));if(code==='42703')assert.ok(text.includes('42703'));
  }
});
test('GET negata, filtri senza righe, rete e JSON malformato non diventano successi',async()=>{
  for(const options of [{httpError:403},{empty:true},{network:true},{malformed:true}]){
    const h=api(options),text=(await h.run()).join(' ');assert.doesNotMatch(text,/preliminari superati/);assert.doesNotMatch(text,/SECRET/);
  }
});
test('cambio sessione durante diagnostica invalida il risultato',async()=>{
  const h=api({switchSession:true}),text=(await h.run()).join(' ');assert.match(text,/sessione cambiata/);assert.doesNotMatch(text,/preliminari superati/);
});
// Reuse the real component harness; do not register its existing tests twice.
function calendarHarness() {
  let code=fs.readFileSync('scripts/test-turni-rapidi-operazioni.cjs','utf8');
  // Add diagnostic props without depending on the other options in the shared harness.
  const signature = 'function ui(h, {';
  const props = 'anno:year,mese:month,records:';
  assert.equal(code.split(signature).length - 1, 1, 'Firma del supporto UI non riconosciuta');
  assert.equal(code.split(props).length - 1, 1, 'Passaggio proprietà CalendarScreen non riconosciuto');
  code=code.replace(signature, signature + 'diagnosticProps={},')
    .replace(props, '...diagnosticProps,' + props);
  const c={module:{exports:{}},require:name=>name==='node:test'?{test:()=>{}}:require(name),setImmediate,URL,URLSearchParams,AbortController,setTimeout,clearTimeout};
  vm.runInNewContext(code+'\nmodule.exports={harness,ui,record};',c);return c.module.exports;
}
test('UI reale: modalità diagnostica raggiunge solo il lettore, doppio tap non cancella',async()=>{
  const {harness,ui,record}=calendarHarness(),h=harness({conditional:true,records:[record(1,5)]});
  let resolve,calls=0,selection;const gate=new Promise(r=>resolve=r);
  const view=ui(h,{diagnosticProps:{diagnosticsIdentity:'Diagnostica privata',diagnoseDeletion:async(rows,onProgress)=>{
    calls++;selection=clone(rows);onProgress(['Fase 2: sessione verificata.']);await gate;return['Esito simulato: nessuna DELETE.'];}}});
  view.render().press('Turni rapidi');view.render().press('Diagnostica Turni rapidi in sola lettura');
  view.render().press('Elimina · selezione dei servizi');await view.render().day(5);
  const r=view.render();assert.ok(r.html.includes('Diagnostica sola lettura'));assert.ok(!r.nodes.some(n=>n.accessibilityLabel==='Conferma eliminazione'));
  const pending=r.press('Analizza senza eliminare');r.press('Analizza senza eliminare');
  assert.equal(calls,1);assert.equal(selection[0].id,1);assert.ok(view.render().html.includes('Fase 2'));
  assert.equal(h.calls.length,0);assert.ok(!view.render().nodes.some(n=>n.accessibilityLabel==='Conferma eliminazione'));
  resolve();await pending;assert.ok(view.render().html.includes('Esito simulato'));assert.equal(h.records().length,1);
  assert.equal(h.calls.length,0);view.cleanup();
});
test('UI normale senza gate: interruttore diagnostico assente, conferma precedente conservata',async()=>{
  const {harness,ui,record}=calendarHarness(),h=harness({conditional:true,records:[record(1,5)]}),view=ui(h);
  view.render().press('Turni rapidi');assert.ok(!view.render().html.includes('Diagnostica sola lettura'));
  view.render().press('Elimina · selezione dei servizi');await view.render().day(5);
  assert.ok(view.render().nodes.some(n=>n.accessibilityLabel==='Conferma eliminazione'));view.cleanup();
});
function ringsHarness() {
  const refs=[],effects=[],timers=new Set(),values=[];let refSlot=0,effectSlot=0,startCalls=0,stopCalls=0;
  const react={...React,useRef:initial=>{const i=refSlot++;return refs[i]||(refs[i]={current:initial});},
    useEffect:(fn,deps)=>{const i=effectSlot++,old=effects[i];if(!old||deps.some((d,j)=>d!==old.deps[j]))effects[i]={fn,deps,cleanup:old?.cleanup,pending:true};}};
  class Value {
    constructor(){this.listeners=new Map();values.push(this);}
    setValue(){} stopAnimation(){} interpolate(x){return x;}
    addListener(fn){const id=String(this.listeners.size);this.listeners.set(id,fn);return id;}
    removeListener(id){this.listeners.delete(id);}
    sample(value){for(const fn of this.listeners.values())fn({value});}
  }
  const imports={react,'react-native':{View:'View',Easing:{linear:x=>x},Animated:{Value,View:'AnimatedView',timing:()=>({}),
    loop:()=>({start:()=>startCalls++,stop:()=>stopCalls++})}},'react-native-svg':{},'./homeElectric':{COLORI_NEON_HOME:[]}};
  const c={exports:{},require:name=>imports[name],setInterval:fn=>{timers.add(fn);return fn;},clearInterval:fn=>timers.delete(fn)};
  vm.runInNewContext(compile('HomeArtwork.js'),c);
  const render=props=>{refSlot=0;effectSlot=0;c.exports.AnimatedCoreRings.type({size:200,enabled:true,...props});
    for(const e of effects)if(e.pending){e.cleanup?.();e.cleanup=e.fn();e.pending=false;}};
  return{render,values,tick:()=>{for(const fn of timers)fn();},starts:()=>startCalls,stops:()=>stopCalls,
    cleanup:()=>{for(const e of effects)e.cleanup?.();},timerCount:()=>timers.size};
}
test('osservatore nativo: avvii, campioni e arresti; aprire/chiudere non riavvia i loop',()=>{
  const h=ringsHarness(),reports=[],observe=data=>reports.push(clone(data));
  h.render({onDiagnostic:null});assert.equal(h.starts(),3);assert.equal(h.timerCount(),0);
  h.render({onDiagnostic:observe});assert.equal(h.starts(),3);assert.equal(reports.at(-1).starts,1);
  h.values[0].sample(.1);h.values[0].sample(.2);h.values[1].sample(.2);h.values[1].sample(.3);h.tick();
  assert.equal(reports.at(-1).innerChanged,true);assert.equal(reports.at(-1).outerChanged,true);
  h.tick();assert.equal(reports.at(-1).innerChanged,false);
  h.render({enabled:false,onDiagnostic:observe});h.tick();assert.equal(h.stops(),3);assert.equal(reports.at(-1).running,false);
  h.render({enabled:true,onDiagnostic:observe});h.tick();assert.equal(h.starts(),6);assert.equal(reports.at(-1).starts,2);
  h.render({onDiagnostic:null});assert.equal(h.starts(),6);assert.equal(h.timerCount(),0);
  assert.equal(h.values[0].listeners.size,0);assert.equal(h.values[1].listeners.size,0);h.cleanup();
});
test('Home diagnostica mostra condizioni e fallimenti, assente senza gate',()=>{
  let code=fs.readFileSync('scripts/test-home-navigation.cjs','utf8');
  code=code.replace('0: options.now ?? value,','7: options.diagnosticsOpen ?? false, 8: options.ringDiagnostic ?? value, 9: options.readStatus ?? value, 0: options.now ?? value,');
  const c={module:{exports:{}},require:name=>name==='node:test'?{test:()=>{}}:require(name)};
  vm.runInNewContext(code+'\nmodule.exports={render};',c);
  const render=c.module.exports.render;
  assert.ok(!render().presses.has('Diagnostica privata Home'));
  const r=render(null,{props:{diagnosticsIdentity:'Diagnostica privata · iphone-diag-1'},diagnosticsOpen:true,
    reduced:true,energy:true,ready:false,readStatus:{accessibility:'fallita',storage:'fallita'}});
  assert.ok(r.presses.has('Diagnostica privata Home'));assert.ok(r.html.includes('lettura fallita'));
  assert.ok(r.html.includes('Animazione richiesta: no'));assert.ok(r.html.includes('Risparmio Home: attivo'));
  assert.ok(r.html.includes('Risparmio batteria iOS: non rilevabile'));
});
test('analizzatore isolato: AST non contiene chiamate alle funzioni di scrittura',()=>{
  const source=fs.readFileSync('turniApi.js','utf8'),code=source.slice(source.indexOf('export async function diagnosticaEliminazioneTurni'));
  assert.doesNotMatch(code,/method:\s*['"](?:DELETE|POST|PATCH|PUT)['"]/);
  assert.doesNotMatch(code,/(?:eliminaTurnoUtente|eliminaTurnoVerificato|creaTurnoUtente|aggiornaTurnoUtente)\s*\(/);
});
