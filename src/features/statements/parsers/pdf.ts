import { inflate } from 'pako';

import { parseStatementDate } from '@/features/statements/normalizer';
import type { RawStatementRow } from '@/features/statements/types';

function bytesToLatin1(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(
      String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length))),
    );
  }
  return chunks.join('');
}

function latin1ToBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function decodePdfLiteralString(raw: string): string {
  let result = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      result += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next == null) break;
    i += 1;
    switch (next) {
      case 'n':
        result += '\n';
        break;
      case 'r':
        result += '\r';
        break;
      case 't':
        result += '\t';
        break;
      case 'b':
        result += '\b';
        break;
      case 'f':
        result += '\f';
        break;
      case '(':
      case ')':
      case '\\':
        result += next;
        break;
      case '\r':
        if (raw[i + 1] === '\n') i += 1;
        break;
      case '\n':
        break;
      default:
        if (next >= '0' && next <= '7') {
          const octMatch = /^[0-7]{1,3}/.exec(raw.slice(i));
          if (octMatch) {
            result += String.fromCharCode(parseInt(octMatch[0], 8));
            i += octMatch[0].length - 1;
          }
        } else {
          result += next;
        }
    }
  }

  // Handle UTF-16BE BOM (\xFE\xFF) if present.
  if (result.charCodeAt(0) === 0xfe && result.charCodeAt(1) === 0xff) {
    let utf16 = '';
    for (let i = 2; i + 1 < result.length; i += 2) {
      utf16 += String.fromCharCode(
        (result.charCodeAt(i) << 8) | result.charCodeAt(i + 1),
      );
    }
    return utf16;
  }

  return result;
}

function readParenString(src: string, startIndex: number): { text: string; endIndex: number } {
  let depth = 0;
  let raw = '';
  let i = startIndex;

  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      raw += ch + (src[i + 1] ?? '');
      i += 2;
      continue;
    }
    if (ch === '(') {
      if (depth > 0) raw += ch;
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        return { text: decodePdfLiteralString(raw), endIndex: i };
      }
      raw += ch;
    } else {
      raw += ch;
    }
    i += 1;
  }

  return { text: decodePdfLiteralString(raw), endIndex: i };
}

