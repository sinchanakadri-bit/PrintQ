import { describe, expect, it } from 'vitest';
import { calculateItemCostPaise, countPagesInRange, formatInr } from './index.js';

describe('PrintQ shared helpers', () => {
  it('counts full pages when pageRange is omitted', () => {
    expect(countPagesInRange(12)).toBe(12);
    expect(countPagesInRange(12, '   ')).toBe(12);
  });

  it('parses ranges and deduplicates overlapping pages', () => {
    expect(countPagesInRange(10, '1-3, 2, 8-10')).toBe(6);
  });

  it('calculates print cost in paise including binding', () => {
    expect(
      calculateItemCostPaise({
        pagesToPrint: 10,
        copies: 2,
        pricePerPagePaise: 200,
        bindingFeePaise: 1500,
      }),
    ).toBe(7000);
    expect(formatInr(7000)).toBe('₹70.00');
  });
});
