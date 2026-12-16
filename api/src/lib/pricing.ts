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
