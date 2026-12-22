/**
 * Ficha técnica del coche en PDF, con el mismo estilo que la web:
 * fondo blanco, tarjetas con borde fino, tipografía Inter y tonos neutros.
 */
const path = require('path');
const PDFDocument = require('pdfkit');
const axios = require('axios');
const sharp = require('sharp');
const { modificationLineTotal } = require('../../lib/componentPricing');

const ASSETS = path.join(__dirname, '../../assets');
const LOGO = path.join(ASSETS, 'logo-pdf.png');
const FONT_FILES = {
  regular: path.join(ASSETS, 'fonts/Inter-Regular.ttf'),
  semibold: path.join(ASSETS, 'fonts/Inter-SemiBold.ttf'),
  bold: path.join(ASSETS, 'fonts/Inter-Bold.ttf'),
};

/** Equivalentes en hex de las variables del tema claro (frontend/src/index.css). */
const THEME = {
  foreground: '#0a0a0a',
  muted: '#f5f5f5',
  mutedForeground: '#737373',
  border: '#e5e5e5',
  primary: '#171717',
  primaryForeground: '#fafafa',
};

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 40;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;
const CONTENT_TOP = 72;
const CONTENT_BOTTOM = PAGE.height - 54;
const RADIUS = 7;
const CARD_PADDING = 14;
const EMPTY = '—';

const COMPONENT_TYPE_LABELS = {
  pinion: 'Piñón',
  crown: 'Corona',
  front_wheel: 'Neumático delantero',
  rear_wheel: 'Neumático trasero',
  front_rim: 'Llanta delantera',
  rear_rim: 'Llanta trasera',
  axle: 'Ejes',
  front_axle: 'Ejes',
  rear_axle: 'Ejes',
  chassis: 'Chasis',
  guide: 'Guía',
  motor: 'Motor',
  trencillas: 'Trencillas',
  tornillos: 'Tornillos',
  stoppers: 'Stoppers',
  topes_y_centradores: 'Topes y centradores',
  cojinetes: 'Cojinetes',
  other: 'Otros',
};

const MOTOR_POSITION_LABELS = {
  inline: 'En línea',
  angular: 'Angular',
  transverse: 'Transversal',
};

const SYSTEM_LABELS = { analog: 'Analógico', digital: 'Digital' };
const RIM_LABELS = { plastic: 'Plástico', aluminum: 'Aluminio', magnesium: 'Magnesio' };

/** Texto limpio o null; en BD hay valores guardados como la cadena "null". */
function cleanText(value) {
  if (value == null) return null;
  const s = String(value).trim();
  return s === '' || s === 'null' || s === 'undefined' ? null : s;
}

