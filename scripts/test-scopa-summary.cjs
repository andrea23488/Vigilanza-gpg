const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),babel=require('@babel/core');
const root=process.env.SCOPA_AUDIT_ROOT || process.cwd();
const source=fs.readFileSync(path.join(root,'games/ScopaGame.js'),'utf8');
const parse=s=>babel.parseSync(s,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}});
const ast=parse(source),component=ast.program.body.find(n=>n.type==='ExportDefaultDeclaration').declaration;
const stateNames=component.body.body.filter(n=>n.type==='VariableDeclaration').flatMap(n=>n.declarations)
  .filter(d=>d.id.type==='ArrayPattern'&&d.init?.callee?.name==='useState').map(d=>d.id.elements[0].name);
const functions=component.body.body.filter(n=>n.type==='FunctionDeclaration').map(n=>n.id.name);
const compile=s=>babel.transformSync(s,{babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']}).code;
function harness(){
  const states=new Map(),refs=new Map(),effects=new Map(),timers=new Map(),stale=new Map(),cache=new Map();
  let scope='game',si=0,ri=0,ei=0,id=0,now=0,nodes=[],alive=true,lateWrites=0,backs=0,capture;
  const react={createElement:(type,props,...children)=>({type,props:{...props,children:children.length===1?children[0]:children}}),
    useState:init=>{const k=scope+':'+si++;if(!states.has(k))states.set(k,typeof init==='function'?init():init);return[states.get(k),value=>{if(!alive)lateWrites++;states.set(k,typeof value==='function'?value(states.get(k)):value);}];},
    useRef:init=>{const k=scope+':'+ri++;if(!refs.has(k))refs.set(k,{current:init});return refs.get(k);},
    useEffect:(fn,deps)=>{const k=scope+':'+ei++,old=effects.get(k);if(!old||!deps||deps.some((v,i)=>!Object.is(v,old.deps?.[i]))){old?.cleanup?.();effects.set(k,{deps,cleanup:fn()});}},useMemo:fn=>fn()};
  const native={...Object.fromEntries(['View','Text','TouchableOpacity','ScrollView','Modal'].map(n=>[n,n])),
    useWindowDimensions:()=>({width:390,height:844,fontScale:1}),Alert:{alert(){}}};
  function load(file){if(cache.has(file))return cache.get(file);let text=fs.readFileSync(file,'utf8');
    if(file.endsWith('/ScopaGame.js')){
      const start=text.indexOf('export default function ScopaGame'),at=text.indexOf('  return (\n    <SafeAreaView',start);
      text=text.slice(0,at)+'  globalThis.captureScopa({'+functions.join(',')+'});\n'+text.slice(at);
      text+='\nexport const auditRules = {calcolaPunti, valorePrimiera, creaMazzo};';
    }
    const c={exports:{},Math:Object.assign(Object.create(Math),{random:()=>0.37}),captureScopa:api=>capture=api,__DEV__:false,console:{log(){},warn(){}},
      setTimeout:(fn,delay)=>{const key=++id;timers.set(key,{fn,at:now+delay});stale.set(key,fn);return key;},clearTimeout:key=>timers.delete(key),
      require:n=>{if(n==='react')return react;if(n==='react-native')return native;
        if(n==='react-native-safe-area-context')return {SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:47,bottom:34,left:0,right:0})};
        if(n==='./NapoletanaCard')return {__esModule:true,default:'Card'};
        if(n.endsWith('.png'))return n;
        if(n.startsWith('./'))return load(path.resolve(path.dirname(file),n+'.js'));
        throw Error(n);}};
    vm.runInNewContext(compile(text),c);cache.set(file,c.exports);return c.exports;
  }
  const mod=load(path.join(root,'games/ScopaGame.js'));
  function walk(n,key='layout'){if(Array.isArray(n))return n.forEach((v,i)=>walk(v,key+'/'+i));if(!n||typeof n!=='object')return;
    if(typeof n.type==='function'){scope=key;si=ri=ei=0;return walk(n.type(n.props),key+'/render');}
    nodes.push(n);if(n.type==='Modal'&&!n.props.visible)return;walk(n.props.children,key+'/children');}
  function render(){nodes=[];scope='game';si=ri=ei=0;walk(mod.default({onBack:()=>backs++}));return nodes;}
  render();
  return {render,get api(){return capture;},get nodes(){return nodes;},get timers(){return timers;},get backs(){return backs;},get lateWrites(){return lateWrites;},rules:mod.auditRules,
    get:name=>states.get('game:'+stateNames.indexOf(name)),set:(name,v)=>states.set('game:'+stateNames.indexOf(name),v),
    press:label=>{const n=nodes.find(n=>n.props.accessibilityLabel===label);assert.ok(n,label);n.props.onPress();},
    text:()=>JSON.stringify(nodes.map(n=>n.props.children)),
    fire:()=>{const [key,t]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];timers.delete(key);now=t.at;t.fn();render();},
    fireStale:key=>stale.get(key)(),
    unmount:()=>{for(const effect of effects.values())effect.cleanup?.();alive=false;}};
}
function finish(h,{playerTotal=0,cpuTotal=0,cpuWins=false}={}){
  const deck=h.rules.creaMazzo(),preferred=deck.filter(c=>c.seme==='denari'||c.valore===7);
  const others=deck.filter(c=>!preferred.includes(c));let g=[...preferred,...others.slice(0,24-preferred.length)],c=deck.filter(x=>!g.includes(x));
  if(cpuWins)[g,c]=[c,g];h.set('puntiPartitaGiocatore',playerTotal);h.set('puntiPartitaCpu',cpuTotal);h.render();
  const expected=h.rules.calcolaPunti(g,c,2,1);h.api.distribuisciSeServe([],[],[],[],g,c,2,1,'giocatore');h.render();return {g,c,expected};
}
test('fine smazzata: riepilogo automatico senza tap Esito e senza modal',()=>{
  const h=harness();finish(h);assert.ok(h.nodes.some(n=>n.props.testID==='scopa-summary-layout'));
  assert.equal(h.nodes.some(n=>n.type==='Modal'),false);assert.ok(h.text().includes('RISULTATO SMAZZATA'));
  for(const label of ['CARTE','DENARI','SETTEBELLO','PRIMIERA','SCOPE'])assert.ok(h.text().includes(label),label);
});
test('fine partita: risultato e totali reali, nuova partita e menu accessibili',()=>{
  const h=harness(),{expected}=finish(h,{playerTotal:10});assert.equal(h.get('partitaFinita'),true);
  assert.equal(h.get('puntiPartitaGiocatore'),10+expected.giocatore);assert.equal(h.get('puntiPartitaCpu'),expected.cpu);
  assert.ok(h.text().includes('RISULTATO FINALE'));assert.ok(h.text().includes('HAI VINTO LA PARTITA'));
  assert.ok(h.text().includes('NUOVA PARTITA'));h.press('Torna alla Sala Giochi');assert.equal(h.backs,1);
});
test('vittoria CPU e parità conservano le condizioni originali di fine partita',()=>{
  const cpu=harness();finish(cpu,{cpuTotal:10,cpuWins:true});assert.equal(cpu.get('partitaFinita'),true);assert.ok(cpu.text().includes('CPU VINCE LA PARTITA'));
  const tie=harness(),deck=tie.rules.creaMazzo(),g=deck.slice(0,20),c=deck.slice(20),points=tie.rules.calcolaPunti(g,c,0,0);
  tie.set('puntiPartitaGiocatore',12-points.giocatore);tie.set('puntiPartitaCpu',12-points.cpu);tie.render();tie.api.distribuisciSeServe([],[],[],[],g,c,0,0,'cpu');tie.render();
  assert.equal(tie.get('partitaFinita'),false);assert.ok(tie.nodes.some(n=>n.props.testID==='scopa-summary-layout'));
});
test('tutti i dettagli del punteggio corrispondono al calcolo originale',()=>{
  const h=harness(),{expected}=finish(h);assert.deepEqual(JSON.parse(JSON.stringify(h.get('riepilogoMano'))),JSON.parse(JSON.stringify(expected)));
  assert.equal(expected.carteG,24);assert.equal(expected.denariG,10);assert.equal(expected.settebelloG,true);assert.equal(expected.primieraG,84);
});
test('fine mano ripetuta non somma di nuovo punti e non duplica il riepilogo',()=>{
  const h=harness(),{g,c}=finish(h,{playerTotal:10});const total=h.get('puntiPartitaGiocatore');
  h.api.distribuisciSeServe([],[],[],[],g,c,2,1,'giocatore');h.render();assert.equal(h.get('puntiPartitaGiocatore'),total);
  assert.equal(h.nodes.filter(n=>n.props.testID==='scopa-summary-layout').length,1);
});
test('dettagli già aperti: fine partita rimuove il modal e mostra un solo esito',()=>{
  const h=harness();h.press('Punteggi e dettagli Scopa');h.render();assert.ok(h.nodes.some(n=>n.type==='Modal'&&n.props.visible));
  finish(h,{playerTotal:10});assert.equal(h.nodes.some(n=>n.type==='Modal'),false);assert.equal(h.nodes.filter(n=>n.props.testID==='scopa-summary-layout').length,1);
  h.nodes.find(n=>n.props.testID==='scopa-summary-actions').props.children.props.onPress();h.render();
  assert.equal(h.nodes.some(n=>n.type==='Modal'&&n.props.visible),false);
});
test('nuova smazzata conserva i totali, nuova partita li azzera',()=>{
  const h=harness();finish(h);const total=h.get('puntiPartitaGiocatore');h.nodes.find(n=>n.props.testID==='scopa-summary-actions').props.children.props.onPress();h.render();
  assert.equal(h.get('fine'),false);assert.equal(h.get('puntiPartitaGiocatore'),total);assert.equal(h.get('manoGiocatore').length,3);assert.equal(h.get('tavolo').length,4);
  finish(h,{playerTotal:10});h.nodes.find(n=>n.props.testID==='scopa-summary-actions').props.children.props.onPress();h.render();
  assert.equal(h.get('partitaFinita'),false);assert.equal(h.get('riepilogoMano'),null);assert.equal(h.get('puntiPartitaGiocatore'),0);assert.equal(h.get('puntiPartitaCpu'),0);
});
test('riavvio cancella CPU e flash pendenti; le callback obsolete non cambiano lo stato',()=>{
  const h=harness();h.set('cpuIniziaProssima',true);h.render();h.api.nuovaPartita();h.api.mostraScopa('TU');
  const pending=[...h.timers.keys()];assert.equal(pending.length,2);h.render();h.api.nuovaPartita();h.render();
  const before=h.text();for(const id of pending)h.fireStale(id);h.render();assert.equal(h.text(),before);assert.equal(h.get('flashScopa'),null);
});
test('fine mano e uscita cancellano i timer senza navigazioni duplicate',()=>{
  const h=harness();h.api.mostraScopa('CPU');assert.equal(h.timers.size,1);finish(h,{playerTotal:10});assert.equal(h.timers.size,0);
  h.press('Torna alla Sala Giochi');h.press('Torna alla Sala Giochi');assert.equal(h.backs,1);
});
test('unmount durante attesa CPU impedisce aggiornamenti tardivi',()=>{
  const h=harness();h.set('cpuIniziaProssima',true);h.render();h.api.nuovaPartita();const pending=[...h.timers.keys()];h.unmount();assert.equal(h.timers.size,0);
  pending.forEach(id=>h.fireStale(id));assert.equal(h.lateWrites,0);
});
test('fine del flash non lascia timer e il gioco ordinario mantiene Indietro',()=>{
  const h=harness();h.api.mostraScopa('TU');assert.equal(h.timers.size,1);h.fire();assert.equal(h.timers.size,0);assert.equal(h.get('flashScopa'),null);
  h.press('Indietro');assert.equal(h.backs,1);
});

