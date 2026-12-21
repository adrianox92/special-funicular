/**
 * Imagen «Para redes» de una competición, dibujada en un <canvas>.
 *
 * Dos formatos:
 *  - story: 1080×1920 (9:16), historias de Instagram / estados.
 *  - post:  1080×1350 (4:5), publicación del feed.
 *
 * El módulo no depende de React ni de i18n: recibe los textos ya traducidos en `labels`.
 */

export const SOCIAL_FORMATS = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1350 },
};

const C = {
  bgTop: '#15161f',
  bgBottom: '#06070a',
  red: '#e10600',
  redDark: '#8f0400',
  white: '#ffffff',
  text: '#f4f5f8',
  muted: '#9aa1b0',
  faint: 'rgba(255,255,255,0.08)',
  card: 'rgba(255,255,255,0.055)',
  cardBorder: 'rgba(255,255,255,0.10)',
  purple: '#b14cff',
};

const MEDALS = [
  { main: '#f7c948', dark: '#a87a10', text: '#1d1504' },
  { main: '#d9dee7', dark: '#7d8697', text: '#151820' },
  { main: '#e0915a', dark: '#8a4a1f', text: '#1f0f04' },
];

const FONT = '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

function font(weight, size, italic = false) {
  return `${italic ? 'italic ' : ''}${weight} ${Math.round(size)}px ${FONT}`;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function ellipsize(ctx, text, maxWidth) {
  const s = String(text ?? '');
  if (ctx.measureText(s).width <= maxWidth) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${s.slice(0, mid).trimEnd()}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${s.slice(0, lo).trimEnd()}…`;
}

/** Parte en líneas por palabras; la última línea se recorta con «…». */
function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (let i = 0; i < words.length; i += 1) {
    const candidate = current ? `${current} ${words[i]}` : words[i];
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        current = words.slice(i).join(' ');
        break;
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines).map((l) => ellipsize(ctx, l, maxWidth));
}

/** Mayor tamaño de letra (entre max y min) con el que el texto cabe en maxLines líneas sin recortar. */
function fitWrapped(ctx, text, maxWidth, maxLines, maxSize, minSize, weight = 900, italic = true) {
  for (let size = maxSize; size >= minSize; size -= 2) {
    ctx.font = font(weight, size, italic);
    const words = String(text ?? '').split(/\s+/).filter(Boolean);
    const longest = Math.max(0, ...words.map((w) => ctx.measureText(w).width));
    const lines = wrapLines(ctx, text, maxWidth, maxLines);
    const truncated = lines.some((l) => l.endsWith('…'));
    if (!truncated && longest <= maxWidth) return { size, lines };
  }
  ctx.font = font(weight, minSize, italic);
  return { size: minSize, lines: wrapLines(ctx, text, maxWidth, maxLines) };
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] || '?';
  const second = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return `${first}${second}`.toUpperCase();
}

function drawBackground(ctx, W, H) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, C.bgTop);
  g.addColorStop(1, C.bgBottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Resplandor rojo detrás del podio.
  const glow = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, W * 0.75);
  glow.addColorStop(0, 'rgba(225,6,0,0.22)');
  glow.addColorStop(1, 'rgba(225,6,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Franjas diagonales de velocidad (arriba a la derecha).
  ctx.save();
  ctx.translate(W, 0);
  ctx.rotate(Math.PI / 7);
  [
    { x: -330, w: 70, a: 0.95 },
    { x: -235, w: 34, a: 0.7 },
    { x: -175, w: 14, a: 0.5 },
  ].forEach((s) => {
    ctx.fillStyle = `rgba(225,6,0,${s.a})`;
    ctx.fillRect(s.x, -200, s.w, 620);
  });
  ctx.restore();

  // Bandera a cuadros que se desvanece (abajo a la izquierda).
  const cell = 26;
  const cols = 14;
  const rows = 6;
  const baseY = H - rows * cell;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if ((r + c) % 2 !== 0) continue;
      const fade = (1 - c / cols) * (r / rows);
      ctx.fillStyle = `rgba(255,255,255,${0.07 * fade})`;
      ctx.fillRect(c * cell, baseY + r * cell, cell, cell);
    }
  }
}

function drawPill(ctx, x, y, text, { bg = C.red, color = C.white, size = 26, padX = 22, h = 52 } = {}) {
  ctx.font = font(800, size, true);
  const w = ctx.measureText(text).width + padX * 2;
  ctx.save();
  ctx.fillStyle = bg;
  // Píldora inclinada (paralelogramo) al estilo de los rótulos de carreras.
  const skew = h * 0.28;
  ctx.beginPath();
  ctx.moveTo(x + skew, y);
  ctx.lineTo(x + w + skew, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + padX + skew / 2, y + h / 2 + 1);
  ctx.restore();
  return w + skew;
}

function formatGap(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  if (seconds >= 60) {
    const m = Math.floor(seconds / 60);
    const s = (seconds % 60).toFixed(3).padStart(6, '0');
    return `+${m}:${s}`;
  }
  return `+${seconds.toFixed(3)}s`;
}

function primaryStat(p, data, labels) {
  if (data.has_points) return `${p.points} ${labels.pointsShort}`;
  return p.total_time || '-';
}

function secondaryStat(p, data) {
  if (data.has_points) return p.total_time || null;
  return formatGap(p.gap_seconds);
}

function drawHeader(ctx, data, labels, logo, { W, M, isStory }) {
  let y = isStory ? 80 : 56;
  const logoH = isStory ? 74 : 60;
  if (logo && logo.width) {
    const logoW = (logo.width / logo.height) * logoH;
    ctx.drawImage(logo, M - 8, y, logoW, logoH);
  } else {
    ctx.font = font(900, 40, true);
    ctx.fillStyle = C.white;
    ctx.textBaseline = 'top';
    ctx.fillText('SLOT DATABASE', M, y + 12);
  }
  y += logoH + (isStory ? 52 : 34);

  drawPill(ctx, M, y, labels.results.toUpperCase(), { size: isStory ? 28 : 24, h: isStory ? 56 : 48 });
  y += (isStory ? 56 : 48) + (isStory ? 30 : 22);

  const { size, lines } = fitWrapped(
    ctx,
    String(data.competition.name || '').toUpperCase(),
    W - M * 2,
    isStory ? 3 : 2,
    isStory ? 92 : 80,
    isStory ? 56 : 46
  );
  ctx.font = font(900, size, true);
  ctx.fillStyle = C.white;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const lh = size * 1.02;
  lines.forEach((line, i) => ctx.fillText(line, M, y + i * lh));
  y += lines.length * lh + (isStory ? 26 : 18);

  const meta = [labels.date, data.competition.location || data.competition.circuit_name, labels.roundsText, labels.driversText]
    .filter(Boolean)
    .join('   ·   ');
  ctx.font = font(600, isStory ? 30 : 26);
  ctx.fillStyle = C.muted;
  ctx.fillText(ellipsize(ctx, meta, W - M * 2), M, y);
  y += isStory ? 30 : 26;

  return y;
}

function drawPodium(ctx, data, labels, { W, M, top, bottom, isStory }) {
  const podium = data.participants.slice(0, 3);
  const order = [1, 0, 2]; // 2º, 1º, 3º
  const gap = 22;
  const colW = (W - M * 2 - gap * 2) / 3;
  const totalH = bottom - top;
  const avatarR = isStory ? 54 : 44;
  // Altura que ocupa la ficha del ganador (corona + avatar + nombre + coche + datos); el resto es su bloque.
  const winnerStack = isStory ? 420 : 350;
  const first = Math.max(isStory ? 140 : 100, Math.min(isStory ? 360 : 230, totalH - winnerStack));
  const blockH = [first, Math.round(first * 0.74), Math.round(first * 0.56)];
  const nameSize = isStory ? 38 : 32;

  order.forEach((idx, col) => {
    const p = podium[idx];
    if (!p) return;
    const medal = MEDALS[idx];
    const x = M + col * (colW + gap);
    const bh = blockH[idx];
    const by = bottom - bh;

    // Bloque del podio.
    const bg = ctx.createLinearGradient(0, by, 0, bottom);
    bg.addColorStop(0, medal.main);
    bg.addColorStop(1, medal.dark);
    ctx.fillStyle = bg;
    roundRect(ctx, x, by, colW, bh, 18);
    ctx.save();
    ctx.clip();
    ctx.fill();
    // Brillo diagonal.
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.moveTo(x, by);
    ctx.lineTo(x + colW * 0.55, by);
    ctx.lineTo(x + colW * 0.25, by + bh);
    ctx.lineTo(x, by + bh);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Número grande.
    ctx.font = font(900, Math.min(bh * 0.72, isStory ? 170 : 120), true);
    ctx.fillStyle = medal.text;
    ctx.globalAlpha = 0.9;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(idx + 1), x + colW / 2, by + bh / 2 + 4);
    ctx.globalAlpha = 1;

    // Ficha del piloto encima del bloque, de abajo arriba.
    let cy = by - (isStory ? 26 : 18);
    const cx = x + colW / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    const secondary = secondaryStat(p, data);
    if (secondary) {
      ctx.font = font(600, isStory ? 26 : 22);
      ctx.fillStyle = C.muted;
      ctx.fillText(ellipsize(ctx, secondary, colW - 8), cx, cy);
      cy -= isStory ? 38 : 32;
    }

    ctx.font = font(900, isStory ? 44 : 36, true);
    ctx.fillStyle = idx === 0 ? medal.main : C.white;
    ctx.fillText(ellipsize(ctx, primaryStat(p, data, labels), colW - 8), cx, cy);
    cy -= isStory ? 50 : 42;

    if (p.vehicle_info) {
      ctx.font = font(500, isStory ? 25 : 21);
      ctx.fillStyle = C.muted;
      ctx.fillText(ellipsize(ctx, p.vehicle_info, colW - 8), cx, cy);
      cy -= isStory ? 40 : 34;
    }

    ctx.font = font(800, nameSize);
    const nameLines = wrapLines(ctx, p.driver_name, colW - 8, 2);
    ctx.fillStyle = C.white;
    for (let i = nameLines.length - 1; i >= 0; i -= 1) {
      ctx.fillText(nameLines[i], cx, cy);
      cy -= nameSize * 1.12;
    }

    // Avatar con iniciales y anillo del color de la medalla.
    const r = idx === 0 ? avatarR * 1.18 : avatarR;
    const ay = cy - r - (isStory ? 6 : 2);
    ctx.beginPath();
    ctx.arc(cx, ay, r + 7, 0, Math.PI * 2);
    ctx.fillStyle = medal.main;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, ay, r, 0, Math.PI * 2);
    ctx.fillStyle = '#1d1f2a';
    ctx.fill();
    ctx.font = font(900, r * 0.78, true);
    ctx.fillStyle = C.white;
    ctx.textBaseline = 'middle';
    ctx.fillText(initials(p.driver_name), cx, ay + 2);
    ctx.textBaseline = 'alphabetic';

    if (idx === 0) {
      // Corona sencilla sobre el ganador.
      const cw = r * 0.9;
      const chy = ay - r - 18;
      ctx.fillStyle = medal.main;
      ctx.beginPath();
      ctx.moveTo(cx - cw / 2, chy);
      ctx.lineTo(cx - cw / 2, chy - 30);
      ctx.lineTo(cx - cw / 4, chy - 14);
      ctx.lineTo(cx, chy - 38);
      ctx.lineTo(cx + cw / 4, chy - 14);
      ctx.lineTo(cx + cw / 2, chy - 30);
      ctx.lineTo(cx + cw / 2, chy);
      ctx.closePath();
      ctx.fill();
    }
  });
  return totalH;
}

function drawFastestLap(ctx, data, labels, { W, M, y, isStory }) {
  const fl = data.fastest_lap;
  if (!fl) return y;
  const h = isStory ? 120 : 96;
  const w = W - M * 2;
  ctx.fillStyle = C.card;
  roundRect(ctx, M, y, w, h, 20);
  ctx.fill();
  ctx.strokeStyle = 'rgba(177,76,255,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = C.purple;
  roundRect(ctx, M, y, 12, h, 6);
  ctx.fill();

  // Cronómetro.
  const ix = M + 62;
  const iy = y + h / 2 + 3;
  const ir = isStory ? 24 : 20;
  ctx.strokeStyle = C.purple;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(ix, iy, ir, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ix, iy);
  ctx.lineTo(ix + ir * 0.45, iy - ir * 0.55);
  ctx.stroke();
  ctx.fillStyle = C.purple;
  ctx.fillRect(ix - 7, iy - ir - 12, 14, 7);

  const tx = M + 112;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = font(800, isStory ? 24 : 20, true);
  ctx.fillStyle = C.purple;
  ctx.fillText(labels.fastestLap.toUpperCase(), tx, y + h / 2 - (isStory ? 10 : 8));

  ctx.font = font(900, isStory ? 52 : 42, true);
  const timeW = ctx.measureText(fl.time).width;
  ctx.textAlign = 'right';
  ctx.fillStyle = C.white;
  ctx.fillText(fl.time, M + w - 30, y + h / 2 + (isStory ? 18 : 15));

  ctx.textAlign = 'left';
  ctx.font = font(700, isStory ? 32 : 27);
  ctx.fillStyle = C.text;
  ctx.fillText(
    ellipsize(ctx, fl.driver_name, w - (tx - M) - timeW - 60),
    tx,
    y + h / 2 + (isStory ? 30 : 25)
  );
  return y + h;
}

function drawRows(ctx, rows, data, labels, { W, M, y, rowH, isStory }) {
  const w = W - M * 2;
  rows.forEach((p, i) => {
    const ry = y + i * rowH;
    if (i % 2 === 0) {
      ctx.fillStyle = C.card;
      roundRect(ctx, M, ry, w, rowH - 8, 14);
      ctx.fill();
    }
    const mid = ry + (rowH - 8) / 2;
    ctx.textBaseline = 'middle';

    ctx.font = font(900, isStory ? 38 : 32, true);
    ctx.fillStyle = C.red;
    ctx.textAlign = 'center';
    ctx.fillText(String(p.position), M + 46, mid + 1);

    const stat = primaryStat(p, data, labels);
    const sec = secondaryStat(p, data);
    ctx.textAlign = 'right';
    ctx.font = font(800, isStory ? 32 : 28, true);
    ctx.fillStyle = C.white;
    const statW = ctx.measureText(stat).width;
    const hasSub = Boolean(sec);
    ctx.fillText(stat, M + w - 26, hasSub ? mid - 13 : mid);
    let subW = 0;
    if (hasSub) {
      ctx.font = font(600, isStory ? 21 : 19);
      ctx.fillStyle = C.muted;
      subW = ctx.measureText(sec).width;
      ctx.fillText(sec, M + w - 26, mid + 19);
    }

    const nameX = M + 96;
    const nameMax = w - 96 - Math.max(statW, subW) - 56;
    ctx.textAlign = 'left';
    const hasVehicle = Boolean(p.vehicle_info);
    ctx.font = font(700, isStory ? 32 : 28);
    ctx.fillStyle = C.text;
    ctx.fillText(ellipsize(ctx, p.driver_name, nameMax), nameX, hasVehicle ? mid - 13 : mid);
    if (hasVehicle) {
      ctx.font = font(500, isStory ? 22 : 19);
      ctx.fillStyle = C.muted;
      ctx.fillText(ellipsize(ctx, p.vehicle_info, nameMax), nameX, mid + 19);
    }
  });
  ctx.textBaseline = 'alphabetic';
}

/** Logo del club arriba a la derecha, sobre una placa blanca para que se lea con cualquier logo. */
function drawClubLogo(ctx, img, { W, M, isStory }) {
  if (!img || !img.width || !img.height) return;
  const box = isStory ? 156 : 116;
  const pad = isStory ? 16 : 12;
  const x = W - M - box;
  const y = isStory ? 64 : 44;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, x, y, box, box, isStory ? 28 : 22);
  ctx.fill();
  ctx.restore();
  const inner = box - pad * 2;
  const scale = Math.min(inner / img.width, inner / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, x + (box - w) / 2, y + (box - h) / 2, w, h);
}

function drawFooter(ctx, data, labels, { W, H, M, isStory }) {
  const y = H - (isStory ? 92 : 62);
  ctx.fillStyle = C.red;
  ctx.fillRect(M, y - (isStory ? 34 : 26), 90, 6);
  ctx.textBaseline = 'middle';
  ctx.font = font(700, isStory ? 28 : 24);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.text;
  const left = data.club_name || labels.tagline;
  ctx.font = font(800, isStory ? 28 : 24, true);
  ctx.textAlign = 'right';
  ctx.fillStyle = C.white;
  const site = 'slotdatabase.es';
  const siteW = ctx.measureText(site).width;
  ctx.fillText(site, W - M, y);
  ctx.font = font(700, isStory ? 28 : 24);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.muted;
  ctx.fillText(ellipsize(ctx, left, W - M * 2 - siteW - 40), M, y);
  ctx.textBaseline = 'alphabetic';
}

/**
 * Dibuja la imagen en el canvas (le fija el tamaño del formato).
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} data — respuesta de /export/social-data
 * @param {object} options
 * @param {'story'|'post'} options.format
 * @param {object} options.labels — textos traducidos: results, fastestLap, pointsShort, tagline,
 *   date, roundsText, driversText
 * @param {HTMLImageElement|null} [options.logo]
 * @param {HTMLImageElement|null} [options.clubLogo] — logo del club (arriba a la derecha)
 */
export function drawCompetitionSocialImage(canvas, data, { format = 'story', labels, logo = null, clubLogo = null }) {
  const { width: W, height: H } = SOCIAL_FORMATS[format] || SOCIAL_FORMATS.story;
  const isStory = format === 'story';
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const M = isStory ? 72 : 60;

  drawBackground(ctx, W, H);
  drawClubLogo(ctx, clubLogo, { W, M, isStory });
  const headerBottom = drawHeader(ctx, data, labels, logo, { W, M, isStory });

  const footerTop = H - (isStory ? 150 : 104);
  const rest = data.participants.slice(3);
  const rowH = isStory ? 84 : 74;
  const flGap = isStory ? 30 : 18;
  const flH = data.fastest_lap ? (isStory ? 120 : 96) : 0;
  const podiumGap = isStory ? 36 : 22;
  const contentTop = headerBottom + (isStory ? 40 : 24);
  const available = footerTop - contentTop - podiumGap - (flH ? flH + flGap : 0);

  // El podio cede altura para que quepan unas cuantas filas (6 en historia, 2 en publicación)
  // y crece cuando hay pocos pilotos; lo que sobre se reparte arriba y abajo.
  const [minPodium, maxPodium] = isStory ? [560, 860] : [440, 600];
  const wantedRows = Math.min(rest.length, isStory ? 6 : 2);
  const podiumH = Math.max(minPodium, Math.min(maxPodium, available - wantedRows * rowH));
  const fit = Math.max(0, Math.floor((available - podiumH) / rowH));
  const rows = rest.slice(0, fit);
  const used = podiumH + podiumGap + (flH ? flH + flGap : 0) + rows.length * rowH;
  const offset = Math.max(0, Math.round((footerTop - contentTop - used) / 2));

  const podiumTop = contentTop + offset;
  const podiumBottom = podiumTop + podiumH;
  const afterPodium = podiumBottom + podiumGap;
  const rowsTop = afterPodium + (flH ? flH + flGap : 0);

  drawPodium(ctx, data, labels, { W, M, top: podiumTop, bottom: podiumBottom, isStory });
  drawFastestLap(ctx, data, labels, { W, M, y: afterPodium, isStory });
  drawRows(ctx, rows, data, labels, { W, M, y: rowsTop, rowH, isStory });
  drawFooter(ctx, data, labels, { W, H, M, isStory });
  return canvas;
}

/** Carga una imagen (por defecto el logo de la cabecera, versión para fondo oscuro). Nunca rechaza. */
export function loadSocialLogo(src = '/logo-hero-dark.png') {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo generar la imagen'))), 'image/png');
  });
}
