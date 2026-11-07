const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { test } = require('node:test');
const root = process.env.SFIDE_TEST_ROOT || path.resolve(__dirname, '..');
const dependencies = process.env.SFIDE_DEPS_ROOT || root;
const babel = require(path.join(dependencies, 'node_modules/@babel/core'));
const jsx = require(path.join(dependencies, 'node_modules/@babel/plugin-transform-react-jsx'));
const diagnosticContext={exports:{},setTimeout,clearTimeout};
vm.runInNewContext(babel.transformSync(fs.readFileSync(path.join(root,'games/multiplayerDiagnostics.js'),'utf8'),{plugins:['@babel/plugin-transform-modules-commonjs'],babelrc:false,configFile:false}).code,diagnosticContext);
const diagnosticTools=diagnosticContext.exports;
const source = fs.readFileSync(path.join(root, 'games/GiocoColleghiScreen.js'), 'utf8');
const code = babel.transformSync(source.replace(/^import[\s\S]*?;\n/gm, '').replace('export default function', 'function') + '\nmodule.exports = GiocoColleghiScreen;', { plugins: [jsx], configFile: false, babelrc: false }).code;
const pending = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; };
function mount(gioco, overrides = {}) {
  let slots=[], effects=[], cursor=0, queue=[], tree, dirty=true, unmounted=false, realtime, back, stopCount=0, colleagueLoads=0, exits=0;
  const calls=[], alerts=[];
  let row = { id:'p', gioco, sfidante_id:'me', sfidato_id:'other', stato:'in_attesa' };
  const deps = {
    ...diagnosticTools,
    mioUserIdGioco: async () => 'me',
    caricaColleghi: async () => { colleagueLoads++; return [{ stato:'accettato', altro_user_id:'other', nome:'Mario' }, { stato:'in_attesa', altro_user_id:'pending' }]; },
    caricaPartiteGioco: async () => [row], caricaPartitaGioco: async () => row,
    creaSfidaGioco: async () => row,
    annullaSfidaGioco: async id => { calls.push(id); row={...row,stato:'annullata'}; return row; },
    sottoscriviPartitaGioco: (id, cb, onError, onStatus) => { onStatus?.('SUBSCRIBED'); realtime=cb; return () => {stopCount++;}; },
    inizializzaStatoPartitaGioco: async () => ({...row,stato:'in_corso',stato_partita:{inizializzato:true}}),
    ...overrides,
  };
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})};
  const sandbox={module:{exports:{}}, React, ...deps, console,
    useState: initial => {const i=cursor++; if (!(i in slots)) slots[i]=initial; return [slots[i],value=>{if(unmounted) throw Error('update after unmount'); slots[i]=typeof value==='function'?value(slots[i]):value; dirty=true;}];},
    useRef: initial => {const i=cursor++; return slots[i] ||= {current:initial};},
    useMemo: fn => fn(),
    useEffect: (fn,values) => {const i=cursor++; const old=effects[i]; if(!old || !values || values.some((v,j)=>!Object.is(v,old.values?.[j]))) queue.push(()=>{old?.cleanup?.(); effects[i]={values,cleanup:fn()};});},
    BackHandler:{addEventListener:(_,cb)=>{back=cb;return {remove:()=>{if(back===cb)back=null;}};}},
    Alert:{alert:(...args)=>alerts.push(args)},
    Ionicons:'Icon',NapoletanaCard:'Card',
  };
  for(const name of ['View','Text','TouchableOpacity','ScrollView','ActivityIndicator','SafeAreaView']) sandbox[name]=name;
  vm.runInNewContext(code,sandbox);
  const Screen=sandbox.module.exports;
  function render(){cursor=0; dirty=false; tree=Screen({gioco,onBack:()=>exits++});const q=queue;queue=[];q.forEach(fn=>fn());}
  async function flush(){for(let i=0;i<12;i++){await new Promise(setImmediate);if(dirty)render();}return tree;}
  function nodes(node=tree){if(!node || typeof node!=='object')return []; return [node,...node.children.flatMap(x=>nodes(x))];}
  function text(node){if(typeof node==='string')return node;if(!node || typeof node!=='object')return '';return node.children.map(text).join(' ');}
  function button(label){const found=nodes().find(n=>n.type==='TouchableOpacity' && text(n).includes(label)); assert.ok(found,`button ${label}`);return found;}
  render();
  return {flush,button,nodes,text:()=>text(tree),back:()=>back(),calls,alerts,emit:r=>realtime(r),get stops(){return stopCount;},get loads(){return colleagueLoads;},get exits(){return exits;},unmount:()=>{effects.forEach(e=>e?.cleanup?.());unmounted=true;}};
}
if (require.main === module) for(const gioco of ['scopa','briscola']) {
  test(`${gioco}: caricamento diretto senza cache di App`,async()=>{const h=mount(gioco);await h.flush();assert.equal(h.loads,1);assert.match(h.text(),/Mario/);assert.equal(h.nodes().filter(n=>n.type==='TouchableOpacity'&&n.children.some(x=>typeof x==='object'&&x?.children?.includes('SFIDA'))).length,1);h.unmount();});
  test(`${gioco}: Indietro annulla e non riapre la sfida`,async()=>{const h=mount(gioco);await h.flush();await h.button('SFIDA').props.onPress();await h.flush();assert.match(h.text(),/Aspettiamo/);assert.equal(h.back(),true);await h.flush();assert.equal(h.calls.length,1);assert.doesNotMatch(h.text(),/Aspettiamo/);assert.ok(h.stops>=1);h.emit({id:'p',gioco,stato:'in_attesa'});await h.flush();assert.doesNotMatch(h.text(),/Aspettiamo/);h.back();assert.equal(h.exits,1);h.unmount();});
  test(`${gioco}: freccia visibile annulla e torna alla lobby`,async()=>{const h=mount(gioco);await h.flush();await h.button('SFIDA').props.onPress();await h.flush();const arrow=h.nodes().find(n=>n.type==='TouchableOpacity' && n.children.some(c=>c?.type==='Icon'&&c.props.name==='chevron-back'));await arrow.props.onPress();await h.flush();assert.equal(h.calls.length,1);assert.doesNotMatch(h.text(),/Aspettiamo/);h.unmount();});
  test(`${gioco}: Indietro durante creazione non lascia inviti orfani`,async()=>{let count=0;const d=pending();const row={id:'p',gioco,sfidante_id:'me',sfidato_id:'other',stato:'in_attesa'};const h=mount(gioco,{caricaPartiteGioco:()=>++count===2?d.promise:Promise.resolve([row])});await h.flush();const creating=h.button('SFIDA').props.onPress();await h.flush();h.back();assert.equal(h.calls.length,0);assert.equal(h.exits,0);d.resolve([row]);await creating;await h.flush();h.back();await h.flush();assert.doesNotMatch(h.text(),/Aspettiamo/);h.unmount();});
  test(`${gioco}: uscita da partita avviata non chiama annullamento`,async()=>{const row={id:'p',gioco,sfidante_id:'me',sfidato_id:'other',stato:'in_corso',stato_partita:{inizializzato:true}};const h=mount(gioco,{creaSfidaGioco:async()=>row,caricaPartiteGioco:async()=>[row]});await h.flush();await h.button('SFIDA').props.onPress();await h.flush();h.back();await h.flush();assert.equal(h.calls.length,0);h.unmount();});
  test(`${gioco}: doppio annullamento serializzato`,async()=>{const d=pending();let count=0;const h=mount(gioco,{annullaSfidaGioco:()=>{count++;return d.promise;}});await h.flush();await h.button('SFIDA').props.onPress();await h.flush();h.button('ANNULLA SFIDA').props.onPress();h.back();await h.flush();assert.equal(count,1);d.resolve({id:'p',gioco,stato:'annullata'});await h.flush();assert.doesNotMatch(h.text(),/Aspettiamo/);h.unmount();});
  test(`${gioco}: accettazione concorrente preserva partita`,async()=>{const row={id:'p',gioco,sfidante_id:'me',sfidato_id:'other',stato:'in_corso',stato_partita:{inizializzato:true}};const h=mount(gioco,{annullaSfidaGioco:async()=>{throw Error('Sfida non annullabile');},caricaPartitaGioco:async()=>row});await h.flush();await h.button('SFIDA').props.onPress();await h.flush();h.back();await h.flush();assert.match(h.alerts[0][0],/già accettata/);assert.doesNotMatch(h.text(),/Aspettiamo/);h.unmount();});
  test(`${gioco}: errore rete mantiene invito recuperabile`,async()=>{const h=mount(gioco,{annullaSfidaGioco:async()=>{throw Error('offline');},caricaPartitaGioco:async()=>{throw Error('offline');}});await h.flush();await h.button('SFIDA').props.onPress();await h.flush();h.back();await h.flush();assert.match(h.text(),/Aspettiamo/);assert.equal(h.alerts.length,1);h.unmount();});
  test(`${gioco}: caricamento tardivo dopo unmount ignorato`,async()=>{const d=pending();const h=mount(gioco,{caricaColleghi:()=>d.promise});h.unmount();d.resolve([]);await h.flush();});
}

module.exports = {mount, pending, diagnosticTools};
