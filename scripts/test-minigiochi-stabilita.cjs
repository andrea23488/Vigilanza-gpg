const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const babel = require('@babel/core');
const traverse = require('@babel/traverse').default;
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
const ast = babel.parseSync(app, { configFile: false, babelrc: false, parserOpts: { plugins: ['jsx'] } });
const appNode = ast.program.body.find(n => n.type === 'ExportDefaultDeclaration').declaration;
const games = ['OcchioGpg','CctvChallenge','FalsoAllarme','PattugliaNotturna','CodiceRadio','ControlloTarga','MazzoChiavi','FineTurno','NonAddormentarti','SfidaColleghi','TrovaAnomalia'];
const localScreens = ['scopaGame','briscolaGame','snakeGame','blockGame','pongGame','spacePatrolGame','campoMinatoGame', ...games.map(n => n[0].toLowerCase()+n.slice(1)+'Game')];
const branch = (sourceAst, source, name) => sourceAst.program.body.find(n => n.type === 'ExportDefaultDeclaration').declaration.body.body.find(n => n.type === 'IfStatement' && n.test.type === 'BinaryExpression' && n.test.left.name === 'screen' && n.test.right.value === name);
const plain = x => JSON.parse(JSON.stringify(x));
function runtime(options = {}) {
  let slots = [], cursor = 0, dirty = false, mounted = true, renderFn, tree, now = 0, serial = 0;
  const scheduled = new Map(), delivered = [], layouts = [], passives = [], listeners = new Set(), cache = new Map();
  const captured = {};
  const same = (a,b) => a && b && a.length === b.length && a.every((v,i) => Object.is(v,b[i]));
  const effect = queue => (fn, deps) => {
    const i = cursor++, old = slots[i];
    if (!old || !same(old.deps,deps)) {
      slots[i] = { deps, fn, cleanup: old?.cleanup };
      queue.push(() => { old?.cleanup?.(); slots[i].cleanup = fn(); });
    }
  };
  const R = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, value => {
        assert.ok(mounted, 'state update after unmount');
        const next = typeof value === 'function' ? value(slots[i].value) : value;
        if (!Object.is(next,slots[i].value)) { slots[i].value = next; dirty = true; }
      }];
    },
    useRef(initial) { const i=cursor++; return slots[i] ||= { current: initial }; },
    useMemo(fn,deps) { const i=cursor++; if (!slots[i] || !same(slots[i].deps,deps)) slots[i]={value:fn(),deps}; return slots[i].value; },
    useCallback(fn,deps) { return R.useMemo(() => fn,deps); },
    useLayoutEffect: effect(layouts), useEffect: effect(passives),
  };
  function schedule(fn,delay,repeat) { const id=++serial; scheduled.set(id,{fn,delay,time:now+delay,repeat}); delivered.push(fn); return id; }
  const timerApi={ setTimeout:(fn,ms)=>schedule(fn,ms,false), setInterval:(fn,ms)=>schedule(fn,ms,true), clearTimeout:id=>scheduled.delete(id), clearInterval:id=>scheduled.delete(id) };
  const native={...Object.fromEntries(['View','Text','TouchableOpacity','Pressable','ScrollView','SafeAreaView','Modal','ActivityIndicator','Image'].map(n=>[n,n])),
    StyleSheet:{create:x=>x,flatten:x=>x,absoluteFillObject:{}}, Dimensions:{get:()=>({width:390,height:844})},
    useWindowDimensions:()=>({width:390,height:844,fontScale:1}), Platform:{OS:options.os||'android'},
    BackHandler:{addEventListener:(_,fn)=>{listeners.add(fn);return {remove:()=>listeners.delete(fn)};}},
    PanResponder:{create:handlers=>({panHandlers:handlers})}, Vibration:{vibrate:()=>{}}, Alert:{alert:()=>{}},
  };
  const context={console, __DEV__:false, ...timerApi, requestAnimationFrame:fn=>schedule(fn,16,false),cancelAnimationFrame:timerApi.clearTimeout,
    __capture: values=>Object.assign(captured,values), Math:Object.assign(Object.create(Math), {random:()=>0.37})};
  const storage=options.storage || {getItem:async()=>null,setItem:async()=>{}};
  const extern={react:R,'react-native':native,'@react-native-async-storage/async-storage':storage,'@expo/vector-icons':{Ionicons:'Ionicons'},
    'react-native-safe-area-context':{SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:24,left:0,right:0})},
    'react-native-svg':{default:'Svg',...Object.fromEntries(['Circle','Ellipse','Line','Path','Rect','G','Polygon','Text'].map(n=>[n,n]))}};
  function compile(source, captureName, captureKeys=[]) {
    const plugins=[];
    if (captureName) plugins.push(() => ({visitor:{FunctionDeclaration(p){if(p.node.id?.name!==captureName)return;const ret=p.node.body.body.findIndex(n=>n.type==='ReturnStatement');assert.ok(ret>=0);const t=babel.types;p.node.body.body.splice(ret,0,t.expressionStatement(t.callExpression(t.identifier('__capture'),[t.objectExpression(captureKeys.map(k=>t.objectProperty(t.identifier(k),t.identifier(k),false,true)))])));}}}));
    plugins.push('@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs');
    return babel.transformSync(source,{babelrc:false,configFile:false,plugins}).code;
  }
  function load(file, captures={}) {
    const full=path.resolve(root,file);
    if (cache.has(full)) return cache.get(full).exports;
    const module={exports:{}};cache.set(full,module);
    const source=fs.readFileSync(full,'utf8');
    const requireLocal=id=>{
      if (id in extern) return extern[id];
      assert.ok(id.startsWith('.'),`Unexpected external import: ${id}`);
      if (/\.png$/.test(id)) return id;
      const f=path.resolve(path.dirname(full),id+(path.extname(id)?'':'.js'));
      return load(f);
    };
    vm.runInNewContext(compile(source,captures.name,captures.keys),{...context,require:requireLocal,module,exports:module.exports},{filename:file});
    return module.exports;
  }
  function appComponent(name,keys=[]) {
    const fn=ast.program.body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);
    assert.ok(fn,name);
    const env={...context,React:R,...native,Screen:'Screen',Back:'Back',Ionicons:'Ionicons',useGameTimers:load('games/useMinigameLifecycle.js').useGameTimers};
    vm.runInNewContext(compile(app.slice(fn.start,fn.end)+`\nmodule.exports=${name};`,name,keys),Object.assign(env,{module:{exports:{}}}));
    return env.module.exports;
  }
  function render() { assert.ok(mounted);cursor=0;dirty=false;tree=renderFn();layouts.splice(0).forEach(fn=>fn());passives.splice(0).forEach(fn=>fn());return tree; }
  function flush() { let n=0;while(dirty){assert.ok(n++<40,'render loop');render();}return tree; }
  function mount(fn){renderFn=fn;render();flush();return tree;}
  function advance(ms) { const end=now+ms;let count=0;for(;;){const next=[...scheduled].filter(([,v])=>v.time<=end).sort((a,b)=>a[1].time-b[1].time)[0];if(!next)break;assert.ok(count++<2000,'timer loop');const [id,task]=next;now=task.time;if(task.repeat)task.time+=task.delay;else scheduled.delete(id);task.fn();flush();}now=end;return tree; }
  const unmount=()=>{for(const slot of slots)slot?.cleanup?.();mounted=false;};
  return {R,native,captured,load,appComponent,mount,render,flush,advance,unmount,scheduled,delivered,listeners,
    replayEffects(){ slots.forEach(slot=>slot?.cleanup?.()); slots.forEach(slot=>{if(slot?.fn)slot.cleanup=slot.fn();}); },
    get tree(){return tree;},get states(){return slots.filter(x=>x&&'value'in x).map(x=>x.value);},
    hardware(){let handled=false;for(const fn of [...listeners].reverse())if(fn()){handled=true;break;}return handled;},
    async settle(){for(let n=0;n<5;n++){await new Promise(setImmediate);flush();}},
  };
}
function nodes(n) { if(!n||typeof n!=='object')return [];return [n,...(n.children||[]).flatMap(nodes)]; }
function text(n) { if(typeof n==='string'||typeof n==='number')return String(n);if(!n||typeof n!=='object')return '';return (n.children||[]).map(text).join(' '); }
function press(h,label){const n=nodes(h.tree).find(n=>typeof n.props.onPress==='function'&&text(n).includes(label));assert.ok(n,`button ${label}`);n.props.onPress();h.flush();}
function visibleBack(h){const n=nodes(h.tree).find(n=>n.type==='Back'||(typeof n.props.onPress==='function'&&nodes(n).some(x=>x.props.name==='chevron-back'))|| (n.type==='TouchableOpacity'&&['‹','← Indietro'].includes(text(n).trim())));if (!n) {const layout=nodes(h.tree).find(x=>typeof x.type==='function' && x.props.onBack); if(layout)return layout.props.onBack;}assert.ok(n,'visible back');return n.props.onPress;}
const palettesRuntime=runtime();const themes=palettesRuntime.load('temi.js');
const preferences=[themes.ripristinaAspetto(),{...themes.ripristinaAspetto(),preset:'natale'}, {...themes.ripristinaAspetto(),preset:'blu-elettrico',accent:'#CC8844',background:'#121928'}];
const palettes=preferences.map(p=>themes.paletteHomeDaPreferenza(p));
for(const name of games) for(const [i,palette] of palettes.entries()) test(`${name}: apertura e palette reale ${i}, freccia e uscita`,()=>{
  const h=runtime();const Screen=h.appComponent(name+'GameScreen');let exits=0;
  h.mount(()=>Screen({paletteHome:palette,onBack:()=>exits++}));
  assert.equal(h.tree.props.homePalette,palette);
  visibleBack(h)();assert.equal(exits,1);h.unmount();assert.equal(h.scheduled.size,0);
});
for(const screen of [...localScreens,'passatempo']) test(`${screen}: Android, freccia, duplicati, rientri e callback obsolete`,()=>{
  const h=runtime();const {useMinigameBack}=h.load('games/useMinigameLifecycle.js');let current=screen, exits=[],back;
  h.mount(()=>{back=useMinigameBack(current,d=>exits.push(d));return null;});
  const expected=screen==='passatempo'?'strumenti':'passatempo';
  for(let i=0;i<3;i++){
    const stale=back;assert.equal(h.listeners.size,1);assert.equal(h.hardware(),true);back();h.hardware();assert.deepEqual(exits,Array(i+1).fill(expected));
    current='home';h.render();assert.equal(h.listeners.size,0);stale();assert.equal(exits.length,i+1);
    current=screen;h.render();stale();assert.equal(exits.length,i+1);
  }
  h.unmount();back();assert.equal(h.listeners.size,0);assert.equal(exits.length,3);
});
test('freccia prima di Android, rerender ordinario e smontaggio: una sola navigazione',()=>{
  const h=runtime();const {useMinigameBack}=h.load('games/useMinigameLifecycle.js');let back,exits=0;
  h.mount(()=>{back=useMinigameBack('pongGame',()=>exits++);});back();h.render();h.hardware();back();assert.equal(exits,1);h.unmount();back();assert.equal(exits,1);
});
test('iOS, autenticazione disabilitata e multiplayer non ricevono listener locali',()=>{
  for(const [screen,enabled,os] of [['scopaOnline',true,'android'],['briscolaOnline',true,'android'],['home',true,'android'],['pongGame',false,'android'],['pongGame',true,'ios']]){
    const h=runtime({os}),{useMinigameBack}=h.load('games/useMinigameLifecycle.js');let back,exits=0;
    h.mount(()=>{back=useMinigameBack(screen,()=>exits++,enabled);});assert.equal(h.listeners.size,0);
    if(os==='android'){back();assert.equal(exits,0);}h.unmount();
  }
});
test('tutti i 18 rami locali e Passatempo usano la callback comune; 11 ricevono paletteHome',()=>{
  for(const screen of [...localScreens,'passatempo']){
    const n=branch(ast,app,screen);assert.ok(n,screen);const slice=app.slice(n.start,n.end);assert.match(slice,/(onBack|onPress)=\{leaveMinigame\}/,screen);
    if(games.some(name=>screen===name[0].toLowerCase()+name.slice(1)+'Game'))assert.match(slice,/paletteHome=\{paletteHome\}/);
  }
  let unresolved=[];traverse(ast,{ReferencedIdentifier(p){if(p.node.name==='paletteHome'&&!p.scope.getBinding('paletteHome')&&p.findParent(n=>n.isFunctionDeclaration()&&/GameScreen$/.test(n.node.id?.name)))unresolved.push(p.node.loc.start.line);}});assert.deepEqual(unresolved,[]);
});
test('callback App conserva gli stop di Snake, Space e Campo Minato',()=>{
  const decl=appNode.body.body.find(n=>n.type==='VariableDeclaration'&&n.declarations[0].id.name==='leaveMinigame');
  const code=app.slice(decl.start,decl.end);
  for(const screen of [...localScreens,'passatempo']){
    const calls=[];const env={screen,accessoTest:true,authInizializzata:true,biometriaInizializzata:true,biometriaAbilitata:false,biometriaSbloccata:true,profiloCaricamento:false,loading:false,
      useMinigameBack:(_,fn)=>fn,setScreen:d=>calls.push(d),setSnakeRunning:v=>calls.push(['snake',v]),setMineAvviato:v=>calls.push(['mine',v]),setSpaceGame:fn=>calls.push(['space',fn({running:true,lives:3})])};
    vm.runInNewContext(code+'\nleaveMinigame("passatempo");',env);
    const expected=screen==='snakeGame'?[['snake',false],'passatempo']:screen==='campoMinatoGame'?[['mine',false],'passatempo']:screen==='spacePatrolGame'?[['space',{running:false,lives:3}],'passatempo']:['passatempo'];assert.deepEqual(plain(calls),expected);
  }
});
test('registro timer: cancella timer annidati, intervalli e callback già consegnate',()=>{
  const h=runtime(),{useGameTimers}=h.load('games/useMinigameLifecycle.js');let timers,hits=0;
  h.mount(()=>{timers=useGameTimers();});timers.timeout(()=>{hits++;timers.timeout(()=>hits++,20);},10);timers.interval(()=>hits++,15);h.advance(10);assert.equal(hits,1);assert.equal(h.scheduled.size,2);
  const stale=[...h.delivered];h.unmount();assert.equal(h.scheduled.size,0);stale.forEach(fn=>fn());h.advance(100);assert.equal(hits,1);assert.equal(timers.timeout(()=>hits++,1),null);assert.equal(timers.interval(()=>hits++,1),null);
});
test('registro timer: reset non esegue callback vecchie e conserva i ritardi',()=>{
  const h=runtime(),{useGameTimers}=h.load('games/useMinigameLifecycle.js');let timers,hits=0;h.mount(()=>{timers=useGameTimers();});timers.timeout(()=>hits++,850);const stale=h.delivered[0];timers.reset();timers.timeout(()=>hits++,900);stale();h.advance(899);assert.equal(hits,0);h.advance(1);assert.equal(hits,1);h.unmount();
});
for(const file of ['ScopaGame','BriscolaGame','BlockGame','PongGame']) test(`${file}: apertura componente reale e freccia`,()=>{
  const h=runtime();const Screen=h.load(`games/${file}.js`).default;let exits=0;h.mount(()=>Screen({onBack:()=>exits++}));visibleBack(h)();assert.equal(exits,1);h.unmount();assert.equal(h.scheduled.size,0);
});
test('CCTV: risposte corrette, errate e scadenza cancellano timer allo smontaggio',()=>{
  for(const mode of ['correct','wrong','timeout']){
    const h=runtime(),Screen=h.appComponent('CctvChallengeGameScreen',['preparaRound','scegliCamera','cameraCorretta','fase','vite','punteggio','tempo','nuovaPartita']);
    h.mount(()=>Screen({onBack:()=>{},paletteHome:palettes[1]}));h.captured.preparaRound();h.flush();assert.equal(h.scheduled.size,1);
    if(mode==='timeout')h.advance(6000);else{h.captured.scegliCamera(mode==='correct'?h.captured.cameraCorretta:(h.captured.cameraCorretta+1)%6);h.flush();}
    assert.equal(h.captured.fase,'feedback');assert.equal(h.captured.vite,mode==='correct'?3:2);if(mode==='correct')assert.equal(h.captured.punteggio,250);
    assert.equal(h.scheduled.size,1);const stale=[...h.delivered];h.unmount();assert.equal(h.scheduled.size,0);stale.forEach(fn=>fn());
  }
});
test('CCTV: nuova partita durante feedback cancella il round precedente',()=>{
  const h=runtime(),Screen=h.appComponent('CctvChallengeGameScreen',['preparaRound','scegliCamera','cameraCorretta','fase','nuovaPartita']);h.mount(()=>Screen({paletteHome:palettes[1],onBack:()=>{}}));h.captured.preparaRound();h.flush();h.captured.scegliCamera(h.captured.cameraCorretta);h.flush();h.captured.nuovaPartita();h.flush();h.advance(2000);assert.equal(h.captured.fase,'intro');assert.equal(h.scheduled.size,0);h.unmount();
});
test('Scopa: turno CPU e conferma presa pendenti cancellati senza aggiornamenti tardivi',()=>{
  const h=runtime(),Screen=h.load('games/ScopaGame.js',{name:'ScopaGame',keys:['nuovaPartita','manoGiocatore','giocaCartaGiocatore','bloccato','scegliPresaGiocatore','confermaPresaRef']}).default;
  h.mount(()=>Screen({onBack:()=>{}}));h.captured.nuovaPartita();h.flush();h.captured.giocaCartaGiocatore(h.captured.manoGiocatore[0]);h.flush();assert.ok(h.scheduled.size>0);
  h.captured.nuovaPartita();h.flush();assert.equal(h.captured.confermaPresaRef.current,null);assert.equal(h.scheduled.size,1); // CPU starts the next hand, at the original 700 ms.
  const stale=[...h.delivered];h.unmount();assert.equal(h.scheduled.size,0);stale.forEach(fn=>fn());
});
test('Block: flash, livello e pressione prolungata cancellati; riavvio mantiene gravità',async()=>{
  const h=runtime(),Screen=h.load('games/BlockGame.js',{name:'BlockGame',keys:['newGame','boardRef','pieceRef','hardDrop','startDownHold','startHorizontalHold','stopHold','gameTimers','running','lines','score','piece','level']}).default;
  h.mount(()=>Screen({onBack:()=>{}}));await h.settle();h.captured.newGame();h.flush();assert.equal(h.scheduled.size,1);
  const rowBefore=h.captured.piece.row;h.advance(620);assert.ok(h.captured.piece.row>rowBefore);
  h.captured.newGame();h.flush();assert.equal(h.scheduled.size,1);h.advance(620);assert.ok(h.captured.piece.row>0);
  // Complete one row with an I piece; all scoring/physics runs in the real component.
  const board=Array.from({length:20},()=>Array(10).fill(null));board[19]=Array(10).fill('J');for(let i=3;i<7;i++)board[19][i]=null;
  h.captured.boardRef.current=board;h.captured.pieceRef.current={type:'I',shape:[[1,1,1,1]],row:18,col:3};h.captured.hardDrop();h.flush();assert.equal(h.captured.lines,1);assert.equal(h.captured.score,102);assert.ok([...h.scheduled.values()].some(t=>t.delay===220));
  h.captured.startDownHold();h.advance(130);assert.ok([...h.scheduled.values()].some(t=>t.delay===55));const stale=[...h.delivered];h.unmount();assert.equal(h.scheduled.size,0);stale.forEach(fn=>fn());
});
test('Block: caricamento record tardivo ignorato dopo smontaggio',async()=>{
  let resolve;const promise=new Promise(r=>resolve=r);const h=runtime({storage:{getItem:()=>promise,setItem:async()=>{}}});const Screen=h.load('games/BlockGame.js').default;h.mount(()=>Screen({onBack:()=>{}}));h.unmount();resolve('1000');await new Promise(setImmediate);
});
test('durate timer preesistenti preservate per Scopa, Block e CCTV',()=>{
  const baseline=require('./fixtures/recovery-protected.json');
  function delays(source,name){const tree=babel.parseSync(source,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}});const result=[];traverse(tree,{CallExpression(p){const callee=p.node.callee;const kind=callee.type==='Identifier'?callee.name:callee.object?.name==='gameTimers'?({timeout:'setTimeout',interval:'setInterval'}[callee.property.name]):null;if(!['setTimeout','setInterval'].includes(kind))return;if(name&&!p.findParent(q=>q.isFunctionDeclaration()&&q.node.id?.name===name))return;result.push(kind+':'+source.slice(p.node.arguments[1].start,p.node.arguments[1].end));}});return result;}
  for(const [file,name] of [['App.js','CctvChallengeGameScreen'],['games/ScopaGame.js',null],['games/BlockGame.js',null]])assert.deepEqual(delays(fs.readFileSync(path.join(root,file),'utf8'),name),baseline.delays[file],file);
});
test('multiplayer: sorgente e rami recuperati preservati byte per byte',()=>{
  const baseline=require('./fixtures/recovery-protected.json');
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  for(const name of ['scopaOnline','briscolaOnline']){const a=branch(ast,app,name);assert.equal(hash(app.slice(a.start,a.end)),baseline.multiplayer[name]);}
  assert.equal(hash(fs.readFileSync(path.join(root,'games/GiocoColleghiScreen.js'))),baseline.multiplayer['games/GiocoColleghiScreen.js']);
});
for(const screen of ['snakeGame','campoMinatoGame']) test(`${screen}: rendering del ramo reale, palette e freccia integrata`,()=>{
  const n=branch(ast,app,screen);const code=babel.transformSync(`function InlineGame(){${app.slice(n.start,n.end)}}\nmodule.exports=InlineGame;`,{babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx']}).code;
  const h=runtime(),{useMinigameBack}=h.load('games/useMinigameLifecycle.js');let exits=0,back;
  const env={module:{exports:{}},React:h.R,...h.native,Screen:'Screen',Back:'Back',Ionicons:'Ionicons',screen,paletteHome:palettes[1],Math,
    snakeDirezioneRealeRef:{current:{x:1,y:0}},snakeCodaDirezioniRef:{current:[]},snakeCorpo:[{x:8,y:9},{x:7,y:9},{x:6,y:9}],snakeCibo:{x:2,y:2},snakeGameOver:false,snakeRunning:false,snakeRecord:0,snakePunteggio:0,SNAKE_SIZE:18,
    SPACE_WIDTH:300,SPACE_HEIGHT:430,SPACE_SHIP_W:36,SPACE_SHIP_H:34,SPACE_ENEMY_W:28,SPACE_ENEMY_H:28,SPACE_BULLET_W:4,SPACE_BULLET_H:14,spaceGame:{enemies:[],bullets:[],lives:3,score:0,shipX:130,running:false,gameOver:false},
    MINES_COUNT:10,mineCampo:Array.from({length:9},()=>Array.from({length:9},()=>({aperta:false,mina:false,bandiera:false,vicine:0}))),mineSecondi:0,mineGameOver:false,mineVittoria:false,mineModalitaBandiera:false,
    contaBandiereMine:campo=>campo.flat().filter(c=>c.bandiera).length,
  };
  for(const name of ['setSnakeCorpo','setSnakeDirezione','setSnakeCibo','generaCiboSnake','setSnakePunteggio','setSnakeGameOver','setSnakeRunning','muoviNavicellaSpace','sparaSpace','setSpaceGame','nuovaPartitaSpace','setMineModalitaBandiera','premiCellaMine','nuovaPartitaMine'])env[name]=()=>{};
  vm.runInNewContext(code,env);
  h.mount(()=>{back=useMinigameBack(screen,()=>exits++);env.leaveMinigame=back;return env.module.exports();});
  assert.equal(h.tree.props.homePalette,palettes[1]);visibleBack(h)();h.hardware();assert.equal(exits,1);h.unmount();back();assert.equal(exits,1);
});
test('Block: avanzamento livello mantiene 900 ms e cancella il feedback allo smontaggio',()=>{
  const h=runtime(),Screen=h.load('games/BlockGame.js',{name:'BlockGame',keys:['newGame','boardRef','pieceRef','hardDrop','lines','level','score','flashLines','levelUpVisible']}).default;
  h.mount(()=>Screen({onBack:()=>{}}));h.captured.newGame();h.flush();
  for(let turn=0;turn<10;turn++){
    const board=Array.from({length:20},()=>Array(10).fill(null));board[19]=Array(10).fill('J');for(let i=3;i<7;i++)board[19][i]=null;
    h.captured.boardRef.current=board;h.captured.pieceRef.current={type:'I',shape:[[1,1,1,1]],row:18,col:3};h.captured.hardDrop();h.flush();
  }
  assert.equal(h.captured.lines,10);assert.equal(h.captured.level,2);assert.equal(h.captured.score,1020);assert.ok([...h.scheduled.values()].some(t=>t.delay===900));
  assert.equal(h.captured.levelUpVisible,true);h.captured.newGame();h.flush();assert.deepEqual(plain(h.captured.flashLines),[]);assert.equal(h.captured.levelUpVisible,false);
  const stale=[...h.delivered];h.unmount();assert.equal(h.scheduled.size,0);stale.forEach(fn=>fn());
});
test('Scopa: conferma presa da 220 ms cancellata al riavvio e allo smontaggio',()=>{
  const h=runtime(),Screen=h.load('games/ScopaGame.js',{name:'ScopaGame',keys:['nuovaPartita','giocaCartaGiocatore','scegliPresaGiocatore','confermaPresaRef','cartaDaGiocare','opzioniPresa','setManoGiocatore','setTavolo','setBloccato']}).default;
  h.mount(()=>Screen({onBack:()=>{}}));h.captured.nuovaPartita();h.flush();
  const card={id:'test-seven',seme:'denari',valore:7};const table=[{id:'test-three',seme:'coppe',valore:3},{id:'test-four',seme:'spade',valore:4},{id:'test-seven-table',seme:'bastoni',valore:7}];
  // Two equal-value cards force an actual choice under Scopa's equal-card priority.
  table.push({id:'test-seven-second',seme:'spade',valore:7});h.captured.setManoGiocatore([card]);h.captured.setTavolo(table);h.captured.setBloccato(false);h.flush();
  h.captured.giocaCartaGiocatore(card);h.flush();assert.ok(h.captured.opzioniPresa.length>1);h.captured.scegliPresaGiocatore(h.captured.opzioniPresa[0].carte||h.captured.opzioniPresa[0]);h.flush();
  assert.ok(h.captured.confermaPresaRef.current);assert.ok([...h.scheduled.values()].some(t=>t.delay===220));const stale=[...h.delivered];h.captured.nuovaPartita();h.flush();assert.equal(h.captured.confermaPresaRef.current,null);h.unmount();assert.equal(h.scheduled.size,0);stale.forEach(fn=>fn());
});

test('ciclo effetti StrictMode: timer vecchi inerti e nuova attivazione funzionante',()=>{
  const h=runtime(),{useGameTimers,useMinigameBack}=h.load('games/useMinigameLifecycle.js');let timers,back,hits=0,exits=0;
  h.mount(()=>{timers=useGameTimers();back=useMinigameBack('blockGame',()=>exits++);});timers.timeout(()=>hits++,10);const stale=h.delivered[0];h.replayEffects();assert.equal(h.scheduled.size,0);assert.equal(h.listeners.size,1);stale();timers.timeout(()=>hits++,10);h.advance(10);assert.equal(hits,1);back();h.hardware();assert.equal(exits,1);h.unmount();
});
