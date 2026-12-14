const fs = require('fs');
const path = require('path');
const { CATALOG_TECH_SPEC_COLUMNS } = require('../../lib/catalogTechSpecs');
const {
  CATALOG_SPEC_COVERAGE_FIELDS,
  CATALOG_SPEC_COVERAGE_EXCLUDED,
  coverageFieldKeys,
  coverageKeyFieldKeys,
} = require('../../lib/catalogSpecCoverageFields');

describe('catalogSpecCoverageFields', () => {
  test('cada clave existe en catalogTechSpecs y las luces no entran', () => {
    const keys = coverageFieldKeys();
    expect(keys).toHaveLength(21);
    expect(new Set(keys).size).toBe(21);
    for (const key of keys) {
      expect(CATALOG_TECH_SPEC_COLUMNS).toContain(key);
    }
    for (const excluded of CATALOG_SPEC_COVERAGE_EXCLUDED) {
      expect(keys).not.toContain(excluded);
      expect(CATALOG_TECH_SPEC_COLUMNS).toContain(excluded);
    }
    expect(CATALOG_SPEC_COVERAGE_EXCLUDED).toEqual(['spec_front_lights', 'spec_rear_lights']);
    expect(coverageKeyFieldKeys()).toEqual([
      'spec_length_mm',
      'spec_height_mm',
      'spec_wheelbase_mm',
      'spec_motor',
      'spec_pinion_gear',
    ]);
    expect(CATALOG_SPEC_COVERAGE_FIELDS.filter((field) => field.isKey)).toHaveLength(5);
  });

  test('la migración sustituye el día, valida columnas y no mide las luces', () => {
    const sql = fs.readFileSync(
      path.join(__dirname, '../../../supabase/migrations/20261214110000_catalog_spec_coverage_snapshots.sql'),
      'utf8',
    );
    expect(sql).toMatch(/DELETE FROM public\.catalog_spec_coverage_snapshots/);
    expect(sql).toMatch(/information_schema\.columns/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.catalog_spec_coverage_capture/);
    expect(sql).toMatch(/key_any/);
    expect(sql).toMatch(/key_all/);
    expect(sql).not.toMatch(/spec_front_lights/);
    expect(sql).not.toMatch(/spec_rear_lights/);
  });
});
