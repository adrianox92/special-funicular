'use strict';

/**
 * Acceso a un club desde su ficha pública (migración 20261221180000_club_join_policy).
 * join_policy: invite (solo invitación) | open (entrada libre) | approval (solicitud + aprobación).
 */

const JOIN_POLICIES = Object.freeze(['invite', 'open', 'approval']);
const MESSAGE_MAX = 500;

function normalizeJoinPolicy(value) {
  const v = String(value || '').trim().toLowerCase();
  return JOIN_POLICIES.includes(v) ? v : 'invite';
}

function codedError(message, status) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/** join_policy del club; 'invite' si la columna aún no existe. */
async function loadJoinPolicy(client, clubId) {
  const { data, error } = await client.from('clubs').select('join_policy').eq('id', clubId).maybeSingle();
  if (error || !data) return 'invite';
  return normalizeJoinPolicy(data.join_policy);
}

async function isMember(client, clubId, userId) {
  const { data: owner } = await client
    .from('clubs')
    .select('id')
    .eq('id', clubId)
    .eq('owner_user_id', userId)
    .maybeSingle();
  if (owner?.id) return true;
  const { data } = await client
    .from('club_members')
    .select('id')
    .eq('club_id', clubId)
    .eq('user_id', userId)
    .maybeSingle();
  return Boolean(data?.id);
}

/**
 * Estado del visitante respecto al club (para el botón de la ficha pública).
 * @returns {Promise<{ is_member: boolean, request_status: 'pending'|'rejected'|null }>}
 */
async function viewerMembership(client, clubId, userId) {
  if (!userId) return { is_member: false, request_status: null };
  if (await isMember(client, clubId, userId)) return { is_member: true, request_status: null };
  const { data, error } = await client
    .from('club_join_requests')
    .select('status')
    .eq('club_id', clubId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data || data.status === 'approved') return { is_member: false, request_status: null };
  return { is_member: false, request_status: data.status };
}

/**
 * Entra en el club o deja una solicitud, según su join_policy.
 * @returns {Promise<{ status: 'member'|'joined'|'pending' }>}
 */
async function joinOrRequest(client, clubId, userId, message) {
  if (await isMember(client, clubId, userId)) return { status: 'member' };
  const policy = await loadJoinPolicy(client, clubId);

  if (policy === 'open') {
    const { error } = await client.from('club_members').insert({ club_id: clubId, user_id: userId, role: 'member' });
    if (error) throw codedError(error.message, 500);
    return { status: 'joined' };
  }

  if (policy === 'approval') {
    const msg = message == null ? '' : String(message).trim();
    if (msg.length > MESSAGE_MAX) throw codedError(`El mensaje no puede superar ${MESSAGE_MAX} caracteres`, 400);
    const { data: existing } = await client
      .from('club_join_requests')
      .select('id, status')
      .eq('club_id', clubId)
      .eq('user_id', userId)
      .maybeSingle();
    if (existing?.status === 'pending') return { status: 'pending' };
    if (existing?.status === 'rejected') {
      throw codedError('Tu solicitud fue rechazada. Contacta con el club si crees que es un error.', 403);
    }
    const row = {
      club_id: clubId,
      user_id: userId,
      message: msg || null,
      status: 'pending',
      created_at: new Date().toISOString(),
      decided_at: null,
      decided_by: null,
    };
    const { error } = existing
      ? await client.from('club_join_requests').update(row).eq('id', existing.id)
      : await client.from('club_join_requests').insert(row);
    if (error) throw codedError(error.message, 500);
    return { status: 'pending' };
  }

  throw codedError('Este club solo admite nuevos miembros por invitación', 403);
}

/** Retira la solicitud pendiente del usuario. */
async function cancelRequest(client, clubId, userId) {
  const { error } = await client
    .from('club_join_requests')
    .delete()
    .eq('club_id', clubId)
    .eq('user_id', userId)
    .eq('status', 'pending');
  if (error) throw codedError(error.message, 500);
}

/** Solicitudes pendientes, con el email de cada usuario. */
async function listPendingRequests(client, clubId) {
  const { data, error } = await client
    .from('club_join_requests')
    .select('id, user_id, message, created_at')
    .eq('club_id', clubId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw codedError(error.message, 500);
  const out = [];
  for (const row of data || []) {
    let email = null;
    try {
      const { data: u } = await client.auth.admin.getUserById(row.user_id);
      email = u?.user?.email ?? null;
    } catch {
      email = null;
    }
    out.push({ ...row, email });
  }
  return out;
}

/**
 * Acepta (alta como miembro) o rechaza una solicitud pendiente.
 * @param {'approve'|'reject'} decision
 */
async function decideRequest(client, clubId, requestId, adminUserId, decision) {
  const { data: reqRow, error } = await client
    .from('club_join_requests')
    .select('id, user_id, status')
    .eq('id', requestId)
    .eq('club_id', clubId)
    .maybeSingle();
  if (error) throw codedError(error.message, 500);
  if (!reqRow || reqRow.status !== 'pending') throw codedError('Solicitud no encontrada', 404);

  if (decision === 'approve' && !(await isMember(client, clubId, reqRow.user_id))) {
    const { error: insErr } = await client
      .from('club_members')
      .insert({ club_id: clubId, user_id: reqRow.user_id, role: 'member' });
    if (insErr) throw codedError(insErr.message, 500);
  }

  const { error: upErr } = await client
    .from('club_join_requests')
    .update({
      status: decision === 'approve' ? 'approved' : 'rejected',
      decided_at: new Date().toISOString(),
      decided_by: adminUserId,
    })
    .eq('id', requestId);
  if (upErr) throw codedError(upErr.message, 500);
  return { status: decision === 'approve' ? 'approved' : 'rejected' };
}

module.exports = {
  JOIN_POLICIES,
  normalizeJoinPolicy,
  loadJoinPolicy,
  viewerMembership,
  joinOrRequest,
  cancelRequest,
  listPendingRequests,
  decideRequest,
};
