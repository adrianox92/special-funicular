import { bundleUpdateAvailable, mainBundleHash } from '../../utils/appBundleVersion';

describe('appBundleVersion', () => {
  const oldHtml = '<script defer src="/static/js/main.aaa111.js"></script>';
  const newHtml = '<script defer src="/static/js/main.bbb222.js"></script>';

  test('extrae el hash de main.*.js', () => {
    expect(mainBundleHash(oldHtml)).toBe('aaa111');
    expect(mainBundleHash('/static/js/main.ccc333.js')).toBe('ccc333');
    expect(mainBundleHash('<html></html>')).toBeNull();
    expect(mainBundleHash(null)).toBeNull();
  });

  test('hay actualización solo si ambos hashes existen y son distintos', () => {
    expect(bundleUpdateAvailable('/static/js/main.aaa111.js', newHtml)).toBe(true);
    expect(bundleUpdateAvailable('/static/js/main.bbb222.js', newHtml)).toBe(false);
    expect(bundleUpdateAvailable('', newHtml)).toBe(false);
    expect(bundleUpdateAvailable('/static/js/main.aaa111.js', '<html></html>')).toBe(false);
  });
});
