'use strict';
// Trascrizioni fornite dall'utente; non un catalogo contrattuale approvato.
// Nessun netto reale viene passato al calcolo. Totali attesi solo nei test.
const row = (id, kind, amountCents, origin = 'documentedMonthly', extra = {}) =>
  ({ id, kind, amountCents, ...(['earning', 'deduction'].includes(kind) ? { origin } : {}), ...extra });
const hourly = (quantity, unitEuro) => ({ quantity, unitEuro, unit: 'decimalHours' });
const august = {
  company: 'Italpol', level: '4', period: '2026-08',
  declaredGrossCents: '266210', declaredDeductionsCents: '52943',
  roundingCents: '33', roundingSource: 'Trascrizione utente: arrotondamento finale agosto +0,33',
  rows: [
    row('BASE', 'earning', '146888'),
    row('EXTRA30', 'earning', '73424', 'calendar', hourly('66.52', '11.03783')),
    row('EXTRA35', 'earning', '8024', 'calendar', hourly('7', '11.46236')),
    row('EXTRA40', 'earning', '1189', 'calendar', hourly('1', '11.88689')),
    row('DOMENICA', 'earning', '2485', 'calendar', hourly('35', '0.71')),
    row('DIURNO', 'earning', '845', 'calendar'),
    row('COMPENSATIVA', 'earning', '2418', 'calendar'),
    row('NOTTURNO', 'earning', '5434', 'calendar'),
    row('ARRETRATI', 'earning', '22503', 'occasional'),
    row('CONTROL_ROOM', 'earning', '3000', 'calendar'),
    row('IMPONIBILE_IRPEF', 'taxBase', '217367'),
    row('IRPEF_LORDA', 'grossTax', '49994'),
    row('DETRAZIONE_LAVORO', 'taxCredit', '19097'),
    row('ULTERIORE_DETRAZIONE', 'taxCredit', '8493'),
    row('IRPEF', 'deduction', '22404'),
    row('SOSTITUTIVA_RINNOVI', 'deduction', '632', 'occasional'),
    row('IVS', 'deduction', '23435'),
    row('CIGS', 'deduction', '765'),
    row('FIS', 'deduction', '680'),
  ],
  ordinaryTax: { baseId: 'IMPONIBILE_IRPEF', grossId: 'IRPEF_LORDA',
    creditIds: ['DETRAZIONE_LAVORO', 'ULTERIORE_DETRAZIONE'], withheldId: 'IRPEF' },
};
const september = {
  company: 'Italpol', level: '4', period: '2026-09',
  declaredGrossCents: '172253', declaredDeductionsCents: '28870',
  roundingCents: '17', roundingSource: 'Trascrizione utente: arrotondamento finale settembre +0,17',
  // La trattenuta congedo è elencata una sola volta. La sua inclusione nel
  // totale 288,70 è da confermare; non viene inventata una riga per il residuo.
  rows: [
    row('BASE_RIFERIMENTO', 'information', '146888'),
    row('LAVORATO', 'earning', '62145'),
    row('FERIE', 'earning', '84743', 'occasional'),
    row('CONGEDO_PARENT', 'deduction', '5650', 'occasional'),
    row('CONGEDO_INPS', 'earning', '1989', 'occasional'),
    row('EXTRA30', 'earning', '18764', 'calendar', hourly('17', '11.03783')),
    row('DOMENICA', 'earning', '852', 'calendar'),
    row('DIURNO', 'earning', '390', 'calendar'),
    row('COMPENSATIVA', 'earning', '1116', 'calendar'),
    row('NOTTURNO', 'earning', '1254', 'calendar'),
    row('CONTROL_ROOM', 'earning', '1000', 'calendar'),
  ],
  baseComposition: { referenceId: 'BASE_RIFERIMENTO', earningIds: ['LAVORATO', 'FERIE'] },
};
module.exports = { august, september };
