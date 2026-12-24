import { amountInput, CURRENCIES, currencyFor, formatMoney, parseMoney } from '../src/lib/money';

describe('visit fund money', () => {
  test('keeps the agreed zero, two and three digit currencies', () => {
    expect(currencyFor('JPY').digits).toBe(0);
    expect(currencyFor('SGD').digits).toBe(2);
    expect(currencyFor('KWD').digits).toBe(3);
    expect(CURRENCIES.length).toBeGreaterThanOrEqual(45);
  });
  test.each([
    ['1,200','USD',120000], ['1.200','USD',120000], ['1200,50','EUR',120050], ['1,200.50','USD',120050], ['1 200','SGD',120000],
    ['1.234','KWD',1234], ['1,234','JPY',1234], ['1.234','VND',1234], ['12,34','SGD',1234],
  ])('parses %s as %s minor units', (text, code, value) => expect(parseMoney(text, code)).toBe(value));
  test('rejects unsupported signs, letters and excess fractional digits', () => {
    expect(parseMoney('-1','USD')).toBeNull(); expect(parseMoney('1.2345','KWD')).toBeNull(); expect(parseMoney('1.2','JPY')).toBeNull();
    expect(parseMoney('0.500','SGD')).toBeNull();
    expect(parseMoney('1,2,3','SGD')).toBeNull();
    expect(parseMoney('1.234.56','SGD')).toBeNull();
  });
  test('accepts Western and Indian grouping without treating malformed groups as decimals', () => {
    expect(parseMoney('1,234.56','USD')).toBe(123456);
    expect(parseMoney('1,20,000','SGD')).toBe(12_000_000);
  });
  test('formats grouped values with only meaningful decimals and round trips', () => {
    expect(formatMoney(120000,'SGD')).toBe('S$1,200'); expect(formatMoney(1250,'SGD')).toBe('S$12.50'); expect(formatMoney(1000,'KWD')).toBe('KWD 1');
    expect(formatMoney(100,'ARS')).toBe('AR$1'); expect(formatMoney(100,'CNY')).toBe('CN¥1');
    expect(formatMoney(100,'CHF')).toBe('CHF 1'); expect(formatMoney(100,'PLN')).toBe('zł 1');
    for (const code of ['SGD','JPY','KWD']) for (const n of [1, 100, 123456]) expect(parseMoney(String(n / 10 ** currencyFor(code).digits), code)).toBe(n);
  });
  test.each([
    [120050,'SGD','1200.50'], [120000,'SGD','1200'], [1200,'JPY','1200'], [1200500,'KWD','1200.500'], [1500,'KWD','1.500'],
  ])('writes %s %s as field text that parses back', (minor, code, text) => {
    expect(amountInput(minor, code)).toBe(text);
    expect(parseMoney(text, code)).toBe(minor);
  });
  test('unknown currency uses a code prefix and two digits', () => {
    expect(formatMoney(1234,'ZZZ')).toBe('ZZZ 12.34');
  });
});