test('scelta presa ripetuta e riavvio: un solo timer, nessuna giocata tardiva',()=>{
  const h=harness(),deck=h.rules.creaMazzo();
  const card=deck.find(c=>c.seme==='denari'&&c.valore===7);
  const find=(val,seme)=>deck.find(c=>c.valore===val&&c.seme===seme);
  h.set('manoGiocatore',[card]);h.set('manoCpu',[find(5,'spade')]);
  h.set('tavolo',[find(1,'bastoni'),find(6,'bastoni'),find(3,'coppe'),find(4,'coppe')]);h.render();
  h.api.giocaCartaGiocatore(card);h.render();assert.ok(h.get('opzioniPresa').length>1);
  const option=h.get('opzioniPresa')[0];h.api.scegliPresaGiocatore(option);h.api.scegliPresaGiocatore(option);
  assert.equal(h.timers.size,1);const pending=[...h.timers.keys()];h.api.nuovaPartita();h.render();
  const before=h.text();pending.forEach(id=>h.fireStale(id));h.render();assert.equal(h.text(),before);
});

test('smazzata completa con carte reali e timer simulati raggiunge il riepilogo',()=>{
  const h=harness();h.api.nuovaPartita();h.render();let turns=0;
  while(!h.get('fine')){
    assert.ok(++turns<=40,'la smazzata deve terminare');
    const card=h.get('manoGiocatore')[0];assert.ok(card,'mano del giocatore presente');
    h.api.giocaCartaGiocatore(card);h.render();
    if(h.get('opzioniPresa').length>1){h.api.scegliPresaGiocatore(h.get('opzioniPresa')[0]);h.render();}
    let drained=0;while(h.timers.size){assert.ok(++drained<12);h.fire();}
  }
  assert.equal(h.get('preseGiocatore').length+h.get('preseCpu').length,40);
  assert.ok(h.nodes.some(n=>n.props.testID==='scopa-summary-layout'));assert.equal(h.timers.size,0);
});

