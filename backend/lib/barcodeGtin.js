'use strict';

/**
 * EAN-13, EAN-8 y UPC-A con dígito de control válido.
 * Un GTIN-14 solo se acepta si son esos códigos rellenos con ceros a la izquierda.
 * El mismo criterio está copiado en frontend/src/utils/barcodeGtin.js.
 */

const FORMATS = new Set(['EAN_13', 'EAN_8', 'UPC_A']);

function digitsOnly(raw) {
  return String(raw ?? '').replace(/[\s-]/g, '');
}

function checkDigitOk(digits) {
  const padded = digits.padStart(14, '0');
  if (!/^\d{14}$/.test(padded)) return false;
  const nums = padded.split('').map((ch) => Number(ch));
  const sum = nums.slice(0, 13).reduce((acc, n, i) => acc + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === nums[13];
}

function classify(normalized, rawLength) {
  if (rawLength === 8) return { format: 'EAN_8', stored: normalized.slice(6) };
  if (rawLength === 12) return { format: 'UPC_A', stored: normalized.slice(2) };
  if (rawLength === 13) return { format: 'EAN_13', stored: normalized.slice(1) };
  if (rawLength !== 14 || !normalized.startsWith('0')) return null;
  if (normalized.startsWith('000000')) return { format: 'EAN_8', stored: normalized.slice(6) };
  if (normalized.startsWith('00')) return { format: 'UPC_A', stored: normalized.slice(2) };
  return { format: 'EAN_13', stored: normalized.slice(1) };
}

/**
 * @returns {null | { raw: string, digits: string, normalized: string, format: string, stored: string }}
 * raw es el texto tal como llegó (recortado, máx. 64). stored es la forma sin relleno a 14.
 */
function parseGtin(code) {
  const raw = String(code ?? '').trim();
  if (!raw || raw.length > 64) return null;
  const digits = digitsOnly(raw);
  if (!/^\d{8}$|^\d{12,14}$/.test(digits)) return null;
  if (!checkDigitOk(digits)) return null;
  const normalized = digits.padStart(14, '0');
  const kind = classify(normalized, digits.length);
  if (!kind || !FORMATS.has(kind.format)) return null;
  return { raw, digits, normalized, format: kind.format, stored: kind.stored };
}

function gtinCandidates(parsed) {
  if (!parsed?.normalized) return [];
  const n = parsed.normalized;
  const set = new Set([n, parsed.stored, n.slice(1)]);
  if (n.startsWith('00')) set.add(n.slice(2));
  if (n.startsWith('000000')) set.add(n.slice(6));
  return [...set].filter((value) => value && value.length >= 8 && value.length <= 14);
}

function candidatesFromNormalized(normalized) {
  const digits = digitsOnly(normalized);
  if (!/^\d{14}$/.test(digits)) return [];
  return gtinCandidates({ normalized: digits, stored: digits.replace(/^0+/, '') || digits });
}

function displayEan(row) {
  const n = String(row?.normalized_ean ?? '');
  if (!/^\d{14}$/.test(n)) return n;
  if (row.format === 'EAN_8') return n.slice(-8);
  if (row.format === 'UPC_A') return n.slice(-12);
  return n.slice(-13);
}

module.exports = {
  parseGtin,
  gtinCandidates,
  candidatesFromNormalized,
  displayEan,
  checkDigitOk,
};
