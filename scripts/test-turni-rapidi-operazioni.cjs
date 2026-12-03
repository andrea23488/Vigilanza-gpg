const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),babel=require('@babel/core');
const React=require('react');
const platform=require('../app.json').expo.extra.privateAndroidRealTest?'android':'ios';
const {renderToStaticMarkup}=require('react-dom/server');
const app=fs.readFileSync('App.js','utf8');
const ast=babel.parseSync(app,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}});
const root=ast.program.body.find(n=>n.type==='ExportDefaultDeclaration').declaration;
const source=name=>{const n=root.body.body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);assert.ok(n,name);return app.slice(n.start,n.end);};
const compile=file=>babel.transformSync(fs.readFileSync(file,'utf8'),{babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']}).code;
const modules={};
for(const name of ['turniCalcoli','turniRapidiAnteprima','turniRapidiOperazioni','calendarioLayout']){
  const c={exports:{},require:key=>{assert.ok(modules[key],key);return modules[key];}};
  vm.runInNewContext(compile(name+'.js'),c);modules['./'+name]=c.exports;
}
const {creaCoordinatoreTurniRapidi}=modules['./turniRapidiOperazioni'];
const {creaAnteprimaRapidi}=modules['./turniRapidiAnteprima'];
const quick={id:'sera',nome:'Sera',inizio:'14:00',fine:'22:00',operativita:'Piantonamento',postazione:'Aeroporto'};
const record=(id,day,start='06:00',end='14:00',extra={})=>({id,anno:2026,mese:10,giorno:day,tipo:'turno',inizio:start,fine:end,ore:8,luogo:'Servizio',user_id:'fixture',...extra});
const clone=value=>JSON.parse(JSON.stringify(value));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};

function harness(options={}){
  let db=clone(options.records||[]),local=clone(db),nextId=100;
  const calls=[],publications=[],opened=[];
  const editor={tipo:'turno',inizio:'06:00',fine:'14:00',minutiAggiuntiviRetribuiti:'0',extra:'0',
    modalitaExtraGpg:'automatico',oreExtraGpg:'0',minutiExtraGpg:'0',giorno:1,mese:9,anno:2026,
    luogo:'Editor da preservare',indirizzoServizio:'Indirizzo precedente',localitaMeteoTurno:'Roma',riposoLavorato:false,
    isFiduciario:!!options.fiduciario,oreOrdinarieGiornaliereNumero:options.soglia||7};
  vm.createContext(editor);
  for(const name of ['turniCalcoli','straordinariManuali','straordinariGpg'])vm.runInContext(fs.readFileSync(name+'.js','utf8').replace(/^import .*;\n/gm,'').replaceAll('export function ','function '),editor);
  vm.runInContext(source('fasciaTurno')+'\n'+source('creaPayload')+'\n'+source('inserisciTurno'),editor);
  const control={userId:'fixture',offline:false,saving:false,configKey:'gpg-7',readCount:0,...options.control};
  const services={
    context:()=>control,
    build:input=>editor.creaPayload(input),
    read:async()=>{calls.push(['GET']);control.readCount++;if(control.failRead||control.failRefresh&&control.readCount>1)throw Error('rete');return clone(db);},
    create:async payload=>editor.inserisciTurno(payload),
    publish:(rows,user)=>{assert.equal(user,control.userId);local=clone(rows);publications.push(clone(rows));},
    onBusy:value=>{control.saving=value;},
  };
  editor.creaTurnoUtente=async payload=>{
    calls.push(['POST',clone(payload)]);
    if(control.gate)await control.gate.promise;
    if(control.failure==='backend')throw Object.assign(Error('rifiuto'),{codice:'BACKEND',status:400});
    if(control.failure==='network-before'||control.failure==='timeout-before')throw Object.assign(Error('incerto'),{codice:control.failure.startsWith('timeout')?'TIMEOUT':'RETE'});
    const saved={...clone(payload),id:nextId++,user_id:control.userId};db.push(saved);
    if(control.failure==='network-after')throw Object.assign(Error('risposta persa'),{codice:'RETE'});
    if(control.failure==='missing-id')return{...saved,id:undefined};
    return clone(saved);
  };
  const http=[];
  const matches=(row,query)=>[...query].every(([key,filter])=>{
    if(key==='select')return true;
    if(filter==='is.null')return row[key]===null;
    assert.ok(filter.startsWith('eq.'));
    const value=filter.slice(3); // eq semplice: valore letterale, nessun JSON.parse.
    return String(row[key])===String(value);
  });
  const fetch=async(url,request)=>{
    const query=new URL(url).searchParams;http.push({url,method:request.method,headers:request.headers});
    const response=(rows,status=200)=>({ok:status<400,status,text:async()=>JSON.stringify(rows)});
    if(request.method==='DELETE'){
      const id=db.find(t=>matches(t,new URLSearchParams({id:query.get('id')})))?.id;
      calls.push(['DELETE-CONDITIONAL',id]);
      if(control.deleteGate)await control.deleteGate.promise;
      if(control.failDelete)throw Error('rete');
      if(control.httpError)return response({message:'rifiutato'},control.httpError);
      if(control.mutateDuringDelete)db=db.map(t=>t.id===id?{...t,luogo:'Modificato da altro dispositivo'}:t);
      if(control.deleteElsewhere)db=[];
      const removed=control.rejectDeleteId===id?[]:db.filter(t=>matches(t,query));
      if(!control.keepAfterDelete)db=db.filter(t=>!removed.includes(t));
      if(control.failAfterDelete)throw Error('risposta persa');
      if(control.switchUser)control.userId='altro';
      if(control.malformedDelete)return response({unexpected:true});
      return response(removed);
    }
    assert.equal(request.method,'GET');
    if(control.failVerification)throw Error('verifica non disponibile');
    return response(db.filter(t=>matches(t,query)).map(t=>({id:t.id,user_id:t.user_id})));
  };
  const apiModules={'./supabase':{supabase:{auth:{getSession:async()=>({data:{session:{user:{id:control.userId},access_token:'test-jwt'}}})}}}};
  for(const name of ['turniRete','turniApi']){
    const ctx={exports:{},require:key=>{assert.ok(apiModules[key],key);return apiModules[key];},
      process:{env:{EXPO_PUBLIC_SUPABASE_URL:'https://fixture.invalid',EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'test-public'}},
      URLSearchParams,AbortController,setTimeout,clearTimeout,fetch};
    vm.runInNewContext(compile(name+'.js'),ctx);apiModules['./'+name]=ctx.exports;
  }
  const api=apiModules['./turniApi'];
  if(options.conditional)services.removeIfUnchanged=(id,expected,user)=>api.eliminaTurnoUtente(id,{expected,expectedUserId:user});
  const ops=creaCoordinatoreTurniRapidi(services);
  return{ops,api,http,editor,control,calls,publications,services,opened,records:()=>clone(db),local:()=>clone(local),mutate:fn=>{db=fn(db);}};
}

test('inserimenti successivi su date distinte: stesso payload manuale GPG/fiduciario, editor preservato',async()=>{
  for(const fiduciario of [false,true])for(const soglia of [7,8]){
    const h=harness({fiduciario,soglia});const before=clone(Object.fromEntries(Object.entries(h.editor).filter(([,v])=>typeof v!=='function')));
    assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'saved');
    const payload=h.calls.find(c=>c[0]==='POST')[1];
    const manual={...before,tipo:'turno',giorno:5,anno:2026,mese:9,inizio:'14:00',fine:'22:00',luogo:'Piantonamento',indirizzoServizio:'Aeroporto',localitaMeteoTurno:''};
    Object.assign(h.editor,manual);assert.deepEqual(clone(h.editor.creaPayload()),payload);
    Object.assign(h.editor,before);
    assert.equal((await h.ops.inserisci(quick,'2027-01-01')).status,'saved');
    assert.equal(h.calls.filter(c=>c[0]==='POST').length,2);assert.equal(h.local().length,2);
    assert.equal(h.records()[1].anno,2027);assert.equal(h.records()[1].mese,1);
    assert.equal(h.editor.giorno,before.giorno);assert.equal(h.editor.luogo,before.luogo);
  }
});
test('conflitti storici tra loro su un’altra data non bloccano il nuovo turno rapido',async()=>{
  const storico=[record(1,1,'06:00','14:00'),record(2,1,'12:00','18:00')];
  const h=harness({records:storico});
  const result=await h.ops.inserisci(quick,'2026-10-07');
  assert.equal(result.status,'saved');
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);
  assert.equal(h.records().length,3);
  assert.deepEqual(h.records().slice(0,2),storico);
});
test('blocco sincrono del doppio tocco: un solo POST e nessun successo anticipato',async()=>{
  const gate=deferred(),h=harness({control:{gate}});
  const first=h.ops.inserisci(quick,'2026-10-05');assert.equal(h.ops.getState().busy,true);
  assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'busy');await tick();
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);assert.equal(h.local().length,0);assert.notEqual(h.ops.getState().status,'saved');
  gate.resolve();assert.equal((await first).status,'saved');assert.equal(h.local().length,1);
  assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'conflict');assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);
});
test('notturni e turni multipli: aggiunta compatibile, duplicati e conflitti oltre il mese',async()=>{
  const h=harness({records:[record(1,5)]});const inserted=await h.ops.inserisci(quick,'2026-10-05');
  assert.equal(inserted.status,'saved');assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);
  assert.equal(h.records().length,2);
  const night={...quick,inizio:'22:00',fine:'06:00'};
  assert.equal((await h.ops.inserisci(night,'2026-10-06')).status,'saved');assert.equal(h.records().at(-1).ore,8);
  const next=harness({records:[record(2,1,'05:00','10:00',{mese:11})]});
  assert.equal((await next.ops.inserisci(night,'2026-10-31')).status,'conflict');assert.ok(next.calls.every(c=>c[0]!=='POST'));
  const overlap=harness({records:[record(3,5,'16:00','20:00')]});
  assert.equal((await overlap.ops.inserisci(quick,'2026-10-05')).status,'conflict');
  assert.equal(overlap.calls.filter(c=>c[0]==='POST').length,0);
});
test('riposi, ferie, date e orari non validi impediscono qualsiasi POST',async()=>{
  for(const tipo of ['riposo','ferie','malattia']){
    const h=harness({records:[record(1,5,'','',{tipo})]});assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'conflict');
    assert.equal(h.calls.filter(c=>c[0]==='POST').length,0);
  }
  for(const [m,date] of [[{...quick,inizio:'25:00'},'2026-10-05'],[quick,'2026-02-30']]){
    const h=harness();await h.ops.inserisci(m,date);assert.equal(h.calls.filter(c=>c[0]==='POST').length,0);
  }
});
test('errore di lettura prima dell’invio e rifiuto esplicito: nessun successo o tentativo automatico',async()=>{
  const read=harness({control:{failRead:true}});assert.equal((await read.ops.inserisci(quick,'2026-10-05')).status,'error');
  assert.equal(read.calls.filter(c=>c[0]==='POST').length,0);
  const h=harness({control:{failure:'backend'}});assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'error');
  assert.equal(h.local().length,0);assert.equal(h.ops.getState().uncertain,false);
  h.control.failure=null;assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'saved');
});
test('rete e timeout con esito sconosciuto: rilettura obbligatoria, nessun reinvio anche se la lettura non trova righe',async()=>{
  for(const failure of ['network-before','timeout-before']){
    const h=harness({control:{failure}});assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'uncertain');
    assert.equal(h.ops.getState().uncertain,true);assert.equal(h.local().length,0);
    const count=h.calls.filter(c=>c[0]==='POST').length;
    h.control.failure=null;await h.ops.inserisci(quick,'2026-10-05');await h.ops.verificaEsito();
    assert.equal(h.calls.filter(c=>c[0]==='POST').length,count);assert.ok(h.calls.filter(c=>c[0]==='GET').length>=3);
  }
});
test('risposta persa dopo il commit simulato: elenco riconciliato, nessuna attribuzione di un ID per Annulla',async()=>{
  for(const failure of ['network-after','missing-id']){
    const h=harness({control:{failure}});assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'uncertain');
    assert.equal(h.local().length,1);assert.equal(h.ops.getState().lastId,null);assert.notEqual(h.ops.getState().status,'saved');
    await h.ops.inserisci(quick,'2026-10-05');assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);
  }
});
test('refresh fallito dopo ID confermato: esito incerto, nessun successo né reinvio automatico',async()=>{
  const h=harness({control:{failRefresh:true}});
  assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'uncertain');
  assert.equal(h.local().length,1);assert.equal(h.ops.getState().lastId,null);assert.equal(h.ops.getState().uncertain,true);
  await h.ops.inserisci(quick,'2026-10-05');
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);
});
test('cambio di contesto durante la verifica impedisce l’invio e il riutilizzo di impostazioni obsolete',async()=>{
  const h=harness(),gate=deferred();h.services.read=async()=>{await gate.promise;return[];};
  const pending=h.ops.inserisci(quick,'2026-10-05');h.control.configKey='fiduciario-8';gate.resolve();
  assert.equal((await pending).status,'blocked');assert.equal(h.calls.filter(c=>c[0]==='POST').length,0);
});
test('Servizio senza capacità condizionata: Annulla ed Elimina disabilitati senza chiamare cancellazioni',async()=>{
  const h=harness();await h.ops.inserisci(quick,'2026-10-05');assert.equal(h.ops.getState().canUndo,false);assert.equal(h.ops.getState().canDelete,false);
  assert.equal((await h.ops.annulla()).status,'disabled');assert.equal((await h.ops.eliminaSelezionati(h.records())).status,'disabled');
  assert.equal(h.records().length,1);assert.ok(h.calls.every(c=>!c[0].startsWith('DELETE')));
});
test('servizio condizionale simulato: Annulla elimina soltanto l’ID restituito dall’ultimo inserimento',async()=>{
  const h=harness({conditional:true,records:[record(1,5)]});const inserted=await h.ops.inserisci(quick,'2026-10-05');
  assert.equal(inserted.status,'saved');
  assert.equal(h.ops.getState().canUndo,true);assert.equal((await h.ops.annulla()).status,'deleted');
  assert.deepEqual(h.records().map(t=>t.id),[1]);assert.equal(h.calls.find(c=>c[0]==='DELETE-CONDITIONAL')[1],100);
});
test('servizio condizionale simulato: modifiche prima o durante Annulla preservano il record',async()=>{
  const before=harness({conditional:true});await before.ops.inserisci(quick,'2026-10-05');before.mutate(rows=>rows.map(t=>({...t,luogo:'Altro dispositivo'})));
  assert.equal((await before.ops.annulla()).status,'blocked');assert.equal(before.records().length,1);assert.ok(before.calls.every(c=>!c[0].startsWith('DELETE')));
  const during=harness({conditional:true,control:{mutateDuringDelete:true}});await during.ops.inserisci(quick,'2026-10-05');
  assert.equal((await during.ops.annulla()).status,'blocked');assert.equal(during.records().length,1);
});
test('servizio condizionale simulato: eliminazione selettiva non include altri servizi o personali',async()=>{
  const h=harness({conditional:true,records:[record(1,5),record(2,5,'16:00','20:00'),record(3,5,'','',{tipo:'personal'})]});
  assert.equal((await h.ops.eliminaSelezionati([h.records()[1]])).status,'deleted');assert.deepEqual(h.records().map(t=>t.id),[1,3]);
  assert.equal((await h.ops.eliminaSelezionati([h.records()[1]])).status,'blocked');
});

