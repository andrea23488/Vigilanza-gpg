const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm'), babel = require('@babel/core');
const { PostgrestClient } = require('@supabase/postgrest-js');
const compile = file => babel.transformSync(fs.readFileSync(file,'utf8'),{babelrc:false,configFile:false,
  plugins:['@babel/plugin-transform-modules-commonjs']}).code;
const fixture = { id:'a0000000-0000-4000-8000-000000000001', user_id:'b0000000-0000-4000-8000-000000000002',
  tipo:'turno',anno:2026,mese:11,giorno:1,inizio:'06:00:00',fine:'14:00:00',ore:8,extra:null,riposo_lavorato:false,
  luogo:'Sede, (A) "test" \\ ingresso &user_id=eq.other # + % ß',updated_at:'2026-11-01T10:00:00+00:00' };
function loadApi({ error = false, errorOperation = 'DELETE', status = 400, details = JSON.stringify({code:'22P02',message:'SECRET PRIVATE DATA'}) } = {}) {
  const requests=[],imports={ './supabase': { supabase: { auth: { getSession:async()=>({data:{session:{user:{id:fixture.user_id},access_token:'SECRET JWT'}}}) } } } };
  const fetch = async (url,options) => {
    requests.push({url,options});
    const response=(value,code=200)=>({ok:code<400,status:code,text:async()=>typeof value==='string'?value:JSON.stringify(value)});
    if(error&&options.method===errorOperation)return response(details,status);
    if(options.method==='DELETE')return response([fixture]); // solo risposta in memoria, nessuna rete
    return response([]);
  };
  for(const name of ['turniRete','turniApi']){
    const c={exports:{},require:key=>imports[key],fetch,URLSearchParams,AbortController,setTimeout,clearTimeout,
      process:{env:{EXPO_PUBLIC_SUPABASE_URL:'https://fixture.invalid',EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'SECRET KEY'}}};
    vm.runInNewContext(compile(name+'.js'),c);imports['./'+name]=c.exports;
  }
  return { api:imports['./turniApi'], net:imports['./turniRete'], requests };
}
test('contratto SDK ufficiale installato: eq preserva le stringhe senza virgolette aggiuntive',async()=>{
  let network=0;
  const sdk = new PostgrestClient('https://fixture.invalid',{fetch:()=>{network++;throw Error('Vietata qualsiasi rete');}});
  let reference=sdk.from('turni').select('id,user_id');
  for(const [key,value] of Object.entries(fixture)) reference=value===null?reference.is(key,null):reference.eq(key,value);
  // Non attendere il builder: confrontiamo solo la serializzazione vera dell'SDK.
  const h=loadApi();await h.api.eliminaTurnoUtente(fixture.id,{expected:fixture,expectedUserId:fixture.user_id});
  const query=new URL(h.requests[0].url).searchParams;
  for(const [key] of Object.entries(fixture))assert.equal(query.get(key),reference.url.searchParams.get(key),key);
  assert.equal(network,0);assert.equal(query.get('user_id'),'eq.'+fixture.user_id);
  assert.equal(query.get('inizio'),'eq.06:00:00');assert.equal(query.get('tipo'),'eq.turno');
  assert.equal(query.get('luogo'),'eq.'+fixture.luogo);
});
test('tutti i filtri atomici, proprietario e caratteri speciali sono preservati',async()=>{
  const h=loadApi();const r=await h.api.eliminaTurnoUtente(fixture.id,{expected:fixture,expectedUserId:fixture.user_id});
  assert.equal(r.deleted,true);
  const query=new URL(h.requests[0].url).searchParams;
  assert.equal(query.size,Object.keys(fixture).length);assert.equal(query.get('id'),'eq.'+fixture.id);
  assert.equal(query.get('user_id'),'eq.'+fixture.user_id);assert.equal(query.get('extra'),'is.null');
  assert.equal(query.get('riposo_lavorato'),'eq.false');assert.equal(query.getAll('user_id').length,1);
  assert.equal(h.requests[0].options.headers.Prefer,'return=representation');
  assert.deepEqual(h.requests.map(r=>r.options.method),['DELETE','GET']);
  const check=new URL(h.requests[1].url).searchParams;
  assert.equal(check.get('id'),'eq.'+fixture.id);assert.equal(check.get('user_id'),'eq.'+fixture.user_id);
});
test('errore backend conserva solo il codice strutturato sanificato come nuovo metadato',async()=>{
  for(const code of ['22P02','22007','42703','PGRST100']){
    const h=loadApi({error:true,details:JSON.stringify({code,message:'SECRET PRIVATE DATA',details:'SECRET JWT'})});
    await assert.rejects(h.api.eliminaTurnoUtente(fixture.id,{expected:fixture,expectedUserId:fixture.user_id}),e=>{
      assert.equal(e.postgrestCode,code);assert.equal(e.operazione,'l’eliminazione del turno');return true;
    });
  }
  const h=loadApi();for(const value of ['invalid','{}',JSON.stringify({code:'SECRET JWT'}),JSON.stringify({code:{secret:'DATA'}})])
    assert.equal(h.net.estraiCodicePostgrest(value),null);
});
function coordinator(services){
  const imports={'./turniRapidiAnteprima':{},'./turniCalcoli':{}},c={exports:{},require:key=>imports[key]};
  vm.runInNewContext(compile('turniRapidiOperazioni.js'),c);return c.exports.creaCoordinatoreTurniRapidi(services);
}
test('400 nella DELETE mostra fase e 22P02, senza mostrare corpo, credenziali o URL',async()=>{
  const h=loadApi({error:true});const ops=coordinator({context:()=>({userId:fixture.user_id}),read:async()=>[fixture],
    publish:()=>{},removeIfUnchanged:(id,expected,userId)=>h.api.eliminaTurnoUtente(id,{expected,expectedUserId:userId})});
  const result=await ops.eliminaSelezionati([fixture]);assert.equal(result.status,'error');
  assert.match(result.message,/Fase: DELETE/);assert.match(result.message,/Codice PostgREST: 22P02/);
  assert.doesNotMatch(result.message,/SECRET|fixture.invalid|a0000000|b0000000/);
});
test('400 nella GET preliminare non viene diagnosticato come risposta della DELETE',async()=>{
  const h=loadApi(),error=h.net.creaErroreBackendTurni({status:400,operazione:'il caricamento dei turni',dettagli:'{"code":"42703"}'});
  let deletes=0;const ops=coordinator({context:()=>({userId:fixture.user_id}),read:async()=>{throw error;},publish:()=>{},
    removeIfUnchanged:async()=>{deletes++;}});
  const result=await ops.eliminaSelezionati([fixture]);assert.equal(deletes,0);
  assert.match(result.message,/Fase: GET di lettura turni/);assert.match(result.message,/42703/);
});
test('400 nella verifica GET dopo DELETE conserva la fase specifica',async()=>{
  const h=loadApi({error:true,errorOperation:'GET'});const ops=coordinator({context:()=>({userId:fixture.user_id}),read:async()=>[fixture],
    publish:()=>{},removeIfUnchanged:(id,expected,userId)=>h.api.eliminaTurnoUtente(id,{expected,expectedUserId:userId})});
  const result=await ops.eliminaSelezionati([fixture]);assert.match(result.message,/Fase: GET di verifica dopo DELETE/);
  assert.doesNotMatch(result.message,/SECRET|fixture.invalid/);
});
test('guardie proprietario, snapshot e oggetti restano operative prima di qualsiasi richiesta',async()=>{
  const h=loadApi();
  for(const expected of [{...fixture,user_id:'other'},{...fixture,luogo:{}},{...fixture,id:''}])
    await assert.rejects(h.api.eliminaTurnoUtente(expected.id,{expected,expectedUserId:fixture.user_id}));
  assert.equal(h.requests.length,0);
});