function toNumber(value) {
  const s = cleanText(value);
  if (s == null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function formatNumber(value, decimals = 2) {
  return value.toLocaleString('es-ES', { maximumFractionDigits: decimals });
}

function formatPrice(value) {
  const n = toNumber(value);
  if (n == null) return EMPTY;
  return n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
}

function formatDistance(meters) {
  const m = toNumber(meters);
  if (m == null) return EMPTY;
  return m < 1000 ? `${formatNumber(m, 1)} m` : `${formatNumber(m / 1000)} km`;
}

function formatPurchaseDate(value) {
  if (!cleanText(value)) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('es-ES', { timeZone: 'UTC' });
}

function withUnit(value, unit) {
  const n = toNumber(value);
  return n == null ? null : `${formatNumber(n)} ${unit}`;
}

function yesNo(value) {
  if (value === true) return 'Sí';
  if (value === false) return 'No';
  return null;
}

function labelFrom(map, value) {
  const s = cleanText(value);
  return s == null ? null : map[s.toLowerCase()] || s;
}

/** Datos del propio coche. Solo se devuelven los que están rellenos. */
function vehicleFacts(vehicle) {
  const scale = cleanText(vehicle.scale_factor);
  const scaleLabel = scale ? `1:${scale}` : cleanText(vehicle.spec_scale);
  const unit = vehicle.limited_edition ? toNumber(vehicle.limited_edition_unit_number) : null;
  const total = toNumber(vehicle.catalog_limited_edition_total);
  let limitedEdition = null;
  if (vehicle.limited_edition) {
    if (unit != null) limitedEdition = total > 0 ? `N.º ${unit} de ${total}` : `N.º ${unit}`;
    else limitedEdition = total > 0 ? `${total} unidades` : 'Sí';
  }
  return [
    ['Tipo', cleanText(vehicle.type)],
    ['Escala', scaleLabel],
    ['Tracción', cleanText(vehicle.traction)],
    ['Posición del motor', labelFrom(MOTOR_POSITION_LABELS, vehicle.motor_position)],
    ['Dorsal', cleanText(vehicle.dorsal)],
    ['Edición limitada', limitedEdition],
    ['Fecha de compra', formatPurchaseDate(vehicle.purchase_date)],
    ['Lugar de compra', cleanText(vehicle.purchase_place)],
  ].filter(([, value]) => value != null);
}

/** Ficha técnica (columnas spec_*), con las mismas etiquetas que la web. */
function technicalFacts(vehicle) {
  const frontAxle = vehicle.spec_front_axle_length_mm ?? vehicle.spec_front_track_mm;
  const rearAxle = vehicle.spec_rear_axle_length_mm ?? vehicle.spec_rear_track_mm;
  return [
    ['Carrocería', cleanText(vehicle.spec_body)],
    ['Color', cleanText(vehicle.spec_color)],
    ['Sistema', labelFrom(SYSTEM_LABELS, vehicle.spec_system)],
    ['Peso', withUnit(vehicle.spec_weight_g, 'g')],
    ['Longitud', withUnit(vehicle.spec_length_mm, 'mm')],
    ['Altura', withUnit(vehicle.spec_height_mm, 'mm')],
    ['Distancia entre ejes', withUnit(vehicle.spec_wheelbase_mm, 'mm')],
    ['Eje delantero', withUnit(frontAxle, 'mm')],
    ['Eje trasero', withUnit(rearAxle, 'mm')],
    ['Motor', cleanText(vehicle.spec_motor)],
    ['Piñón / corona', cleanText(vehicle.spec_pinion_gear)],
    ['Imán', yesNo(vehicle.spec_magnet)],
    ['Ruedas delanteras', cleanText(vehicle.spec_front_wheels)],
    ['Ruedas traseras', cleanText(vehicle.spec_rear_wheels)],
    ['Llanta delantera', labelFrom(RIM_LABELS, vehicle.spec_front_rim)],
    ['Llanta trasera', labelFrom(RIM_LABELS, vehicle.spec_rear_rim)],
    ['Diámetro llanta delantera', withUnit(vehicle.spec_front_rim_diameter_mm, 'mm')],
    ['Diámetro llanta trasera', withUnit(vehicle.spec_rear_rim_diameter_mm, 'mm')],
    ['Luces delanteras', vehicle.spec_front_lights === true ? 'Sí' : null],
    ['Luces traseras', vehicle.spec_rear_lights === true ? 'Sí' : null],
  ].filter(([, value]) => value != null);
}

function componentDetail(component) {
  const teeth = toNumber(component.teeth);
  return [
    cleanText(component.material),
    cleanText(component.size),
    cleanText(component.color),
    teeth != null ? `${teeth} dientes` : null,
    withUnit(component.rpm, 'rpm'),
    withUnit(component.gaus, 'gaus'),
    cleanText(component.description),
  ]
    .filter(Boolean)
    .join(' · ');
}

function componentQuantity(component) {
  const q = parseInt(component.mounted_qty, 10);
  return Number.isNaN(q) || q < 1 ? 1 : q;
}

function componentRow(component) {
  const unitPrice = toNumber(component.price);
  const quantity = componentQuantity(component);
  const type = labelFrom(COMPONENT_TYPE_LABELS, component.component_type);
  const name = cleanText(component.element) || cleanText(component.name);
  return [
    { text: name || type || EMPTY, sub: name ? type : null, font: 'semibold' },
    { text: cleanText(component.manufacturer) || EMPTY },
    { text: componentDetail(component) || EMPTY, muted: true },
    {
      text: unitPrice == null ? EMPTY : formatPrice(modificationLineTotal(unitPrice, quantity)),
      sub: unitPrice != null && quantity > 1 ? `${quantity} × ${formatPrice(unitPrice)}` : null,
      align: 'right',
    },
  ];
}

/** Descarga la foto y la deja en JPEG: PDFKit no admite WebP, el formato habitual de las subidas. */
async function loadPhoto(url) {
  if (!url) return null;
  try {
    const response = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000 });
    return await sharp(Buffer.from(response.data))
      .rotate()
      .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 88 })
      .toBuffer();
  } catch (error) {
    console.error('Ficha PDF: no se pudo cargar la foto del coche:', error.message);
    return null;
  }
}

