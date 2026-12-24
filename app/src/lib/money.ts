// Currency formatting and parsing for the shared visit fund.
import { getLocales } from 'expo-localization';

export type Currency = { code: string; name: string; symbol: string; digits: 0 | 2 | 3; quick: [number, number, number] };
const rows: Currency[] = [
  ['SGD', 'Singapore dollar', 'S$', 2, [20, 50, 100]], ['USD', 'US dollar', 'US$', 2, [10, 25, 50]],
  ['EUR', 'Euro', '€', 2, [10, 25, 50]], ['GBP', 'British pound', '£', 2, [10, 25, 50]],
  ['JPY', 'Japanese yen', '¥', 0, [1000, 5000, 10000]], ['KRW', 'South Korean won', '₩', 0, [10000, 50000, 100000]],
  ['AUD', 'Australian dollar', 'A$', 2, [10, 25, 50]], ['CAD', 'Canadian dollar', 'CA$', 2, [10, 25, 50]],
  ['NZD', 'New Zealand dollar', 'NZ$', 2, [10, 25, 50]], ['HKD', 'Hong Kong dollar', 'HK$', 2, [50, 100, 200]],
  ['TWD', 'New Taiwan dollar', 'NT$', 2, [100, 500, 1000]], ['CNY', 'Chinese yuan', 'CN¥', 2, [50, 100, 200]],
  ['INR', 'Indian rupee', '₹', 2, [500, 1000, 2000]], ['IDR', 'Indonesian rupiah', 'Rp', 2, [100000, 200000, 500000]],
  ['MYR', 'Malaysian ringgit', 'RM', 2, [20, 50, 100]], ['PHP', 'Philippine peso', '₱', 2, [500, 1000, 2000]],
  ['THB', 'Thai baht', '฿', 2, [500, 1000, 2000]], ['VND', 'Vietnamese dong', '₫', 0, [100000, 200000, 500000]],
  ['BRL', 'Brazilian real', 'R$', 2, [50, 100, 200]], ['MXN', 'Mexican peso', 'MX$', 2, [100, 200, 500]],
  ['ARS', 'Argentine peso', 'AR$', 2, [1000, 5000, 10000]], ['CLP', 'Chilean peso', 'CL$', 0, [5000, 10000, 20000]],
  ['COP', 'Colombian peso', 'CO$', 2, [20000, 50000, 100000]], ['PEN', 'Peruvian sol', 'S/', 2, [20, 50, 100]],
  ['ZAR', 'South African rand', 'R', 2, [100, 200, 500]], ['NGN', 'Nigerian naira', '₦', 2, [1000, 5000, 10000]],
  ['KES', 'Kenyan shilling', 'KSh ', 2, [500, 1000, 2000]], ['EGP', 'Egyptian pound', 'E£', 2, [100, 200, 500]],
  ['MAD', 'Moroccan dirham', 'MAD ', 2, [100, 200, 500]], ['AED', 'UAE dirham', 'AED ', 2, [50, 100, 200]],
  ['SAR', 'Saudi riyal', 'SAR ', 2, [50, 100, 200]], ['QAR', 'Qatari riyal', 'QAR ', 2, [50, 100, 200]],
  ['KWD', 'Kuwaiti dinar', 'KWD ', 3, [5, 10, 20]], ['BHD', 'Bahraini dinar', 'BHD ', 3, [5, 10, 20]],
  ['ILS', 'Israeli new shekel', '₪', 2, [50, 100, 200]], ['TRY', 'Turkish lira', '₺', 2, [100, 200, 500]],
  ['CHF', 'Swiss franc', 'CHF ', 2, [20, 50, 100]], ['SEK', 'Swedish krona', 'kr ', 2, [100, 200, 500]],
  ['NOK', 'Norwegian krone', 'kr ', 2, [100, 200, 500]], ['DKK', 'Danish krone', 'kr ', 2, [100, 200, 500]],
  ['ISK', 'Icelandic krona', 'kr ', 0, [1000, 5000, 10000]], ['PLN', 'Polish złoty', 'zł ', 2, [50, 100, 200]],
  ['CZK', 'Czech koruna', 'Kč ', 2, [500, 1000, 2000]], ['HUF', 'Hungarian forint', 'Ft ', 2, [5000, 10000, 20000]],
  ['RON', 'Romanian leu', 'lei ', 2, [50, 100, 200]], ['UAH', 'Ukrainian hryvnia', '₴', 2, [500, 1000, 2000]],
  ['PKR', 'Pakistani rupee', '₨', 2, [1000, 5000, 10000]], ['BDT', 'Bangladeshi taka', '৳', 2, [500, 1000, 2000]],
  ['LKR', 'Sri Lankan rupee', 'රු', 2, [1000, 5000, 10000]],
].map(([code, name, symbol, digits, quick]) => ({ code, name, symbol, digits, quick })) as Currency[];

