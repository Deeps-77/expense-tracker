/**
 * Stable duplicate-detection key for imported rows.
 *
 * Date and amount are exact; the note is lowercased and stripped of
 * punctuation so trivial formatting differences between two exports of the
 * same statement still match. Fingerprints are scoped to an account by the
 * query that uses them.
 */
export function transactionFingerprint(
  occurredOn: string,
  amountMinor: number,
  note: string,
  type?: string,
): string {
  const normalizedNote = note
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const base = `${occurredOn}|${amountMinor}|${normalizedNote}`;
  // Expenses keep the legacy fingerprint format so re-imports still dedupe
  // against rows imported before income support; income gets a suffix so a
  // same-day, same-amount credit is never mistaken for a debit duplicate.
  return type === 'income' ? `${base}|income` : base;
}