// Rendering con coordinatore reale e soli servizi in memoria.
function ui(h, {canOpen=true,model=quick,allowManualDay=false}={}){
  const states=[],refs=[],effects=new Map();let slot=0,refSlot=0,effectSlot=0,nodes=[],month=9,year=2026;
  const palette={background:'#07111F',surface:'#101C2D',surfaceRaised:'#172536',border:'#456789',text:'#FFFFFF',textMuted:'#C0D0E0',homeAccent:'#168BFF',onAccent:'#FFFFFF',error:'#FF6B6B'};
  const host=name=>({children,...props})=>{if(name==='Modal'&&!props.visible)return null;nodes.push({name,...props});return React.createElement('div',null,children);};
  const react={...React,useMemo:fn=>fn(),useEffect:fn=>{const i=effectSlot++;if(!effects.has(i))effects.set(i,fn());},
    useState:initial=>{const i=slot++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return[states[i],v=>states[i]=typeof v==='function'?v(states[i]):v];},
    useRef:initial=>{const i=refSlot++;return refs[i]||(refs[i]={current:initial});}};
  const native={Platform:{OS:platform},...Object.fromEntries(['Modal','Pressable','ScrollView','Text','TextInput','View','ActivityIndicator'].map(n=>[n,host(n)])),StyleSheet:{create:s=>s,absoluteFill:{}},useWindowDimensions:()=>({fontScale:1,width:platform==='android'?360:390}),PanResponder:{create:handlers=>({panHandlers:handlers})}};
  const colors={exports:{},require:()=>require('../temi.js')};vm.runInNewContext(compile('coloriCalendario.js'),colors);
  const imports={'./coloriCalendario':colors.exports,...modules,react,'react-native':native,'react-native-safe-area-context':{SafeAreaView:host('SafeAreaView')},'@expo/vector-icons':{Ionicons:host('Ionicons')},'./temi':{...require('../temi.js'),PALETTE_ORIGINALE:palette}};
  for(const name of ['calendarioVista','TurniRapidiPreview','CalendarScreen']){const c={exports:{},require:key=>{assert.ok(imports[key],key);return imports[key];}};vm.runInNewContext(compile(name+'.js'),c);imports['./'+name]=c.exports;}
  const render=()=>{slot=0;refSlot=0;effectSlot=0;nodes=[];const html=renderToStaticMarkup(React.createElement(imports['./CalendarScreen'].default,{anno:year,mese:month,records:h.local().filter(t=>t.anno===year&&t.mese===month+1),tuttiTurni:h.local(),impegniPersonali:[],filtroAgenda:'tutto',giornoSelezionato:1,summary:{ore:h.local().filter(t=>t.tipo==='turno').reduce((n,t)=>n+Number(t.ore||0),0)+'h',extra:'0h',notti:0},turniRapidi:[model],paletteHome:palette,nomeTipo:t=>t,operazioniRapide:h.ops,onOpenShift:canOpen?(t=>h.opened.push(clone(t))):undefined,onManualDay:allowManualDay?()=>{}:()=>assert.fail('Editor manuale invocato in modalità rapida'),onSelectDay:()=>{},onMonthChange:delta=>{const d=new Date(year,month+delta,1);month=d.getMonth();year=d.getFullYear();},onBack:()=>{}})).replace(/<!--.*?-->/g,'');
    return{nodes,html,press:label=>{const n=nodes.find(n=>n.accessibilityLabel===label);assert.ok(n,label);assert.ok(!n.disabled,label);return n.onPress();},day:day=>nodes.find(n=>n.testID===`calendar-day-${day}`).onPress()};};
  return{render,cleanup:()=>effects.forEach(fn=>typeof fn==='function'&&fn())};
}
test('UI reale: giornata vuota salva subito, indicatore in attesa e modello preservato',async()=>{
  const gate=deferred(),h=harness({conditional:true,control:{gate}}),view=ui(h,{allowManualDay:true});view.render().press('Turni rapidi');view.render().press('Turno rapido Sera, 14:00 22:00');
  const pending=view.render().day(5);const duplicate=view.render().day(5);await duplicate;await tick();assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);
  assert.ok(!view.render().html.includes('Anteprima turno'));
  let r=view.render();assert.ok(r.nodes.some(n=>n.testID==='rapid-saving'));assert.ok(!r.html.includes('Turno salvato e ricaricato dal server.'));
  assert.equal(r.nodes.find(n=>n.testID==='calendar-day-5').accessibilityLabel.includes('14:00–22:00'),false);
  gate.resolve();await pending;r=view.render();assert.ok(r.html.includes('Turno salvato e ricaricato dal server.'));
  assert.match(r.nodes.find(n=>n.testID==='calendar-day-5').accessibilityLabel,/14:00–22:00, Aeroporto/);
  assert.ok(r.nodes.some(n=>n.testID==='calendar-postazione-5-0'));
  assert.equal(r.nodes.find(n=>n.accessibilityLabel==='Turno rapido Sera, 14:00 22:00').accessibilityState.selected,true);
  assert.ok(r.nodes.find(n=>n.accessibilityLabel==='ANNULLA ultimo inserimento'));
  await view.render().day(6);r=view.render();
  assert.ok(r.nodes.find(n=>n.testID==='calendar-day-6').accessibilityLabel.includes('14:00–22:00'));
  assert.equal(r.nodes.find(n=>n.accessibilityLabel==='Turno rapido Sera, 14:00 22:00').accessibilityState.selected,true);
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,2);
  r.nodes.find(n=>n.accessibilityLabel==='ANNULLA ultimo inserimento').onPress();r=view.render();
  assert.ok(r.html.includes('Controlla il servizio da eliminare'));
  r.nodes.find(n=>n.accessibilityLabel==='Annulla e torna al Calendario').onPress();r=view.render();
  assert.equal(r.nodes.find(n=>n.accessibilityLabel==='Turno rapido Sera, 14:00 22:00').accessibilityState.selected,true);
  assert.equal(h.records().length,2);
  view.render().press('Turni rapidi');r=view.render();await r.nodes.find(n=>n.testID==='calendar-day-5').onPress();r=view.render();
  const edit=r.nodes.find(n=>n.accessibilityLabel==='Apri turno 14:00–22:00, Aeroporto');assert.ok(edit);edit.onPress();
  assert.equal(h.opened.length,1);assert.equal(h.opened[0].id,100);
  view.cleanup();
});
test('UI: data occupata compatibile, un tap salva senza anteprima e conserva tutti i servizi',async()=>{
  const existing=[record(1,5),record(2,5,'22:00','06:00')],h=harness({records:existing}),view=ui(h);
  view.render().press('Turni rapidi');view.render().press('Turno rapido Sera, 14:00 22:00');await view.render().day(5);
  const r=view.render();
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);assert.equal(h.records().length,3);
  assert.deepEqual(h.records().slice(0,2),existing);assert.equal(h.local().length,3);
  assert.ok(!r.nodes.some(n=>['Conferma aggiunta','Salva turno','Operatività'].includes(n.accessibilityLabel)));
  await r.day(5);assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);assert.equal(h.records().length,3);
  view.cleanup();
});
test('UI: lettura fresca rileva un conflitto remoto prima di inviare e non apre anteprime',async()=>{
  const h=harness({records:[record(1,5)]}),view=ui(h);
  view.render().press('Turni rapidi');view.render().press('Turno rapido Sera, 14:00 22:00');
  h.mutate(rows=>[...rows,record(2,5,'16:00','20:00')]);await view.render().day(5);
  const r=view.render();assert.equal(h.calls.filter(c=>c[0]==='POST').length,0);
  assert.equal(h.records().length,2);assert.ok(!r.nodes.some(n=>n.accessibilityLabel==='Conferma aggiunta'));
  view.cleanup();
});
test('modello con operatività facoltativa: salva subito e rilegge Servizio senza perdere la postazione',async()=>{
  const model={...quick,operativita:''},h=harness(),view=ui(h,{model});
  view.render().press('Turni rapidi');view.render().press('Turno rapido Sera, 14:00 22:00');await view.render().day(5);
  const r=view.render();assert.ok(r.html.includes('Turno salvato e ricaricato dal server.'));
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);assert.equal(h.local()[0].luogo,'Servizio');
  assert.equal(h.local()[0].indirizzo_servizio,quick.postazione);view.cleanup();
});
test('D: eliminazione bloccata: messaggio breve, nessuna conferma distruttiva, apertura originale facoltativa',()=>{
  const h=harness({records:[record(1,5),record(2,5,'16:00','20:00')]}),view=ui(h);
  view.render().press('Turni rapidi');view.render().press('Elimina · selezione dei servizi');view.render().day(5);
  const r=view.render();assert.equal(r.nodes.filter(n=>n.accessibilityRole==='checkbox').length,0);
  assert.ok(!r.nodes.some(n=>/^Conferma eliminazione$/.test(n.accessibilityLabel||'')));
  assert.ok(!r.html.includes('Annulla ed eliminazione rapida non disponibili'));
  assert.ok(r.html.includes('Per sicurezza, apri il turno'));
  const open=r.nodes.filter(n=>n.accessibilityLabel?.startsWith('Apri turno '));assert.equal(open.length,2);open[1].onPress();
  assert.deepEqual(h.opened.map(t=>t.id),[2]);assert.equal(h.calls.length,0);view.cleanup();
  const noRoute=ui(h,{canOpen:false});noRoute.render().press('Turni rapidi');noRoute.render().press('Elimina · selezione dei servizi');noRoute.render().day(5);
  assert.ok(!noRoute.render().nodes.some(n=>n.accessibilityLabel?.startsWith('Apri turno ')));noRoute.cleanup();
});
test('collegamento App: servizi originali iniettati e cancellazione reale condizionata senza apertura editor',async()=>{
  const n=root.body.body.find(n=>n.type==='IfStatement'&&app.slice(n.test.start,n.test.end)==='!operazioniRapideRef.current');assert.ok(n);
  let captured,created=0,read=0,deleted;const ctx={operazioniRapideRef:{current:null},contestoRapidiRef:{current:{userId:'fixture',build:d=>d}},
    creaCoordinatoreTurniRapidi:services=>{captured=services;return{};},inserisciTurno:async p=>{created++;return{id:1,...p};},caricaTurniUtente:async()=>{read++;return[];},setTurni:()=>{},setSaving:()=>{},eliminaTurnoUtente:async(id,options)=>{deleted={id,...options};return {deleted:true};}};
  vm.runInNewContext(app.slice(n.start,n.end),ctx);await captured.create({tipo:'turno'});await captured.read();
  assert.equal(created,1);assert.equal(read,1);await captured.removeIfUnchanged(1,{id:1},'fixture');assert.deepEqual(clone(deleted),{id:1,expected:{id:1},expectedUserId:'fixture'});
  assert.ok(app.includes('operazioniRapide={operazioniRapideRef.current}'));
});

