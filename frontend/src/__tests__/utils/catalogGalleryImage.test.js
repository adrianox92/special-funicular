import { catalogGalleryImageUrl } from '../../utils/catalogGalleryImage';

const CATALOG = 'https://cdn.example/catalog/porsche.webp';

describe('catalogGalleryImageUrl', () => {
  test('devuelve la URL del catálogo si no hay fotos propias', () => {
    expect(catalogGalleryImageUrl({ catalogImageUrl: CATALOG })).toBe(CATALOG);
    expect(catalogGalleryImageUrl({
      catalogImageUrl: `  ${CATALOG}  `,
      previews: {},
      pendingFiles: {},
    })).toBe(CATALOG);
  });

  test('cadena vacía si hay una vista guardada', () => {
    expect(catalogGalleryImageUrl({
      catalogImageUrl: CATALOG,
      previews: { left: 'https://cdn.example/own/left.webp' },
    })).toBe('');
  });

  test('cadena vacía si hay un archivo pendiente', () => {
    expect(catalogGalleryImageUrl({
      catalogImageUrl: CATALOG,
      pendingFiles: { front: new File(['x'], 'front.webp', { type: 'image/webp' }) },
    })).toBe('');
  });

  test('cadena vacía si el ítem no tiene imagen', () => {
    expect(catalogGalleryImageUrl({ catalogImageUrl: null })).toBe('');
    expect(catalogGalleryImageUrl({ catalogImageUrl: '   ' })).toBe('');
    expect(catalogGalleryImageUrl()).toBe('');
  });

  test('ignora huecos vacíos y sigue mostrando la del catálogo', () => {
    expect(catalogGalleryImageUrl({
      catalogImageUrl: CATALOG,
      previews: { front: '  ', left: null },
      pendingFiles: { rear: '' },
    })).toBe(CATALOG);
  });
});
