const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const babel = require('@babel/core');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const theme = require('../temi.js');
const paletteLegacyModule = { exports: {}, require: name => { assert.equal(name, './temi'); return theme; } };
vm.runInNewContext(babel.transformSync(fs.readFileSync('temaSchermate.js','utf8'), {
  babelrc:false, configFile:false, plugins:['@babel/plugin-transform-modules-commonjs'],
}).code, paletteLegacyModule);
const paletteLegacy = paletteLegacyModule.exports;
const colorsModule = {exports:{}, require:() => theme};
vm.runInNewContext(babel.transformSync(fs.readFileSync('coloriCalendario.js','utf8'), {babelrc:false,configFile:false,plugins:['@babel/plugin-transform-modules-commonjs']}).code, colorsModule);
const app = fs.readFileSync('App.js', 'utf8');
const ast = babel.parseSync(app, { babelrc:false, configFile:false, parserOpts:{plugins:['jsx']} });
const appNode = ast.program.body.find(n => n.type === 'ExportDefaultDeclaration').declaration;
const original = name => {
  const node = appNode.body.body.find(n => n.type === 'FunctionDeclaration' && n.id.name === name);
  assert.ok(node, name); return app.slice(node.start, node.end);
};
const compile = source => babel.transformSync(source, {babelrc:false,configFile:false,
  plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']}).code;
const calendarCode = compile(fs.readFileSync('CalendarScreen.js','utf8'));
const pure = {};
vm.createContext(pure);
vm.runInContext(fs.readFileSync('calendarioVista.js','utf8').replaceAll('export function ', 'function '), pure);
vm.runInContext(fs.readFileSync('turniCalcoli.js','utf8').replaceAll('export function ', 'function '), pure);
vm.runInContext(fs.readFileSync('turniRapidiAnteprima.js','utf8').replace(/^import .*;\n/gm,'').replaceAll('export const ', 'var ').replaceAll('export function ', 'function '), pure);
vm.runInNewContext(fs.readFileSync('calendarioLayout.js','utf8').replaceAll('export function ', 'function '), pure);
const palette = {background:'#FFFFFF',surface:'#EEEEEE',surfaceRaised:'#DDDDDD',border:'#333333',text:'#111111',textMuted:'#222222',homeAccent:'#0055AA',error:'#AA0000'};
const record = (id, day, start='06:00', end='14:00', more={}) => ({id,anno:2026,mese:10,giorno:day,tipo:'turno',inizio:start,fine:end,ore:8,luogo:'Servizio reale',...more});

function renderCalendar(options={}) {
  const nodes=[],calls=[],setters=[]; let slot=0;
  const host = name => ({children,...props}) => {
    if(name==='Modal'&&!props.visible)return null;
    nodes.push({name,children,...props});
    return React.createElement('div',null,children);
  };
  const native={...Object.fromEntries(['ActivityIndicator','Modal','Pressable','ScrollView','Text','View'].map(n=>[n,host(n)])),
    StyleSheet:{create:x=>x,absoluteFill:{}},useWindowDimensions:()=>({fontScale:options.fontScale||1,width:options.width}),
    PanResponder:{create:handlers=>({panHandlers:handlers})}};
  const react={...React,useEffect:fn=>{if(options.runEffects)fn();},useMemo:fn=>fn(),useRef:x=>({current:x}),useState:initial=>{
    const values=[!!options.menu,!!options.configure,!!options.panel,options.selected||null,'',options.dates,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,options.dayModal ?? null,undefined,options.guideOpen,undefined,options.savedSession];
    const index=slot++;return[values[index]??initial,value=>setters.push([index,value])];
  }};
  const imports={'./coloriCalendario':colorsModule.exports,react,'react-native':native,'react-native-safe-area-context':{SafeAreaView:host('SafeAreaView')},
    '@expo/vector-icons':{Ionicons:host('Ionicons')},'./temi':{...theme, PALETTE_ORIGINALE:palette},'./calendarioVista':pure,'./turniRapidiAnteprima':pure,'./calendarioLayout':pure,'./TurniRapidiPreview':{__esModule:true,default:()=>null}};
  const c={exports:{},require:name=>{assert.ok(imports[name],name);return imports[name];}};
  vm.runInNewContext(calendarCode,c);
  const props={anno:2026,mese:9,records:[],impegniPersonali:[],filtroAgenda:'tutto',giornoSelezionato:1,
    summary:{ore:'16h',extra:'4 h 45 min',notti:2},turniRapidi:[{id:'saved',nome:'Modello esistente',inizio:'22:00',fine:'06:00'}],paletteHome:palette,
    nomeTipo:type=>type.toUpperCase(),onBack:()=>calls.push('back'),onMonthChange:d=>calls.push(['month',d]),
    onManualDay:d=>calls.push(['manual',d]),onSelectDay:d=>calls.push(['select',d]),...options.props};
  const html=renderToStaticMarkup(React.createElement(c.exports.default,props));
  return{nodes,calls,setters,html,props,press:label=>{const n=nodes.find(n=>n.accessibilityLabel===label);assert.ok(n,label);return n.onPress();}};
}

function realApp(initial=[]) {
  let db=initial.map(t=>({...t})), nextId=100;
  const calls=[],alerts=[];
  const env={OFFLINE_TEST:false,isFiduciario:false,saving:false,loading:false,anno:2026,mese:9,giorno:1,
    giornoAgendaSelezionato:1,turni:db.map(t=>({...t})),editingId:null,tipo:'turno',inizio:'06:00',fine:'14:00',
    luogo:'Postazione manuale',indirizzoServizio:'Indirizzo reale',localitaMeteoTurno:'Roma',extra:'1',
    minutiAggiuntiviRetribuiti:'0',modalitaExtraGpg:'automatico',oreExtraGpg:'0',minutiExtraGpg:'0',
    riposoLavorato:false,oreOrdinarieGiornaliereNumero:7,promemoriaTurnoMinuti:30,
    nomeTipo:t=>t,console:{log(){},warn(){}},Alert:{alert:(title,message,buttons)=>alerts.push({title,message,buttons})},
    messaggioErroreTurni:(error,fallback)=>error.message||fallback,
    creaTurnoUtente:async payload=>{calls.push(['create',payload]);const saved={...payload,id:nextId++};db.push(saved);return {...saved};},
    aggiornaTurnoUtente:async(id,payload)=>{calls.push(['update',id,payload]);const i=db.findIndex(t=>t.id===id);assert.ok(i>=0);db[i]={...db[i],...payload};return {...db[i]};},
    eliminaTurnoUtente:async id=>{calls.push(['delete',id]);db=db.filter(t=>t.id!==id);},
    caricaTurniUtente:async()=>{calls.push(['read']);if(env.failRead)throw Error('rete non disponibile');return db.map(t=>({...t}));},
    programmaPromemoriaTurno:async t=>calls.push(['reminder',t.id]),leggiPromemoriaTurno:async()=>30,
    cancellaPromemoriaTurno:async id=>calls.push(['cancel-reminder',id]),
  };
  Object.defineProperty(env,'turniMese',{get:()=>env.turni.filter(t=>Number(t.mese)===env.mese+1&&Number(t.anno)===env.anno)});
  const functions=['caricaTurni','nuovoGiorno','apriGiornoCalendario','apriSceltaAgenda','modificaImpegnoPersonale','modificaGiorno','creaPayload','inserisciTurno','aggiornaTurno','salvaGiornata','confermaEliminazione','eliminaGiornata','mesePrecedente','meseSuccessivo','fasciaTurno'];
  const code=functions.map(original).join('\n');
  for(const name of new Set(code.match(/\bset[A-Z]\w+/g))) {
    const key=name[3].toLowerCase()+name.slice(4);
    env[name]=value=>{env[key]=typeof value==='function'?value(env[key]):value;};
  }
  vm.createContext(env);
  for(const file of ['turniCalcoli.js','straordinariManuali.js','straordinariGpg.js'])
    vm.runInContext(fs.readFileSync(file,'utf8').replace(/^import .*;\n/gm,'').replaceAll('export function ','function '),env);
  vm.runInContext(code,env);
  return{env,calls,alerts,records:()=>db};
}

test('griglia mensile lunedì, mesi bisestili e soglie swipe conservate',()=>{
  const feb=Array.from(pure.celleMeseCalendario(2024,1));
  assert.equal(feb.filter(Boolean).length,29);assert.equal(feb.indexOf(1),3);assert.equal(feb.length%7,0);
  assert.equal(pure.swipeCalendario(-80,10),1);assert.equal(pure.swipeCalendario(80,10),-1);
  assert.equal(pure.swipeCalendario(40,0),0);assert.equal(pure.swipeCalendario(80,70),0);
  assert.equal(pure.trascinamentoCalendario(20,1),true);assert.equal(pure.trascinamentoCalendario(10,30),false);
});
test('layout griglia 4/5/6 settimane: riempie lo spazio misurato o abilita lo scorrimento accessibile',()=>{
  for(const weeks of [4,5,6]){
    const minCellHeight=68, required=weeks*minCellHeight+(weeks-1)*4;
    const fitted=pure.calcolaLayoutGrigliaCalendario({viewportHeight:850,topHeight:180,bottomHeight:72,contentPaddingBottom:12,weekCount:weeks,minCellHeight});
    assert.equal(fitted.fits,true);assert.equal(fitted.scrollEnabled,false);assert.equal(fitted.gridHeight,586);
    const constrained=pure.calcolaLayoutGrigliaCalendario({viewportHeight:180+72+12+required-20,topHeight:180,bottomHeight:72,contentPaddingBottom:12,weekCount:weeks,minCellHeight});
    assert.equal(constrained.fits,false);assert.equal(constrained.scrollEnabled,true);assert.equal(constrained.gridHeight,required);
  }
  const enlarged=pure.calcolaLayoutGrigliaCalendario({viewportHeight:850,topHeight:210,bottomHeight:72,contentPaddingBottom:12,weekCount:6,minCellHeight:120});
  assert.equal(enlarged.fits,false);assert.equal(enlarged.scrollEnabled,true);
  assert.ok(enlarged.minimumGridHeight>=6*120);
});
test('CalendarScreen applica il layout misurato, la scala caratteri e l’avviso di fallback',()=>{
  const source=fs.readFileSync('CalendarScreen.js','utf8');
  assert.match(source,/onLayout=\{updateLayoutHeight\('viewport'\)\}/);
  assert.match(source,/onLayout=\{updateLayoutHeight\('top'\)\}/);
  assert.match(source,/onLayout=\{updateLayoutHeight\('bottom'\)\}/);
  assert.match(source,/scrollEnabled=\{gridLayout\.scrollEnabled\}/);
  assert.match(source,/height: gridLayout\.gridHeight/);
  assert.match(source,/minHeight: cellContentMinimum/);
  assert.match(source,/12 \* scaledFont/);
  assert.match(source,/calendar-layout-scroll-notice/);
});
test('rendering dati reali: notturni, multipli, riposi, ferie, personali e palette',()=>{
  const r=renderCalendar({props:{records:[record(1,2,'22:00','06:00'),record(2,2),record(3,3,'','',{tipo:'riposo'}),record(4,4,'','',{tipo:'ferie'})],impegniPersonali:[{giorno:2,titolo:'Visita'}]}});
  const day=n=>r.nodes.find(x=>x.testID===`calendar-day-${n}`);
  assert.match(day(2).accessibilityLabel,/22:00–06:00; 06:00–14:00, 1 impegni/);
  assert.match(day(3).accessibilityLabel,/RIPOSO/);assert.match(day(4).accessibilityLabel,/FERIE/);
  day(2).onPress();assert.deepEqual(r.calls,[['manual',2]]);
  assert.ok(r.setters.some(([index,value])=>index===14&&value===2),'il tap apre la finestra del giorno selezionato');
  assert.ok(r.html.includes('4 h 45 min'));assert.ok(r.html.includes('16h'));
  assert.equal(r.nodes.find(n=>n.testID==='calendar-stat-Extra').style[1].backgroundColor,palette.surface);
  const p=renderCalendar({props:{filtroAgenda:'personale'}});p.nodes.find(n=>n.testID==='calendar-day-3').onPress();
  assert.deepEqual(p.calls,[['manual',3]]);
  p.nodes.find(n=>n.testID==='calendar-day-3').onLongPress();assert.deepEqual(p.calls.at(-1),['select',3]);
});
test('frecce e swipe richiamano lo stesso cambio mese; nessun tap dopo trascinamento',()=>{
  const r=renderCalendar();r.press('Mese successivo');r.press('Mese precedente');
  const grid=r.nodes.find(n=>n.testID==='calendar-grid');
  grid.onPanResponderRelease(null,{dx:-80,dy:1});r.nodes.find(n=>n.testID==='calendar-day-5').onPress();
  assert.deepEqual(r.calls,[['month',1],['month',-1],['month',1]]);
});
test('barra rapida ed Elimina non aprono editor e non simulano salvataggi',()=>{
  for(const selected of [null,'saved','delete']){
    const records=Object.freeze([Object.freeze(record(1,5))]);
    const r=renderCalendar({panel:true,selected,props:{records}});
    r.nodes.find(n=>n.testID==='calendar-day-5').onPress();
    assert.deepEqual(r.calls,[]);assert.ok(r.html.includes('Nessun turno viene salvato o eliminato'));
    assert.equal(records.length,1);r.press('Elimina · anteprima senza cancellazioni');
    if(selected !== 'delete') assert.ok(r.setters.some(([slot,value])=>slot===3&&value==='delete'));
    else assert.equal(r.nodes.find(n=>n.accessibilityLabel==='Elimina · anteprima senza cancellazioni').accessibilityState.selected,true);
  }
  const menu=renderCalendar({menu:true});menu.press('CONFIGURA TURNI RAPIDI');
  assert.ok(menu.setters.some(([slot,value])=>slot===1&&value===true));
  const config=renderCalendar({configure:true});assert.ok(config.html.includes('sola lettura'));
  config.press('Torna al Calendario');assert.ok(config.setters.some(([slot,value])=>slot===1&&value===false));
});
test('tap reale apre la giornata senza scritture o inserimenti automatici',async()=>{
  const r=realApp([record(1,2),record(2,3),record(3,3,'16:00','20:00')]);
  r.env.screen='calendar';
  const view=renderCalendar({props:{onManualDay:day=>r.env.apriGiornoCalendario(day)}});
  view.nodes.find(n=>n.testID==='calendar-day-1').onPress();
  assert.ok(view.setters.some(([index,value])=>index===14&&value===1));
  assert.equal(r.env.giornoAgendaSelezionato,1);assert.equal(r.env.screen,'calendar');assert.equal(r.calls.length,0);
  r.env.apriGiornoCalendario(1);assert.equal(r.env.screen,'calendar');assert.equal(r.env.editingId,null);
  r.env.apriGiornoCalendario(2);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(r.env.editingId,null);assert.equal(r.env.screen,'calendar');
  r.env.apriGiornoCalendario(3);assert.equal(r.env.screen,'calendar');assert.equal(r.env.giornoAgendaSelezionato,3);
  assert.equal(r.calls.length,0);
});
test('lettura e salvataggio manuale originali con backend simulato aggiornano subito la griglia',async()=>{
  const r=realApp([record(1,2)]);await r.env.caricaTurni();assert.equal(r.env.turni.length,1);
  r.env.apriGiornoCalendario(5);Object.assign(r.env,{inizio:'22:00',fine:'06:00',luogo:'Notte reale',indirizzoServizio:'ITA Airways'});
  await r.env.salvaGiornata();assert.equal(r.records().length,2);assert.equal(r.env.turni.length,2);
  assert.equal(r.records()[1].ore,8);assert.equal(r.records()[1].straordinario_manuale_minuti,null);
  const calendar=renderCalendar({props:{records:r.env.turniMese}});
  assert.match(calendar.nodes.find(n=>n.testID==='calendar-day-5').accessibilityLabel,/22:00–06:00, ITA Airways/);
  assert.ok(calendar.nodes.some(n=>n.testID==='calendar-postazione-5-0' && n.children==='ITA Airways'));
  r.alerts.at(-1).buttons[0].onPress();assert.equal(r.env.screen,'giornoTurni');
});
test('modifica originale conserva override, minuti pagati, indirizzo, altri turni e annullamento eliminazione',async()=>{
  const first=record(1,2,'06:00','14:00',{straordinario_manuale_minuti:285,extra:4.75,minuti_aggiuntivi_retribuiti:15,indirizzo_servizio:'Via reale'});
  const r=realApp([first,record(2,2,'15:00','18:00')]);await r.env.modificaGiorno(r.env.turni[0]);
  assert.equal(r.env.oreExtraGpg,'4');assert.equal(r.env.minutiExtraGpg,'45');
  r.env.luogo='Operatività aggiornata';await r.env.salvaGiornata();
  assert.equal(r.records().length,2);assert.equal(r.records()[0].straordinario_manuale_minuti,285);
  assert.equal(r.records()[0].minuti_aggiuntivi_retribuiti,15);assert.equal(r.records()[0].indirizzo_servizio,'Via reale');
  assert.equal(r.records()[1].id,2);assert.ok(r.calls.some(c=>c[0]==='update'));
  assert.ok(!renderCalendar({props:{records:r.env.turniMese}}).nodes.some(n=>n.testID==='calendar-postazione-2-0'));
  await r.env.modificaGiorno(r.env.turni[0]);
  r.env.indirizzoServizio='CMP';await r.env.salvaGiornata();
  assert.ok(renderCalendar({props:{records:r.env.turniMese}}).nodes.some(n=>n.testID==='calendar-postazione-2-0' && n.children==='CMP'));
  r.env.editingId=1;r.env.confermaEliminazione();assert.equal(r.records().length,2);
  assert.equal(r.alerts.at(-1).buttons[0].style,'cancel');
  await r.alerts.at(-1).buttons[1].onPress();assert.equal(r.records().length,1);assert.equal(r.env.turni[0].id,2);
});
test('riposi e ferie usano il payload originale; sovrapposizioni e override frazionari non scrivono',async()=>{
  for(const tipo of ['riposo','ferie']){
    const r=realApp();r.env.tipo=tipo;await r.env.salvaGiornata();
    assert.equal(r.records()[0].tipo,tipo);assert.equal(r.records()[0].ore,0);assert.equal(r.records()[0].inizio,null);
  }
  const r=realApp([record(1,1,'22:00','06:00')]);Object.assign(r.env,{giorno:2,inizio:'05:00',fine:'10:00'});
  await r.env.salvaGiornata();assert.equal(r.records().length,1);assert.equal(r.alerts.at(-1).title,'Turni sovrapposti');
  Object.assign(r.env,{giorno:3,modalitaExtraGpg:'manuale',minutiExtraGpg:'45.5'});
  await r.env.salvaGiornata();assert.equal(r.calls.filter(c=>c[0]==='create').length,0);
});
test('refresh fallito dopo salvataggio conserva il record locale; cambio mese riutilizza le funzioni originali',async()=>{
  const r=realApp();r.env.failRead=true;await r.env.salvaGiornata();
  assert.equal(r.records().length,1);assert.equal(r.env.turni.length,1);assert.match(r.alerts.at(-1).message,/dati locali restano/);
  r.env.anno=2026;r.env.mese=11;r.env.meseSuccessivo();assert.equal(r.env.anno,2027);assert.equal(r.env.mese,0);
  r.env.mesePrecedente();assert.equal(r.env.anno,2026);assert.equal(r.env.mese,11);assert.equal(r.env.giornoAgendaSelezionato,1);
});
test('Calendario di produzione non importa preview, servizi di scrittura o reducer dimostrativi',()=>{
  const source=fs.readFileSync('CalendarScreen.js','utf8');
  assert.doesNotMatch(source,/homePreview|ManualDayDemo|agendaReducer|supabase|turniApi|salvaGiornata/);
  assert.ok(app.includes('onManualDay={apriGiornoCalendario}'));
  assert.ok(app.includes('extra: !haOverrideGpgMese ? `${statistiche.extraOre}h` : formattaOreGpg(statistiche.extraOre)'));
  assert.ok(app.includes('onSave={\n            salvaImpegnoPersonale'));
});


test('ramo Calendario reale passa record e callback originali senza renderizzare la vecchia timeline',async()=>{
  const r=realApp([record(1,2)]),env=r.env;
  Object.assign(env,{AsyncStorage:{},movimentoTurniRapidi:false,utenteAutenticato:{id:'fixture'},PRIVATE_IPHONE_DIAGNOSTICS:null,screen:'calendar',operazioniRapideRef:{current:{getState:()=>({busy:false})}},impegniPersonali:[],filtroAgenda:'tutto',giornoAgendaSelezionato:2,
    paletteHome:palette,turniRapidi:[],statistiche:{ore:16.5,extraOre:4.75,notti:1},haOverrideGpgMese:true,
    styles:{},stiliTema:{},coloreStileTema:paletteLegacy.coloreStileTema,MESI:['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'],
    impegniDelGiorno:()=>[],sceltaAgendaVisibile:false,editorPersonaleVisibile:false,impegnoPersonaleInModifica:null,
    nomeTipo:t=>t,formattaOra:t=>t,coloreHome:(p,k,f)=>p?.[k]??f,
    tornaHome:()=>{},confermaRipristinoTurniLocaliBeta:()=>{},salvaImpegnoPersonale:async()=>{},eliminaImpegnoPersonaleConConferma:()=>{},
    React:{createElement:(type,props,...children)=>({type,props:{...props,children}})}});
  for(const name of ['CalendarScreen','KeyboardDoneOverlay','Text','View','TouchableOpacity','Ionicons','SceltaAgendaModal','ImpegnoPersonaleModal'])env[name]=name;
  const branch=appNode.body.body.find(n=>n.type==='IfStatement'&&/screen\s*===\s*'calendar'/.test(app.slice(n.test.start,n.test.end)));
  assert.ok(branch);
  vm.runInContext(compile(`function calendarBranch(){${app.slice(branch.start,branch.end)}}`),env);
  const tree=env.calendarBranch();assert.equal(tree.type,'CalendarScreen');
  assert.equal(tree.props.records[0],env.turni[0]);assert.equal(tree.props.tuttiTurni,env.turni);assert.equal(tree.props.onManualDay,env.apriGiornoCalendario);
  assert.equal(tree.props.summary.ore,'16.5h');assert.equal(tree.props.summary.extra,env.formattaOreGpg(4.75));
  assert.equal(tree.props.summary.notti,1);
  const all=[];const walk=node=>{if(!node||typeof node!=='object')return;if(Array.isArray(node)){node.forEach(walk);return;}all.push(node);walk(node.props?.children);};walk(tree);
  assert.ok(all.some(n=>n.type==='ImpegnoPersonaleModal'&&n.props.onSave===env.salvaImpegnoPersonale));
  assert.ok(all.some(n=>n.type==='ImpegnoPersonaleModal'&&typeof n.props.onDelete==='function'));
  assert.ok(all.some(n=>n.type==='SceltaAgendaModal'));
  assert.equal(typeof tree.props.onOpenPersonal,'function');
  assert.match(tree.props.onAddToDay.toString(),/apriSceltaAgenda\(g\)/);
  assert.doesNotMatch(app,/TIMELINE DELLA GIORNATA|AGGIUNGI ALLA GIORNATA/);
  const personal={id:'personal-2',anno:2026,mese:10,giorno:2,titolo:'Impegno di prova'};
  tree.props.onOpenPersonal(personal);
  assert.equal(env.impegnoPersonaleInModifica,personal);assert.equal(env.editorPersonaleVisibile,true);
  env.setAnno=value=>{env.anno=value;};env.setMese=value=>{env.mese=value;};
  await tree.props.onOpenShift(env.turni[0]);
  assert.equal(env.editingId,env.turni[0].id);assert.equal(env.screen,'edit');
  assert.ok(all.some(n=>typeof n==='object'&&n.type==='TouchableOpacity'&&n.props.onPress?.toString().includes('caricaTurni')));
});

test('finestra giornaliera mostra tutti i turni multipli e gli impegni e apre il record scelto',()=>{
  const first=record(1,2,'22:00','06:00');
  const second=record(2,2,'14:00','22:00',{luogo:'Secondo servizio'});
  const personal={id:'p1',giorno:2,titolo:'Visita',inizio:'10:30',fine:'11:30',luogo:'Centro'};
  const calls=[];
  const r=renderCalendar({dayModal:2,props:{records:[first,second],impegniPersonali:[personal],
    onOpenShift:value=>calls.push(['shift',value]),onOpenPersonal:value=>calls.push(['personal',value]),
    onAddToDay:day=>calls.push(['add',day])}});
  assert.ok(r.html.includes('2 ottobre 2026'));
  assert.ok(r.html.includes('22:00–06:00'));assert.ok(r.html.includes('14:00–22:00'));
  assert.ok(r.html.includes('Visita · Centro'));
  r.press('Apri turno 14:00–22:00, Secondo servizio');
  assert.deepEqual(calls,[['shift',second]]);
  const p=renderCalendar({dayModal:2,props:{records:[first,second],impegniPersonali:[personal],
    onOpenShift:value=>calls.push(['shift',value]),onOpenPersonal:value=>calls.push(['personal',value]),
    onAddToDay:day=>calls.push(['add',day])}});
  p.press('Apri impegno personale 10:30–11:30, Visita');
  assert.deepEqual(calls.at(-1),['personal',personal]);
  const empty=renderCalendar({dayModal:5,props:{records:[],impegniPersonali:[],onAddToDay:day=>calls.push(['add',day])}});
  assert.ok(empty.html.includes('Nessun turno o servizio.'));assert.ok(empty.html.includes('Nessun impegno personale.'));
  empty.press('Aggiungi turno o impegno');assert.deepEqual(calls.at(-1),['add',5]);
  const closed=renderCalendar({dayModal:5,props:{records:[],impegniPersonali:[],onAddToDay:day=>calls.push(['add',day])}});
  closed.press('Chiudi giornata');assert.ok(closed.setters.some(([index,value])=>index===14&&value===null));
});


test('menu Agenda collega Lista turni, scelta lavoro/personale ed editor rapido originali senza scrivere dati',()=>{
 const calls=[];
 const ui=renderCalendar({menu:true,props:{onOpenShiftList:()=>calls.push('list'),onAddToDay:()=>calls.push('agenda'),onConfigureQuickShifts:()=>calls.push('models')}});
 for(const label of ['Lista turni','Aggiungi turno o impegno','CONFIGURA TURNI RAPIDI'])ui.press(label);
 assert.deepEqual(calls,['list','agenda','models']);
 assert.equal(ui.setters.filter(([i,v])=>i===0&&v===false).length,3);
 assert.ok(!ui.setters.some(([i,v])=>i===1&&v===true));
 // Verifica i callback effettivi del ramo App, oltre alle props della vista.
 const r=realApp([record(1,2),record(2,2,'16:00','20:00')]);
 r.env.giornoAgendaSelezionato=2;
 r.env.setRitornoListaTurni=value=>r.env.ritornoListaTurni=value;
 r.env.setGestisciTurniRapidi=value=>r.env.gestisciTurniRapidi=value;
 const branch=appNode.body.body.find(n=>n.type==='IfStatement'&&/screen\s*===\s*'calendar'/.test(app.slice(n.test.start,n.test.end)));
 const code=app.slice(branch.start,branch.end);
 for(const name of ['onOpenShiftList','onAddToDay','onConfigureQuickShifts']){
   const attr=name==='onAddToDay'
     ? code.match(/onAddToDay=\{(g => apriSceltaAgenda\(g\))\}/)
     : code.match(new RegExp(name+'=\\{(\\(\\) => (?:\\{[^}]*\\}|[^\\n]+))\\}'));
   assert.ok(attr,name);vm.runInContext('this.callback='+attr[1],r.env);r.env.callback(name==='onAddToDay'?2:undefined);
   if(name==='onOpenShiftList'){assert.equal(r.env.screen,'turni');assert.equal(r.env.ritornoListaTurni,'calendar');}
   if(name==='onAddToDay'){assert.equal(r.env.sceltaAgendaVisibile,true);assert.equal(r.env.giorno,2);}
   if(name==='onConfigureQuickShifts'){assert.equal(r.env.screen,'modelliTurniRapidi');assert.equal(r.env.editingId,null);assert.equal(r.env.giorno,2);assert.equal(r.env.gestisciTurniRapidi,true);}
 }
 assert.equal(r.calls.length,0);assert.equal(r.records().length,2);
});


test('persistenza dei modelli originali: salvataggio e nuova istanza leggono la stessa chiave, errori non dichiarano successo',async()=>{
 const stored=new Map(),writes=[];let fail=false;
 const storage={getItem:async k=>stored.get(k)??null,setItem:async(k,v)=>{if(fail)throw Error('memoria non disponibile');writes.push(k);stored.set(k,v);}};
 const load=()=>{const context={exports:{},require:name=>{assert.equal(name,'@react-native-async-storage/async-storage');return{__esModule:true,default:storage};}};vm.runInNewContext(compile(fs.readFileSync('turniRapidi.js','utf8')),context);return context.exports;};
 const model={id:'persisted',nome:'Notte personalizzata',inizio:'22:00',fine:'06:00',operativita:'Piantonamento',postazione:'Via reale'};
 const api=load();assert.ok((await api.caricaTurniRapidi()).length);assert.equal(writes.length,0);
 await api.salvaTurniRapidi([model]);assert.deepEqual(writes,['@vigilanza_turni_rapidi_v1']);
 assert.equal(JSON.stringify(await load().caricaTurniRapidi()),JSON.stringify([model]));
 fail=true;await assert.rejects(api.salvaTurniRapidi([{...model,nome:'Non salvato'}]),/memoria/);
 assert.equal((await load().caricaTurniRapidi())[0].nome,model.nome);
});

 test('orari su due righe, due servizi visibili e conteggio con caratteri grandi',()=>{
 const records=[record(1,2,'06:00','10:00'),record(2,2,'14:00','22:00')];
 const normal=renderCalendar({props:{records}});
 assert.match(normal.html,/06:00\n10:00/);assert.match(normal.html,/14:00\n22:00/);
 assert.equal(normal.nodes.filter(n=>n.testID?.startsWith('calendar-shift-2-')).length,2);
 assert.ok(!normal.nodes.some(n=>n.numberOfLines===1));
 const large=renderCalendar({fontScale:2,props:{records}});
 assert.ok(large.nodes.some(n=>n.testID==='calendar-count-2'));
 large.nodes.find(n=>n.testID==='calendar-day-2').onPress();assert.deepEqual(large.calls,[['manual',2]]);
 });

// Esporta solo il renderer in memoria per il collaudo cromatico isolato.
module.exports = { renderCalendar, record, colors: colorsModule.exports, theme };

test('guida Turni rapidi: prima apertura, persistenza e riapertura manuale', async () => {
  const chiave = '@vigilanza_guida_turni_rapidi_v1';
  const memoria = new Map();
  const storage = {
    getItem: async key => memoria.get(key),
    setItem: async (key, value) => { memoria.set(key, value); },
  };
  const ops = { getState: () => ({ busy:false }), subscribe: () => () => {} };
  const props = { quickGuideStorage: storage, operazioniRapide: ops };
  const primo = renderCalendar({ runEffects:true, props });
  await Promise.resolve();
  assert.ok(primo.setters.some(([slot, valore]) => slot === 16 && valore === true));

  const visibile = renderCalendar({ guideOpen:true, props });
  assert.match(visibile.html, /Inserisci tutti i tuoi turni in pochi secondi!/);
  const conferma = visibile.nodes.find(node => node.accessibilityRole === 'button' && node.children?.props?.children === 'Ho capito');
  await conferma.onPress();
  assert.equal(memoria.get(chiave), '1');

  const seguente = renderCalendar({ runEffects:true, props });
  await Promise.resolve();
  assert.ok(!seguente.setters.some(([slot, valore]) => slot === 16 && valore === true));
  seguente.press('Informazioni sui turni rapidi');
  assert.ok(seguente.setters.some(([slot, valore]) => slot === 16 && valore === true));
});

test('date consecutive in coda, un duplicato pendente e nessun conteggio per esito incerto', async () => {
  const richieste = [];
  let confermaPrimaData;
  const primaData = new Promise(resolve => { confermaPrimaData = resolve; });
  const ops = {
    getState: () => ({ busy:false, message:'' }),
    async inserisci(modello, date) {
      richieste.push([modello.id, date]);
      return richieste.length === 1 ? primaData : { status:'uncertain', message:'Esito da verificare.' };
    },
  };
  const vista = renderCalendar({ panel:true, selected:'saved', props:{ operazioniRapide:ops } });
  assert.match(vista.html, /Turni rapidi attivi/);
  assert.match(vista.html, /Scegli un turno e tocca tutte le giornate desiderate/);
  const data = giorno => vista.nodes.find(n => n.testID === `calendar-day-${giorno}`).onPress();
  const inCorso = data(4);
  await data(4);
  await data(5);
  await data(6);
  assert.deepEqual(richieste, [['saved', '2026-10-04']]);
  confermaPrimaData({ status:'saved', record:{ id:7 } });
  await inCorso;
  assert.deepEqual(richieste, [['saved', '2026-10-04'], ['saved', '2026-10-05']]);
  const salvataggi = vista.setters.filter(([slot]) => slot === 18);
  assert.equal(salvataggi.length, 1);
  assert.equal(salvataggi[0][1]({})['7'], '2026-10-04');
  assert.ok(vista.setters.some(([, valore]) => typeof valore === 'string' && valore.includes('Date in attesa non inviate: 1')));
});

test('postazioni sotto il proprio orario e griglia compatta a 320 punti e su tablet', () => {
  const turni = [
    record(1, 2, '06:00', '10:00', { indirizzo_servizio:'ITA Airways' }),
    record(2, 2, '14:00', '22:00', { indirizzo_servizio:'Poste Italiane, Via Roma 12' }),
    record(3, 10, '12:00', '20:00', { indirizzo_servizio:'Agenzia delle Entrate' }),
  ];
  for (const width of [320, 390, 768]) {
    const vista = renderCalendar({ width, props:{ records:turni } });
    const orario = vista.nodes.find(n => n.testID === 'calendar-shift-2-1');
    assert.match(orario.children[0].props.children, /14:00[-–\n]22:00/);
    assert.equal(orario.children[1].props.children, 'Poste Italiane');
    assert.match(vista.nodes.find(n => n.testID === 'calendar-day-2').accessibilityLabel,
      /06:00–10:00, ITA Airways; 14:00–22:00, Poste Italiane/);
    assert.ok(!vista.html.includes('Via Roma'));
    const nome = vista.nodes.find(n => n.testID === 'calendar-postazione-10-0');
    assert.equal(nome.numberOfLines, 2);
    assert.equal(nome.ellipsizeMode, 'tail');
    assert.equal(nome.style[0].fontSize, 9);
  }

  const senza = renderCalendar({ width:320, props:{ records:turni.map(t => ({ ...t, indirizzo_servizio:'' })) } });
  const con = renderCalendar({ width:320, props:{ records:turni } });
  const altezza = vista => vista.nodes.find(n => n.testID === 'calendar-grid').style[1].height;
  assert.ok(altezza(con) > altezza(senza));
  assert.ok(altezza(con) - altezza(senza) <= 48);
  assert.ok(con.nodes.some(n => n.name === 'ScrollView' && n.scrollEnabled === true));
});

test('la griglia esclude indirizzi, identificativi ed etichette di assenze o sedi vuote', () => {
  const valori = [
    { indirizzo_servizio:'Via Roma, 20, 00100 Roma' },
    { indirizzo_servizio:'550e8400-e29b-41d4-a716-446655440000' },
    { indirizzo_servizio:'Postazione_241' },
    { indirizzo_servizio:' ' , luogo:'Piantonamento' },
    { indirizzo_servizio:'Poste Italiane', tipo:'riposo' },
    { indirizzo_servizio:'ITA Airways', tipo:'ferie' },
    { indirizzo_servizio:'ID sede-sud' },
  ];
  const vista = renderCalendar({ props:{ records:valori.map((recordExtra, index) =>
    record(index, index + 1, '06:00', '14:00', recordExtra)) } });
  assert.ok(!vista.nodes.some(n => n.testID?.startsWith('calendar-postazione-')));
  assert.ok(!vista.nodes.some(n => /Via Roma|550e8400|Postazione_241|ID sede-sud/.test(n.accessibilityLabel || '')));
});