const openDelete = view => { view.render().press('Turni rapidi'); view.render().press('Elimina · selezione dei servizi'); };
const destructive = view => view.nodes.filter(n => /^Conferma eliminazione$/.test(n.accessibilityLabel || ''));
test('A: turno unico preselezionato, conferma diretta e calendario/riepilogo aggiornati solo dopo risposta',async()=>{
  const gate=deferred(),h=harness({conditional:true,records:[record(1,5)],control:{deleteGate:gate}}),view=ui(h);
  openDelete(view);view.render().day(5);let r=view.render();
  assert.ok(r.html.includes('05/10/2026'));assert.ok(r.html.includes('06:00–14:00'));
  assert.equal(r.nodes.filter(n=>n.accessibilityRole==='checkbox').length,0);assert.equal(destructive(r).length,1);
  assert.equal(h.calls.length,0);const confirm=destructive(r)[0].onPress;
  const pending=confirm();await tick();await confirm();r=view.render();
  assert.equal(h.local().length,1);assert.ok(r.nodes.some(n=>n.testID==='rapid-deleting'));
  assert.ok(r.nodes.find(n=>n.testID==='calendar-day-5').accessibilityLabel.includes('06:00–14:00'));
  assert.ok(r.nodes.find(n=>n.testID==='calendar-stat-Ore totali').accessibilityLabel.includes('8h'));
  assert.equal(h.calls.filter(c=>c[0]==='DELETE-CONDITIONAL').length,1);
  gate.resolve();await pending;r=view.render();assert.equal(h.local().length,0);
  assert.ok(!r.nodes.find(n=>n.testID==='calendar-day-5').accessibilityLabel.includes('06:00–14:00'));
  assert.ok(r.nodes.find(n=>n.testID==='calendar-stat-Ore totali').accessibilityLabel.includes('0h'));
  assert.ok(r.html.includes('0 date selezionate'));assert.ok(r.html.includes('Turni selezionati eliminati.'));assert.deepEqual(h.opened,[]);assert.deepEqual(h.http.map(t=>t.method),['DELETE','GET']);view.cleanup();
});
test('B: due servizi, una sola scelta e conferma; l’altro servizio e gli appuntamenti restano invariati',async()=>{
  const h=harness({conditional:true,records:[record(1,5),record(2,5,'16:00','20:00',{indirizzo_servizio:'Sede B'}),record(3,5,'','',{tipo:'personal'})]}),view=ui(h);
  const preserved=clone(h.records().filter(t=>t.id!==2));openDelete(view);view.render().day(5);
  let r=view.render();assert.equal(r.nodes.filter(n=>n.accessibilityRole==='checkbox').length,2);
  assert.equal(destructive(r)[0].disabled,true);
  r.nodes.find(n=>n.accessibilityRole==='checkbox'&&n.accessibilityLabel.includes('servizio 2 ')).onPress();
  r=view.render();assert.equal(destructive(r)[0].disabled,false);assert.ok(r.html.includes('Sede B'));assert.equal(h.calls.length,0);
  await r.press('Conferma eliminazione');assert.deepEqual(h.records(),preserved);assert.deepEqual(h.calls.filter(c=>c[0]==='DELETE-CONDITIONAL').map(c=>c[1]),[2]);view.cleanup();
});
test('C: più date, servizi scelti una sola volta, riepilogo senza checkbox e cancellazione selettiva',async()=>{
  const h=harness({conditional:true,records:[record(1,5),record(2,6),record(3,6,'16:00','20:00'),record(4,7)]}),view=ui(h);
  openDelete(view);view.render().press('Più date');view.render().day(5);view.render().day(6);
  let r=view.render();r.nodes.find(n=>n.accessibilityRole==='checkbox'&&n.accessibilityLabel.includes('servizio 3 ')).onPress();
  view.render().press('Aggiungi alla selezione');assert.equal(h.calls.length,0);
  view.render().press('Riepilogo selezione');r=view.render();assert.equal(r.nodes.filter(n=>n.accessibilityRole==='checkbox').length,0);
  assert.ok(r.html.includes('05/10/2026'));assert.ok(r.html.includes('06/10/2026'));
  await r.press('Conferma eliminazione');assert.deepEqual(h.records().map(t=>t.id),[2,4]);
  assert.deepEqual(h.calls.filter(c=>c[0]==='DELETE-CONDITIONAL').map(c=>c[1]),[1,3]);view.cleanup();
});
test('C: notturno e selezione tra mesi: sono eliminati solo gli ID scelti nella data iniziale',async()=>{
  const h=harness({conditional:true,records:[record(1,31,'22:00','06:00'),record(2,1,'08:00','12:00',{mese:11}),record(3,1,'14:00','18:00',{mese:11})]}),view=ui(h);
  openDelete(view);view.render().press('Più date');view.render().day(31);view.render().press('Mese successivo');view.render().day(1);
  let r=view.render();r.nodes.find(n=>n.accessibilityRole==='checkbox'&&n.accessibilityLabel.includes('servizio 2 ')).onPress();
  view.render().press('Aggiungi alla selezione');view.render().press('Riepilogo selezione');r=view.render();
  assert.ok(r.html.includes('31/10/2026'));assert.ok(r.html.includes('01/11/2026'));assert.ok(r.html.includes('giorno successivo'));
  await r.press('Conferma eliminazione');assert.deepEqual(h.records().map(t=>t.id),[3]);view.cleanup();
});
test('annullamento senza chiamate server, deselection data senza selezioni duplicate',()=>{
  const h=harness({conditional:true,records:[record(1,5)]}),view=ui(h);openDelete(view);view.render().day(5);
  view.render().press('Annulla e torna al Calendario');assert.equal(h.calls.length,0);
  view.render().press('Più date');view.render().day(5);assert.ok(view.render().html.includes('1 date selezionate'));
  view.render().day(5);assert.ok(view.render().html.includes('0 date selezionate'));
  assert.ok(!view.render().nodes.some(n=>n.accessibilityLabel==='Riepilogo selezione'));assert.equal(h.calls.length,0);view.cleanup();
});
test('conflitto locale durante la conferma conserva l’istantanea e impedisce anche la prima DELETE',async()=>{
  const h=harness({conditional:true,records:[record(1,5)]}),view=ui(h);openDelete(view);view.render().day(5);
  h.services.publish([{...h.local()[0],versione:2}],h.control.userId);
  await view.render().press('Conferma eliminazione');const r=view.render();assert.equal(destructive(r).length,0);
  assert.ok(r.html.includes('Il turno è cambiato'));assert.equal(h.calls.length,0);assert.equal(h.local().length,1);view.cleanup();
});
test('D: conflitto server prima o durante la DELETE non mostra successi e conserva il record',async()=>{
  for(const during of [false,true]){
    const h=harness({conditional:true,records:[record(1,5)],control:{mutateDuringDelete:during}}),view=ui(h);openDelete(view);view.render().day(5);
    if(!during)h.mutate(rows=>rows.map(t=>({...t,luogo:'Altro dispositivo'})));
    await view.render().press('Conferma eliminazione');const r=view.render();assert.equal(h.records().length,1);assert.equal(h.local().length,1);
    assert.equal(destructive(r).length,0);assert.ok(!r.html.includes('Turni selezionati eliminati.'));
    if(!during)assert.ok(h.calls.every(c=>c[0]!=='DELETE-CONDITIONAL'));view.cleanup();
  }
});
test('errore o risposta non confermata: nessuna rimozione ottimistica, successo o ripetizione automatica',async()=>{
  const h=harness({conditional:true,records:[record(1,5)],control:{failDelete:true}}),view=ui(h);openDelete(view);view.render().day(5);
  await view.render().press('Conferma eliminazione');const r=view.render();assert.equal(h.local().length,1);assert.equal(h.records().length,1);
  assert.equal(destructive(r).length,0);assert.ok(r.html.includes('Esito eliminazione da verificare'));
  assert.equal(h.calls.filter(c=>c[0]==='DELETE-CONDITIONAL').length,1);view.cleanup();
});
test('risultato parziale: spariscono e vengono deselezionati soltanto i servizi confermati dal server',async()=>{
  const h=harness({conditional:true,records:[record(1,5),record(2,6)],control:{rejectDeleteId:2}}),view=ui(h);
  openDelete(view);view.render().press('Più date');view.render().day(5);view.render().day(6);view.render().press('Riepilogo selezione');
  await view.render().press('Conferma eliminazione');const r=view.render();assert.deepEqual(h.local().map(t=>t.id),[2]);
  assert.ok(r.html.includes('1 date selezionate'));assert.equal(r.nodes.find(n=>n.testID==='calendar-day-5').accessibilityState.selected,false);
  assert.equal(r.nodes.find(n=>n.testID==='calendar-day-6').accessibilityState.selected,true);
  assert.ok(!r.html.includes('Turni selezionati eliminati.'));assert.equal(destructive(r).length,0);view.cleanup();
});
test('Apri turno è collegato al solo editor originale, preservando mese e anno del record',()=>{
  let callback;require('@babel/traverse').default(ast,{JSXAttribute(p){if(p.node.name.name==='onOpenShift')callback=app.slice(p.node.value.expression.start,p.node.value.expression.end);}});
  assert.ok(callback);const calls=[];const route=vm.runInNewContext('('+callback+')',{
    setAnno:v=>calls.push(['anno',v]),setMese:v=>calls.push(['mese',v]),modificaGiorno:r=>calls.push(['editor',r.id]),
  });route({id:7,anno:2027,mese:1});assert.deepEqual(calls,[['anno',2027],['mese',0],['editor',7]]);
});


