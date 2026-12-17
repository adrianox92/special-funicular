/**
 * Misma regla que backend/lib/barcodeGtin.js: EAN-13, EAN-8 y UPC-A con dígito
 * de control válido, más el GTIN-14 relleno con ceros de esos tres.
 */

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

export function parseGtin(code) {
  const raw = String(code ?? '').trim();
  if (!raw || raw.length > 64) return null;
  const digits = digitsOnly(raw);
  if (!/^\d{8}$|^\d{12,14}$/.test(digits)) return null;
  if (!checkDigitOk(digits)) return null;
  const normalized = digits.padStart(14, '0');
  const kind = classify(normalized, digits.length);
  if (!kind) return null;
  return { raw, digits, normalized, format: kind.format, stored: kind.stored };
}

export function isValidGtin(code) {
  return parseGtin(code) != null;
}

/** En el buscador, 12/13/14 dígitos. El EAN-8 se confirma al salir del campo, para no registrar un prefijo a medias. */
export function isDebouncedCatalogGtin(code) {
  const parsed = parseGtin(code);
  if (!parsed) return false;
  return parsed.digits.length === 12 || parsed.digits.length === 13 || parsed.digits.length === 14;
}
