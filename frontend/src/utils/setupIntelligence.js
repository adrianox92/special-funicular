/**
 * Heurísticas Setup Intelligence v1: correlación cambios de componente ↔ tiempos.
 */

const timeToSeconds = (val) => {
  if (val == null || val === '') return null;
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  const str = String(val).trim();
  const m = str.match(/^(\d{1,2}):(\d{2})\.(\d{1,3})$/);
  if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + parseInt(m[3].padStart(3, '0'), 10) / 1000;
  const n = parseFloat(str.replace(',', '.'));
  return Number.isNaN(n) ? null : n;
};

const formatTime = (seconds) => {
  if (seconds == null || Number.isNaN(seconds)) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(3);
  return `${String(mins).padStart(2, '0')}:${secs.padStart(6, '0')}`;
};

const laneKey = (t) => `${t.circuit_id || t.circuit || ''}::${t.lane}`;

const aggregateBestByLane = (sessions) => {
  const map = {};
  sessions.forEach((t) => {
    if (t.lane == null || String(t.lane).trim() === '') return;
    const k = laneKey(t);
    const sec = t.best_lap_timestamp ?? timeToSeconds(t.best_lap_time);
    if (sec == null || Number.isNaN(sec)) return;
    if (!map[k] || sec < map[k].bestSec) {
      map[k] = {
        lane: t.lane,
        circuit: t.circuit || t.circuits?.name || '—',
        bestSec: sec,
      };
    }
  });
  return map;
};

/**
 * @param {Array<{ label: string; keyDiffs: string[]; sessions: object[] }>} configGroups — orden cronológico
 * @returns {Array<{ change: string; lane: string; circuit: string; deltaSec: number; before: string; after: string; direction: 'improved'|'worsened'|'neutral' }>}
 */
export function computeSetupChangeInsights(configGroups) {
  if (!Array.isArray(configGroups) || configGroups.length < 2) return [];
  const insights = [];

  for (let i = 1; i < configGroups.length; i++) {
    const prev = configGroups[i - 1];
    const curr = configGroups[i];
    const changeSummary = (curr.keyDiffs || []).join('; ') || curr.label;
    const prevByLane = aggregateBestByLane(prev.sessions || []);
    const currByLane = aggregateBestByLane(curr.sessions || []);

    Object.keys(currByLane).forEach((k) => {
      if (!prevByLane[k]) return;
      const delta = currByLane[k].bestSec - prevByLane[k].bestSec;
      if (Math.abs(delta) < 0.02) {
        insights.push({
          change: changeSummary,
          lane: String(currByLane[k].lane),
          circuit: currByLane[k].circuit,
          deltaSec: delta,
          before: formatTime(prevByLane[k].bestSec),
          after: formatTime(currByLane[k].bestSec),
          direction: 'neutral',
        });
        return;
      }
      insights.push({
        change: changeSummary,
        lane: String(currByLane[k].lane),
        circuit: currByLane[k].circuit,
        deltaSec: Math.abs(delta),
        before: formatTime(prevByLane[k].bestSec),
        after: formatTime(currByLane[k].bestSec),
        direction: delta < 0 ? 'improved' : 'worsened',
      });
    });
  }

  return insights.sort((a, b) => b.deltaSec - a.deltaSec).slice(0, 8);
}

/**
 * Objetivo de vuelta guiado según PB y consistencia media.
 * @param {{ best_lap_seconds?: number|null; consistency_score?: number|null; average_lap_seconds?: number|null }} baseline
 */
export function computeSuggestedTrainingTarget(baseline) {
  const pb = baseline?.best_lap_seconds;
  if (pb == null || !Number.isFinite(pb)) return null;

  const consistency = baseline?.consistency_score;
  let delta = 0.2;
  if (consistency != null && Number.isFinite(Number(consistency))) {
    const c = Number(consistency);
    if (c >= 90) delta = 0.1;
    else if (c >= 80) delta = 0.15;
    else if (c >= 65) delta = 0.2;
    else delta = 0.25;
  } else if (baseline?.average_lap_seconds != null) {
    const avg = Number(baseline.average_lap_seconds);
    if (Number.isFinite(avg) && avg - pb > 0.4) delta = 0.25;
  }

  const targetSeconds = Math.max(0, pb - delta);
  return { targetSeconds, deltaSeconds: delta, consistency: consistency ?? null };
}