function setText(doc, { font = 'regular', size = 9, color = THEME.foreground } = {}) {
  return doc.font(font).fontSize(size).fillColor(color);
}

function strokeCard(doc, x, y, width, height) {
  doc.roundedRect(x, y, width, height, RADIUS).lineWidth(0.75).stroke(THEME.border);
}

function ensureSpace(doc, height) {
  if (doc.y + height > CONTENT_BOTTOM) {
    doc.addPage();
    doc.y = CONTENT_TOP;
  }
}

function drawSectionTitle(doc, title, aside, spaceForContent) {
  ensureSpace(doc, 24 + spaceForContent);
  const y = doc.y;
  setText(doc, { font: 'semibold', size: 12 }).text(title, MARGIN, y, { lineBreak: false });
  if (aside) {
    setText(doc, { size: 9, color: THEME.mutedForeground }).text(aside, MARGIN, y + 3, {
      width: CONTENT_WIDTH,
      align: 'right',
      lineBreak: false,
    });
  }
  doc.y = y + 22;
}

function drawBadges(doc, labels, x, y, maxWidth) {
  const height = 17;
  let cx = x;
  let cy = y;
  labels.forEach((label) => {
    setText(doc, { font: 'semibold', size: 8 });
    const width = doc.widthOfString(label) + 14;
    if (cx > x && cx + width > x + maxWidth) {
      cx = x;
      cy += height + 5;
    }
    doc.roundedRect(cx, cy, width, height, 5).fill(THEME.muted);
    setText(doc, { font: 'semibold', size: 8 }).text(label, cx + 7, cy + 4, { lineBreak: false });
    cx += width + 5;
  });
  return cy + height;
}

function drawHero(doc, vehicle, photo) {
  const top = doc.y;
  const photoWidth = 236;
  const photoHeight = 158;
  const textX = MARGIN + photoWidth + 22;
  const textWidth = CONTENT_WIDTH - photoWidth - 22;

  if (photo) {
    doc.save();
    doc.roundedRect(MARGIN, top, photoWidth, photoHeight, RADIUS).clip();
    doc.image(photo, MARGIN + 6, top + 6, {
      fit: [photoWidth - 12, photoHeight - 12],
      align: 'center',
      valign: 'center',
    });
    doc.restore();
  } else {
    doc.roundedRect(MARGIN, top, photoWidth, photoHeight, RADIUS).fill(THEME.muted);
    setText(doc, { color: THEME.mutedForeground }).text('Sin imagen', MARGIN, top + photoHeight / 2 - 6, {
      width: photoWidth,
      align: 'center',
    });
  }
  strokeCard(doc, MARGIN, top, photoWidth, photoHeight);

  doc.y = top + 6;
  const manufacturer = cleanText(vehicle.manufacturer);
  if (manufacturer) {
    setText(doc, { size: 10.5, color: THEME.mutedForeground }).text(manufacturer, textX, doc.y, { width: textWidth });
    doc.y += 3;
  }
  const model = cleanText(vehicle.model) || EMPTY;
  setText(doc, { font: 'bold', size: model.length > 45 ? 16 : 20 }).text(model, textX, doc.y, {
    width: textWidth,
    characterSpacing: -0.3,
  });
  const reference = cleanText(vehicle.reference);
  if (reference) {
    doc.y += 5;
    setText(doc, { size: 10, color: THEME.mutedForeground }).text(`Ref. ${reference}`, textX, doc.y, {
      width: textWidth,
    });
  }

  const badges = [
    vehicle.modified && 'Modificado',
    vehicle.digital && 'Digital',
    vehicle.museo && 'Museo',
    vehicle.taller && 'Taller',
  ].filter(Boolean);
  let bottom = doc.y;
  if (badges.length > 0) bottom = drawBadges(doc, badges, textX, doc.y + 10, textWidth);
  doc.y = Math.max(bottom, top + photoHeight) + 16;
}

