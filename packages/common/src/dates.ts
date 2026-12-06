/** `date` SQL (sans heure) ⇄ `YYYY-MM-DD`. */
export const toDateOnly = (d: Date) => d.toISOString().slice(0, 10);
export const fromDateOnly = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`);

/** Decimal Prisma (ou null) → number (ou null). */
export const toNumber = (v: { toNumber(): number } | null | undefined): number | null =>
  v == null ? null : v.toNumber();