const parseSnapshot = (snapshot) => {
  if (!snapshot) return [];
  try {
    return typeof snapshot === 'string' ? JSON.parse(snapshot) : snapshot;
  } catch {
    return [];
  }
};

const snapshotFingerprint = (snapshot) => {
  const specs = parseSnapshot(snapshot);
  if (!Array.isArray(specs) || specs.length === 0) return null;
  const sorted = [...specs].sort((a, b) => String(a.component_type).localeCompare(String(b.component_type)));
  return JSON.stringify(sorted.map((c) => ({
    component_type: c.component_type,
    element: c.element,
    teeth: c.teeth,
    rpm: c.rpm,
  })));
};

const componentDiffs = (prevSnap, currSnap) => {
  const prev = parseSnapshot(prevSnap);
  const curr = parseSnapshot(currSnap);
  const prevByType = {};
  const currByType = {};
  prev.forEach((c) => {
    const t = c.component_type || 'other';
    if (!prevByType[t]) prevByType[t] = [];
    prevByType[t].push(c);
  });
  curr.forEach((c) => {
    const t = c.component_type || 'other';
    if (!currByType[t]) currByType[t] = [];
    currByType[t].push(c);
  });
  const types = new Set([...Object.keys(prevByType), ...Object.keys(currByType)]);
  const diffs = [];
  types.forEach((type) => {
    const pStr = (prevByType[type] || []).map((x) => `${x.element}|${x.teeth}|${x.rpm}`).sort().join(';');
    const cStr = (currByType[type] || []).map((x) => `${x.element}|${x.teeth}|${x.rpm}`).sort().join(';');
    if (pStr !== cStr) diffs.push({ component_type: type, summary: `${type}: ${pStr || '—'} → ${cStr || '—'}` });
  });
  return diffs;
};

const laneKeyFromTiming = (t) => `${t.circuit_id || t.circuit || ''}::${t.lane}`;

/**
 * Ranking histórico de impacto por component_type (transiciones consecutivas).
 * @param {object[]} timings — con setup_snapshot, orden cronológico irrelevante (se ordena)
 */
export function computeComponentImpactRankings(timings = [], opts = {}) {
  const minTransitions = opts.minTransitions ?? 3;
  const withSnap = (timings || []).filter((t) => t.setup_snapshot);
  if (withSnap.length < 2) return [];

  const sorted = [...withSnap].sort((a, b) => new Date(a.timing_date) - new Date(b.timing_date));
  const accum = {};

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const fpPrev = snapshotFingerprint(prev.setup_snapshot);
    const fpCurr = snapshotFingerprint(curr.setup_snapshot);
    if (!fpPrev || !fpCurr || fpPrev === fpCurr) continue;

    const prevSec = prev.best_lap_timestamp ?? timeToSeconds(prev.best_lap_time);
    const currSec = curr.best_lap_timestamp ?? timeToSeconds(curr.best_lap_time);
    if (prevSec == null || currSec == null) continue;
    if (String(prev.lane ?? '') !== String(curr.lane ?? '')) continue;
    if (laneKeyFromTiming(prev) !== laneKeyFromTiming(curr)) continue;

    const delta = currSec - prevSec;
    const diffs = componentDiffs(prev.setup_snapshot, curr.setup_snapshot);
    diffs.forEach((d) => {
      if (!accum[d.component_type]) {
        accum[d.component_type] = { component_type: d.component_type, totalDelta: 0, count: 0, evidence: [] };
      }
      accum[d.component_type].totalDelta += delta;
      accum[d.component_type].count += 1;
      accum[d.component_type].evidence.push({
        timingDate: curr.timing_date,
        lane: curr.lane,
        deltaSec: delta,
        summary: d.summary,
      });
    });
  }

  return Object.values(accum)
    .filter((r) => r.count >= minTransitions)
    .map((r) => ({
      ...r,
      avgDeltaSec: r.totalDelta / r.count,
    }))
    .sort((a, b) => a.avgDeltaSec - b.avgDeltaSec);
}

/**
 * Configs estancadas: ≥ minSessions sin mejora PB > threshold en minDays.
 */
