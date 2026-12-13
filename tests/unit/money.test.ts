import { describe, expect, it } from 'vitest';
import {
  addMoney,
  formatRubles,
  kopecks,
  parseRubles,
  percent,
  percentile,
  serializeMoney,
  splitMoney,
  subtractMoney,
} from '../../src/domain/money';

describe('деньги в копейках', () => {
  it.each([
    ['0', 0n],
    ['1 234,56', 123456n],
    ['+2 000.00', 200000n],
    ['-0,01', -1n],
    ['1,005', 101n],
    ['-1,005', -101n],
  ])('разбирает %s без потери точности', (input, expected) => {
    expect(parseRubles(input)).toBe(kopecks(expected));
  });

  it('складывает и вычитает значения выше безопасного number', () => {
    const left = kopecks('900719925474099300');
    const right = kopecks('900719925474099301');
    expect(addMoney(left, right)).toBe(kopecks('1801439850948198601'));
    expect(subtractMoney(right, left)).toBe(kopecks(1n));
  });

  it('сериализует и форматирует без number', () => {
    const value = kopecks('12345678901234567890');
    expect(serializeMoney(value)).toBe('12345678901234567890');
    expect(formatRubles(kopecks(-123456n))).toBe('-1 234,56');
    expect(kopecks(serializeMoney(value))).toBe(value);
  });

  it('округляет проценты явно', () => {
    expect(percent(kopecks(101n), 5_000n)).toBe(kopecks(51n));
    expect(percent(kopecks(-101n), 5_000n)).toBe(kopecks(-51n));
    expect(percent(kopecks(10_000_000n), 2_500n)).toBe(kopecks(2_500_000n));
  });

  it.each([
    [10000n, [3334n, 3333n, 3333n]],
    [-10000n, [-3334n, -3333n, -3333n]],
    [100n, [34n, 33n, 33n]],
  ])('разбивает %i копеек без потерь', (value, expected) => {
    const parts = splitMoney(kopecks(value), 3);
    expect(parts.map(serializeMoney)).toEqual(expected.map(String));
    expect(parts.reduce((total, part) => addMoney(total, part), kopecks(0n))).toBe(kopecks(value));
  });

  it('вычисляет процентиль ближайшего ранга', () => {
    const values = [400n, 100n, 300n, 200n].map(kopecks);
    expect(percentile(values, 25n)).toBe(kopecks(100n));
  });

  it('отклоняет number во время выполнения', () => {
    expect(() => kopecks(1.5 as unknown as bigint)).toThrow(TypeError);
    expect(() => kopecks('1.5')).toThrow(TypeError);
  });
});
