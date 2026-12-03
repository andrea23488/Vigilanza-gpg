const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),babel=require('@babel/core');
const root=path.resolve(__dirname,'..');
const compile=s=>babel.transformSync(s,{babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']}).code;
const ctx={exports:{}};vm.runInNewContext(compile(fs.readFileSync(path.join(root,'games/layoutMinigiochi.js'),'utf8')),ctx);const math=ctx.exports;
const flat=s=>Array.isArray(s)?Object.assign({},...s.map(flat)):s||{};
function renderer(name,viewport,props={}){
 const states=new Map(),cache=new Map();let scope='',index=0,nodes=[];
 const react={createElement:(type,props,...children)=>({type,props:{...props,children:children.length===1?children[0]:children}}),useState:init=>{const k=scope+':'+index++;if(!states.has(k))states.set(k,typeof init==='function'?init():init);return[states.get(k),v=>states.set(k,typeof v==='function'?v(states.get(k)):v)];},useRef:v=>({current:v}),useEffect:()=>{},useLayoutEffect:()=>{},useCallback:f=>f,useMemo:f=>f()};
 const native={...Object.fromEntries(['View','Text','TouchableOpacity','Pressable','ScrollView','Modal'].map(n=>[n,n])),StyleSheet:{create:s=>s,absoluteFillObject:{position:'absolute',top:0,bottom:0,left:0,right:0}},useWindowDimensions:()=>viewport,PanResponder:{create:p=>({panHandlers:p})},Vibration:{vibrate:()=>{}}};
 function load(file){if(cache.has(file))return cache.get(file);const c={exports:{},setTimeout:()=>0,clearTimeout:()=>{},require:n=>{if(/\.png$/.test(n))return n;if(n==='react')return react;if(n==='react-native')return native;if(n==='react-native-safe-area-context')return{SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})};if(n==='@react-native-async-storage/async-storage')return{getItem:async()=>null,setItem:async()=>{}};if(n==='./NapoletanaCard')return{__esModule:true,default:'OriginalCard'};if(n.startsWith('.'))return load(path.resolve(path.dirname(file),n.endsWith('.js')?n:n+'.js'));throw Error(n);},console};vm.runInNewContext(compile(fs.readFileSync(file,'utf8')),c);cache.set(file,c.exports);return c.exports;}
 const Component=load(path.join(root,'games',name+'.js')).default;
 function walk(n,key='root'){if(Array.isArray(n)){n.forEach((v,i)=>walk(v,key+'/'+i));return;}if(!n||typeof n!=='object')return;if(typeof n.type==='function'){scope=key;index=0;walk(n.type(n.props),key+'/render');return;}nodes.push(n);if(n.type==='Modal'&&!n.props.visible)return;walk(n.props.children,key+'/children');}
 const render=()=>{nodes=[];walk(react.createElement(Component,props));return nodes;};
 return{render,find:id=>nodes.find(n=>n.props.testID===id),get nodes(){return nodes;},measure:(id,width,height)=>{nodes.find(n=>n.props.testID===id).props.onLayout({nativeEvent:{layout:{width,height}}});return render();}};
}
const displays=[{width:320,height:568,top:20,bottom:0},{width:375,height:667,top:20,bottom:0},{width:375,height:812,top:44,bottom:34},{width:390,height:844,top:47,bottom:34},{width:430,height:932,top:59,bottom:34},{width:768,height:1024,top:24,bottom:20}];
for(const s of displays)for(const fontScale of[1,1.5,2,3.2])test(`geometria ${s.width}x${s.height}, font ${fontScale}, inset ${s.top}/${s.bottom}`,()=>{
 const safe=s.height-s.top-s.bottom;
 // Budget conservativi; non sostituiscono una misura del testo con Yoga/iOS.
 const bh=safe-380,cell=math.dimensioniBlock(s.width-28,bh);assert.ok(cell>=8);assert.ok(cell*20+4<=bh);assert.ok(cell*10+88<=s.width-28);
 const ph=safe-340,pong=math.dimensioniPong(s.width-28,ph);assert.ok(pong.scale>0);assert.ok(pong.height<=ph);assert.ok(pong.width<=s.width-28);
 const hand=s.height<700?68:86,th=safe-(44+24+46+hand*132/86+60+28),g=math.pagineTavolo(s.width-16,th,40,Math.min(fontScale,1.5));
 assert.ok(g.cardWidth>=44,`larghezza carta ${g.cardWidth}`);assert.ok(g.rows*(g.cardHeight+6)+g.pagerHeight+10<=th+1);assert.ok(g.columns*(g.cardWidth+8)+10<=s.width-16+1);
 const ids=Array.from({length:40},(_,i)=>i),seen=[];for(let p=0;p<g.pages;p++)seen.push(...ids.slice(p*g.capacity,(p+1)*g.capacity));assert.deepEqual(seen,ids);
});
test('Block: area misurata, pannello prossimo in una colonna separata, nessuno scroll',()=>{const r=renderer('BlockGame',{width:320,height:568,fontScale:2},{onBack:()=>{}});r.render();assert.equal(r.nodes[0].type,'SafeAreaView');r.measure('block-play-area',292,220);const area=r.find('block-play-area');assert.equal(flat(area.props.style).flex,1);const[board,next]=area.props.children;assert.ok(flat(board.props.style).height<=220);assert.notEqual(flat(next.props.style).position,'absolute');assert.equal(flat(next.props.style).width,76);assert.equal(r.nodes.some(n=>n.type==='ScrollView'),false);});
test('Pong: wrapper e campo trasformato coincidono, coordinate fisiche conservate',()=>{const r=renderer('PongGame',{width:320,height:568,fontScale:2},{onBack:()=>{}});r.render();r.measure('pong-play-area',292,220);const w=r.find('pong-play-area').props.children,box=flat(w.props.style),field=flat(w.props.children.props.style);assert.equal(box.height,220);assert.equal(box.width,160);assert.equal(field.width,320);assert.equal(field.height,440);assert.equal(field.transform[0].scale,0.5);assert.equal(field.left,-80);assert.equal(field.top,-110);assert.equal(r.nodes[0].type,'SafeAreaView');assert.equal(r.nodes.some(n=>n.type==='ScrollView'),false);});
const cards=Array.from({length:40},(_,i)=>({id:String(i),valore:i%10+1,seme:'denari'}));
test('Scopa: tutte le carte raggiungibili senza scroll della partita; callback originali',()=>{
 const calls=[],r=renderer('ScopaPlayLayout',{width:320,height:568,fontScale:3.2},{onBack:()=>calls.push('back'),manoCpu:cards.slice(0,3),manoGiocatore:cards.slice(3,6),tavolo:cards,messaggio:'Tocca una carta',onPlay:c=>calls.push(c),fine:false,action:'azione originale',summary:'risultato'});
 r.render();r.measure('scopa-table-area',304,180);assert.ok(r.find('scopa-hand'));assert.equal(r.find('scopa-actions').props.children,'azione originale');assert.equal(r.nodes.some(n=>n.type==='ScrollView'),false);
 const seen=new Set();let safety=0;while(true){for(const n of r.nodes.filter(n=>n.type==='OriginalCard'&&n.props.piccola&&!n.props.coperta))seen.add(n.props.carta.id);const next=r.nodes.find(n=>n.props.accessibilityLabel==='Pagina successiva del tavolo');if(next.props.disabled)break;next.props.onPress();r.render();assert.ok(++safety<40);}assert.equal(seen.size,40);
 r.nodes.find(n=>n.type==='OriginalCard'&&n.props.onPress).props.onPress();assert.equal(calls[0],cards[3]);r.nodes.find(n=>n.props.accessibilityLabel==='Indietro').props.onPress();assert.equal(calls[1],'back');r.nodes.find(n=>n.props.accessibilityLabel==='Punteggi e dettagli Scopa').props.onPress();r.render();assert.ok(r.nodes.some(n=>n.type==='ScrollView'));
});
test('Block e Pong ricalcolano la geometria quando cambia area disponibile',()=>{for(const[name,id]of[['BlockGame','block-play-area'],['PongGame','pong-play-area']]){const r=renderer(name,{width:768,height:1024,fontScale:1},{onBack:()=>{}});r.render();r.measure(id,700,600);const before=JSON.stringify(r.find(id).props.children);r.measure(id,292,220);assert.notEqual(JSON.stringify(r.find(id).props.children),before);}});
test('parti operative Scopa, Block e Pong identiche allo snapshot sorgente',()=>{const expected=require('./layout-gameplay-sha256.json');for(const name of Object.keys(expected)){const s=fs.readFileSync(path.join(root,'games',name+'.js'),'utf8'),a=s.indexOf('export default function '+name),b=s.indexOf(name==='ScopaGame'?'  return (\n    <SafeAreaView':'  const viewport = useWindowDimensions();',a);assert.equal(crypto.createHash('sha256').update(s.slice(a,b)).digest('hex'),expected[name],name);}});

