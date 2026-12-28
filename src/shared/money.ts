import type { CurrencyCode, FxRate, LocaleCode } from './types';

export const MICROS_BASE = 1_000_000n;
export const BPS_BASE = 10_000n;
export const MINOR_SCALE = 100n;

/**
 * Deterministic symmetric half-up division on BigInt integers.
 * Never uses IEEE-754 floating-point arithmetic.
 */
export function roundHalfUpDiv(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) {
    throw new Error('Denominator must be positive');
  }
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  const rounded = (absNum + denominator / 2n) / denominator;
  const signed = negative ? -rounded : rounded;
  return Number(signed);
}

/**
 * Applies basis points (10000 = 100.00%) to an integer minor-unit amount.
 */
export function applyBps(amountMinor: number, bps: number): number {
  const num = BigInt(Math.trunc(amountMinor)) * BigInt(Math.trunc(bps));
  return roundHalfUpDiv(num, BPS_BASE);
}

/**
 * Computes basis points ratio: round((part * 10000) / whole).
 */
export function ratioBps(partMinor: number, wholeMinor: number): number {
  if (wholeMinor === 0) return 0;
  const absWhole = BigInt(Math.abs(Math.trunc(wholeMinor)));
  const num = BigInt(Math.trunc(partMinor)) * BPS_BASE;
  return roundHalfUpDiv(num, absWhole);
}

/**
 * Converts a minor-unit amount using an integer rateMicros (1.000000 = 1_000_000).
 */
export function convertMinorWithMicros(amountMinor: number, rateMicros: number): number {
  const scaled = BigInt(Math.trunc(amountMinor)) * BigInt(Math.trunc(rateMicros));
  return roundHalfUpDiv(scaled, MICROS_BASE);
}

/**
 * Default FX baseline rates in integer micros relative to EGP and USD.
 * Used as fallback if a tenant has not yet customized an FX snapshot.
 */
export const DEFAULT_USD_TO_CURRENCY_MICROS: Record<CurrencyCode, number> = {
  USD: 1_000_000,
  EGP: 49_500_000,
  EUR: 920_000,
};

/**
 * Resolves conversion rateMicros between two currencies using tenant FX snapshots.
 * Supports direct, inverse, or USD-pivoted fixed-precision conversion.
 */
export function resolveFxRateMicros(
  from: CurrencyCode,
  to: CurrencyCode,
  fxRates: FxRate[]
): { rateMicros: number; effectiveDate: string } {
  if (from === to) {
    return { rateMicros: 1_000_000, effectiveDate: new Date().toISOString().slice(0, 10) };
  }

  const direct = fxRates
    .filter((r) => r.baseCurrency === from && r.quoteCurrency === to)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
  if (direct && direct.rateMicros > 0) {
    return { rateMicros: direct.rateMicros, effectiveDate: direct.effectiveDate };
  }

  const inverse = fxRates
    .filter((r) => r.baseCurrency === to && r.quoteCurrency === from)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
  if (inverse && inverse.rateMicros > 0) {
    const inverted = roundHalfUpDiv(MICROS_BASE * MICROS_BASE, BigInt(inverse.rateMicros));
    return { rateMicros: inverted, effectiveDate: inverse.effectiveDate };
  }

  // Cross-rate pivot via USD using either tenant USD rates or baseline micros
  const getToUsdDenominator = (cur: CurrencyCode): { microsPerUsd: bigint; date: string } => {
    if (cur === 'USD') return { microsPerUsd: MICROS_BASE, date: new Date().toISOString().slice(0, 10) };
    const usdToCur = fxRates
      .filter((r) => r.baseCurrency === 'USD' && r.quoteCurrency === cur)
      .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
    if (usdToCur && usdToCur.rateMicros > 0) {
      return { microsPerUsd: BigInt(usdToCur.rateMicros), date: usdToCur.effectiveDate };
    }
    return {
      microsPerUsd: BigInt(DEFAULT_USD_TO_CURRENCY_MICROS[cur]),
      date: new Date().toISOString().slice(0, 10),
    };
  };

  const fromUsd = getToUsdDenominator(from);
  const toUsd = getToUsdDenominator(to);
  const crossMicros = roundHalfUpDiv(toUsd.microsPerUsd * MICROS_BASE, fromUsd.microsPerUsd);
  return { rateMicros: crossMicros, effectiveDate: toUsd.date };
}

export function convertCurrencyMinor(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  fxRates: FxRate[]
): { convertedMinor: number; rateMicrosUsed: number; effectiveDate: string } {
  const { rateMicros, effectiveDate } = resolveFxRateMicros(from, to, fxRates);
  return {
    convertedMinor: convertMinorWithMicros(amountMinor, rateMicros),
    rateMicrosUsed: rateMicros,
    effectiveDate,
  };
}

/**
 * Parses a decimal string (e.g. "1250.75") strictly into minor units (125075)
 * without passing through floating-point numbers.
 */
export function parseMajorStringToMinor(raw: string | number): number {
  const str = String(raw).trim().replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    throw new Error(`Invalid monetary string: ${raw}`);
  }
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [wholePart = '0', fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '000').slice(0, 3);
  const cents = BigInt(paddedFrac.slice(0, 2));
  const thirdDigit = Number(paddedFrac[2]);
  let minor = BigInt(wholePart) * MINOR_SCALE + cents;
  if (thirdDigit >= 5) {
    minor += 1n;
  }
  return Number(negative ? -minor : minor);
}

/**
 * Formats integer minor units into localized currency string without float arithmetic.
 */
export function formatMinorCurrency(
  amountMinor: number,
  currency: CurrencyCode,
  locale: LocaleCode = 'en'
): string {
  const safeMinor = Math.trunc(amountMinor);
  const negative = safeMinor < 0;
  const abs = Math.abs(safeMinor);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const intFormatted = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
    maximumFractionDigits: 0,
  }).format(whole);
  const sign = negative ? '-' : '';
  const symbols: Record<CurrencyCode, { en: string; ar: string }> = {
    EGP: { en: 'EGP', ar: 'ج.م' },
    USD: { en: '$', ar: '$' },
    EUR: { en: '€', ar: '€' },
  };
  const sym = symbols[currency][locale];
  if (currency === 'EGP') {
    return locale === 'ar' ? `${sign}${intFormatted}.${frac} ${sym}` : `${sign}${sym} ${intFormatted}.${frac}`;
  }
  return `${sign}${sym}${intFormatted}.${frac}`;
}

export function formatBpsPercent(bps: number): string {
  const negative = bps < 0;
  const abs = Math.abs(Math.trunc(bps));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${frac}%`;
}
