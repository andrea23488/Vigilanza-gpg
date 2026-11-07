const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),babel=require('@babel/core');
const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'App.js'),'utf8');
const retired=['chatApi.js','chatPersonaliUiModel.js','ChatConversationActions.js',
 'supabase/migrations/202610180001_conversazioni_personali.sql',
 'supabase/proposals/chat-personali-2c','supabase/proposals/chat-test-2d1','supabase/proposals/chat-test-2d4',
 'scripts/test-chat-backend-2c.cjs','scripts/test-chat-personali-ui.cjs','scripts/test-chat-schema-2d1.cjs','scripts/test-chat-test-2d4.cjs',
 'scripts/test-conversazioni-personali.py','supabase/tests/conversazioni_personali.sql',
 'supabase/tests/conversazioni_personali_2a.sql','supabase/tests/conversazioni_personali_fixture.sql'];
test('componenti e SQL sperimentali assenti dalla candidata',()=>{
 for(const file of retired)assert.equal(fs.existsSync(path.join(root,file)),false,file);
});
test('nessuna schermata, API o subscription privata nel grafo applicativo reale',()=>{
 const seen=new Set(),pending=[path.join(root,'App.js')];
 while(pending.length){const file=pending.pop();if(seen.has(file))continue;seen.add(file);
  const source=fs.readFileSync(file,'utf8');
  assert.doesNotMatch(source,/from ['"][^'"]*(?:chatApi|chatPersonaliUiModel|ChatConversationActions)['"]|\.from\(['"]messaggi['"]\)|chat_personale_operazione|sottoscriviMessaggiConversazione/);
  for(const m of source.matchAll(/(?:from\s*|require\(\s*)['"](\.[^'"]+)['"]/g)){
   const base=path.resolve(path.dirname(file),m[1]);
   const dependency=[base,base+'.js',base+'.ts',base+'.tsx',path.join(base,'index.js')].find(p=>fs.existsSync(p)&&fs.statSync(p).isFile());
   if(dependency&&/\.(js|tsx?)$/.test(dependency))pending.push(dependency);
  }
 }
 assert.ok(seen.size>35);
 assert.doesNotMatch(app,/if\s*\(screen\s*===\s*['"](?:listaChat|chatCollega|chatArchiviate)['"]\)/);
 assert.doesNotMatch(app,/chatScrollRef|unisciMessaggiChat|setChatMessaggi|setRiepilogoChat|KeyboardAvoidingView/);
 babel.parseSync(app,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}});
});
test('nessun invito chat in Home, Social, Beta o preview; consegne e giochi preservati',()=>{
 for(const file of ['HomeScreen.js','socialOptions.ts']){
  assert.doesNotMatch(fs.readFileSync(path.join(root,file),'utf8'),/listaChat|chatCollega|chatArchiviate|APRI CHAT|id: 'chat'/);
 }
 assert.match(app,/setScreen\('dettaglioConsegna'\)/);
 assert.match(app,/tipo === 'consegna'/);
 assert.match(app,/sfida_gioco|turno_gioco/);
 assert.match(app,/setScreen\('colleghi'\)/);
 assert.match(fs.readFileSync(path.join(root,'consegneApi.js'),'utf8'),/inviaPushSenzaBloccare\('consegna'/);
});