function drawStats(doc, stats) {
  const gap = 10;
  const height = 54;
  const width = (CONTENT_WIDTH - gap * (stats.length - 1)) / stats.length;
  const y = doc.y;
  stats.forEach(([label, value], i) => {
    const x = MARGIN + i * (width + gap);
    strokeCard(doc, x, y, width, height);
    setText(doc, { size: 8, color: THEME.mutedForeground }).text(label, x + 12, y + 11, { lineBreak: false });
    setText(doc, { font: 'bold', size: 14 }).text(value, x + 12, y + 26, { lineBreak: false });
  });
  doc.y = y + height + 22;
}

/** Tarjeta con pares etiqueta / valor en columnas. */
function drawFactsCard(doc, title, facts) {
  if (facts.length === 0) return;
  const columns = 4;
  const columnWidth = (CONTENT_WIDTH - CARD_PADDING * 2) / columns;
  const textWidth = columnWidth - 10;
  const rows = [];
  for (let i = 0; i < facts.length; i += columns) rows.push(facts.slice(i, i + columns));

  setText(doc, { font: 'semibold', size: 9.5 });
  const rowHeights = rows.map(
    (row) => 13 + Math.max(...row.map(([, value]) => doc.heightOfString(value, { width: textWidth }))),
  );
  const rowGap = 11;
  const height = CARD_PADDING * 2 + rowHeights.reduce((a, b) => a + b, 0) + rowGap * (rows.length - 1);

  drawSectionTitle(doc, title, null, height);
  const top = doc.y;
  strokeCard(doc, MARGIN, top, CONTENT_WIDTH, height);
  let y = top + CARD_PADDING;
  rows.forEach((row, rowIndex) => {
    row.forEach(([label, value], i) => {
      const x = MARGIN + CARD_PADDING + i * columnWidth;
      setText(doc, { size: 8, color: THEME.mutedForeground }).text(label, x, y, { lineBreak: false });
      setText(doc, { font: 'semibold', size: 9.5 }).text(value, x, y + 13, { width: textWidth });
    });
    y += rowHeights[rowIndex] + rowGap;
  });
  doc.y = top + height + 22;
}

const TABLE_COLUMNS = [
  { title: 'Pieza', width: 0.3 },
  { title: 'Fabricante', width: 0.18 },
  { title: 'Detalle', width: 0.34 },
  { title: 'Precio', width: 0.18, align: 'right' },
];
const TABLE_HEADER_HEIGHT = 25;
const SHORT_TABLE_HEIGHT = 300;
const CELL_PADDING_X = 12;
const CELL_PADDING_Y = 8;

function measureCell(doc, cell, width) {
  setText(doc, { font: cell.font, size: 9 });
  const textHeight = doc.heightOfString(cell.text, { width });
  if (!cell.sub) return { textHeight, height: textHeight };
  setText(doc, { size: 8 });
  return { textHeight, height: textHeight + 2 + doc.heightOfString(cell.sub, { width }) };
}

