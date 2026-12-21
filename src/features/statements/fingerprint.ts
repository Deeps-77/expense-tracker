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
): string {
  const normalizedNote = note
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${occurredOn}|${amountMinor}|${normalizedNote}`;
}