export const CURRENCIES: readonly Currency[] = rows;
export function currencyFor(code: string): Currency {
  return rows.find((currency) => currency.code === code) ?? { code, name: code, symbol: `${code} `, digits: 2, quick: [10, 25, 50] };
}

export function deviceCurrency(): string {
  try {
    const code = getLocales()[0]?.currencyCode;
    return code && rows.some((currency) => currency.code === code) ? code : 'USD';
  } catch {
    return 'USD';
  }
}

export function formatMoney(minor: number | null | undefined, code: string): string {
  if (minor == null || !Number.isFinite(minor)) return '';
  const currency = currencyFor(code);
  const sign = minor < 0 ? '−' : '';
  const value = Math.abs(Math.trunc(minor));
  const scale = 10 ** currency.digits;
  const whole = Math.floor(value / scale);
  const fraction = value % scale;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const decimal = fraction ? `.${String(fraction).padStart(currency.digits, '0')}` : '';
  return `${sign}${currency.symbol}${grouped}${decimal}`;
}

// A saved amount as field text: no symbol and no grouping, so deleting a digit never makes it invalid.
export function amountInput(minor: number, code: string): string {
  return formatMoney(Math.abs(minor), code).slice(currencyFor(code).symbol.length).replace(/,/g, '');
}

function validGroups(parts: string[]): boolean {
  if (parts.length < 2 || !parts.every((part) => /^\d+$/.test(part))) return false;
  const western = parts[0].length <= 3 && parts.slice(1).every((part) => part.length === 3);
  const indian = parts.length >= 3 && parts[0].length <= 2 && parts.slice(1, -1).every((part) => part.length === 2) && parts.at(-1)?.length === 3;
  return western || indian;
}

export function parseMoney(raw: string, code: string): number | null {
  const digits = currencyFor(code).digits;
  const value = raw.trim().replace(/[\s\u00a0']/g, '');
  if (!value || !/^\d[\d.,]*$/.test(value)) return null;
  const marks = [...value.matchAll(/[.,]/g)];
  let integer = value;
  let fraction = '';

  if (marks.length) {
    const kinds = new Set(marks.map((match) => match[0]));
    const lastMark = marks[marks.length - 1][0];
    const tail = value.length - (marks[marks.length - 1].index! + 1);
    const parts = value.split(/[.,]/);
    const grouped = validGroups(parts);
    const leadingZeroDecimal = marks.length === 1 && parts[0] === '0' && tail > 0;
    const decimal = kinds.size > 1 || leadingZeroDecimal || (marks.length === 1 && (tail > 0 && tail !== 3 || digits === 3 && lastMark === '.'));

    if (decimal) {
      const split = value.lastIndexOf(lastMark);
      const integerRaw = value.slice(0, split);
      fraction = value.slice(split + 1);
      if (/[.,]/.test(integerRaw) && !validGroups(integerRaw.split(/[.,]/))) return null;
      if (kinds.size > 1 && !/[.,]/.test(integerRaw)) return null;
      integer = integerRaw.replace(/[.,]/g, '');
    } else {
      if (marks.length > 1 && !grouped) return null;
      integer = value.replace(/[.,]/g, '');
    }
  }

  if (!/^\d+$/.test(integer) || (fraction && !/^\d+$/.test(fraction)) || fraction.length > digits || (digits === 0 && fraction)) return null;
  const minor = BigInt(integer) * BigInt(10 ** digits) + BigInt((fraction || '').padEnd(digits, '0') || '0');
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
}
