/**
 * Fecha, hora y lugar del evento de una competición.
 * Los tres campos son opcionales y solo se escriben si vienen en el body,
 * para no romper instalaciones donde aún no se ha aplicado la migración.
 */

const LOCATION_MAX = 500;

function parseTime(val) {
  if (val == null || val === '') return { value: null };
  const m = String(val).trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!m) return { error: 'Formato de hora inválido (HH:mm)' };
  return { value: `${m[1].padStart(2, '0')}:${m[2]}:${(m[3] || '00').padStart(2, '0')}` };
}

function parseDate(val) {
  if (val == null || val === '') return { value: null };
  const s = String(val).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: 'Fecha del evento inválida (AAAA-MM-DD)' };
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return { error: 'Fecha del evento inválida (AAAA-MM-DD)' };
  }
  return { value: s };
}

/**
 * Lee event_date / start_time / location del body.
 * @param {object} body
 * @param {{ event_date?: string|null, start_time?: string|null }} [existing] valores actuales (PUT)
 * @returns {{ fields: object, error?: string }}
 */
function parseEventInfo(body, existing = {}) {
  const fields = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body || {}, k);

  if (has('event_date')) {
    const r = parseDate(body.event_date);
    if (r.error) return { fields, error: r.error };
    fields.event_date = r.value;
  }
  if (has('start_time')) {
    const r = parseTime(body.start_time);
    if (r.error) return { fields, error: r.error };
    fields.start_time = r.value;
  }
  if (has('location')) {
    const loc = body.location == null ? '' : String(body.location).trim();
    if (loc.length > LOCATION_MAX) {
      return { fields, error: `El lugar no puede superar ${LOCATION_MAX} caracteres` };
    }
    fields.location = loc || null;
  }

  const nextDate = has('event_date') ? fields.event_date : existing.event_date ?? null;
  if (!nextDate && has('event_date') && !has('start_time') && existing.start_time) {
    // Quitar la fecha también quita la hora guardada.
    fields.start_time = null;
  }
  const nextTime = 'start_time' in fields ? fields.start_time : existing.start_time ?? null;
  if (nextTime && !nextDate) {
    return { fields, error: 'La hora del evento requiere una fecha' };
  }
  return { fields };
}

/**
 * Mantiene un evento del calendario del club enlazado a la competición
 * (categoría "competition"). Crea el evento si no hay ninguno enlazado y
 * actualiza el primero si ya existe. Si la competición se queda sin fecha,
 * no borra nada: el evento puede tener información añadida a mano.
 * Nunca lanza: devuelve el error como texto para registrarlo.
 * @returns {Promise<string|null>}
 */
async function syncClubCalendarEvent(client, competition, userId) {
  try {
    if (!competition?.club_id || !competition?.event_date) return null;
    const { data: existing, error: selErr } = await client
      .from('club_events')
      .select('id')
      .eq('club_id', competition.club_id)
      .eq('competition_id', competition.id)
      .order('created_at', { ascending: true })
      .limit(1);
    if (selErr) return selErr.message;

    const patch = {
      title: competition.name,
      event_date: competition.event_date,
      start_time: competition.start_time || null,
      location: competition.location || null,
    };

    if (existing && existing.length > 0) {
      const { error } = await client.from('club_events').update(patch).eq('id', existing[0].id);
      return error ? error.message : null;
    }
    const { error } = await client.from('club_events').insert({
      ...patch,
      club_id: competition.club_id,
      user_id: userId,
      competition_id: competition.id,
      event_category: 'competition',
    });
    return error ? error.message : null;
  } catch (e) {
    return e.message;
  }
}

/**
 * Lee fecha/hora/lugar sin romper si la migración aún no está aplicada.
 * @returns {Promise<{ event_date: string|null, start_time: string|null, location: string|null }>}
 */
async function loadEventInfo(client, competitionId) {
  const empty = { event_date: null, start_time: null, location: null };
  try {
    const { data, error } = await client
      .from('competitions')
      .select('event_date, start_time, location')
      .eq('id', competitionId)
      .maybeSingle();
    if (error || !data) return empty;
    return {
      event_date: data.event_date ?? null,
      start_time: data.start_time ?? null,
      location: data.location ?? null,
    };
  } catch {
    return empty;
  }
}

module.exports = { parseEventInfo, syncClubCalendarEvent, loadEventInfo, LOCATION_MAX };
