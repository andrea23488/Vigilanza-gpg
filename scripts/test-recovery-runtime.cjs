const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const babel=require('@babel/core');const traverse=require('@babel/traverse').default;
const app=fs.readFileSync('App.js','utf8');
test('entrypoint ufficiale: Home, calendario, chat e legacy collegati; esperimenti esclusi',()=>{
 const entry=fs.readFileSync('index.js','utf8');assert.match(entry,/import App from '\.\/App'/);assert.match(entry,/ThemeEffectsProvider/);
 for(const component of ['HomeScreen','CalendarScreen','SocialScreen','SpacePatrolGame','FeedbackScreen'])assert.match(app,new RegExp('<'+component+'[\\s/>]'));
 for(const route of ['listaChat','chatCollega','colleghi','calendarioColleghi','aspettoColori'])assert.ok(app.includes("'"+route+"'"));
 assert.doesNotMatch(app,/experimental\/gpg-v2|ImportaTurni|importazione-turni|OfficialCalendar|resolveSalary/);
 assert.match(app,/@vigilanza_gpg_stipendio/);assert.match(app,/maturatoMese \* coefficienteNettoStimato/);
 const config=require('../app.config.js')({config:require('../app.json').expo});assert.equal(config.extra.salaryEngine,'legacy');assert.equal(config.extra.gpg2Status,'disabled-for-release');assert.equal(config.ios.bundleIdentifier,'com.vigilanzagpg.app');
});
test('nessun riferimento locale non definito nell’App integrata',()=>{
 const ast=babel.parseSync(app,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}});const allowed=new Set(['require','console','process','setInterval','clearInterval','setTimeout','clearTimeout','fetch']);const missing=[];
 traverse(ast,{ReferencedIdentifier(p){if(!p.scope.hasBinding(p.node.name)&&!allowed.has(p.node.name))missing.push(p.node.name+':'+p.node.loc.start.line);}});assert.deepEqual(missing,[]);
});
