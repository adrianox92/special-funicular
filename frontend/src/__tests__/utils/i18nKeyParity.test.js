import esLanding from '../../i18n/locales/es/landing.json';
import enLanding from '../../i18n/locales/en/landing.json';
import deLanding from '../../i18n/locales/de/landing.json';
import esLegal from '../../i18n/locales/es/legal.json';
import enLegal from '../../i18n/locales/en/legal.json';
import deLegal from '../../i18n/locales/de/legal.json';
import esSrm from '../../i18n/locales/es/slotRaceManager.json';
import enSrm from '../../i18n/locales/en/slotRaceManager.json';
import deSrm from '../../i18n/locales/de/slotRaceManager.json';
import esCatalog from '../../i18n/locales/es/catalog.json';
import enCatalog from '../../i18n/locales/en/catalog.json';
import deCatalog from '../../i18n/locales/de/catalog.json';
import esCommon from '../../i18n/locales/es/common.json';
import enCommon from '../../i18n/locales/en/common.json';
import deCommon from '../../i18n/locales/de/common.json';
import esInventory from '../../i18n/locales/es/inventory.json';
import enInventory from '../../i18n/locales/en/inventory.json';
import deInventory from '../../i18n/locales/de/inventory.json';
import esHelp from '../../i18n/locales/es/help.json';
import enHelp from '../../i18n/locales/en/help.json';
import deHelp from '../../i18n/locales/de/help.json';
import esProfile from '../../i18n/locales/es/profile.json';
import enProfile from '../../i18n/locales/en/profile.json';
import deProfile from '../../i18n/locales/de/profile.json';
import esAuth from '../../i18n/locales/es/auth.json';
import enAuth from '../../i18n/locales/en/auth.json';
import deAuth from '../../i18n/locales/de/auth.json';
import esVehicles from '../../i18n/locales/es/vehicles.json';
import enVehicles from '../../i18n/locales/en/vehicles.json';
import deVehicles from '../../i18n/locales/de/vehicles.json';
import esCompetitions from '../../i18n/locales/es/competitions.json';
import enCompetitions from '../../i18n/locales/en/competitions.json';
import deCompetitions from '../../i18n/locales/de/competitions.json';
import itLanding from '../../i18n/locales/it/landing.json';
import itLegal from '../../i18n/locales/it/legal.json';
import itSrm from '../../i18n/locales/it/slotRaceManager.json';
import itCatalog from '../../i18n/locales/it/catalog.json';
import itCommon from '../../i18n/locales/it/common.json';
import itInventory from '../../i18n/locales/it/inventory.json';
import itHelp from '../../i18n/locales/it/help.json';
import itProfile from '../../i18n/locales/it/profile.json';
import itAuth from '../../i18n/locales/it/auth.json';
import itVehicles from '../../i18n/locales/it/vehicles.json';
import itCompetitions from '../../i18n/locales/it/competitions.json';

function leafKeys(obj, prefix = '') {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return leafKeys(value, path);
    }
    return [path];
  }).sort();
}

function expectSameKeys(es, en, de, it) {
  const keys = leafKeys(es);
  expect(leafKeys(en)).toEqual(keys);
  expect(leafKeys(de)).toEqual(keys);
  expect(leafKeys(it)).toEqual(keys);
}

describe('i18n key parity es/en/de/it', () => {
  test('landing', () => expectSameKeys(esLanding, enLanding, deLanding, itLanding));
  test('legal', () => expectSameKeys(esLegal, enLegal, deLegal, itLegal));
  test('slotRaceManager', () => expectSameKeys(esSrm, enSrm, deSrm, itSrm));
  test('catalog', () => expectSameKeys(esCatalog, enCatalog, deCatalog, itCatalog));

  test('catalog tech spec labels: distancia entre ejes y eje delantero/trasero', () => {
    expect(esCatalog.techSpecs.fields.wheelbaseMm).toBe('Distancia entre ejes (mm)');
    expect(enCatalog.techSpecs.fields.wheelbaseMm).toBe('Wheelbase (mm)');
    expect(deCatalog.techSpecs.fields.wheelbaseMm).toBe('Radstand (mm)');
    expect(esCatalog.techSpecs.fields.frontAxleLengthMm).toBe('Eje delantero (mm)');
    expect(esCatalog.techSpecs.fields.rearAxleLengthMm).toBe('Eje trasero (mm)');
    expect(enCatalog.techSpecs.fields.frontAxleLengthMm).toBe('Front axle (mm)');
    expect(enCatalog.techSpecs.fields.rearAxleLengthMm).toBe('Rear axle (mm)');
    expect(deCatalog.techSpecs.fields.frontAxleLengthMm).toBe('Vorderachse (mm)');
    expect(deCatalog.techSpecs.fields.rearAxleLengthMm).toBe('Hinterachse (mm)');
    expect(itCatalog.techSpecs.fields.wheelbaseMm).toBe('Passo (mm)');
    expect(itCatalog.techSpecs.fields.frontAxleLengthMm).toBe('Asse anteriore (mm)');
    expect(itCatalog.techSpecs.fields.rearAxleLengthMm).toBe('Asse posteriore (mm)');
    const axleLabels = [
      esCatalog.techSpecs.fields.frontAxleLengthMm,
      esCatalog.techSpecs.fields.rearAxleLengthMm,
      enCatalog.techSpecs.fields.frontAxleLengthMm,
      deCatalog.techSpecs.fields.frontAxleLengthMm,
      itCatalog.techSpecs.fields.frontAxleLengthMm,
    ].join(' ');
    expect(axleLabels.toLowerCase()).not.toMatch(/vía|via |track|achslänge|axle length|longitud de eje/);
    const fieldsJson = JSON.stringify({
      es: esCatalog.techSpecs.fields,
      en: enCatalog.techSpecs.fields,
      de: deCatalog.techSpecs.fields,
      it: itCatalog.techSpecs.fields,
    });
    expect(fieldsJson).not.toMatch(/batalla/i);
    expect(fieldsJson).not.toMatch(/axleWidth|axle_width|Ancho de eje/i);
  });
  test('inventory', () => expectSameKeys(esInventory, enInventory, deInventory, itInventory));
  test('help', () => expectSameKeys(esHelp, enHelp, deHelp, itHelp));
  test('profile', () => expectSameKeys(esProfile, enProfile, deProfile, itProfile));
  test('auth', () => expectSameKeys(esAuth, enAuth, deAuth, itAuth));
  test('vehicles', () => expectSameKeys(esVehicles, enVehicles, deVehicles, itVehicles));
  test('competitions manage', () => {
    expectSameKeys(esCompetitions.manage, enCompetitions.manage, deCompetitions.manage, itCompetitions.manage);
  });
  test('common cookies', () => {
    expectSameKeys(esCommon.cookies, enCommon.cookies, deCommon.cookies, itCommon.cookies);
  });
});