test('regole, punteggi, carte, Briscola e multiplayer identici alla baseline',()=>{
  const prefix=source.slice(source.indexOf('const PRIMIERA'),source.indexOf('export default function ScopaGame'));
  assert.equal(crypto.createHash('sha256').update(prefix).digest('hex'),'e8253c1add6b151890d97530cb14bada883e069b60332e63ee0a6f0f676a1fb9');
  const protectedFiles={"games/scopaRegole.js": "2bcc1288fceac4786ec8c98ca94213e1719680f5f6df2f9b6e4adc1e73fa8c37", "games/mazzoItaliano.js": "38a16e00cb45b1f0def118a78c1d98ad77a0168f9c3dd92dd4aac0689ee11ed4", "games/cartePiacentine.js": "522254b23a1e2062b7973a8526f6e9e1476151587e4f8856adb2493b49f3f1cd", "games/NapoletanaCard.js": "6c08124954313655a10b616680aa1363130b1885cb66a4acca8972007a56915a", "games/BriscolaGame.js": "3b34a9b42a65a603a6fc84fba791560b17a7ba7f2583a308d1813bf283e73ef9", "games/GiocoColleghiScreen.js": "01cdf864edae7cae0a69d7fbb71683f4647f00434f56d66da85d83ef68a23246", "giochiMultiplayerApi.js": "516d401ae3d259777705adc4b4c1937e191553c74cfd0e165a562ed69081659e"};
  for(const [file,expected] of Object.entries(protectedFiles))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex'),expected,file);
});

test('partita completa fino a 11: esito finale automatico dopo più smazzate',()=>{
  const h=harness();let rounds=0;
  while(!h.get('partitaFinita')){
    assert.ok(++rounds<30);h.api.nuovaPartita();h.render();
    let pending=0;while(h.timers.size){assert.ok(++pending<12);h.fire();}
    let turns=0;while(!h.get('fine')){
      assert.ok(++turns<=40);const card=h.get('manoGiocatore')[0];assert.ok(card);
      h.api.giocaCartaGiocatore(card);h.render();
      if(h.get('opzioniPresa').length>1){h.api.scegliPresaGiocatore(h.get('opzioniPresa')[0]);h.render();}
      pending=0;while(h.timers.size){assert.ok(++pending<12);h.fire();}
    }
  }
  assert.ok(rounds>1);assert.ok(Math.max(h.get('puntiPartitaGiocatore'),h.get('puntiPartitaCpu'))>=11);
  assert.notEqual(h.get('puntiPartitaGiocatore'),h.get('puntiPartitaCpu'));
  assert.ok(h.text().includes('RISULTATO FINALE'));assert.ok(h.text().includes('NUOVA PARTITA'));assert.equal(h.timers.size,0);
});
