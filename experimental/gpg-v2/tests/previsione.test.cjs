'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { forecastSalary, createSalaryResolver } = require('../operationalPayroll.cjs');
// Dati sintetici prospettici, distinti dagli inventari dei cedolini e dai netti reali.
function input() {
  return { operator: 'gpg', accountId: 'synthetic', companyId: 'testCompany', ccnl: 'testCcnl', level: '4',
    period: '2026-08', scope: 'fullMonth', coverage: { from: '2026-08-01', to: '2026-08-31', complete: true },
    records: [{ id: 'one', user_id: 'synthetic', anno: 2026, mese: 8, giorno: 3, tipo: 'turno', inizio: '06:00', fine: '14:00', ore: 8 }],
    configuration: { companyId: 'testCompany', ccnl: 'testCcnl', level: '4',
      payRulesReviewed: true, allowancesReviewed: true, ordinaryMonthReviewed: true,
      calendarOptions: { periodPolicy: 'shiftStartDateAfterContextClassification', civilTimeComparable: true, holidaysComplete: true,
        hours: { mode: 'giornaliero', thresholdMinutes: 420, thresholdBasis: 'shiftDate', timeBasis: 'civil', night: ['22:00', '06:00'], holidays: ['2026-08-15'] } },
      economyConfig: { id: 'SYNTHETIC_FORECAST', currency: 'EUR', rounding: 'halfUpPerRule', payMode: 'monthly', monthlyBaseEuro: '1000',
        tagPolicy: { night: 'none', sunday: 'none', holiday: 'none', restWorked: 'none' },
        baseRules: [{ id: 'ordinary', bucket: 'ordinary', when: {}, scope: 'paid', kind: 'covered' },
          { id: 'extra', bucket: 'overtime', when: {}, scope: 'paid', kind: 'full', hourlyEuro: '10', factor: '1.3' }],
        premiumRules: [], premiumGroups: {}, allowances: [] },
      taxByLine: Object.fromEntries(['$monthlyBase', 'ordinary', 'extra'].map(id => [id,
        { socialTaxable: true, incomeTax: 'ordinary', taxSource: 'SYNTHETIC' }])),
      fiscalConfig: { contributionRatePercent: '10', contributionSource: 'SYNTHETIC', contributionScope: 'documentedFlatRateNoThresholds', contributionBaseRounding: 'cent',
        totalIncomeAnnualEuro: '24000', employmentIncomeAnnualEuro: '24000', employmentDaysInYear: 365, taxDaysInPeriod: 31,
        employmentDeduction: 'none', wedge: 'none', additionalTaxesEuro: '0', otherTaxCreditsEuro: '0', additionalEmploymentDeductionEuro: '0',
        integrativeTreatmentEuro: '0', otherWithholdingsEuro: '0', regimesReviewed: true, method: 'ordinaryMonthlyAnnualization12' } } };
}
test('previsione autonoma completa: turni → lordo → contributi → IRPEF → netto, senza cedolino', () => {
  const f = input(), before = JSON.stringify(f), r = forecastSalary(f);
  assert.equal(r.complete, true, JSON.stringify(r.issues));
  assert.equal(r.grossCents, '101300'); assert.equal(r.fiscal.contributionsCents, '10130');
  assert.equal(r.fiscal.incomeTaxableCents, '91170'); assert.equal(r.fiscal.netIncomeTaxCents, '20969');
  assert.equal(r.netCents, '70201'); assert.equal(r.validatedOnRealPayroll, false);
  assert.equal(JSON.stringify(f), before); assert.deepEqual(forecastSalary(f), r);
  f.records[0].fine = '15:00'; f.records[0].ore = 9;
  assert.equal(forecastSalary(f).grossCents, '102600'); assert.notEqual(forecastSalary(f).netCents, r.netCents);
});
test('dati personali mancanti: lordo disponibile, netto non pubblicato, campi mancanti espliciti', () => {
  const f = input(); delete f.configuration.fiscalConfig.totalIncomeAnnualEuro;
  const r = forecastSalary(f); assert.equal(r.grossCents, '101300'); assert.equal(r.netCents, null);
  assert.ok(r.issues.some(i => i.field === 'totalIncomeAnnualEuro'));
  const g = input(); g.configuration.payRulesReviewed = false;
  const incomplete = forecastSalary(g); assert.equal(incomplete.netCents, null); assert.equal(incomplete.fiscal.netCents, null);
});
test('contributi separati configurabili, ciascuno arrotondato per riga; aliquota aggregata ambigua rifiutata', () => {
  const f = input(), config = f.configuration.fiscalConfig;
  delete config.contributionRatePercent; config.contributionScope = 'documentedComponentsNoThresholds';
  config.contributionComponents = [
    { id: 'IVS_TEST', ratePercent: '9', source: 'SYNTHETIC_NOT_ITALPOL' },
    { id: 'CIGS_TEST', ratePercent: '0.3', source: 'SYNTHETIC_NOT_ITALPOL' },
    { id: 'FIS_TEST', ratePercent: '0.2', source: 'SYNTHETIC_NOT_ITALPOL' }];
  const r = forecastSalary(f); assert.equal(r.complete, true, JSON.stringify(r.issues));
  assert.deepEqual(r.fiscal.contributionLines.map(l => l.amountCents), ['9117', '304', '203']);
  assert.equal(r.fiscal.contributionsCents, '9624');
  config.contributionRatePercent = '9.5'; assert.equal(forecastSalary(f).netCents, null);
});
test('assenze e arretrati solo espliciti; lavorato e ferie sostituiscono la base senza duplicarla', () => {
  const f = input(); f.monthlyBaseReplacement = { sourceReference: 'USER_FORECAST_ENTRIES', components: [
    { id: 'worked', amountCents: '62145', sourceReference: 'USER_WORKED' },
    { id: 'leave', amountCents: '84743', sourceReference: 'USER_LEAVE' }] };
  f.adjustments = [{ id: 'absence', kind: 'absence', amountCents: '-5650', sourceReference: 'USER_ABSENCE' },
    { id: 'inps', kind: 'otherGross', amountCents: '1989', sourceReference: 'USER_PREKNOWN_BENEFIT' }];
  delete f.configuration.taxByLine.$monthlyBase;
  for (const id of ['worked', 'leave', 'absence', 'inps']) f.configuration.taxByLine[id] = { socialTaxable: true, incomeTax: 'ordinary', taxSource: 'SYNTHETIC_NOT_REAL_ABSENCE_TAXATION' };
  const r = forecastSalary(f); assert.equal(r.complete, true, JSON.stringify(r.issues));
  assert.equal(r.breakdown.ordinaryCents, '148188'); assert.equal(r.breakdown.occasionalCents, '-3661');
  assert.equal(r.grossCents, '144527'); assert.ok(!r.breakdown.lines.some(l => l.id === '$monthlyBase'));
  f.adjustments[0].sourceReference = ''; assert.equal(forecastSalary(f).netCents, null);
});
test('indennità da calendario: una volta per giorno o servizio secondo la regola esplicita', () => {
  const f = input(); f.records = [{ ...f.records[0], giorno: 2, fine: '10:00', ore: 4 },
    { ...f.records[0], id: 'two', giorno: 2, inizio: '12:00', fine: '16:00', ore: 4 }];
  f.configuration.calendarAllowances = [{ id: 'sundayDay', description: 'Synthetic Sunday allowance', unit: 'day',
    dateBasis: 'civilDate', criterion: 'anyMatchingWork', when: { sunday: true }, unitEuro: '2' }];
  f.configuration.taxByLine.sundayDay = { socialTaxable: true, incomeTax: 'ordinary', taxSource: 'SYNTHETIC' };
  const r = forecastSalary(f); assert.equal(r.complete, true, JSON.stringify(r.issues));
  assert.equal(r.breakdown.allowancesCents, '200');
  f.configuration.calendarAllowances[0].unit = 'shift';
  assert.equal(forecastSalary(f).breakdown.allowancesCents, '400');
  delete f.configuration.calendarAllowances[0].criterion; assert.equal(forecastSalary(f).netCents, null);
});
test('dati posteriori non ammessi; nessuna sostitutiva o assenza fiscale inventata', () => {
  for (const field of ['actualNetCents', 'declaredGrossCents', 'declaredDeductionsCents', 'ordinaryTax', 'roundingCents']) {
    const r = forecastSalary({ ...input(), [field]: '123456' });
    assert.equal(r.netCents, null); assert.equal(r.issues[0].code, 'FORECAST_INPUT_FIELD_NOT_ALLOWED');
  }
  const f = input(); f.adjustments = [{ id: 'arrears', kind: 'arrears', amountCents: '22503', sourceReference: 'USER_PREKNOWN_ARREARS' }];
  const r = forecastSalary(f); assert.equal(r.netCents, null);
  assert.ok(r.issues.some(i => i.code === 'LINE_TAX_CLASSIFICATION_REQUIRED'));
  f.configuration.taxByLine.arrears = { socialTaxable: true, incomeTax: 'substitute', taxSource: 'UNSUPPORTED_REGIME' };
  assert.equal(forecastSalary(f).netCents, null);
});
test('integrazione: profilo supportato usa la previsione; dati incompleti e maturato parziale usano il fallback', () => {
  const f = input(); const c = { ...f.configuration, accountId: f.accountId, scope: f.scope, period: f.period, synthetic: false,
    validation: { status: 'approved', contractReference: 'SYNTHETIC_TEST_ONLY', fiscalReference: 'SYNTHETIC_TEST_ONLY' } };
  const resolve = createSalaryResolver([c]);
  const r = resolve({ ...f, legacyNetEuro: 123 }); assert.equal(r.source, 'gpg2'); assert.equal(r.netEuro, 702.01);
  delete c.fiscalConfig.contributionRatePercent;
  const fallback = resolve({ ...f, legacyNetEuro: 123 });
  assert.equal(fallback.source, 'legacy'); assert.equal(fallback.netEuro, 123); assert.equal(fallback.forecast.netCents, null);
  c.scope = 'accrued'; assert.equal(resolve({ ...f, scope: 'accrued', legacyNetEuro: 123 }).source, 'legacy');
});
test('agosto reale: calendario utilizzabile, regole e fiscalità mancanti esplicite; nessun totale del cedolino in ingresso', () => {
  const { calendar } = require('../reference/agosto-2026.cjs');
  const records = calendar.map(shift => { const [anno, mese, giorno] = shift.date.split('-').map(Number);
    return { id: shift.id, user_id: 'reference', anno, mese, giorno, tipo: 'turno', inizio: shift.start, fine: shift.end }; });
  const r = forecastSalary({ operator: 'gpg', records, accountId: 'reference', companyId: 'Italpol', ccnl: null, level: '4',
    period: '2026-08', scope: 'fullMonth', coverage: { from: '2026-08-01', to: '2026-08-31', complete: true },
    configuration: { companyId: 'Italpol', level: '4',
      calendarOptions: { periodPolicy: 'shiftStartDateAfterContextClassification', civilTimeComparable: true, holidaysComplete: true,
        hours: { mode: 'giornaliero', thresholdMinutes: 420, thresholdBasis: 'shiftDate', timeBasis: 'civil', night: ['21:00', '05:00'], holidays: ['2026-08-15'] } } } });
  assert.equal(r.complete, false); assert.equal(r.netCents, null);
  assert.equal(r.inputSummary.shiftCount, 26); assert.equal(r.inputSummary.workedHours, 249.5); assert.equal(r.inputSummary.overtimeHours, 67.5);
  assert.ok(r.issues.some(i => i.field === 'ccnl')); assert.ok(r.issues.some(i => i.field === 'economyConfig'));
});
test('settembre senza presenze non usa 17 ore o importi del cedolino per costruire turni', () => {
  const f = input(); f.period = '2026-09'; f.records = [];
  f.coverage = { complete: false };
  const r = forecastSalary(f); assert.equal(r.complete, false); assert.equal(r.netCents, null);
  assert.ok(r.issues.some(i => i.code === 'FORECAST_RECORDS_REQUIRED'));
});
