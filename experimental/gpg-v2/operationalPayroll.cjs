'use strict';
const { classifySnapshot } = require('./core/adattatoreCalendario.cjs');
const { classifyHours } = require('./core/classificaOre.cjs');
const { calculatePayroll } = require('./core/retribuzione.cjs');
const { readonlySnapshot } = require('./privateConnection.cjs');

// Catalogo distribuito con l'app, mai ricavato da preferenze utente o fixture.
// Nessun profilo reale completo ha ancora una validazione contrattuale e fiscale.
const approvedConfigurations = Object.freeze([]);
// Percorso previsionale: nessun cedolino, totale trattenute o netto di confronto.
// Il risultato resta incompleto anche con lordo calcolabile se mancano regole personali.
function forecastSalary(input) {
  const issues = [], usedInputs = [];
  const result = { type: 'prospectiveSalary', complete: false, netCents: null,
    grossCents: null, breakdown: null, usedInputs, issues, validatedOnRealPayroll: false };
  try {
    const allowed = ['operator', 'records', 'accountId', 'companyId', 'ccnl', 'level', 'period',
      'scope', 'coverage', 'configuration', 'adjustments', 'monthlyBaseReplacement'];
    if (!input || Object.keys(input).some(key => !allowed.includes(key))) throw Error('FORECAST_INPUT_FIELD_NOT_ALLOWED');
    if (input.operator !== 'gpg' || input.scope !== 'fullMonth') throw Error('FORECAST_SCOPE_NOT_SUPPORTED');
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(input.period || '')) throw Error('PERIOD_REQUIRED');
    const c = input.configuration || {};
    for (const field of ['companyId', 'ccnl', 'level']) {
      if (!input[field] || c[field] !== input[field]) issues.push({ code: 'CONTRACT_INPUT_REQUIRED', field });
      else usedInputs.push(field);
    }
    // Questi controlli sono attestazioni della configurazione, non valori desunti dal cedolino.
    for (const field of ['payRulesReviewed', 'allowancesReviewed', 'ordinaryMonthReviewed']) {
      if (c[field] !== true) issues.push({ code: 'FORECAST_REVIEW_REQUIRED', field });
    }
    if (!c.calendarOptions) issues.push({ code: 'FORECAST_CONFIG_REQUIRED', field: 'calendarOptions' });
    if (!c.economyConfig) issues.push({ code: 'FORECAST_CONFIG_REQUIRED', field: 'economyConfig' });
    if (!Array.isArray(input.records) || input.records.length === 0) throw Error('FORECAST_RECORDS_REQUIRED');
    const records = readonlySnapshot(input.records, input.accountId);
    usedInputs.push('records', 'period');
    const adapted = classifySnapshot({ records, coverage: input.coverage },
      { ...c.calendarOptions, operator: 'gpg', period: input.period }, classifyHours);
    if (!adapted.complete) { issues.push(...adapted.issues); return result; }
    result.hours = { ...adapted.periodResult.totals };
    result.inputSummary = { companyId: input.companyId, ccnl: input.ccnl, level: input.level,
      period: input.period, shiftCount: adapted.shifts.filter(shift => shift.date.slice(0, 7) === input.period).length,
      workedHours: result.hours.workedMs / 3600000, overtimeHours: result.hours.overtimeMs / 3600000 };
    usedInputs.push('coverage', 'calendarOptions');
    let economyConfig = c.economyConfig;
    if (c.calendarAllowances !== undefined) {
      if (!Array.isArray(c.calendarAllowances)) throw Error('CALENDAR_ALLOWANCES_REQUIRED');
      const dates = new Map(adapted.shifts.map(shift => [shift.id, shift.date]));
      const allowances = c.calendarAllowances.map(rule => {
        if (!rule || Object.keys(rule).some(key => !['id', 'description', 'unit', 'dateBasis', 'criterion', 'when', 'unitEuro'].includes(key)) ||
            !rule.when || !Object.keys(rule.when).length ||
            Object.entries(rule.when).some(([tag, value]) => !['night', 'sunday', 'holiday', 'restWorked'].includes(tag) || typeof value !== 'boolean') ||
            !['day', 'shift'].includes(rule.unit) || rule.criterion !== 'anyMatchingWork' ||
            (rule.unit === 'day' && !['civilDate', 'shiftStartDate'].includes(rule.dateBasis))) throw Error('CALENDAR_ALLOWANCE_RULE_REQUIRED');
        const matches = adapted.periodResult.segments.filter(segment => segment.event === 'work' &&
          Object.entries(rule.when).every(([tag, value]) => segment.tags.includes(tag) === value));
        const keys = new Set(matches.map(segment => rule.unit === 'shift' ? segment.shiftId :
          rule.dateBasis === 'civilDate' ? segment.date : dates.get(segment.shiftId)));
        return { id: rule.id, unit: rule.unit, description: rule.description, unitEuro: rule.unitEuro, quantity: String(keys.size) };
      });
      economyConfig = { ...economyConfig, allowances: [...(economyConfig?.allowances || []), ...allowances] };
      usedInputs.push('calendarAllowances');
    }
    const payroll = calculatePayroll({ classification: adapted.periodResult, economyConfig,
      taxByLine: c.taxByLine, fiscalConfig: { ...c.fiscalConfig, period: input.period },
      adjustments: input.adjustments, monthlyBaseReplacement: input.monthlyBaseReplacement });
    if (payroll.gross) {
      result.grossCents = payroll.gross.totals.amountCents;
      result.breakdown = { ordinaryCents: payroll.gross.totals.baseCents,
        premiumsCents: payroll.gross.totals.premiumCents, allowancesCents: payroll.gross.totals.allowanceCents,
        occasionalCents: payroll.gross.totals.occasionalCents,
        lines: payroll.gross.lines.map(line => ({ id: line.id, kind: line.kind, amountCents: line.amountCents })) };
      usedInputs.push('economyConfig');
    }
    if (input.adjustments?.length) usedInputs.push('explicitAdjustments');
    if (input.monthlyBaseReplacement) usedInputs.push('monthlyBaseReplacement');
    issues.push(...payroll.issues);
    if (payroll.fiscal?.available) {
      result.fiscal = payroll.fiscal;
      usedInputs.push('taxByLine', 'fiscalConfig');
    }
    if (issues.length === 0 && payroll.complete) {
      result.complete = true;
      result.netCents = payroll.fiscal.netCents;
    }
    // Nessun netto nemmeno annidato quando la previsione è incompleta.
    if (!result.complete && result.fiscal) result.fiscal = { ...result.fiscal, netCents: null };
    return result;
  } catch (error) { issues.push({ code: error.message }); return result; }
}
function createSalaryResolver(configurations) {
  return function resolveSalary(input) {
    const fallback = (reason, forecast = null) => ({ source: 'legacy', netEuro: input.legacyNetEuro,
      label: 'Stima semplificata · previsione 2.0 incompleta', reason, forecast });
    if (input.operator !== 'gpg') return fallback('OPERATOR_NOT_SUPPORTED');
    try {
      const matches = configurations.filter(c => c.companyId === input.companyId &&
        c.ccnl === input.ccnl && c.level === input.level && c.period === input.period &&
        c.accountId === input.accountId && c.scope === input.scope);
      if (matches.length !== 1) return fallback('VALIDATED_CONFIGURATION_MISSING', {
        complete: false, netCents: null, issues: [{ code: 'VALIDATED_CONFIGURATION_MISSING' }] });
      const c = matches[0];
      if (!c.companyId || !c.ccnl || !c.level || !c.accountId || !c.validation?.contractReference ||
          !c.validation?.fiscalReference || c.validation?.status !== 'approved' || c.synthetic !== false)
        return fallback('VALIDATION_REQUIRED');
      const forecast = forecastSalary({ operator: input.operator, records: input.records,
        accountId: input.accountId, companyId: input.companyId, ccnl: input.ccnl, level: input.level,
        period: input.period, scope: input.scope, coverage: input.coverage, configuration: c,
        adjustments: input.adjustments, monthlyBaseReplacement: input.monthlyBaseReplacement });
      if (!forecast.complete) return fallback('PAYROLL_INCOMPLETE', forecast);
      return { source: 'gpg2', netEuro: Number(forecast.netCents) / 100,
        grossEuro: Number(forecast.grossCents) / 100,
        label: 'Stima motore 2.0 · configurazione validata', forecast };
    } catch { return fallback('PAYROLL_UNAVAILABLE'); }
  };
}
module.exports = { resolveSalary: createSalaryResolver(approvedConfigurations), createSalaryResolver, forecastSalary };
