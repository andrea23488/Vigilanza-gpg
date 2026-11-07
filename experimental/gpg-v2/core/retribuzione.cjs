'use strict';
const { calculateEconomy } = require('./calcolaEconomia.cjs');
const { calculateNet } = require('./fiscalita.cjs');
// Estensione del nucleo recuperato: conserva la classificazione delle ore e non muta il calendario.
function calculatePayroll({ classification, economyConfig, taxByLine, fiscalConfig, adjustments = [], monthlyBaseReplacement }) {
  let economy = calculateEconomy(classification, economyConfig);
  if (!economy.complete) return { complete: false, gross: null, fiscal: null, issues: economy.issues };
  try {
    if (!Array.isArray(adjustments)) throw Error('ADJUSTMENTS_ARRAY_REQUIRED');
    const lines = [...economy.lines], ids = new Set(lines.map(line => line.id));
    if (monthlyBaseReplacement !== undefined) {
      if (economyConfig.payMode !== 'monthly' || !Array.isArray(monthlyBaseReplacement?.components) ||
          !monthlyBaseReplacement.components.length || !monthlyBaseReplacement.sourceReference?.trim()) throw Error('BASE_REPLACEMENT_EVIDENCE_REQUIRED');
      const baseIndex = lines.findIndex(line => line.id === '$monthlyBase');
      if (baseIndex < 0) throw Error('MONTHLY_BASE_REQUIRED');
      lines.splice(baseIndex, 1);
    }
    const additions = [...(monthlyBaseReplacement?.components || []).map(line => ({ ...line, kind: 'ordinaryReplacement' })), ...adjustments];
    for (const line of additions) {
      if (typeof line.id !== 'string' || !line.id || ids.has(line.id) ||
          !['ordinaryReplacement', 'arrears', 'absence', 'otherGross'].includes(line.kind) ||
          !line.sourceReference?.trim() || typeof line.amountCents !== 'string' || !/^-?(0|[1-9]\d{0,10})$/.test(line.amountCents)) throw Error('INVALID_EXPLICIT_ADJUSTMENT');
      ids.add(line.id); lines.push({ id: line.id, kind: line.kind, amountCents: line.amountCents, sourceReference: line.sourceReference });
    }
    const sum = kinds => lines.filter(line => kinds.includes(line.kind)).reduce((n, line) => n + BigInt(line.amountCents), 0n).toString();
    economy = { ...economy, lines, totals: { ...economy.totals,
      amountCents: lines.reduce((n, line) => n + BigInt(line.amountCents), 0n).toString(),
      baseCents: sum(['full', 'covered', 'monthlyBase', 'ordinaryReplacement']),
      occasionalCents: sum(['arrears', 'absence', 'otherGross']) } };
  } catch (error) { return { complete: false, gross: null, fiscal: null, issues: [{ code: error.message }] }; }
  const unknown = Object.keys(taxByLine || {}).filter(id => !economy.lines.some(line => line.id === id));
  if (unknown.length) return { complete: false, gross: economy, fiscal: null, issues: unknown.map(id => ({ code: 'UNKNOWN_TAX_LINE', id })) };
  const fiscal = calculateNet(economy.lines.map(line => ({ ...line, ...taxByLine?.[line.id], id: line.id, amountCents: line.amountCents })), fiscalConfig);
  return { complete: fiscal.available, operationallyApproved: false, gross: economy, fiscal, issues: fiscal.issues };
}
function reconcilePayroll({ rows, grossCents, deductionsCents, roundingCents, roundingSource, actualNetCents }) {
  try {
    const parse = value => { if (typeof value !== 'string' || !/^-?(0|[1-9]\d*)$/.test(value)) throw Error('CENTS_REQUIRED'); return BigInt(value); };
    if (!Array.isArray(rows) || !rows.length || new Set(rows.map(row => row.code)).size !== rows.length) throw Error('INVALID_PAYROLL_ROWS');
    const kinds = ['earning', 'deduction', 'information', 'taxBase', 'taxCredit', 'grossTax'];
    if (rows.some(row => row.kind !== undefined && !kinds.includes(row.kind))) throw Error('ROW_KIND_REQUIRED');
    // Compatibilità con i vecchi inventari di sole competenze; nei nuovi
    // inventari tipizzati non sommare base informativa, imponibili o imposte.
    const sum = rows.reduce((n, row) => {
      const amount = parse(row.amountCents);
      return row.kind === undefined || row.kind === 'earning' ? n + amount : n;
    }, 0n);
    const rounding = parse(roundingCents);
    if (rounding !== 0n && !(typeof roundingSource === 'string' && roundingSource.trim())) throw Error('ROUNDING_SOURCE_REQUIRED');
    const reconstructed = sum - parse(deductionsCents) + rounding;
    return { available: true, type: 'payrollReconstructionNotEstimate', grossDifferenceCents: (sum - parse(grossCents)).toString(),
      reconstructedNetCents: reconstructed.toString(), netDifferenceCents: (reconstructed - parse(actualNetCents)).toString() };
  } catch (error) { return { available: false, issue: error.message, reconstructedNetCents: null }; }
}
// Righe liquidate documentate: non sostituiscono la classificazione del calendario.
// Quantità e tariffe sono decimali espliciti, senza conversioni automatiche HH.MM.
function pricePayrollQuantity(quantity, unitEuro, format) {
  const decimal = value => {
    if (typeof value !== 'string' || !/^(0|[1-9]\d{0,10})(\.\d{1,6})?$/.test(value)) throw Error('DECIMAL_STRING_REQUIRED');
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
  };
  if (!['decimalHours', 'day', 'item'].includes(format)) throw Error('EXPLICIT_DECIMAL_UNIT_REQUIRED');
  const product = decimal(quantity) * decimal(unitEuro) * 100n;
  return ((product + 500000000000n) / 1000000000000n).toString();
}