test('Scopa completa: avvio originale, tre carte per mano, quattro sul tavolo, nuovo layout collegato',()=>{
 const r=renderer('ScopaGame',{width:375,height:812,fontScale:1},{onBack:()=>{}});r.render();
 const action=r.find('scopa-actions').props.children;assert.equal(typeof action.props.onPress,'function');action.props.onPress();r.render();
 assert.equal(r.nodes.filter(n=>n.type==='OriginalCard'&&n.props.coperta).length,3);
 assert.equal(r.nodes.filter(n=>n.type==='OriginalCard'&&n.props.onPress).length,3);
 assert.equal(r.nodes.filter(n=>n.type==='OriginalCard'&&n.props.piccola&&!n.props.coperta).length,4);
 assert.ok(r.find('scopa-fixed-layout'));assert.equal(r.nodes.some(n=>n.type==='ScrollView'),false);
});

test('Scopa: griglia non perde colonne per bordi e padding del contenitore',()=>{
 for(const width of [288,304,343,358,398,736]) for(const height of [145,180,240,400]){
  const g=math.pagineTavolo(width,height,40,1.5);
  assert.ok(g.columns*(g.cardWidth+8)<=width-10+0.001);
  assert.ok(g.rows*(g.cardHeight+6)+g.pagerHeight+10<=height+1);
 }
});
test('orientamento di destinazione invariato: portrait, nessuna configurazione nuova',()=>{assert.equal(JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8')).expo.orientation,'portrait');});
