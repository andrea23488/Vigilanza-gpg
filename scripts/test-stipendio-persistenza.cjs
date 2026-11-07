const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),babel=require('@babel/core');
const traverse=require('@babel/traverse').default;
const source=fs.readFileSync('App.js','utf8');
const ast=babel.parseSync(source,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}});
const key='@vigilanza_gpg_stipendio';
let load,save,effect;
traverse(ast,{
 VariableDeclarator(p){if(p.node.id.name==='caricaConfigurazioneStipendio'){
   load=source.slice(p.node.init.start,p.node.init.end);
   effect=p.findParent(q=>q.isCallExpression()&&q.node.callee.name==='useEffect').node;
 }},
 CallExpression(p){if(p.node.callee.type==='MemberExpression'&&p.node.callee.object.name==='AsyncStorage'&&
   p.node.callee.property.name==='setItem'&&p.node.arguments[0]?.value===key){
   const callback=p.findParent(q=>q.isArrowFunctionExpression());save=source.slice(callback.node.start,callback.node.end);
 }},
});
assert.ok(load&&save&&effect);
function client(storage,userId){
 const state={},calls=[];
 const context={utenteAutenticato:{id:userId},AsyncStorage:{
   getItem:async k=>{calls.push(['GET',k]);return storage.get(k)||null;},
   setItem:async(k,v)=>{calls.push(['SET',k]);storage.set(k,v);},
 },Alert:{alert(){}},setScreen(){},console};
 // Execute the real loader and save callback with isolated storage, no remote API.
 const names=new Set([...load.matchAll(/\b(set\w+)\(/g)].map(m=>m[1]));
 for(const name of names)context[name]=value=>{state[name.slice(3)]=value;};
 for(const match of save.matchAll(/:\s*(stipendio\w+)\s*[,\n]/g))context[match[1]]='0';
 Object.assign(context,{stipendioCCNL:'fixture-ccnl',stipendioTipoOperatore:'gpg',stipendioLivello:'4',
   stipendioOreSettimanali:'40',stipendioOreGiornaliere:'7',stipendioNettoBase:'1234.56',
   stipendioCalcoloStraordinari:'giornaliero',stipendioProfiloCalcolo:'fixture'});
 vm.createContext(context);
 return{state,calls,save:()=>vm.runInContext('('+save+')()',context),load:()=>vm.runInContext('('+load+')()',context)};
}
test('audit: salvataggio e riavvio sullo stesso dispositivo preservano i campi stipendiali',async()=>{
 const storage=new Map(),first=client(storage,'emanuele-fixture');await first.save();
 const payload=JSON.parse(storage.get(key));assert.equal(payload.nettoBase,'1234.56');assert.equal(payload.oreGiornaliere,'7');
 assert.ok(!Object.hasOwn(payload,'user_id'));assert.deepEqual(first.calls,[['SET',key]]);
 const reopened=client(storage,'emanuele-fixture');await reopened.load();
 assert.equal(reopened.state.StipendioNettoBase,'1234.56');assert.equal(reopened.state.StipendioLivello,'4');
});
test('limite documentato: altro account sullo stesso dispositivo rilegge la stessa chiave globale',async()=>{
 const storage=new Map(),first=client(storage,'account-A');await first.save();
 const second=client(storage,'account-B');await second.load();
 assert.equal(second.state.StipendioNettoBase,'1234.56');assert.deepEqual(second.calls,[['GET',key]]);
 const logoutStart=source.indexOf('async function logout()');const logoutEnd=source.indexOf('async function salvaProfilo()',logoutStart);
 assert.doesNotMatch(source.slice(logoutStart,logoutEnd),/stipendio|Stipendio|AsyncStorage/);
 assert.equal(effect.arguments[1].elements.length,0,'caricamento una volta al mount, non al cambio account');
});
test('limite documentato: dispositivo separato e iOS/Android non recuperano la configurazione locale',async()=>{
 const first=client(new Map(),'emanuele-fixture');await first.save();
 const second=client(new Map(),'emanuele-fixture');await second.load();
 assert.equal(second.state.ConfigurazioneStipendioEsistente,false);
 assert.equal(second.state.StipendioNettoBase,undefined);
 assert.doesNotMatch(load+save,/supabase|user_id|utenteAutenticato/);
 const profile=fs.readFileSync('profiliApi.js','utf8');assert.doesNotMatch(profile,/stipendio|nettoBase|oreGiornaliere/);
});
