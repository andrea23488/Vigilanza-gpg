const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),babel=require('@babel/core');
const {createHash}=require('node:crypto');
const expo=require('../app.json').expo;
const platform=expo.extra.privateAndroidRealTest?'android':'ios';
const load=(file,imports={})=>{
 const ctx={exports:{},require:id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id];}};
 vm.runInNewContext(babel.transformSync(fs.readFileSync(file,'utf8'),{babelrc:false,configFile:false,plugins:['@babel/plugin-transform-modules-commonjs']}).code,ctx);
 return ctx.exports;
};
test(`${platform}: identità privata, ambiente reale, Watch e push remoti spenti`,async()=>{
 const runtime=load('runtimeMode.js');assert.equal(runtime.OFFLINE_TEST,false);
 assert.equal(runtime.WATCH_SERVICES_AVAILABLE,false);assert.equal(runtime.shouldStartWatchSync({platform}),false);
 assert.equal(expo.extra.remotePushEnabled,false);assert.equal(require('../eas.json').build[platform==='android'?'android-private':'ios-private'].environment,'preview');
 assert.equal(expo.extra.eas.projectId,platform==='android'?'6345fecc-90d4-42e6-98b4-d75ef559fa56':'4c77210d-108d-41d4-b5ca-08e37aa5018d');
 if(platform==='android'){
   assert.equal(expo.android.package,'com.vigilanzagpg.app.testprivato');
   const keywords=new Set('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null _'.split(' '));
   assert.ok(expo.android.package.split('.').every(p=>/^[a-zA-Z_$][\w$]*$/.test(p)&&!keywords.has(p)));
 }
 let calls=0;const fail=()=>{calls++;throw Error('servizio remoto non previsto');};
 const push=load('pushNotifications.js',{'expo-notifications':{setNotificationHandler(){},getPermissionsAsync:fail,getExpoPushTokenAsync:fail},'expo-constants':{expoConfig:expo},'react-native':{Platform:{OS:platform}},'./supabase':{supabase:{auth:{getSession:fail},rpc:fail}}});
 assert.equal(await push.registraPushDispositivo(),null);await push.disattivaPushDispositivo();assert.equal(calls,0);
 for(const folder of ['ios','android'])assert.equal(fs.existsSync(folder),false,'nessun progetto nativo preesistente');
});
test(`${platform}: motori e correzioni storiche preservati, niente chat o importazione turni`,()=>{
 for(const [file,hash] of Object.entries(require('./fixtures/coordinated-protected-hashes.json')))
   assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash,file);
 const app=fs.readFileSync('App.js','utf8');
 assert.doesNotMatch(app,/from ['"][^'"]*chatApi|from ['"][^'"]*ImportaTurni/);
 assert.ok(app.includes("if (['listaChat', 'chatCollega', 'chatArchiviate'].includes(destinazione)) return;"));
 assert.match(app,/removeIfUnchanged:[\s\S]{0,120}eliminaTurnoUtente\(id, \{ expected, expectedUserId: userId \}\)/);
});