export function detectStagnantConfigs(configGroups = [], opts = {}) {
  const minSessions = opts.minSessions ?? 3;
  const minDays = opts.minDays ?? 30;
  const pbThreshold = opts.pbThreshold ?? 0.02;
  const stagnant = [];

  (configGroups || []).forEach((cg) => {
    const sessions = cg.sessions || cg.timings || [];
    if (sessions.length < minSessions) return;
    const sorted = [...sessions].sort((a, b) => new Date(a.timing_date) - new Date(b.timing_date));
    const firstDate = new Date(sorted[0].timing_date);
    const lastDate = new Date(sorted[sorted.length - 1].timing_date);
    const spanDays = (lastDate - firstDate) / (86400000);
    if (spanDays < minDays) return;

    const bestLaps = sorted
      .map((s) => s.best_lap_timestamp ?? timeToSeconds(s.best_lap_time))
      .filter((v) => v != null);
    if (bestLaps.length < 2) return;
    const firstBest = bestLaps[0];
    const overallBest = Math.min(...bestLaps);
    if (firstBest - overallBest < pbThreshold) {
      stagnant.push({
        label: cg.label,
        sessionCount: sessions.length,
        spanDays: Math.round(spanDays),
        pbImprovementSec: firstBest - overallBest,
        lastDate: sorted[sorted.length - 1].timing_date,
      });
    }
  });

  return stagnant;
}

/**
 * Plantillas i18n para sugerencias accionables.
 */
export function buildSetupSuggestions(rankings = [], stagnant = []) {
  const suggestions = [];

  rankings.slice(0, 5).forEach((r) => {
    if (r.avgDeltaSec < -0.02) {
      suggestions.push({
        type: 'component_positive',
        key: 'analysis.suggestComponentImprove',
        params: {
          component: r.component_type,
          delta: Math.abs(r.avgDeltaSec).toFixed(3),
          sessions: r.count,
        },
      });
    } else if (r.avgDeltaSec > 0.02) {
      suggestions.push({
        type: 'component_negative',
        key: 'analysis.suggestComponentRevert',
        params: {
          component: r.component_type,
          delta: r.avgDeltaSec.toFixed(3),
          sessions: r.count,
        },
      });
    }
  });

  stagnant.slice(0, 3).forEach((s) => {
    suggestions.push({
      type: 'stagnant',
      key: 'analysis.suggestStagnant',
      params: {
        config: s.label,
        sessions: s.sessionCount,
        days: s.spanDays,
      },
    });
  });

  return suggestions;
}

export { formatTime as formatSetupInsightTime };

/* ------------------------------------------------------------------ */
/* Impacto de cada cambio de reglaje por circuito y carril             */
/* ------------------------------------------------------------------ */

/** Campos del componente que definen el reglaje (ignora ids, fechas, precios…). */
const SETUP_FIELDS = ['element', 'manufacturer', 'size', 'teeth', 'rpm', 'material'];

const componentKey = (c) => SETUP_FIELDS.map((f) => String(c?.[f] ?? '')).join('|');

const setupFingerprint = (specs) => {
  if (!Array.isArray(specs) || specs.length === 0) return null;
  return specs
    .map((c) => `${c.component_type || 'other'}#${componentKey(c)}`)
    .sort()
    .join(';');
};

const pickSetupFields = (c) => {
  const out = {};
  SETUP_FIELDS.forEach((f) => {
    if (c?.[f] != null && c[f] !== '') out[f] = c[f];
  });
  return out;
};

/**
 * Diferencias estructuradas entre dos snapshots, agrupadas por component_type.
 * @returns {Array<{ component_type: string; before: object[]; after: object[] }>}
 */
export function diffSetupSnapshots(prevSnap, currSnap) {
  const group = (specs) => {
    const map = {};
    (Array.isArray(specs) ? specs : []).forEach((c) => {
      const type = c?.component_type || 'other';
      if (!map[type]) map[type] = [];
      map[type].push(c);
    });
    return map;
  };
  const prev = group(parseSnapshot(prevSnap));
  const curr = group(parseSnapshot(currSnap));
  const types = [...new Set([...Object.keys(prev), ...Object.keys(curr)])].sort();
  const diffs = [];
  types.forEach((type) => {
    const p = prev[type] || [];
    const c = curr[type] || [];
    const pKey = p.map(componentKey).sort().join(';');
    const cKey = c.map(componentKey).sort().join(';');
    if (pKey !== cKey) {
      diffs.push({
        component_type: type,
        before: p.map(pickSetupFields),
        after: c.map(pickSetupFields),
      });
    }
  });
  return diffs;
}

