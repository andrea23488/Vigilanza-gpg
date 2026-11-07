'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reconcileDetailedPayroll, pricePayrollQuantity, reconcilePayroll } = require('../core/retribuzione.cjs');
const { august, september } = require('../reference/italpol-2026.cjs');
const clone = value => JSON.parse(JSON.stringify(value));
test('Italpol agosto: tutte le competenze, IRPEF e trattenute distinte, residuo non occultato', () => {
  const r = reconcileDetailedPayroll(august);
  assert.equal(r.available, true); assert.equal(r.grossCents, '266210');
  assert.equal(r.listedDeductionsCents, '47916'); assert.equal(r.missingDeductionsCents, '5027');
  assert.equal(r.declaredTotalsBalanceCents, '213300'); assert.equal(r.listedRowsBalanceCents, '218327');
  assert.equal(r.complete, false); assert.equal(r.estimatedNetCents, null);
  assert.deepEqual(r.issues, [{ code: 'DEDUCTIONS_INVENTORY_MISMATCH', differenceCents: '5027' }]);
  assert.ok(r.pricedRows.every(row => row.differenceCents === '0'));
});
test('Italpol settembre: base informativa non duplicata, assenze a credito e a debito separate', () => {
  const r = reconcileDetailedPayroll(september);
  assert.equal(r.grossCents, '172253'); assert.equal(r.listedDeductionsCents, '5650');
  assert.equal(r.missingDeductionsCents, '23220'); assert.equal(r.declaredTotalsBalanceCents, '143400');
  assert.equal(r.estimatedNetCents, null); assert.equal(r.complete, false);
  assert.deepEqual(r.issues, [{ code: 'DEDUCTIONS_INVENTORY_MISMATCH', differenceCents: '23220' }]);
});
test('66,52: prodotto decimale esatto, nessuna conversione implicita in ore/minuti', () => {
  assert.equal(pricePayrollQuantity('66.52', '11.03783', 'decimalHours'), '73424');
  assert.equal(pricePayrollQuantity('17', '11.03783', 'decimalHours'), '18764');
  assert.equal(pricePayrollQuantity('7', '11.46236', 'decimalHours'), '8024');
  assert.equal(pricePayrollQuantity('1', '11.88689', 'decimalHours'), '1189');
  assert.throws(() => pricePayrollQuantity('66.52', '11.03783', 'hoursMinutes'), /EXPLICIT_DECIMAL_UNIT_REQUIRED/);
  assert.throws(() => pricePayrollQuantity('66,52', '11.03783', 'decimalHours'), /DECIMAL_STRING_REQUIRED/);
  // 66,52 + 7 + 1 = 74,52 liquidate; non è una regola per cambiare le ore fisiche.
  const hours = august.rows.filter(r => r.id.startsWith('EXTRA')).reduce((n, r) => n + Math.round(Number(r.quantity) * 100), 0);
  assert.equal(hours, 7452);
});
test('ritenuta IRPEF netta usata una volta sola; imponibile, lorda e detrazioni non sono flussi monetari', () => {
  const changed = clone(august); changed.rows.find(r => r.id === 'IRPEF').amountCents = '22405';
  assert.ok(reconcileDetailedPayroll(changed).issues.some(i => i.code === 'ORDINARY_TAX_MISMATCH'));
  const badBase = clone(september); badBase.rows.find(r => r.id === 'FERIE').amountCents = '84744';
  assert.ok(reconcileDetailedPayroll(badBase).issues.some(i => i.code === 'BASE_COMPOSITION_MISMATCH'));
});
test('arrotondamento finale ora documentato: riconciliazione esatta non promossa a stima', () => {
  for (const [fixture, actualNetCents] of [[august, '213300'], [september, '143400']]) {
    const r = reconcilePayroll({ rows: fixture.rows.map(r => ({ code: r.id, kind: r.kind, amountCents: r.amountCents })),
      grossCents: fixture.declaredGrossCents, deductionsCents: fixture.declaredDeductionsCents,
      roundingCents: fixture.roundingCents, roundingSource: fixture.roundingSource, actualNetCents });
    assert.equal(r.netDifferenceCents, '0'); assert.equal(r.grossDifferenceCents, '0');
    assert.equal(r.type, 'payrollReconstructionNotEstimate');
  }
});
test('totali reali e dati personali non alimentano una finta stima; immutabilità e determinismo', () => {
  const before = JSON.stringify([august, september]);
  assert.deepEqual(reconcileDetailedPayroll(august), reconcileDetailedPayroll(august));
  const changed = { ...august, declaredDeductionsCents: '52944' };
  assert.equal(reconcileDetailedPayroll(changed).estimatedNetCents, null);
  assert.equal(reconcileDetailedPayroll(changed).listedRowsBalanceCents, '218327');
  assert.deepEqual(reconcileDetailedPayroll({ ...august, actualNetCents: '1' }), reconcileDetailedPayroll(august));
  assert.equal(JSON.stringify([august, september]), before);
});
test('il calendario di agosto resta di 26 turni, 249,5 ore e 67,5 extra; ore liquidate non sostituite alle fisiche', () => {
  const { classifyHours } = require('../core/classificaOre.cjs');
  const historical = require('../reference/agosto-2026.cjs');
  const before = JSON.stringify(historical.calendar);
  const c = classifyHours(historical.calendar, { mode: 'giornaliero', thresholdMinutes: 420,
    thresholdBasis: 'shiftDate', timeBasis: 'civil', night: ['21:00', '05:00'], holidays: ['2026-08-15'] });
  assert.equal(historical.calendar.length, 26); assert.equal(c.totals.workedMs / 3600000, 249.5);
  assert.equal(c.totals.overtimeMs / 3600000, 67.5);
  reconcileDetailedPayroll(august);
  assert.equal(JSON.stringify(historical.calendar), before);
});
test('dati errati o incompleti non accettati come righe valide', () => {
  for (const mutate of [f => f.rows.push(f.rows[0]), f => { f.rows[0].kind = 'unknown'; },
    f => { f.rows[0].amountCents = '-1'; }, f => { f.roundingSource = ''; },
    f => { f.rows[1].unit = 'unconfirmed'; }]) {
    const f = clone(august); mutate(f); assert.equal(reconcileDetailedPayroll(f).available, false);
  }
});