test('API reale: DELETE con JWT, proprietario e tutti i campi attesi, poi GET mirata; nessun editor',async()=>{
  const row=record(1,5,'22:00:00','06:00:00',{luogo:'Sede, (A) "test" \\ ingresso',updated_at:'2026-10-31T10:00:00Z',extra:null,riposo_lavorato:false});
  const h=harness({conditional:true,records:[row]});
  assert.equal((await h.ops.eliminaSelezionati([row])).status,'deleted');
  assert.deepEqual(h.http.map(r=>r.method),['DELETE','GET']);
  const request=h.http[0],query=new URL(request.url).searchParams;
  assert.equal(request.headers.Authorization,'Bearer test-jwt');assert.equal(request.headers.Prefer,'return=representation');
  assert.equal(query.size,Object.keys(row).length);assert.equal(query.get('user_id'),'eq.fixture');
  assert.equal(query.get('extra'),'is.null');assert.equal(query.get('updated_at'),'eq.2026-10-31T10:00:00Z');
  assert.equal(new URL(h.http[1].url).searchParams.get('id'),'eq.1');
  assert.deepEqual(h.opened,[]);assert.equal(h.local().length,0);
});
test('API reale: proprietà, tipo, sessione e snapshot incompleto o non scalare rifiutati prima della rete',async()=>{
  const row=record(1,5),h=harness({conditional:true,records:[row]});
  for(const expected of [{...row,user_id:'altro'},{...row,tipo:'ferie'},{...row,luogo:{}},{...row,inizio:undefined}])
    await assert.rejects(h.api.eliminaTurnoUtente(1,{expected,expectedUserId:'fixture'}));
  await assert.rejects(h.api.eliminaTurnoUtente(1,{expected:row,expectedUserId:'altro'}));
  assert.equal(h.http.length,0);assert.equal(h.records().length,1);
});
test('API reale: RLS/rifiuto, risposta malformata, riga ancora presente o verifica fallita non danno successo',async()=>{
  for(const control of [{httpError:403},{rejectDeleteId:1},{malformedDelete:true},{keepAfterDelete:true},{failVerification:true},{failAfterDelete:true},{switchUser:true}]){
    const row=record(1,5),h=harness({conditional:true,records:[row],control});
    const result=await h.ops.eliminaSelezionati([row]);
    assert.notEqual(result.status,'deleted');assert.deepEqual(Array.from(result.completed),[]);
    assert.equal(h.http.filter(r=>r.method==='DELETE').length,1);assert.deepEqual(h.opened,[]);
    assert.ok(!h.ops.getState().message.includes('Turni selezionati eliminati.'));
  }
});
test('API reale: turno già cancellato non viene attribuito alla richiesta; calendario riallineato senza editor',async()=>{
  for(const during of [false,true]){
    const row=record(1,5),h=harness({conditional:true,records:[row],control:{deleteElsewhere:during}});
    if(!during)h.mutate(()=>[]);
    const result=await h.ops.eliminaSelezionati([row]);
    assert.equal(result.status,'blocked');assert.deepEqual(Array.from(result.completed),[]);
    assert.equal(h.local().length,0);assert.ok(h.ops.getState().message.includes('non più presente'));
    assert.deepEqual(h.opened,[]);
  }
});


