const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const babel = require('@babel/core');
const traverse = require('@babel/traverse').default;
const source = fs.readFileSync(process.env.METEO_APP_SOURCE || path.join(__dirname, '..', 'App.js'), 'utf8');
const ast = babel.parseSync(source, { babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] } });
const names = ['adessoServizio', 'prossimiServiziMeteo', 'prossimoServizioMeteo', 'turniMese', 'turnoInCorso', 'turnoOggi', 'zonaMeteo', 'operativitaProssimoTurno', 'localitaMeteoProssimoTurno', 'zonaMeteoEffettiva', 'chiaveProssimoServizioMeteo', 'luogoAssociatoProssimoTurno', 'indirizzoServizioProssimoTurno', 'orePrevisioneServizio', 'previsioneTurno'];
const declarations = new Map();
let eta;
traverse(ast, {
  VariableDeclaration(p) {
    if (p.node.declarations.length === 1) {
      const name = p.node.declarations[0].id.name;
      if (names.includes(name)) declarations.set(name, source.slice(p.node.start, p.node.end));
    }
  },
  JSXAttribute(p) { if (p.node.name.name === 'etaTurno') eta = source.slice(p.node.value.expression.start, p.node.value.expression.end); },
});
test('tutti i riferimenti meteo e ai turni hanno una dichiarazione accessibile e precedente', () => {
  let count = 0;
  traverse(ast, { ReferencedIdentifier(p) {
    if (!names.includes(p.node.name)) return;
    count++;
    const binding = p.scope.getBinding(p.node.name);
    assert.ok(binding, `${p.node.name} non definita alla riga ${p.node.loc.start.line}`);
    assert.ok(binding.identifier.start < p.node.start, `${p.node.name} letta prima della dichiarazione alla riga ${p.node.loc.start.line}`);
  } });
  assert.ok(count > 30);
});
function render(turniMese) {
  const instant = new Date(2026, 9, 30, 12).getTime();
  class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : [instant])); } }
  const context = { turniMese, Date: FixedDate, turnoInCorso: null, turnoOggi: null, localitaMeteo: '', profilo: null, sedeDraft: '' };
  const code = ['adessoServizio', 'prossimiServiziMeteo', 'prossimoServizioMeteo', 'zonaMeteo'].map(n => {
    assert.ok(declarations.has(n), n);
    return declarations.get(n);
  }).join('\n');
  return vm.runInNewContext(code + '\n({ prossimo: prossimoServizioMeteo, zona: zonaMeteo, eta: (' + eta + ') })', context);
}
test('render iniziale senza turni: Home e meteo usano l’assenza reale di servizio', () => {
  const result = render([]);
  assert.equal(result.prossimo, null);
  assert.equal(result.eta, null);
  assert.equal(result.zona, '');
});
test('dati caricati: Home e meteo ricevono il prossimo turno reale ordinato', () => {
  const shift = (inizio, fine, localita_meteo) => ({ tipo: 'turno', giorno: 30, inizio, fine, localita_meteo });
  const next = shift('14:00', '18:00', 'Roma');
  const turns = [shift('22:00', '06:00', 'Milano'), shift('06:00', '10:00', 'Torino'), next];
  const before = JSON.stringify(turns);
  const result = render(turns);
  assert.equal(result.prossimo.turno, next);
  assert.equal(result.eta, next);
  assert.equal(result.zona, 'Roma');
  assert.equal(JSON.stringify(turns), before);
});
test('turno notturno: conserva la fine nel giorno successivo', () => {
  const next = { tipo: 'turno', giorno: 30, inizio: '22:00', fine: '06:00' };
  const result = render([next]);
  assert.equal(result.eta, next);
  assert.equal(result.prossimo.fine.getDate(), 31);
});
