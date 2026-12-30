// Multi-company dynamic currency formatting utility
// Defaults to Omani Rial (OMR, 3 decimal places) when no company currency is provided.

export const CURRENCY_CODE = 'OMR';
export const CURRENCY_SYMBOL = 'OMR';
export const CURRENCY_DECIMALS = 3;

export const CURRENCY_PRESETS = [
  { code: 'OMR', decimals: 3, label: 'OMR — Omani Rial (3 decimals)' },
  { code: 'AED', decimals: 2, label: 'AED — UAE Dirham (2 decimals)' },
  { code: 'SAR', decimals: 2, label: 'SAR — Saudi Riyal (2 decimals)' },
  { code: 'BHD', decimals: 3, label: 'BHD — Bahraini Dinar (3 decimals)' },
  { code: 'KWD', decimals: 3, label: 'KWD — Kuwaiti Dinar (3 decimals)' },
  { code: 'QAR', decimals: 2, label: 'QAR — Qatari Riyal (2 decimals)' },
  { code: 'USD', decimals: 2, label: 'USD — US Dollar (2 decimals)' },
  { code: 'EUR', decimals: 2, label: 'EUR — Euro (2 decimals)' },
  { code: 'GBP', decimals: 2, label: 'GBP — British Pound (2 decimals)' },
  { code: 'INR', decimals: 2, label: 'INR — Indian Rupee (2 decimals)' }
];

export function resolveCompanyCurrency(company = null) {
  const code = (company?.currency_code || CURRENCY_CODE).toUpperCase();
  const decimals = Number.isInteger(company?.currency_decimals)
    ? Math.max(0, Math.min(4, company.currency_decimals))
    : CURRENCY_DECIMALS;
  return { code, decimals };
}

export function formatCurrency(
  amount,
  currencyCode = CURRENCY_CODE,
  decimals = CURRENCY_DECIMALS,
  showCode = true,
  allowNegative = false
) {
  const code = (currencyCode || CURRENCY_CODE).toUpperCase();
  const dec = Number.isInteger(decimals) ? Math.max(0, Math.min(4, decimals)) : CURRENCY_DECIMALS;
  const val = parseFloat(amount || 0);
  const safeVal = Number.isNaN(val) ? 0 : val;
  const targetVal = allowNegative ? safeVal : Math.abs(safeVal);
  const formatted = targetVal.toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec
  });
  const prefix = allowNegative && safeVal < 0 ? '-' : '';
  return showCode ? `${code} ${prefix}${formatted}` : `${prefix}${formatted}`;
}

// Backward-compatible wrapper (supports optional company currency override)
export function formatOMR(
  amount,
  showCode = true,
  allowNegative = false,
  currencyCode = CURRENCY_CODE,
  decimals = CURRENCY_DECIMALS
) {
  return formatCurrency(amount, currencyCode, decimals, showCode, allowNegative);
}

/**
 * Returns the settlement direction and formatted labels based on the petty cash balance:
 * - balance > 0 (Debit / Dr): Employee holds unspent company cash -> You have Balance
 * - balance < 0 (Credit / Cr): Employee spent out-of-pocket funds -> Company has to pay
 * - balance == 0: Balanced -> Settled
 */
export function getSettlementStatus(
  balance,
  subject = 'He',
  currencyCode = CURRENCY_CODE,
  decimals = CURRENCY_DECIMALS
) {
  const code = (currencyCode || CURRENCY_CODE).toUpperCase();
  const dec = Number.isInteger(decimals) ? Math.max(0, Math.min(4, decimals)) : CURRENCY_DECIMALS;
  const bal = parseFloat(balance || 0);
  const absAmount = Math.abs(bal);
  const formattedAmount = formatCurrency(absAmount, code, dec, true, false);
  const threshold = dec >= 3 ? 0.0005 : 0.005;

  const targetSubject = (subject === 'You' || subject === 'He') ? (subject === 'You' ? 'You' : 'Him') : subject;
  const targetSubjectLower = (subject === 'You' || subject === 'He') ? (subject === 'You' ? 'you' : 'him') : subject;
  const targetSubjectNominative = subject === 'You' ? 'You' : subject;

  if (bal > threshold) {
    return {
      status: 'he_owes_company',
      amount: absAmount,
      formattedAmount,
      accountingSide: 'Debit (Dr)',
      accountingSideShort: 'Dr',
      label: `${targetSubjectNominative} ${subject === 'You' ? 'have' : 'has'} to pay to Company`,
      accountingLabel: `Debit (Dr) — ${targetSubjectNominative} ${subject === 'You' ? 'have' : 'has'} to pay to Company`,
      shortLabel: `${targetSubjectNominative} ${subject === 'You' ? 'owe' : 'owes'} Company`,
      badgeText: 'Debit (Dr) • Cash in Hand',
      explanation: `Debit balance: ${targetSubjectNominative} ${subject === 'You' ? 'hold' : 'holds'} ${formattedAmount} of company cash to return or submit expense bills for.`,
      isEmployeeOwing: true,
      isCompanyOwing: false,
      isSettled: false,
      color: 'emerald'
    };
  }

  if (bal < -threshold) {
    return {
      status: 'company_owes_him',
      amount: absAmount,
      formattedAmount,
      accountingSide: 'Credit (Cr)',
      accountingSideShort: 'Cr',
      label: `Company needs to pay to ${targetSubject}`,
      accountingLabel: `Credit (Cr) — Company needs to pay to ${targetSubject}`,
      shortLabel: `Company owes ${targetSubject}`,
      badgeText: 'Credit (Cr) • Reimbursement Due',
      explanation: `Credit balance: Out-of-pocket expenses exceed cash float. Company needs to pay ${formattedAmount} to ${targetSubjectLower}.`,
      isEmployeeOwing: false,
      isCompanyOwing: true,
      isSettled: false,
      color: 'amber'
    };
  }

  return {
    status: 'settled',
    amount: 0,
    formattedAmount: formatCurrency(0, code, dec, true, false),
    accountingSide: 'Nil / Settled',
    accountingSideShort: 'Nil',
    label: 'Account Fully Settled',
    accountingLabel: 'Settled — No balance due',
    shortLabel: 'Fully Settled',
    badgeText: `Balanced (${(0).toFixed(dec)} ${code})`,
    explanation: 'All cash advances and logged expenses are balanced. No payment due from either party.',
    isEmployeeOwing: false,
    isCompanyOwing: false,
    isSettled: true,
    color: 'slate'
  };
}