function extractTextFromContentStream(content: string): string[] {
  const lines: string[] = [];
  let currentLine = '';

  const flushLine = () => {
    const trimmed = currentLine.replace(/\s+/g, ' ').trim();
    if (trimmed) {
      lines.push(trimmed);
    }
    currentLine = '';
  };

  let i = 0;
  while (i < content.length) {
    const ch = content[i];

    if (ch === '(') {
      const { text, endIndex } = readParenString(content, i);
      const after = content.slice(endIndex + 1, endIndex + 12);
      if (/^\s*(Tj|'|")/.test(after)) {
        currentLine += text;
        if (/^\s*('|")/.test(after)) {
          flushLine();
        }
      }
      i = endIndex + 1;
      continue;
    }

    if (ch === '[') {
      const closeIdx = content.indexOf(']', i);
      if (closeIdx !== -1) {
        const after = content.slice(closeIdx + 1, closeIdx + 12);
        if (/^\s*TJ\b/.test(after)) {
          const inner = content.slice(i + 1, closeIdx);
          let pos = 0;
          let arrayText = '';
          while (pos < inner.length) {
            if (inner[pos] === '(') {
              const parsed = readParenString(inner, pos);
              arrayText += parsed.text;
              pos = parsed.endIndex + 1;
            } else {
              // Large negative kerning in PDF TJ arrays represents a word space.
              const numMatch = /^-?\d+(?:\.\d+)?/.exec(inner.slice(pos));
              if (numMatch) {
                if (Number(numMatch[0]) <= -120) {
                  arrayText += ' ';
                }
                pos += numMatch[0].length;
              } else {
                pos += 1;
              }
            }
          }
          currentLine += arrayText;
          i = closeIdx + 1;
          continue;
        }
      }
    }

    // Text positioning / line break operators: T*, Td, TD, Tm, ET.
    if (ch === 'T' || ch === 'E') {
      const op = content.slice(i, i + 2);
      if (op === 'T*' || op === 'Td' || op === 'TD' || op === 'Tm' || op === 'ET') {
        const prev = content[i - 1] ?? ' ';
        const next = content[i + 2] ?? ' ';
        if (/\s/.test(prev) && /\s/.test(next)) {
          flushLine();
          i += 2;
          continue;
        }
      }
    }

    i += 1;
  }

  flushLine();
  return lines;
}

/**
 * Extracts readable text lines from a digital (non-scanned) PDF file using
 * pure JS + `pako` for `/FlateDecode` streams.
 */
export function extractPdfLines(bytes: Uint8Array): string[] {
  const raw = bytesToLatin1(bytes);
  const lines: string[] = [];

  const streamRegex = /stream\r?\n([\s\S]*?)endstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamRegex.exec(raw)) !== null) {
    const headerStart = Math.max(0, match.index - 300);
    const dictSlice = raw.slice(headerStart, match.index);
    const body = match[1].replace(/\r?\n$/, '');
    if (!body) continue;

    let decoded = body;
    const isFlate =
      dictSlice.includes('/FlateDecode') ||
      (body.charCodeAt(0) === 0x78 &&
        (body.charCodeAt(1) === 0x9c ||
          body.charCodeAt(1) === 0x01 ||
          body.charCodeAt(1) === 0xda));

    if (isFlate) {
      try {
        const inflated = inflate(latin1ToBytes(body));
        decoded = bytesToLatin1(inflated);
      } catch {
        continue;
      }
    }

    if (decoded.includes('Tj') || decoded.includes('TJ')) {
      lines.push(...extractTextFromContentStream(decoded));
    }
  }

  return lines;
}

const DATE_TOKEN_REGEX =
  /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s,-]+\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{2,4})\b/;

const AMOUNT_TOKEN_REGEX =
  /(?:[₹$€£]\s*)?(?:-|\+)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?:\s*(?:DR|CR))?/gi;

export function parsePdfTextLines(lines: readonly string[]): RawStatementRow[] {
  const rows: RawStatementRow[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const dateMatch = DATE_TOKEN_REGEX.exec(trimmed);
    if (!dateMatch) continue;

    const dateRaw = dateMatch[1];
    if (!parseStatementDate(dateRaw)) continue;

    const rest = trimmed.slice(dateMatch[0].length).trim();
    if (!rest) continue;

    const amountMatches = Array.from(rest.matchAll(AMOUNT_TOKEN_REGEX)).filter(
      (m) => {
        const token = m[0].trim();
        // Require either a decimal point, currency symbol, or DR/CR marker so plain IDs/years aren't treated as amounts.
        return /[.,₹$€£]|\b(?:DR|CR)\b/i.test(token);
      },
    );

    if (amountMatches.length === 0) continue;

    // Pick the transaction amount: if a line has a trailing running balance
    // (2+ amount columns at the end), prefer the first amount in the pair.
    const chosen =
      amountMatches.length >= 2
        ? amountMatches[amountMatches.length - 2]
        : amountMatches[amountMatches.length - 1];

    const firstAmountIndex = amountMatches[0].index ?? rest.length;
    const description = rest.slice(0, firstAmountIndex).trim();
    const amountRaw = chosen[0].trim();
    const isCredit = /\bCR\b/i.test(amountRaw) || /\bCR\b/i.test(rest);

    rows.push({
      dateRaw,
      description: description || 'PDF statement item',
      amountRaw,
      typeRaw: isCredit ? 'credit' : 'debit',
    });
  }

  return rows;
}

export function parsePdfStatement(bytes: Uint8Array): {
  rows: RawStatementRow[];
  extractedLineCount: number;
} {
  const lines = extractPdfLines(bytes);
  return {
    rows: parsePdfTextLines(lines),
    extractedLineCount: lines.length,
  };
}
