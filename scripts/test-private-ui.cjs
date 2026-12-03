const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const babel = require('@babel/core');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const source = fs.readFileSync('App.js', 'utf8');
const ast = babel.parseSync(source, { babelrc:false, configFile:false, parserOpts:{plugins:['jsx']} });
const app = ast.program.body.find(n => n.type === 'ExportDefaultDeclaration').declaration;
const branch = screen => app.body.body.find(n => n.type === 'IfStatement' && new RegExp(`screen\\s*===\\s*'${screen}'`).test(source.slice(n.test.start,n.test.end)));
function walk(node, fn) {
  if (!node || typeof node !== 'object') return;
  fn(node);
  for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(n=>walk(n,fn)); else if (value && typeof value==='object') walk(value,fn);
}
function render(file, props) {
  const nodes=[];
  const host = name => ({children,...p}) => {nodes.push({name,...p});return React.createElement('div',null,children);};
  const tema = require('../temi.js');
  const colori = { exports: {}, require: () => tema };
  vm.runInNewContext(babel.transformSync(fs.readFileSync('coloriCalendario.js','utf8'), {
    babelrc:false, configFile:false, plugins:['@babel/plugin-transform-modules-commonjs'],
  }).code, colori);
  const imports = { './temi': tema, './coloriCalendario': colori.exports,
    './turniRapidiAnteprima': rapidContext, react:{...React,useWindowDimensions:()=>({fontScale:1})},
    'react-native':{...Object.fromEntries(['View','Text','Pressable','TouchableOpacity','ScrollView'].map(n=>[n,host(n)])),StyleSheet:{create:x=>x},useWindowDimensions:()=>({fontScale:1})},
    'react-native-safe-area-context':{SafeAreaView:host('SafeAreaView')}, '@expo/vector-icons':{Ionicons:host('Ionicons')} };
  const context = {exports:{},require:name=>{assert.ok(imports[name],`Unexpected dependency: ${name}`);return imports[name];}};
  vm.runInNewContext(babel.transformSync(fs.readFileSync(file,'utf8'),{babelrc:false,configFile:false,plugins:['@babel/plugin-transform-react-jsx','@babel/plugin-transform-modules-commonjs']}).code,context);
  const html=renderToStaticMarkup(React.createElement(context.exports.default,props));
  return {html,nodes,press(label){const n=nodes.find(n=>n.accessibilityLabel===label);assert.ok(n,label);n.onPress();}};
}
test('Passatempo: Scopa e Briscola prime, tutti i 18 giochi conservati',()=>{
  const declaration=branch('passatempo').consequent.body.find(n=>n.type==='VariableDeclaration'&&n.declarations[0].id.name==='giochiPassatempo').declarations[0];
  const games=vm.runInNewContext('('+source.slice(declaration.init.start,declaration.init.end)+')');
  assert.deepEqual(Array.from(games.slice(0,2),g=>g.id),['scopa','briscola']);
  assert.deepEqual(Array.from(games.slice(2),g=>g.id),['snake','block','pong','spacePatrol','campoMinato','occhioGpg','cctvChallenge','falsoAllarme','pattugliaNotturna','codiceRadio','controlloTarga','mazzoChiavi','fineTurno','nonAddormentarti','sfidaColleghi','trovaAnomalia']);
  assert.equal(new Set(games.map(g=>g.id)).size,18);
});
test('modulo tradizionale senza vecchi turni rapidi, configurazione dedicata e modelli conservati',()=>{
  const edit=source.slice(branch('edit').start,branch('edit').end);
  assert.doesNotMatch(edit,/<TurniRapidiSection/);
  const config=source.slice(branch('modelliTurniRapidi').start,branch('modelliTurniRapidi').end);
  assert.match(config,/<TurniRapidiSection\s+soloGestione/);
  const calls=[];
  const result=render('TurniRapidiSection.js',{soloGestione:true,styles:{},Field:()=>null,
    turniRapidi:[{id:'14-22',nome:'14–22',inizio:'14:00',fine:'22:00'}],
    modificaTurnoRapido:t=>calls.push(t.id),salvaTurnoRapidoPersonalizzato:()=>calls.push('save')});
  assert.match(result.html,/14:00/);assert.match(result.html,/22:00/);assert.match(result.html,/Riposi e assenze/);assert.match(result.html,/Congedo parentale 80%/);
  assert.ok(!result.nodes.some(n=>n.accessibilityLabel==='Applica a più giorni'));
  assert.ok(!result.nodes.some(n=>String(n.accessibilityLabel||'').startsWith('Applica turno')));
  result.press('Modifica 14–22');assert.deepEqual(calls,['14-22']);
});
for (const gioco of ['scopa','briscola']) test(`${gioco}: multiplayer reale conservato`, () => {
  const code=source.slice(branch(gioco+'Online').start,branch(gioco+'Online').end);
  assert.match(code, /<GiocoColleghiScreen/);
  assert.doesNotMatch(code, /SfidaOfflineScreen/);
});

const rapidContext = vm.createContext({});
for (const file of ['turniCalcoli.js', 'turniRapidiAnteprima.js']) {
  vm.runInContext(fs.readFileSync(file,'utf8').replace(/^import .*;\n/gm,'').replaceAll('export function ', 'function ').replaceAll('export const ', 'var '), rapidContext);
}
const model = { id:'pre_1422', nome:'14–22', inizio:'14:00', fine:'22:00', operativita:'Piantonamento', postazione:'Sede' };
const record = (id, giorno, inizio, fine) => ({ id, anno:2026, mese:10, giorno, tipo:'turno', inizio, fine });
const plan = records => rapidContext.creaAnteprimaRapidi({mode:'insert',model,dates:['2026-10-30'],records});
test('14–22: anteprima su data libera e secondo servizio adiacente conservano i dati',()=>{
  assert.equal(plan([]).canConfirm,true);
  const records=Object.freeze([Object.freeze(record('mattina',30,'06:00','14:00'))]);
  const result=plan(records);
  assert.equal(result.canConfirm,true);assert.equal(result.operationCount,1);
  assert.equal(result.rows[0].candidate.inizio,'14:00');assert.equal(result.rows[0].candidate.fine,'22:00');
  assert.equal(records.length,1);assert.equal(records[0].id,'mattina');
});
test('14–22: duplicati, sovrapposizioni e notturni del giorno prima restano bloccati',()=>{
  const duplicate=plan([record('stesso',30,'14:00','22:00')]);
  assert.equal(duplicate.canConfirm,false);assert.ok(duplicate.rows[0].states.includes('duplicato'));
  assert.equal(plan([record('sovrapposto',30,'13:00','15:00')]).canConfirm,false);
  assert.equal(plan([record('notturno',29,'22:00','16:00')]).canConfirm,false);
  assert.equal(plan([{anno:2026,mese:10,giorno:30,tipo:'ferie'}]).canConfirm,false);
});
