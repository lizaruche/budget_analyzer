export type Kopecks = bigint & { readonly __kopecks: unique symbol };

export function kopecks(value: bigint | string): Kopecks {
  if (typeof value === 'number') throw new TypeError('Денежные значения number запрещены');
  if (typeof value === 'string' && !/^-?\d+$/.test(value)) throw new TypeError('Копейки должны быть целыми');
  return BigInt(value) as Kopecks;
}

export function parseRubles(value: string): Kopecks {
  const normalized = value.replace(/[\s\u00a0]/g, '').replace(',', '.');
  const match = normalized.match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) throw new TypeError('Некорректная денежная сумма');

  const [, sign = '', whole = '0', fraction = ''] = match;
  const digits = fraction.padEnd(3, '0');
  let result = BigInt(whole) * 100n + BigInt(digits.slice(0, 2) || '0');
  if (Number(digits[2] ?? '0') >= 5) result += 1n;
  return kopecks(sign === '-' ? -result : result);
}

export function serializeMoney(value: Kopecks): string {
  return value.toString();
}

export function formatRubles(value: Kopecks): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = (absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${negative ? '-' : ''}${whole},${(absolute % 100n).toString().padStart(2, '0')}`;
}

export function addMoney(...values: Kopecks[]): Kopecks {
  return kopecks(values.reduce<bigint>((total, value) => total + value, 0n));
}

export function subtractMoney(left: Kopecks, right: Kopecks): Kopecks {
  return kopecks(left - right);
}

export function negateMoney(value: Kopecks): Kopecks {
  return kopecks(-value);
}

export function absMoney(value: Kopecks): Kopecks {
  return kopecks(value < 0n ? -value : value);
}

export function compareMoney(left: Kopecks, right: Kopecks): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

export function minMoney(...values: Kopecks[]): Kopecks {
  if (!values.length) throw new RangeError('Нужно хотя бы одно значение');
  return values.reduce((minimum, value) => value < minimum ? value : minimum);
}

export function maxMoney(...values: Kopecks[]): Kopecks {
  if (!values.length) throw new RangeError('Нужно хотя бы одно значение');
  return values.reduce((maximum, value) => value > maximum ? value : maximum);
}

export function multiplyRational(value: Kopecks, numerator: bigint, denominator: bigint): Kopecks {
  if (denominator <= 0n) throw new RangeError('Знаменатель должен быть положительным');
  const product = value * numerator;
  const negative = product < 0n;
  const absolute = negative ? -product : product;
  const rounded = (absolute + denominator / 2n) / denominator;
  return kopecks(negative ? -rounded : rounded);
}

export function percent(value: Kopecks, basisPoints: bigint): Kopecks {
  return multiplyRational(value, basisPoints, 10_000n);
}

export function splitMoney(value: Kopecks, parts: number): Kopecks[] {
  if (!Number.isInteger(parts) || parts <= 0) throw new RangeError('Число частей должно быть положительным целым');
  const divisor = BigInt(parts);
  const base = value / divisor;
  const remainder = value % divisor;
  const direction = remainder < 0n ? -1n : 1n;
  const extra = remainder < 0n ? -remainder : remainder;
  return Array.from({ length: parts }, (_, index) => kopecks(base + (BigInt(index) < extra ? direction : 0n)));
}

export function percentile(values: Kopecks[], numerator: bigint, denominator = 100n): Kopecks {
  if (!values.length) throw new RangeError('Процентиль требует значения');
  if (numerator < 0n || denominator <= 0n || numerator > denominator) throw new RangeError('Некорректный процентиль');
  const sorted = [...values].sort((left, right) => compareMoney(left, right));
  const rank = (numerator * BigInt(sorted.length) + denominator - 1n) / denominator;
  return sorted[Math.max(0, Number(rank - 1n))]!;
}

export const ZERO_KOPECKS = kopecks(0n);
