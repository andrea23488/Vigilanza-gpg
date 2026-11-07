const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),React=require('react'),ts=require('typescript');
const {renderToStaticMarkup}=require('react-dom/server'),babel=require('@babel/core');
function load(file,imports={},globals={}){const env={exports:{},require:key=>{assert.ok(key in imports,`Import non simulato: ${key}`);return imports[key];},...globals};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,env,{filename:file});return env.exports;}
const effectsMock={useThemeEffects:()=>({ready:true,energy:true,busy:false,setPreview:()=>{},setEnergy:async()=>true}),ThemeEffectsPreview:({children})=>children,ThemeEffectsSample:()=>null};
const themes=load('temi.js'),legacy=load('temaSchermate.js',{'./temi':themes});
const persistence=load('preferenzeAspetto.js',{'./temi':themes,'@react-native-async-storage/async-storage':{}});
function storage(initial=null){let raw=initial,reads=0,writes=0,failRead=false,failWrite=false;return{get raw(){return raw},get reads(){return reads},get writes(){return writes},failRead(){failRead=true},failWrite(){failWrite=true},recover(){failRead=failWrite=false},getItem:async key=>{assert.equal(key,'@vigilanza_aspetto_dispositivo_v1');reads++;if(failRead)throw Error('read');return raw},setItem:async(key,value)=>{assert.equal(key,'@vigilanza_aspetto_dispositivo_v1');if(failWrite)throw Error('write');writes++;raw=value}};}
function hooks(){const slots=[],effects=new Map(),cleanups=new Map();let cursor=0,queue=[];const same=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>Object.is(x,b[i]));const react={...React,useState:initial=>{const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],value=>slots[i]=typeof value==='function'?value(slots[i]):value]},useRef:initial=>{const i=cursor++;return slots[i]||(slots[i]={current:initial})},useMemo:(fn,deps)=>{const i=cursor++;if(!slots[i]||!same(slots[i].deps,deps))slots[i]={deps,value:fn()};return slots[i].value},useEffect:(fn,deps)=>{const i=cursor++;if(!effects.has(i)||!same(effects.get(i),deps)){effects.set(i,deps);queue.push(()=>{cleanups.get(i)?.();cleanups.set(i,fn())})}}};return{react,start(){cursor=0;queue=[]},effects(){const q=queue;queue=[];q.forEach(fn=>fn())},cleanup(){for(const fn of cleanups.values())fn?.()}};}
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
function editorHarness(store=storage(),extra={}){const h=hooks(),nodes=[],published=[],alerts=[],backs=[],previews=[];let captured;
 const host=tag=>({children,...props})=>{if(tag==='Modal'&&!props.visible)return null;nodes.push({tag,children,...props});return React.createElement('div',null,children)};
 const native={...Object.fromEntries(['SafeAreaView','ScrollView','View','Text','TouchableOpacity','Modal','Pressable','ActivityIndicator'].map(n=>[n,host(n)])),StyleSheet:{create:x=>x},Alert:{alert:(...x)=>alerts.push(x)},Platform:{OS:'android'},BackHandler:{addEventListener:(_,fn)=>{backs.push(fn);return{remove(){}}}}};
 const archive=persistence.creaArchivioAspetto(store);
 const module=load('AspettoColoriScreen.js',{react:h.react,'react-native':native,'@expo/vector-icons':{Ionicons:host('Ionicons')},'./temi':themes,'./temaSchermate':legacy,'./preferenzeAspetto':{creaArchivioAspetto:()=>archive},'react-native-safe-area-context':{SafeAreaView:host('PreviewSafeAreaView')},'./ThemeEffects':effectsMock,'./AppearanceScreen':{__esModule:true,default:props=>{captured=props;return null}}});
 const props={archivio:archive,onSalvato:p=>published.push(p),onBack:()=>published.push('back'),renderAnteprima:palette=>{previews.push(palette);return React.createElement('div',null,'Home locale')},...extra};
 const render=()=>{h.start();nodes.length=0;renderToStaticMarkup(React.createElement(module.default,props));h.effects();return captured};render();
 return{render,get view(){return captured},nodes,published,alerts,backs,previews,archive,store,async ready(){await flush();render()},cleanup:h.cleanup};
}
function appearanceHarness(initial=themes.ripristinaAspetto()){
 const h=hooks(),nodes=[],calls=[],backs=[];let draft=initial,saved=initial,disabled=false,html='';
 const host=tag=>({children,...p})=>{if(tag==='Modal'&&!p.visible)return null;nodes.push({tag,...p,style:typeof p.style==='function'?p.style({pressed:false}):p.style});return React.createElement('div',null,children)};
 const component=load('AppearanceScreen.tsx',{react:h.react,'react-native':{...Object.fromEntries(['Modal','Pressable','ScrollView','Text','View'].map(n=>[n,host(n)])),StyleSheet:{create:x=>x},useWindowDimensions:()=>({width:320,height:568,fontScale:1.8}),BackHandler:{addEventListener:(_,fn)=>{backs.push(fn);return{remove(){}}}}},'react-native-safe-area-context':{SafeAreaView:host('SafeAreaView'),useSafeAreaInsets:()=>({top:20,bottom:20,left:0,right:0})},'@expo/vector-icons':{Ionicons:host('Ionicons')},'./temi':themes,'./temaSchermate':legacy,'./ThemeEffects':effectsMock}).default;
 const draw=()=>{h.start();nodes.length=0;html=renderToStaticMarkup(React.createElement(component,{draft,saved,disabled,onDraft:p=>{draft=p;calls.push('draft')},onSave:()=>{saved=draft;calls.push('save')},onReset:()=>{draft=themes.ripristinaAspetto();calls.push('reset')},onPreview:()=>calls.push('preview'),onBack:()=>calls.push('back')}));h.effects()};draw();
 return{nodes,calls,backs,draw,get html(){return html},get draft(){return draft},get saved(){return saved},setDisabled(v){disabled=v;draw()},press(label){const p=nodes.find(n=>n.tag==='Pressable'&&n.accessibilityLabel===label);assert.ok(p,label);assert.ok(!p.disabled,label+' disabilitato');p.onPress()}};
}