test('regressione: rilettura incerta e cancellazione concorrente non ripristinano il turno dalla cache',async()=>{
  const h=harness({conditional:true,control:{failRefresh:true}});
  assert.equal((await h.ops.inserisci(quick,'2026-10-05')).status,'uncertain');
  h.control.failRefresh=false;h.mutate(()=>[]);
  await h.ops.verificaEsito();
  assert.equal(h.local().length,0);assert.equal(h.records().length,0);
  assert.equal(h.calls.filter(c=>c[0]==='POST').length,1);
  const restarted=harness({conditional:true,records:h.records()});assert.equal(restarted.local().length,0);
});
test('regressione: rifiuti HTTP espliciti producono errore comprensibile senza successo',async()=>{
  for(const status of [400,401,403,409]){
    const row=record(1,5),h=harness({conditional:true,records:[row],control:{httpError:status}});
    const result=await h.ops.eliminaSelezionati([row]);
    assert.equal(result.status,'error');
    assert.match(h.ops.getState().message,/rifiutata|rifiutato/);
    assert.equal(h.local().length,1);assert.equal(h.records().length,1);
    assert.equal(h.http.filter(r=>r.method==='DELETE').length,1);
  }
});

test('regressione: cancellazione confermata persiste al riavvio e alla rilettura simulati',async()=>{
  const row=record(1,5),other=record(2,5,'16:00','20:00');
  const h=harness({conditional:true,records:[row,other]});
  assert.equal((await h.ops.eliminaSelezionati([row])).status,'deleted');
  const restarted=harness({conditional:true,records:h.records()});
  assert.deepEqual(restarted.local().map(t=>t.id),[2]);
  assert.deepEqual(h.local().map(t=>t.id),[2]);
});
test('regressione: doppia cancellazione concorrente invia una sola DELETE',async()=>{
  const row=record(1,5),gate=deferred();
  const h=harness({conditional:true,records:[row],control:{deleteGate:gate}});
  const first=h.ops.eliminaSelezionati([row]);await tick();
  assert.equal((await h.ops.eliminaSelezionati([row])).status,'busy');
  gate.resolve();assert.equal((await first).status,'deleted');
  assert.equal(h.http.filter(r=>r.method==='DELETE').length,1);
});