/**
 * Resumen legible de un cambio de reglaje: solo lo que se añadió, quitó o sustituyó.
 * Las piezas que solo cambian de categoría (p. ej. llanta ↔ neumático mal clasificados)
 * se separan en `moved` porque físicamente no son un cambio.
 *
 * @returns {{ items: Array<{ kind: 'replaced'|'added'|'removed'; component_type: string; from?: object; to?: object }>;
 *             moved: Array<{ from_type: string; to_type: string; item: object }> }}
 */
export function summarizeSetupChange(prevSnap, currSnap) {
  const removed = [];
  const added = [];
  diffSetupSnapshots(prevSnap, currSnap).forEach((d) => {
    const before = d.before.map((c) => ({ c, key: componentKey(c) }));
    const after = d.after.map((c) => ({ c, key: componentKey(c) }));
    const remaining = [...after];
    before.forEach((b) => {
      const idx = remaining.findIndex((a) => a.key === b.key);
      if (idx >= 0) remaining.splice(idx, 1);
      else removed.push({ type: d.component_type, ...b });
    });
    remaining.forEach((a) => added.push({ type: d.component_type, ...a }));
  });

  const moved = [];
  for (let i = removed.length - 1; i >= 0; i--) {
    const r = removed[i];
    const idx = added.findIndex((a) => a.key === r.key && a.type !== r.type);
    if (idx >= 0) {
      moved.push({ from_type: r.type, to_type: added[idx].type, item: r.c });
      added.splice(idx, 1);
      removed.splice(i, 1);
    }
  }
  moved.reverse();

  const items = [];
  const types = [...new Set([...removed.map((r) => r.type), ...added.map((a) => a.type)])].sort();
  types.forEach((type) => {
    const rs = removed.filter((r) => r.type === type).sort((a, b) => a.key.localeCompare(b.key));
    const as = added.filter((a) => a.type === type).sort((a, b) => a.key.localeCompare(b.key));
    const n = Math.min(rs.length, as.length);
    for (let i = 0; i < n; i++) items.push({ kind: 'replaced', component_type: type, from: rs[i].c, to: as[i].c });
    rs.slice(n).forEach((r) => items.push({ kind: 'removed', component_type: type, from: r.c }));
    as.slice(n).forEach((a) => items.push({ kind: 'added', component_type: type, to: a.c }));
  });

  return { items, moved };
}

const bestLapSeconds = (t) => {
  const v = t?.best_lap_timestamp ?? timeToSeconds(t?.best_lap_time);
  return v != null && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null;
};

const chronological = (a, b) => {
  const d = new Date(a.timing_date) - new Date(b.timing_date);
  if (d !== 0 && !Number.isNaN(d)) return d;
  const c = new Date(a.created_at || 0) - new Date(b.created_at || 0);
  if (c !== 0 && !Number.isNaN(c)) return c;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
};

/**
 * Para cada circuito + carril, recorre las sesiones en orden cronológico, las agrupa en
 * "tandas" consecutivas con el mismo reglaje y compara la mejor vuelta de cada tanda con
 * la de la tanda anterior en ese mismo circuito y carril.
 *
 * Supuestos (v1):
 * - Se compara la mejor vuelta (mínimo) de cada tanda, no la media.
 * - |Δ| < neutralThreshold (0,02 s por defecto) se considera sin cambio.
 * - Sesiones sin carril, sin snapshot o sin mejor vuelta se ignoran.
 * - No se controla nada más (pista, piloto, temperatura…): es correlación, no causa.
 *
 * @param {object[]} timings
 * @param {{ neutralThreshold?: number }} [opts]
 * @returns {Array<{
 *   key: string; circuitId: string|null; circuitLabel: string; lane: string;
 *   sessionCount: number; bestSec: number|null; changes: object[]; bestChange: object|null;
 * }>}
 */
