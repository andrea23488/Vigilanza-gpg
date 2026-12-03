const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const directory=process.argv[2];assert.ok(directory,'Pass the local Expo export directory');
const files=[];function walk(p){for(const e of fs.readdirSync(p,{withFileTypes:true})){const f=path.join(p,e.name);if(e.isDirectory())walk(f);else files.push(f);}}walk(directory);
const mapFile=files.find(n=>n.endsWith('.hbc.map'));assert.ok(mapFile,'Hermes sourcemap missing');const map=JSON.parse(fs.readFileSync(mapFile,'utf8'));const missing=[];
for(const name of ['index.js','App.js','HomeScreen.js','HomeArtwork.js','CalendarScreen.js','SocialScreen.tsx','consegneApi.js','pushNotifications.js','games/ScopaGame.js','games/BriscolaGame.js','games/BlockGame.js','games/SpacePatrolGame.js','stipendioCalcoli.js']){
 const i=map.sources.findIndex(n=>n==='/'+name||n===name);assert.ok(i>=0,'Missing compiled source: '+name);assert.equal(map.sourcesContent[i],fs.readFileSync(name,'utf8'),'Compiled source does not match checkout: '+name);
}
assert.deepEqual(map.sources.filter(n=>/experimental\/gpg-v2|importazione-turni|ImportaTurni/.test(n)),[]);
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');const hbc=mapFile.slice(0,-4);const config=require('../app.config.js')({config:require('../app.json').expo});
const result={directory:path.resolve(directory),platform:directory.includes('android')?'android':'ios',format:'Hermes bytecode',sourceModules:map.sources.length,requiredRuntimeSourcesMatchCheckout:true,experimentalModules:[],bundleSha256:hash(hbc),sourceMapSha256:hash(mapFile),officialVersion:config.version,sourceHash:config.extra.sourceHash,salaryEngine:config.extra.salaryEngine,usesFixturePublicKey:true,publishable:false,nativeDeviceTest:false};
console.log(JSON.stringify(result,null,2));
