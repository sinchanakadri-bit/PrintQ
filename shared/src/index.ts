export type Role = 'student' | 'staff' | 'admin';
export type ColorMode = 'bw' | 'color';
export type PrintSides = 'single' | 'double';

export type OrderStatus =
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_SUBMITTED'
  | 'PAYMENT_REJECTED'
  | 'QUEUED'
  | 'PRINTING'
  | 'READY_FOR_COLLECTION'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REFUNDED';

export interface PrintCostInput {
  pagesToPrint: number;
  copies: number;
  pricePerPagePaise: number;
  bindingFeePaise?: number;
}

/**
 * Parse a page range string like "1-3,5,8-10" against a document's total page count.
 * Returns the number of selected pages, or totalPages when pageRange is empty.
 */
export function countPagesInRange(totalPages: number, pageRange?: string | null): number {
  if (!Number.isInteger(totalPages) || totalPages <= 0) {
    throw new Error('totalPages must be a positive integer');
  }
  const trimmed = pageRange?.trim();
  if (!trimmed) {
    return totalPages;
  }

  const selected = new Set<number>();
  for (const part of trimmed.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end > totalPages || start > end) {
        throw new Error(`Invalid page range "${token}" for ${totalPages}-page document`);
      }
      for (let p = start; p <= end; p++) {
        selected.add(p);
      }
      continue;
    }
    const singleMatch = /^(\d+)$/.exec(token);
    if (singleMatch) {
      const page = Number(singleMatch[1]);
      if (page < 1 || page > totalPages) {
        throw new Error(`Page ${page} out of bounds for ${totalPages}-page document`);
      }
      selected.add(page);
      continue;
    }
    throw new Error(`Invalid page range token "${token}"`);
  }

  if (selected.size === 0) {
    throw new Error('Page range resolved to zero pages');
  }
  return selected.size;
}

/** Calculate item cost in paise. */
export function calculateItemCostPaise(input: PrintCostInput): number {
  const { pagesToPrint, copies, pricePerPagePaise, bindingFeePaise = 0 } = input;
  if (pagesToPrint <= 0 || copies <= 0 || pricePerPagePaise < 0 || bindingFeePaise < 0) {
    throw new Error('Invalid print cost parameters');
  }
  return pagesToPrint * copies * pricePerPagePaise + bindingFeePaise * copies;
}

/** Format paise as INR string (e.g., 1550 -> "₹15.50"). */
export function formatInr(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}