export function computeLaneChangeImpact(timings = [], opts = {}) {
  const neutral = opts.neutralThreshold ?? 0.02;
  const groups = {};

  (timings || []).forEach((t) => {
    if (t?.lane == null || String(t.lane).trim() === '') return;
    const specs = parseSnapshot(t.setup_snapshot);
    const fp = setupFingerprint(specs);
    const sec = bestLapSeconds(t);
    if (!fp || sec == null) return;
    const circuitId = t.circuit_id || null;
    const circuitLabel = t.circuits?.name || t.circuit || '—';
    const key = `${circuitId || circuitLabel}::${String(t.lane).trim()}`;
    if (!groups[key]) {
      groups[key] = { key, circuitId, circuitLabel, lane: String(t.lane).trim(), sessions: [] };
    }
    groups[key].sessions.push({ timing: t, fp, sec });
  });

  return Object.values(groups)
    .map((g) => {
      g.sessions.sort((a, b) => chronological(a.timing, b.timing));
      const stints = [];
      g.sessions.forEach((s) => {
        const last = stints[stints.length - 1];
        if (last && last.fp === s.fp) {
          last.sessions.push(s);
          last.bestSec = Math.min(last.bestSec, s.sec);
          last.lastDate = s.timing.timing_date;
        } else {
          stints.push({
            fp: s.fp,
            snapshot: s.timing.setup_snapshot,
            sessions: [s],
            bestSec: s.sec,
            firstDate: s.timing.timing_date,
            lastDate: s.timing.timing_date,
          });
        }
      });

      const changes = [];
      for (let i = 1; i < stints.length; i++) {
        const prev = stints[i - 1];
        const curr = stints[i];
        const delta = curr.bestSec - prev.bestSec;
        let direction = 'neutral';
        if (delta <= -neutral) direction = 'improved';
        else if (delta >= neutral) direction = 'worsened';
        changes.push({
          date: curr.firstDate,
          diffs: diffSetupSnapshots(prev.snapshot, curr.snapshot),
          summary: summarizeSetupChange(prev.snapshot, curr.snapshot),
          beforeSec: prev.bestSec,
          afterSec: curr.bestSec,
          deltaSec: delta,
          direction,
          beforeSessions: prev.sessions.length,
          afterSessions: curr.sessions.length,
        });
      }

      const improved = changes.filter((c) => c.direction === 'improved');
      const bestChange = improved.length
        ? improved.reduce((best, c) => (c.deltaSec < best.deltaSec ? c : best))
        : null;

      return {
        key: g.key,
        circuitId: g.circuitId,
        circuitLabel: g.circuitLabel,
        lane: g.lane,
        sessionCount: g.sessions.length,
        bestSec: g.sessions.length ? Math.min(...g.sessions.map((s) => s.sec)) : null,
        changes,
        bestChange,
      };
    })
    .sort((a, b) => {
      const c = String(a.circuitLabel).localeCompare(String(b.circuitLabel));
      if (c !== 0) return c;
      return String(a.lane).localeCompare(String(b.lane), undefined, { numeric: true });
    });
}

/**
 * Reagrupa el resultado de computeLaneChangeImpact por circuito y, dentro de cada circuito,
 * por cambio de reglaje (misma fecha y mismo cambio), con el resultado de cada carril.
 */
export function groupLaneImpactByCircuit(lanes = []) {
  const circuits = new Map();
  (lanes || []).forEach((lane) => {
    if (!lane.changes?.length) return;
    const cKey = lane.circuitId || lane.circuitLabel;
    if (!circuits.has(cKey)) {
      circuits.set(cKey, { key: cKey, circuitLabel: lane.circuitLabel, events: new Map(), lanes: [] });
    }
    const circuit = circuits.get(cKey);
    circuit.lanes.push({ lane: lane.lane, bestSec: lane.bestSec, sessionCount: lane.sessionCount });
    lane.changes.forEach((change) => {
      const sig = `${change.date}::${JSON.stringify(change.summary?.items ?? change.diffs)}`;
      if (!circuit.events.has(sig)) {
        circuit.events.set(sig, { key: sig, date: change.date, summary: change.summary, diffs: change.diffs, results: [] });
      }
      circuit.events.get(sig).results.push({ lane: lane.lane, ...change });
    });
  });

  const byLane = (a, b) => String(a.lane).localeCompare(String(b.lane), undefined, { numeric: true });
  return [...circuits.values()]
    .map((c) => {
      const events = [...c.events.values()]
        .map((e) => ({ ...e, results: e.results.sort(byLane) }))
        .sort((a, b) => new Date(b.date) - new Date(a.date));
      let best = null;
      events.forEach((e) => e.results.forEach((r) => {
        if (r.direction === 'improved' && (!best || r.deltaSec < best.result.deltaSec)) best = { event: e, result: r };
      }));
      return { key: c.key, circuitLabel: c.circuitLabel, lanes: c.lanes.sort(byLane), events, best };
    })
    .sort((a, b) => String(a.circuitLabel).localeCompare(String(b.circuitLabel)));
}
