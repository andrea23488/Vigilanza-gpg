const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const babel = require('@babel/core');
const source = file => fs.readFileSync(file, 'utf8');
function load(file, imports, globals = {}) {
  const code = babel.transformSync(source(file), { babelrc:false, configFile:false,
    plugins:['@babel/plugin-transform-modules-commonjs'] }).code;
  const context = { exports:{}, require:id => {
    assert.ok(Object.hasOwn(imports,id), `Unexpected import ${id}`); return imports[id];
  }, ...globals };
  vm.runInNewContext(code, context, {filename:file});
  return context.exports;
}
test('API turni reali: sessione necessaria, JWT, proprietario imposto e filtri su modifica/eliminazione', async () => {
  let session = {user:{id:'personal-user'},access_token:'test-jwt'};
  const calls=[];
  const api=load('turniApi.js', {
    './supabase':{supabase:{auth:{getSession:async()=>({data:{session},error:null})}}},
    './turniRete':{
      creaErroreBackendTurni:details=>Object.assign(new Error('backend'),details),
      eseguiRichiestaTurni: async args => {
        calls.push(args);
        const verifica = args.opzioni.method === 'GET' && args.url.includes('select=id');
        return { response: { ok: true }, testo: JSON.stringify(verifica ? [] : [{ id: 42, user_id: 'personal-user' }]) };
      },
    },
  }, {URLSearchParams, process:{env:{EXPO_PUBLIC_SUPABASE_URL:'https://example.invalid',EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'public-test-key'}}});
  await api.caricaTurniUtente();
  await api.creaTurnoUtente({user_id:'other-user',tipo:'turno'});
  await api.aggiornaTurnoUtente(42,{user_id:'other-user',inizio:'14:00'});
  await api.eliminaTurnoUtente(42);
  assert.deepEqual(calls.map(c=>c.opzioni.method),['GET','POST','PATCH','DELETE','GET']);
  for (const c of calls) assert.equal(c.opzioni.headers.Authorization,'Bearer test-jwt');
  for (const c of [calls[0],calls[2],calls[3],calls[4]]) assert.ok(c.url.includes('user_id=eq.personal-user'));
  for (const c of [calls[1],calls[2]]) assert.equal(JSON.parse(c.opzioni.body).user_id,'personal-user');
  session=null;
  await assert.rejects(api.caricaTurniUtente(),/non autenticato/);
  assert.equal(calls.length,5);
});
test('profilo reale: lettura e upsert associati alla sessione personale, senza fixture', async () => {
  const calls=[];
  const chain={select:()=>chain,eq:(key,value)=>{calls.push(['eq',key,value]);return chain;},
    maybeSingle:async()=>({data:{nome:'Personale'},error:null}),
    upsert:(payload,options)=>{calls.push(['upsert',payload,options]);return chain;},
    single:async()=>({data:{nome:'Personale'},error:null})};
  const api=load('profiliApi.js',{'./supabase':{supabase:{auth:{getSession:async()=>({data:{session:{user:{id:'personal-user'}}},error:null})},from:table=>{calls.push(['table',table]);return chain;}}},
    'expo-file-system/legacy':{},'base64-arraybuffer':{decode:()=>{throw Error('Not expected');}}});
  assert.equal((await api.caricaProfiloUtente()).nome,'Personale');
  await api.salvaProfiloUtente({nome:'Personale',cognome:'Utente',codice_gpg:' ab1 '});
  assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='user_id'&&c[2]==='personal-user'));
  const [,payload,options]=calls.find(c=>c[0]==='upsert');
  assert.equal(payload.user_id,'personal-user');assert.equal(payload.codice_gpg,'AB1');assert.equal(options.onConflict,'user_id');
});
test('grafo reale: nessuna sostituzione Beta, login personale, niente importazione turni o chat', () => {
  assert.match(source('supabase.js'),/createClient/);
  assert.match(source('supabase.js'),/persistSession: true/);
  assert.doesNotMatch(source('LoginScreen.js'),/onEnterTest|ENTRA IN MODALITÀ TEST/);
  assert.match(source('LoginScreen.js'),/signInWithPassword/);assert.match(source('LoginScreen.js'),/signUp/);
  assert.match(source('LoginScreen.js'),/vigilanzagpg:\/\/reset-password/);
  assert.doesNotMatch(source('runtimeMode.js'),/OFFLINE_TEST = true/);
  for (const file of ['App.js','supabase.js','turniApi.js', ...['metro.config.js'].filter(file => fs.existsSync(file))])
    assert.doesNotMatch(source(file),/fullBeta|BETA_CLOUD_DISABLED|beta-local-|ripristinaTurniLocaliBeta|ImportaTurni|importazioneTurni/);
  assert.doesNotMatch(source('App.js'),/from ['"][^'"]*chatApi/);
});