function drawComponentsTable(doc, title, components, total) {
  if (components.length === 0) return;
  const count = `${components.length} ${components.length === 1 ? 'pieza' : 'piezas'}`;
  const widths = TABLE_COLUMNS.map((column) => column.width * CONTENT_WIDTH);
  const lefts = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));

  const rows = components.map((component) => {
    const cells = componentRow(component);
    const measures = cells.map((cell, i) => measureCell(doc, cell, widths[i] - CELL_PADDING_X * 2));
    return { cells, measures, height: Math.max(...measures.map((m) => m.height)) + CELL_PADDING_Y * 2 };
  });
  const totalHeight = 28;
  const reserveFor = (index) =>
    rows[index].height + (index === rows.length - 1 && total != null ? totalHeight : 0);

  let segmentTop = 0;
  const startSegment = () => {
    segmentTop = doc.y;
    doc.save();
    doc.roundedRect(MARGIN, segmentTop, CONTENT_WIDTH, TABLE_HEADER_HEIGHT + RADIUS, RADIUS).clip();
    doc.rect(MARGIN, segmentTop, CONTENT_WIDTH, TABLE_HEADER_HEIGHT).fill(THEME.muted);
    doc.restore();
    TABLE_COLUMNS.forEach((column, i) => {
      setText(doc, { size: 8.5, color: THEME.mutedForeground }).text(
        column.title,
        lefts[i] + CELL_PADDING_X,
        segmentTop + 8,
        { width: widths[i] - CELL_PADDING_X * 2, align: column.align, lineBreak: false },
      );
    });
    doc.y = segmentTop + TABLE_HEADER_HEIGHT;
  };
  const endSegment = () => strokeCard(doc, MARGIN, segmentTop, CONTENT_WIDTH, doc.y - segmentTop);

  // Una tabla corta no se parte entre páginas; una larga empieza donde quepa la primera fila.
  const tableHeight =
    TABLE_HEADER_HEIGHT + rows.reduce((sum, row) => sum + row.height, 0) + (total != null ? totalHeight : 0);
  const isShort = tableHeight <= SHORT_TABLE_HEIGHT;
  drawSectionTitle(doc, title, count, isShort ? tableHeight : TABLE_HEADER_HEIGHT + reserveFor(0));
  startSegment();
  rows.forEach((row, index) => {
    if (doc.y + reserveFor(index) > CONTENT_BOTTOM) {
      endSegment();
      doc.addPage();
      doc.y = CONTENT_TOP;
      startSegment();
    }
    const y = doc.y;
    doc.moveTo(MARGIN, y).lineTo(MARGIN + CONTENT_WIDTH, y).lineWidth(0.75).stroke(THEME.border);
    row.cells.forEach((cell, i) => {
      const x = lefts[i] + CELL_PADDING_X;
      const options = { width: widths[i] - CELL_PADDING_X * 2, align: cell.align };
      setText(doc, {
        font: cell.font,
        size: 9,
        color: cell.muted ? THEME.mutedForeground : THEME.foreground,
      }).text(cell.text, x, y + CELL_PADDING_Y, options);
      if (cell.sub) {
        setText(doc, { size: 8, color: THEME.mutedForeground }).text(
          cell.sub,
          x,
          y + CELL_PADDING_Y + row.measures[i].textHeight + 2,
          options,
        );
      }
    });
    doc.y = y + row.height;
  });

  if (total != null) {
    const y = doc.y;
    doc.moveTo(MARGIN, y).lineTo(MARGIN + CONTENT_WIDTH, y).lineWidth(0.75).stroke(THEME.border);
    const x = MARGIN + CELL_PADDING_X;
    setText(doc, { font: 'semibold' }).text('Total', x, y + 9, { lineBreak: false });
    setText(doc, { font: 'semibold' }).text(formatPrice(total), x, y + 9, {
      width: CONTENT_WIDTH - CELL_PADDING_X * 2,
      align: 'right',
      lineBreak: false,
    });
    doc.y = y + totalHeight;
  }
  endSegment();
  doc.y += 22;
}

function drawNotes(doc, notes) {
  if (!notes) return;
  drawSectionTitle(doc, 'Anotaciones', null, 40);
  // Texto corrido, sin tarjeta: puede ocupar varias páginas.
  setText(doc, { size: 9.5 }).text(notes, MARGIN, doc.y, { width: CONTENT_WIDTH, lineGap: 3 });
}

