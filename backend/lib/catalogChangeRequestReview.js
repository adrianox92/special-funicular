'use strict';

/**
 * Revisión admin de slot_catalog_change_requests: qué campos del proposed_patch
 * se aplican y cómo se registra el resultado (aprobada / parcialmente aprobada).
 */

function proposalFieldSet(proposedPatch) {
  if (!proposedPatch || typeof proposedPatch !== 'object' || Array.isArray(proposedPatch)) {
    return new Set();
  }
  return new Set(Object.keys(proposedPatch));
}

function uniqueTrimmedFieldNames(rawList) {
  if (!Array.isArray(rawList)) {
    return { ok: false, error: 'fields debe ser un array de nombres de campo' };
  }
  const values = [];
  const seen = new Set();
  for (const raw of rawList) {
    const name = String(raw ?? '').trim();
    if (!name) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    values.push(name);
  }
  return { ok: true, values };
}

/**
 * Interpreta el body de POST /change-requests/:id/approve.
 * Sin `fields`: se aprueba toda la propuesta (compatibilidad).
 * Con `fields`: solo esos nombres, y deben existir en proposed_patch.
 *
 * @param {unknown} body
 * @param {Record<string, unknown>|null|undefined} proposedPatch
 * @returns {{ ok: true, all: boolean, fields: string[] } | { ok: false, error: string }}
 */
function parseApprovedFieldsFromBody(body, proposedPatch) {
  const patchKeys = proposalFieldSet(proposedPatch);
  const raw = body && typeof body === 'object' ? body.fields : undefined;
  if (raw === undefined) {
    return { ok: true, all: true, fields: [...patchKeys] };
  }
  const parsed = uniqueTrimmedFieldNames(raw);
  if (!parsed.ok) return parsed;
  if (parsed.values.length === 0) {
    return {
      ok: false,
      error: 'Selecciona al menos un campo para aprobar, o rechaza la solicitud',
    };
  }
  const unknown = parsed.values.filter((name) => !patchKeys.has(name));
  if (unknown.length) {
    return {
      ok: false,
      error: `Campo(s) no incluidos en la propuesta: ${unknown.join(', ')}`,
    };
  }
  return { ok: true, all: false, fields: parsed.values };
}

/**
 * @param {{ proposalDiffFields: string[], approvedFields: string[], all: boolean }} args
 * @returns {{ status: 'approved'|'partially_approved', applied_fields: string[], rejected_fields: string[] }}
 */
function computeReviewOutcome({ proposalDiffFields, approvedFields, all }) {
  const diffs = Array.isArray(proposalDiffFields) ? proposalDiffFields.filter(Boolean) : [];
  if (all) {
    return {
      status: 'approved',
      applied_fields: diffs.slice(),
      rejected_fields: [],
    };
  }
  const approvedSet = new Set(Array.isArray(approvedFields) ? approvedFields : []);
  const applied_fields = diffs.filter((field) => approvedSet.has(field));
  const rejected_fields = diffs.filter((field) => !approvedSet.has(field));
  return {
    status: rejected_fields.length === 0 ? 'approved' : 'partially_approved',
    applied_fields,
    rejected_fields,
  };
}

module.exports = {
  proposalFieldSet,
  parseApprovedFieldsFromBody,
  computeReviewOutcome,
};