const electric=load('homeElectric.js');
test('Fucsia modifica solo accento e si propaga dopo Salva e riavvio',async()=>{
 const ui=appearanceHarness();ui.press('CERCHIO ED EVIDENZE');ui.draw();ui.press('Fucsia');ui.draw();
 assert.equal(ui.draft.accent,'#FF5CA8');assert.equal(ui.draft.background,null);
 const r=editorHarness();await r.ready();r.view.onDraft(ui.draft);r.render();
 assert.equal(r.published.length,0);assert.equal(r.store.writes,0);
 await r.view.onSave();r.render();assert.equal(r.published.length,1);
 const palette=themes.paletteHomeDaPreferenza(r.published[0]);
 assert.equal(palette.manualHomeAccent,'#FF5CA8');assert.equal(palette.homeBackground,'#03081B');
 assert.equal(electric.coloriCircuiti(palette)[0].toUpperCase(),'#FF5CA8');
 const reboot=await persistence.creaArchivioAspetto(r.store).carica();
 assert.equal(JSON.stringify(themes.paletteHomeDaPreferenza(reboot.preferenza)),JSON.stringify(palette));r.cleanup();
});
test('tutti i preset conservano colori e grafica precedenti quando non personalizzati',()=>{
 const oldRoot=(process.env.HOME_ORIGINAL_ROOT || require('node:path').join(__dirname,'fixtures/recovered-home'));assert.ok(oldRoot,'HOME_ORIGINAL_ROOT richiesto');
 const oldThemes=load(oldRoot+'/temi.js'),oldElectric=load(oldRoot+'/homeElectric.js');
 for(const preset of [...themes.TEMI_PREIMPOSTATI,...themes.TEMI_SPECIALI]){
  const pref={version:1,preset:preset.id,background:null,accent:null};
  const p=themes.paletteHomeDaPreferenza(pref)||themes.PALETTE_ORIGINALE;
  const old=oldThemes.paletteHomeDaPreferenza(pref)||oldThemes.PALETTE_ORIGINALE;
  assert.equal(p.manualHomeAccent,undefined);
  assert.equal(JSON.stringify(electric.coloriCircuiti(p)),JSON.stringify(oldElectric.coloriCircuiti(old)));
  for(const key of Object.keys(old))assert.equal(JSON.stringify(p[key]),JSON.stringify(old[key]),preset.id+':'+key);
 }
});
test('cambio manuale su tema speciale e successivo cambio preset elimina override',()=>{
 const ui=appearanceHarness({version:1,preset:'natale',background:null,accent:null});
 ui.press('CERCHIO ED EVIDENZE');ui.draw();ui.press('Fucsia');ui.draw();
 let p=themes.paletteHomeDaPreferenza(ui.draft);assert.equal(p.background,'#08231C');assert.equal(p.manualHomeAccent,'#FF5CA8');
 assert.equal(electric.coloriCircuiti(p)[0].toUpperCase(),'#FF5CA8');
 ui.press('Tema Galaxy');ui.draw();assert.equal(ui.draft.accent,null);assert.equal(ui.draft.background,null);
 p=themes.paletteHomeDaPreferenza(ui.draft);assert.equal(p.manualHomeAccent,undefined);
 assert.equal(JSON.stringify(electric.coloriCircuiti(p)),JSON.stringify(themes.TEMI_SPECIALI.find(x=>x.id==='galaxy').circuitColors));
});
test('cambio del solo sfondo non attiva override manuale degli accenti',()=>{
 const ui=appearanceHarness();ui.press('SFONDO');ui.draw();ui.press('Bianco');ui.draw();
 assert.equal(ui.draft.background,'#FFFFFF');assert.equal(ui.draft.accent,null);
 const p=themes.paletteHomeDaPreferenza(ui.draft);assert.equal(p.homeBackground,'#FFFFFF');assert.equal(p.manualHomeAccent,undefined);
});
function artwork(preference,enabled,file='HomeArtwork.js'){
 const h=hooks(),nodes=[];let starts=0,stops=0;
 const host=tag=>({children,...props})=>{nodes.push({tag,...props});return React.createElement('div',null,children)};
 class Value{setValue(){} stopAnimation(){} interpolate(){return 0;}}
 const Animated={Value,View:host('Animated.View'),timing:()=>({}),loop:()=>({start:()=>starts++,stop:()=>stops++})};
 const svg=Object.fromEntries(['Circle','Defs','Ellipse','G','Line','LinearGradient','Path','RadialGradient','Rect','Stop'].map(x=>[x,host(x)]));
 const art=load(file,{react:h.react,'react-native':{Animated,Easing:{linear:x=>x},View:host('View')},'react-native-svg':{__esModule:true,default:host('Svg'),...svg},'./homeElectric':electric});
 const p=themes.paletteHomeDaPreferenza(preference)||themes.PALETTE_ORIGINALE;
 h.start();renderToStaticMarkup(React.createElement(art.AnimatedCoreRings,{size:280,surface:p.surface,raised:p.surfaceRaised,colors:electric.coloriCircuiti(p),manualAccent:p.manualHomeAccent,enabled}));h.effects();
 return {nodes,get starts(){return starts},get stops(){return stops},cleanup:h.cleanup};
}
for(const enabled of [true,false])test('anelli e gradienti manuali aggiornati, animazioni enabled='+enabled,()=>{
 const a=artwork({version:1,preset:'originale',background:null,accent:'#FF5CA8'},enabled);
 const b=artwork({version:1,preset:'originale',background:null,accent:'#29C78A'},enabled);
 const colors=r=>r.nodes.filter(n=>n.tag==='Stop'||n.tag==='Path'||n.tag==='Line'||n.tag==='Circle').map(n=>n.stopColor||n.stroke||n.fill).filter(x=>x&&/^#/.test(x));
 assert.notEqual(JSON.stringify(colors(a)),JSON.stringify(colors(b)));
 for(const fixed of ['#C3ABFF','#F1BCFF','#68F2FF','#A44FFF','#31CBFF','#B8F8FF','#639EFF'])assert.ok(!colors(a).includes(fixed),fixed);
 assert.ok(colors(a).some(x=>x.toUpperCase()==='#FF5CA8'));
 assert.equal(a.starts,enabled?3:0);a.cleanup();assert.equal(a.stops,enabled?3:0);b.cleanup();
});
test('preset: valori SVG identici prima e dopo patch',()=>{
 for(const preset of [...themes.TEMI_PREIMPOSTATI,...themes.TEMI_SPECIALI]){
  const pref={version:1,preset:preset.id,background:null,accent:null};
  const next=artwork(pref,false),old=artwork(pref,false,(process.env.HOME_ORIGINAL_ROOT || require('node:path').join(__dirname,'fixtures/recovered-home'))+'/HomeArtwork.js');
  assert.equal(JSON.stringify(next.nodes),JSON.stringify(old.nodes),preset.id);next.cleanup();old.cleanup();
 }
});
test('Home collega colori manuali a core, atmosfera e accenti senza dipendere dal movimento',()=>{
 const home=fs.readFileSync('HomeScreen.js','utf8');
 assert.match(home,/<AnimatedCoreRings manualAccent=\{palette.manualHomeAccent\}/);
 assert.match(home,/<Atmosphere manualAccent=\{palette.manualHomeAccent\}/);
 assert.match(home,/paletteHome\?\.homeBackground/);
 assert.match(home,/colors=\{colors\} enabled=\{motion\}/);
 assert.match(home,/const colors = useMemo\(\(\) => coloriCircuiti\(palette\), \[palette\]\)/);
});
test('Home reale: risparmio energia attivo/disattivo lascia aggiornare il colore',async()=>{
 for(const energy of [true,false]){
  const h=hooks(),nodes=[];
  const host=tag=>({children,...props})=>{nodes.push({tag,...props});return React.createElement('div',null,children)};
  class Value{setValue(){} stopAnimation(){} interpolate(){return 0;}}
  const Animated={Value,View:host('Animated.View')};
  const native={...Object.fromEntries(['View','Image','Modal','Pressable','ScrollView','Switch','Text'].map(x=>[x,host(x)])),Animated,
   AccessibilityInfo:{isReduceMotionEnabled:async()=>false,addEventListener:()=>({remove(){}})},
   AppState:{currentState:'active',addEventListener:()=>({remove(){}})},
   StyleSheet:{create:x=>x,hairlineWidth:1,absoluteFill:{}},useWindowDimensions:()=>({fontScale:1,height:844}),Linking:{},findNodeHandle:()=>null};
  const model=load('homeModel.js');
  const component=load('HomeScreen.js',{
   react:h.react,'react-native':native,'react-native-safe-area-context':{SafeAreaView:host('SafeAreaView')},
   '@expo/vector-icons':{Ionicons:host('Ionicons')},'./ElectricConnections':{__esModule:true,default:host('ElectricConnections')},
   './homeElectric':electric,'@react-native-async-storage/async-storage':{getItem:async()=>energy?'1':'0'},'./temi':themes,'./homeModel':model,
   './HomeArtwork':Object.fromEntries(['AnimatedCoreRings','Atmosphere','CoinGlyph','NeonDisc','PhotoFade','MonthlyCardSurface'].map(x=>[x,host(x)])),
  },{setInterval:()=>1,clearInterval:()=>{}}).default;
  const draw=accent=>{nodes.length=0;h.start();renderToStaticMarkup(React.createElement(component,{paletteHome:themes.paletteHomeDaPreferenza({version:1,preset:'originale',background:null,accent}),turni:[],profilo:{},numeroNotifiche:0}));h.effects();};
  draw('#FF5CA8');nodes.find(n=>n.testID==='home-orbital-stage').onLayout({nativeEvent:{layout:{width:350,height:430}}});await flush();draw('#FF5CA8');
  let ring=nodes.find(n=>n.tag==='AnimatedCoreRings');assert.equal(ring.enabled,!energy);assert.equal(ring.manualAccent,'#FF5CA8');
  draw('#29C78A');ring=nodes.find(n=>n.tag==='AnimatedCoreRings');assert.equal(ring.enabled,!energy);assert.equal(ring.manualAccent,'#29C78A');
  assert.equal(ring.colors[0].toUpperCase(),'#29C78A');
  assert.equal(nodes.find(n=>n.tag==='ElectricConnections').colors[0].toUpperCase(),'#29C78A');
  const style=nodes.find(n=>n.tag==='SafeAreaView').style.flat();assert.equal(style.at(-1).backgroundColor,'#03081B');h.cleanup();
 }
});