function reconcileDetailedPayroll({ rows, declaredGrossCents, declaredDeductionsCents,
  roundingCents, roundingSource, baseComposition, ordinaryTax }) {
  try {
    const parse = value => {
      if (typeof value !== 'string' || !/^(0|[1-9]\d{0,14})$/.test(value)) throw Error('UNSIGNED_CENTS_REQUIRED');
      return BigInt(value);
    };
    if (!Array.isArray(rows) || !rows.length) throw Error('PAYROLL_ROWS_REQUIRED');
    const ids = new Set(), byId = new Map(), issues = [], pricedRows = [];
    let gross = 0n, deductions = 0n;
    for (const row of rows) {
      if (typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw Error('DUPLICATE_OR_INVALID_ROW');
      ids.add(row.id); byId.set(row.id, row);
      if (!['earning', 'deduction', 'information', 'taxBase', 'taxCredit', 'grossTax'].includes(row.kind)) throw Error('ROW_KIND_REQUIRED');
      const amount = parse(row.amountCents);
      if (['earning', 'deduction'].includes(row.kind) && !['calendar', 'documentedMonthly', 'occasional'].includes(row.origin)) throw Error('ROW_ORIGIN_REQUIRED');
      if (row.quantity !== undefined || row.unitEuro !== undefined) {
        const calculatedCents = pricePayrollQuantity(row.quantity, row.unitEuro, row.unit);
        pricedRows.push({ id: row.id, calculatedCents, differenceCents: (BigInt(calculatedCents) - amount).toString() });
        if (BigInt(calculatedCents) !== amount) issues.push({ code: 'QUANTITY_PRICE_MISMATCH', id: row.id });
      }
      if (row.kind === 'earning') gross += amount;
      if (row.kind === 'deduction') deductions += amount;
    }
    // Base mensile informativa quando lavorato e ferie sono già righe a credito.
    if (baseComposition) {
      const base = byId.get(baseComposition.referenceId), parts = baseComposition.earningIds;
      if (!base || base.kind !== 'information' || !Array.isArray(parts) || !parts.length || new Set(parts).size !== parts.length ||
          parts.some(id => byId.get(id)?.kind !== 'earning')) throw Error('INVALID_BASE_COMPOSITION');
      if (parts.reduce((sum, id) => sum + parse(byId.get(id).amountCents), 0n) !== parse(base.amountCents)) issues.push({ code: 'BASE_COMPOSITION_MISMATCH' });
    }
    if (ordinaryTax) {
      const base = byId.get(ordinaryTax.baseId), tax = byId.get(ordinaryTax.grossId), withheld = byId.get(ordinaryTax.withheldId);
      const creditIds = ordinaryTax.creditIds;
      if (base?.kind !== 'taxBase' || tax?.kind !== 'grossTax' || withheld?.kind !== 'deduction' ||
          !Array.isArray(creditIds) || new Set(creditIds).size !== creditIds.length ||
          creditIds.some(id => byId.get(id)?.kind !== 'taxCredit')) throw Error('INVALID_ORDINARY_TAX_ROWS');
      const credits = creditIds.reduce((sum, id) => sum + parse(byId.get(id).amountCents), 0n);
      const netTax = parse(tax.amountCents) > credits ? parse(tax.amountCents) - credits : 0n;
      if (netTax !== parse(withheld.amountCents)) issues.push({ code: 'ORDINARY_TAX_MISMATCH' });
    }
    const missingGross = parse(declaredGrossCents) - gross;
    const missingDeductions = parse(declaredDeductionsCents) - deductions;
    if (missingGross !== 0n) issues.push({ code: 'EARNINGS_INVENTORY_MISMATCH', differenceCents: missingGross.toString() });
    if (missingDeductions !== 0n) issues.push({ code: 'DEDUCTIONS_INVENTORY_MISMATCH', differenceCents: missingDeductions.toString() });
    if (typeof roundingCents !== 'string' || !/^-?(0|[1-9]\d{0,14})$/.test(roundingCents)) throw Error('ROUNDING_CENTS_REQUIRED');
    const rounding = BigInt(roundingCents);
    if (rounding !== 0n && !(typeof roundingSource === 'string' && roundingSource.trim())) throw Error('ROUNDING_SOURCE_REQUIRED');
    return { available: true, type: 'documentedPayrollReconstruction', complete: issues.length === 0,
      grossCents: gross.toString(), listedDeductionsCents: deductions.toString(),
      missingGrossCents: missingGross.toString(), missingDeductionsCents: missingDeductions.toString(),
      // Nessun residuo viene trasformato in una trattenuta o correzione inventata.
      listedRowsBalanceCents: (gross - deductions + rounding).toString(),
      declaredTotalsBalanceCents: (parse(declaredGrossCents) - parse(declaredDeductionsCents) + rounding).toString(),
      estimatedNetCents: null, estimateIssue: 'CALENDAR_AND_FISCAL_RULES_NOT_VALIDATED', pricedRows, issues };
  } catch (error) { return { available: false, complete: false, estimatedNetCents: null, issues: [{ code: error.message }] }; }
}
module.exports = { calculatePayroll, reconcilePayroll, pricePayrollQuantity, reconcileDetailedPayroll };