test('le causali già supportate seguono il payload manuale a giornata intera', async () => {
  const modelli = modules['./turniRapidiAnteprima'].modelliAssenzeRapide();
  const attesi = ['riposo', 'ferie', 'malattia', 'permesso', 'congedo80', 'congedo30', 'legge104'];
  assert.deepEqual(Array.from(modelli, modello => modello.tipo), attesi);
  for (const modello of modelli) {
    for (const fiduciario of [false, true]) {
      const h = harness({ fiduciario, conditional:true });
      const esito = await h.ops.inserisci(modello, '2026-10-05');
      assert.equal(esito.status, 'saved', modello.tipo);
      const payload = h.calls.find(([metodo]) => metodo === 'POST')[1];
      assert.deepEqual(payload, clone(h.editor.creaPayload({
        ...h.editor, tipo: modello.tipo, giorno: 5, inizio: '', fine: '',
      })));
      assert.equal(h.ops.getState().canUndo, false);
      assert.equal((await h.ops.inserisci(quick, '2026-10-05')).status, 'conflict');
    }
    const h = harness({ records:[record(1,4,'22:00','06:00')] });
    assert.equal((await h.ops.inserisci(modello, '2026-10-05')).status, 'conflict');
    assert.ok(!h.calls.some(([metodo]) => metodo === 'POST'));
  }
  const h = harness();
  assert.equal((await h.ops.inserisci({ tipo:'maternita' }, '2026-10-05')).status, 'conflict');
  assert.ok(!h.calls.some(([metodo]) => metodo === 'POST'));
});
