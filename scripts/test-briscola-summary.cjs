const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),babel=require('@babel/core'),crypto=require('node:crypto');
const root=process.env.BRISCOLA_AUDIT_ROOT || process.cwd();
const source=fs.readFileSync(path.join(root,'games/BriscolaGame.js'),'utf8');
const ast=babel.parseSync(source,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}}),body=ast.program.body.find(n=>n.type==='ExportDefaultDeclaration').declaration;
const declarations=body.body.body.filter(n=>n.type==='VariableDeclaration').flatMap(n=>n.declarations);
const names=declarations.filter(d=>d.id.type==='ArrayPattern'&&d.init?.callee?.property?.name==='useState').map(d=>d.id.elements[0].name);
const captureNames=declarations.filter(d=>d.id.type==='Identifier').map(d=>d.id.name);
const compile=s=>babel.transformSync(s,{babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']}).code;
function harness(seed=1){
  const states=[],refs=[],callbacks=[],effects=[],timers=new Map(),cache=new Map();let si=0,ri=0,ci=0,ei=0,id=0,time=0,nodes=[],dirty=false,alive=true,late=0,back=0,api,scrollOffset=0,scrollKey;
  const changed=(a,b)=>!a||!b||a.length!==b.length||a.some((v,i)=>!Object.is(v,b[i]));
  const pendingEffects=[];
  const react={createElement:(type,props,...children)=>({type,props:{...props,children:children.length===1?children[0]:children}}),
    useState:init=>{const i=si++;if(!(i in states))states[i]=init;return[states[i],v=>{if(!alive)late++;const next=typeof v==='function'?v(states[i]):v;if(!Object.is(next,states[i]))dirty=true;states[i]=next;}];},
    useRef:init=>{const i=ri++;return refs[i]||(refs[i]={current:init});},
    useCallback:(fn,deps)=>{const i=ci++;if(changed(callbacks[i]?.deps,deps))callbacks[i]={fn,deps};return callbacks[i].fn;},
    useEffect:(fn,deps)=>{const i=ei++;if(changed(effects[i]?.deps,deps)){pendingEffects.push(()=>{effects[i]?.cleanup?.();effects[i]={deps,cleanup:fn()};});}}};
  const native={...Object.fromEntries(['View','Text','TouchableOpacity','ScrollView','Pressable'].map(n=>[n,n])),Alert:{alert(){}},useWindowDimensions:()=>({width:390,height:844})};
  function load(file){if(cache.has(file))return cache.get(file);let text=fs.readFileSync(file,'utf8');
    if(file.endsWith('/BriscolaGame.js')){const at=text.indexOf("  if (fase !== 'fine') {",text.indexOf('export default function'));text=text.slice(0,at)+'  globalThis.captureBriscola({'+captureNames.join(',')+'});\n'+text.slice(at);}
    const math=Object.create(Math);math.random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
    const c={exports:{},Math:math,captureBriscola:v=>api=v,console:{log(){},warn(){}},setTimeout:(fn,delay)=>{const k=++id;timers.set(k,{fn,at:time+delay});return k;},clearTimeout:k=>timers.delete(k),
      require:n=>{if(n==='react')return react;if(n==='react-native')return native;if(n==='react-native-safe-area-context')return {SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:47,bottom:34})};if(n==='@expo/vector-icons')return {Ionicons:'Icon'};if(n==='./NapoletanaCard'||n==='./CompactCard')return {__esModule:true,default:'Card'};if(n.endsWith('.png'))return n;if(n.startsWith('.'))return load(path.resolve(path.dirname(file),n.endsWith('.js')?n:n+'.js'));throw Error(n);}};
    vm.runInNewContext(compile(text),c);cache.set(file,c.exports);return c.exports;
  }
  const mod=load(path.join(root,'games/BriscolaGame.js'));
  function walk(n){if(Array.isArray(n))return n.forEach(walk);if(!n||typeof n!=='object')return;nodes.push(n);if(typeof n.type==='function'){walk(n.type(n.props));return;}if(n.type==='ScrollView'){if(scrollKey!==n.props.key){scrollKey=n.props.key;scrollOffset=0;}}walk(n.props?.children);}
  function render(){let guard=0;do{assert.ok(++guard<10);dirty=false;si=ri=ci=ei=0;nodes=[];walk(mod.default({onBack:()=>back++}));if(!nodes.some(n=>n.type==='ScrollView')){scrollKey=undefined;scrollOffset=0;}while(pendingEffects.length)pendingEffects.shift()();}while(dirty);return nodes;}
  render();return {render,get api(){return api;},get nodes(){return nodes;},get timers(){return timers;},get lateWrites(){return late;},get backs(){return back;},
    get:name=>states[names.indexOf(name)],set:(name,v)=>states[names.indexOf(name)]=v,text:()=>JSON.stringify(nodes.map(n=>n.props.children)),
    scroll:value=>scrollOffset=value,get offset(){return scrollOffset;},
    fire:()=>{const[k,t]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];timers.delete(k);time=t.at;t.fn();render();},
    drain:()=>{let n=0;while(timers.size){assert.ok(++n<8);const[k,t]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];timers.delete(k);time=t.at;t.fn();render();}},
    unmount:()=>{for(const e of effects)e?.cleanup?.();alive=false;}};
}
function play(h){let turns=0;while(h.get('fase')!=='fine'){
  assert.ok(++turns<=20);assert.equal(h.get('fase'),'giocatore');const card=h.get('manoGiocatore')[0];assert.ok(card);
  h.api.giocaCartaGiocatore(card);h.render();h.drain();
}return turns;}
test('20 partite complete: ultima presa, fase finale, 120 punti e vincitore coerenti',()=>{
  for(let seed=1;seed<=20;seed++){
    const h=harness(seed);assert.equal(play(h),20);assert.equal(h.get('mazzo').length,0);assert.equal(h.get('manoGiocatore').length,0);assert.equal(h.get('manoCpu').length,0);
    const g=h.get('puntiGiocatore'),c=h.get('puntiCpu');assert.equal(g+c,120);assert.equal(h.timers.size,0);
    assert.ok(h.text().includes(g>c?'HAI VINTO':g<c?'VINCE LA CPU':'PAREGGIO'));
    assert.ok(h.text().includes('NUOVA PARTITA'));h.unmount();
  }
});
test('pareggio e vittoria: lo stato finale conserva i valori senza arrotondamenti',()=>{
  for(const[g,c]of [[60,60],[61,59],[0,120]]){const h=harness();h.api.puntiGiocatoreRef.current=g;h.api.puntiCpuRef.current=c;h.set('puntiGiocatore',g);h.set('puntiCpu',c);h.render();
    assert.equal(h.api.controllaFine([],[],[]),true);h.render();assert.ok(h.text().includes(g===c?'PAREGGIO':g>c?'HAI VINTO':'VINCE LA CPU'));}
});
test('nuova partita azzera punti e ripristina tre carte per mano e 34 nel mazzo',()=>{
  const h=harness();play(h);h.api.nuovaPartita();h.render();assert.equal(h.get('puntiGiocatore'),0);assert.equal(h.get('puntiCpu'),0);assert.equal(h.get('fase'),'giocatore');
  assert.equal(h.get('manoGiocatore').length,3);assert.equal(h.get('manoCpu').length,3);assert.equal(h.get('mazzo').length,34);
});
test('uscita/unmount durante risposta CPU e risoluzione cancella il timer',()=>{
  for(const steps of [0,1,2]){const h=harness();h.api.giocaCartaGiocatore(h.get('manoGiocatore')[0]);h.render();for(let n=0;n<steps;n++)h.fire();assert.equal(h.timers.size,1);h.unmount();assert.equal(h.timers.size,0);assert.equal(h.lateWrites,0);}
});
test('riavvio durante attesa CPU non conserva il timer della partita precedente',()=>{
  const h=harness();h.api.giocaCartaGiocatore(h.get('manoGiocatore')[0]);h.render();assert.equal(h.timers.size,1);h.api.nuovaPartita();h.render();assert.equal(h.timers.size,0);assert.equal(h.get('fase'),'giocatore');
});
test('riepilogo finale torna in alto anche se il tavolo era stato scorso',()=>{
  const h=harness();h.scroll(600);play(h);assert.equal(h.offset,0);
});
test('riepilogo ha comandi espliciti per nuova partita e ritorno al menu',()=>{
  const h=harness();play(h);assert.ok(h.nodes.some(n=>n.props.testID==='briscola-final-summary'));
  const menu=h.nodes.find(n=>n.props.accessibilityLabel==='Torna alla Sala Giochi');assert.ok(menu);menu.props.onPress();assert.equal(h.backs,1);
});
test('ultima presa: il riepilogo non viene mostrato prima della risoluzione finale',()=>{
  const h=harness();for(let i=0;i<19;i++){h.api.giocaCartaGiocatore(h.get('manoGiocatore')[0]);h.render();h.drain();}
  assert.notEqual(h.get('fase'),'fine');h.api.giocaCartaGiocatore(h.get('manoGiocatore')[0]);h.render();
  assert.notEqual(h.get('fase'),'fine');assert.equal(h.nodes.some(n=>n.props.testID==='briscola-final-summary'),false);
  h.drain();assert.equal(h.get('fase'),'fine');assert.equal(h.get('puntiGiocatore')+h.get('puntiCpu'),120);
});
test('Indietro cancella il timer prima della navigazione e ignora il doppio tap',()=>{
  const h=harness();h.api.giocaCartaGiocatore(h.get('manoGiocatore')[0]);h.render();assert.equal(h.timers.size,1);
  const button=h.nodes.find(n=>n.props.accessibilityLabel==='Indietro');assert.ok(button);button.props.onPress();
  assert.equal(h.timers.size,0);button.props.onPress();assert.equal(h.backs,1);h.unmount();assert.equal(h.lateWrites,0);
});
test('nuova partita dopo esito riporta lo scorrimento all’inizio senza mostrare il riepilogo precedente',()=>{
  const h=harness();play(h);h.scroll(200);h.api.nuovaPartita();h.render();assert.equal(h.offset,0);
  assert.equal(h.nodes.some(n=>n.props.testID==='briscola-final-summary'),false);assert.equal(h.get('puntiGiocatore'),0);assert.equal(h.get('puntiCpu'),0);
});

test('avvio, prese, pesca, punteggi, fine partita e vincitore identici alla baseline',()=>{
  const logic=source.slice(source.indexOf('  const nuovaPartita ='),source.indexOf("  if (fase !== 'fine') {"));
  assert.equal(crypto.createHash('sha256').update(logic).digest('hex'),'5dfcf52c74afb4499f1b53151562c2c76d8277c150379c72e1c0a09e5ea7c5f8');
});