function drawPageFrame(doc, pageNumber, pageCount, vehicleName, generatedAt) {
  // Sin márgenes: si no, PDFKit añade una página al escribir en el pie.
  doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 };

  doc.image(LOGO, MARGIN, 20, { height: 28 });
  const right = { width: CONTENT_WIDTH, align: 'right', lineBreak: false };
  setText(doc, { font: 'semibold', size: 9.5 }).text('Ficha técnica', MARGIN, 23, right);
  setText(doc, { size: 8, color: THEME.mutedForeground }).text(`Generada el ${generatedAt}`, MARGIN, 37, right);
  doc.moveTo(0, 57).lineTo(PAGE.width, 57).lineWidth(0.75).stroke(THEME.border);

  const footerY = PAGE.height - 30;
  doc
    .moveTo(MARGIN, footerY - 9)
    .lineTo(MARGIN + CONTENT_WIDTH, footerY - 9)
    .lineWidth(0.75)
    .stroke(THEME.border);
  setText(doc, { size: 8, color: THEME.mutedForeground });
  doc.text(vehicleName, MARGIN, footerY, { width: CONTENT_WIDTH - 110, height: 11, ellipsis: true });
  doc.text(`Página ${pageNumber} de ${pageCount}`, MARGIN, footerY, right);
}

/**
 * @param {object} vehicle — fila de vehicles con `image` (URL) y `catalog_limited_edition_total`
 * @param {Array<{ components?: object[] }>} technicalSpecs
 * @param {Array<{ components?: object[] }>} modifications
 * @returns {Promise<Buffer>}
 */
async function generateVehicleSpecsPDF(vehicle, technicalSpecs, modifications) {
  const photo = await loadPhoto(vehicle.image);
  const specComponents = (technicalSpecs || []).flatMap((spec) => spec.components || []);
  const modComponents = (modifications || []).flatMap((spec) => spec.components || []);
  const modCost = modComponents.reduce((sum, c) => sum + modificationLineTotal(c.price, c.mounted_qty), 0);
  const purchasePrice = toNumber(vehicle.price);
  const totalCost = purchasePrice == null && modCost === 0 ? null : (purchasePrice || 0) + modCost;
  const vehicleName = [cleanText(vehicle.manufacturer), cleanText(vehicle.model)].filter(Boolean).join(' ');
  const generatedAt = new Date().toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Madrid',
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: CONTENT_TOP, bottom: PAGE.height - CONTENT_BOTTOM, left: MARGIN, right: MARGIN },
      bufferPages: true,
      info: { Title: `Ficha técnica · ${vehicleName || EMPTY}`, Author: 'Slot Database' },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      Object.entries(FONT_FILES).forEach(([name, file]) => doc.registerFont(name, file));

      drawHero(doc, vehicle, photo);
      drawStats(doc, [
        ['Precio de compra', formatPrice(purchasePrice)],
        ['Modificaciones', formatPrice(modCost)],
        ['Inversión total', formatPrice(totalCost)],
        ['Distancia recorrida', formatDistance(vehicle.total_distance_meters)],
      ]);
      drawFactsCard(doc, 'Datos del coche', vehicleFacts(vehicle));
      drawFactsCard(doc, 'Información técnica', technicalFacts(vehicle));
      drawComponentsTable(doc, 'Especificaciones técnicas', specComponents);
      drawComponentsTable(doc, 'Modificaciones', modComponents, modCost);
      drawNotes(doc, cleanText(vehicle.anotaciones));

      const { count } = doc.bufferedPageRange();
      for (let i = 0; i < count; i += 1) {
        doc.switchToPage(i);
        drawPageFrame(doc, i + 1, count, vehicleName, generatedAt);
      }
      doc.end();
    } catch (error) {
      console.error('Error en generateVehicleSpecsPDF:', error);
      reject(error);
    }
  });
}

module.exports = { generateVehicleSpecsPDF };
