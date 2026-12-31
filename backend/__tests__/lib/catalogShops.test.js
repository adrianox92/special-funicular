const {
  createShopAdapter,
  wooStoreLookup,
  listWooCatalog,
  gdxProductHit,
  gdxLookup,
  parseJoaquiProduct,
  joaquiCandidates,
  parseCricProduct,
  criccracLookup,
  listCriccracStock,
  evotecListingHits,
  listEvotecCatalog,
  ministryListingHits,
  listMinistryCatalog,
  slotCarUnionListingHits,
  listSlotCarUnionStock,
  listAloyReferences,
  htycProductHit,
  listHtycProducts,
  parseSlotmaniaProduct,
  slotmaniaCandidates,
  listSlotmaniaCatalog,
  slotmaniaCarCategories,
  shopifyCatalogHits,
  listShopifyCollection,
  shopifyLookup,
  parseShopifyProduct,
  cocheslotListingHits,
  listCocheslotCatalog,
  cocheslotCandidates,
  parseCocheslotProduct,
  parseAloyProduct,
  aloyCandidates,
  rocafortWithVat,
  listRocafortCatalog,
  parseRocafortProduct,
  fetchScalextricPage,
  listScalextricStock,
  parsePrestaProduct,
  avantSlotListingHits,
  fetchAvantSlotProduct,
  listAvantSlotCatalog,
  listSrcCatalog,
  catalogShopAdapters,
} = require('../../lib/shopAdapters/catalogShops');
const {
  sameSku,
  searchQueries,
  parseEvotecProduct,
  parseDataProduct,
  parseJsonLdProduct,
  parseWooProduct,
  productListCards,
  cardProductUrl,
  textHasCode,
  itemListUrls,
  urlsContainingCode,
  isSpareProduct,
} = require('../../lib/shopAdapters/productParse');

const EVOTEC_SEARCH = `
<ul class="product_list">
  <li class="ajax_block_product">
    <div>Sideways (Ref.:RCSW0082)</div>
    <a href="https://evotecshop.com/en/turismos/19123-ford-escort.html">Escort</a>
  </li>
</ul>
<a href="https://evotecshop.com/en/reserva/4626-ford-gt40.html">destacado</a>
`;

const EVOTEC_PRODUCT = `
<span id="our_price_display">67,95€</span>
<p id="availability_statut" style="display: none;"></p>
<p class="buttons_bottom_block" id="add_to_cart"></p>
<script>var productReference='RCSW0082';var productAvailableForOrder='1';</script>
`;

const MINISTRY_SEARCH = `
<script type="application/ld+json">
{ "@type": "ItemList", "itemListElement": [
  { "@type": "ListItem", "url": "https://www.ministryofhobby.com/es/gt-modernos/13406-mercedes.html" }
] }
</script>
<a href="https://www.ministryofhobby.com/es/ofertas/12188-otro.html">otro</a>
`;

const MINISTRY_PRODUCT = `
<div data-product="{&quot;reference&quot;:&quot;NSR0650AW&quot;,&quot;price_amount&quot;:75.38,&quot;quantity&quot;:1,&quot;available_for_order&quot;:0}"></div>
`;

const UNION_SEARCH = `
<a href="https://www.slotcar-union.com/en/cars/25673-scalextric-c4555-subaru.html">C4555</a>
`;

const UNION_IN_STOCK = `
<script type="application/ld+json">
{ "@type": "Product", "sku": "C4555", "gtin13": "5063129022341",
  "offers": { "price": "59.90", "priceCurrency": "EUR", "availability": "https://schema.org/InStock",
    "url": "https://www.slotcar-union.com/en/cars/25673-scalextric-c4555-subaru.html" } }
</script>
`;

const UNION_GONE = `
<script type="application/ld+json">
{ "@type": "Product", "sku": "C4545",
  "offers": { "price": "52.90", "priceCurrency": "EUR", "availability": "https://schema.org/Discontinued",
    "url": "https://www.slotcar-union.com/en/cars/26284-mini.html" } }
</script>
`;

function pages(map) {
  return async (url) => {
    if (!Object.prototype.hasOwnProperty.call(map, url)) {
      throw new Error(`sin fixture ${url}`);
    }
    return map[url];
  };
}

describe('referencias de tienda', () => {
  test('RCSW82 y RCSW0082 son la misma referencia', () => {
    expect(sameSku('RCSW82', 'RCSW0082')).toBe(true);
    expect(sameSku('C4555', 'C4545')).toBe(false);
    expect(searchQueries('RCSW82', null)).toEqual(['RCSW82', 'RCSW0082']);
  });

  test('un chasis o un neumático con la misma referencia no es el coche', () => {
    expect(isSpareProduct({
      productUrl: 'https://evotecshop.com/en/chasis/9265-chasis-p-bancada-externa-ferrari-512-m-spirit.html',
      name: 'Chasis P Bancada externa Ferrari 512 M - Spirit',
    })).toBe(true);
    expect(isSpareProduct({
      productUrl: 'https://slotmania.es/es/coches/11547-neumaticos-as20-195x105-mm.html',
      name: 'Neumáticos AS20',
    })).toBe(true);
    expect(isSpareProduct({
      productUrl: 'https://trofeslot.com/producto/chasis-3dp-lmb/',
      name: 'Chasis 3DP LMB',
      categorySlugs: ['chasis', 'scaleauto'],
    })).toBe(true);
    expect(isSpareProduct({
      productUrl: 'https://evotecshop.com/en/clasicos/21070-porsche-917k-azul-chasis-evo3-sidewinder.html',
      name: 'Porsche 917K Azul - Chasis EVO3',
    })).toBe(false);
    expect(isSpareProduct({
      productUrl: 'https://trofeslot.com/producto/lancia-037-martini-chasis-evo3-in-line/',
      name: 'Lancia 037 Martini – Chasis EVO3 In-Line',
      categorySlugs: ['rally', 'fly-car-model'],
    })).toBe(false);
    expect(isSpareProduct({
      productUrl: 'https://www.htyc-slotshop.es/buscador/FORD-TRANSIT-TROPHY-26-p784457504',
      name: 'Ford Transit Trophy',
    })).toBe(false);
    expect(isSpareProduct({
      productUrl: 'https://evotecshop.com/en/trofeos/12-copa.html',
      name: 'Trofeo copa',
    })).toBe(true);
  });
});

describe('adaptadores de tienda', () => {
  test('Evotec enlaza RCSW82 con la ficha RCSW0082 y su precio', async () => {
    const adapter = createShopAdapter({
      key: 'evotec',
      origin: 'https://evotecshop.com',
      searchUrl: (query) => `https://evotec.test/search?q=${encodeURIComponent(query)}`,
      parse: parseEvotecProduct,
      candidates(html, query) {
        const urls = [];
        for (const card of productListCards(html)) {
          if (!textHasCode(card, query)) continue;
          const url = cardProductUrl(card, 'https://evotecshop.com');
          if (url) urls.push(url);
        }
        return [...new Set(urls)];
      },
    }, {
      fetchPage: pages({
        'https://evotec.test/search?q=RCSW82': EVOTEC_SEARCH,
        'https://evotecshop.com/en/turismos/19123-ford-escort.html': EVOTEC_PRODUCT,
      }),
    });

    await expect(adapter.findByReference({ reference: 'RCSW82', ean: null })).resolves.toEqual({
      productUrl: 'https://evotecshop.com/en/turismos/19123-ford-escort.html',
      price: 67.95,
      currency: 'EUR',
      inStock: true,
    });
  });

  test('Evotec no enlaza el chasis cuando la referencia coincide con el coche', async () => {
    const chassisUrl = 'https://evotecshop.com/en/chasis/9265-chasis-p-bancada-ferrari-512.html';
    const carUrl = 'https://evotecshop.com/en/turismos/19492-ferrari-333-sp.html';
    const search = `
      <ul class="product_list">
        <li class="ajax_block_product">
          <div>Spirit (Ref.:RS0060)</div>
          <a href="${chassisUrl}">Chasis</a>
        </li>
        <li class="ajax_block_product">
          <div>Revoslot (Ref.:RS0060)</div>
          <a href="${carUrl}">Ferrari</a>
        </li>
      </ul>
    `;
    const sheet = (sku) => `
      <span id="our_price_display">${sku === 'RS-0060' ? '7,50€' : '157,90€'}</span>
      <p id="availability_statut" style="display: none;"></p>
      <p class="buttons_bottom_block" id="add_to_cart"></p>
      <script>var productReference='${sku}';var productAvailableForOrder='1';</script>
    `;
    const adapter = createShopAdapter({
      key: 'evotec',
      origin: 'https://evotecshop.com',
      searchUrl: (query) => `https://evotec.test/search?q=${encodeURIComponent(query)}`,
      parse: parseEvotecProduct,
      candidates(html, query) {
        const urls = [];
        for (const card of productListCards(html)) {
          if (!textHasCode(card, query)) continue;
          const url = cardProductUrl(card, 'https://evotecshop.com');
          if (url) urls.push(url);
        }
        return [...new Set(urls)];
      },
    }, {
      fetchPage: pages({
        'https://evotec.test/search?q=RS0060': search,
        [chassisUrl]: `<h1>Chasis P Bancada externa Ferrari 512 M - Spirit</h1>${sheet('RS-0060')}`,
        [carUrl]: `<h1>Ferrari 333 SP Twin Pack</h1>${sheet('RS0060')}`,
      }),
    });

    await expect(adapter.findByReference({ reference: 'RS0060', ean: null })).resolves.toEqual({
      productUrl: carUrl,
      price: 157.9,
      currency: 'EUR',
      inStock: true,
    });
    await expect(adapter.checkProduct(chassisUrl)).resolves.toBeNull();
  });

  test('Ministry usa el ItemList y no marca stock si la ficha no admite pedido', async () => {
    const productUrl = 'https://www.ministryofhobby.com/es/gt-modernos/13406-mercedes.html';
    const adapter = createShopAdapter({
      key: 'ministry-of-hobby',
      origin: 'https://www.ministryofhobby.com',
      searchUrl: (query) => `https://moh.test/search?q=${encodeURIComponent(query)}`,
      parse: parseDataProduct,
      candidates: (html) => itemListUrls(html, 'https://www.ministryofhobby.com'),
    }, {
      fetchPage: pages({
        'https://moh.test/search?q=NSR0650AW': MINISTRY_SEARCH,
        [productUrl]: MINISTRY_PRODUCT,
      }),
    });

    await expect(adapter.findByReference({ reference: 'NSR0650AW', ean: null })).resolves.toEqual({
      productUrl,
      price: 75.38,
      currency: 'EUR',
      inStock: false,
    });
  });

  test('Slot Car Union lee el JSON-LD y distingue stock de descatalogado', async () => {
    const adapter = createShopAdapter({
      key: 'slot-car-union',
      origin: 'https://www.slotcar-union.com',
      searchUrl: (query) => `https://union.test/search?q=${encodeURIComponent(query)}`,
      parse: parseJsonLdProduct,
      candidates: (html, query) => {
        const listed = itemListUrls(html, 'https://www.slotcar-union.com');
        if (listed.length > 0) return listed;
        return urlsContainingCode(html, 'https://www.slotcar-union.com', query);
      },
    }, {
      fetchPage: pages({
        'https://union.test/search?q=C4555': UNION_SEARCH,
        'https://www.slotcar-union.com/en/cars/25673-scalextric-c4555-subaru.html': UNION_IN_STOCK,
        'https://www.slotcar-union.com/en/cars/26284-mini.html': UNION_GONE,
      }),
    });

    await expect(adapter.findByReference({ reference: 'C4555', ean: null })).resolves.toMatchObject({
      price: 59.9,
      inStock: true,
    });
    await expect(adapter.checkProduct('https://www.slotcar-union.com/en/cars/26284-mini.html')).resolves.toMatchObject({
      price: 52.9,
      inStock: false,
    });
  });

  test('WooCommerce usa el precio de venta y las unidades disponibles', async () => {
    const productUrl = 'https://trofeslot.com/producto/296-gt3/';
    const html = `
      <script type="application/ld+json">
      {"@type":"Product","sku":"AV52310","offers":{
        "priceSpecification":[
          {"price":"71.96","priceCurrency":"EUR"},
          {"price":"79.95","priceCurrency":"EUR","priceType":"https://schema.org/ListPrice"}
        ],
        "availability":"https://schema.org/InStock",
        "url":"${productUrl}"
      }}
      </script>
      <p class="stock in-stock"><label>Status:</label>18 disponibles</p>
    `;
    const fetchPage = async (url) => {
      if (String(url).includes('/wp-json/')) {
        return JSON.stringify([{
          sku: 'AV52310',
          permalink: productUrl,
          is_in_stock: true,
          prices: { price: '7196', currency_code: 'EUR', currency_minor_unit: 2 },
        }]);
      }
      if (String(url).includes('agotado')) {
        return html.replace('18 disponibles', '0 disponibles');
      }
      return html;
    };
    const adapter = createShopAdapter({
      key: 'trofeslot',
      origin: 'https://trofeslot.com',
      lookupOnly: true,
      lookup: (page, query) => wooStoreLookup('https://trofeslot.com', page, query),
      searchUrl: (query) => `https://trofeslot.com/wp-json/wc/store/v1/products?search=${encodeURIComponent(query)}`,
      parse: parseWooProduct,
      candidates: () => [],
    }, { fetchPage });

    await expect(adapter.findByReference({ reference: 'AV52310', ean: null })).resolves.toEqual({
      productUrl,
      price: 71.96,
      currency: 'EUR',
      inStock: true,
    });
    await expect(adapter.checkProduct(productUrl)).resolves.toMatchObject({ price: 71.96, inStock: true });
    await expect(adapter.checkProduct('https://trofeslot.com/producto/agotado/')).resolves.toMatchObject({
      inStock: false,
    });
  });

  test('listWooCatalog recorre todas las páginas y recupera el agotado oculto', async () => {
    const fullPage = Array.from({ length: 100 }, (_, index) => ({
      sku: `SKU${index}`,
      permalink: `https://trofeslot.com/producto/${index}/`,
      is_in_stock: true,
      prices: { price: '1000', regular_price: '1000', currency_code: 'EUR', currency_minor_unit: 2 },
    }));
    const lastPage = [{
      sku: 'Referencia: AV52310',
      permalink: 'https://trofeslot.com/producto/296/',
      is_in_stock: false,
      prices: { price: '6750', regular_price: '7500', currency_code: 'EUR', currency_minor_unit: 2 },
    }];
    const hidden = {
      sku: 'SC6237R',
      permalink: 'https://www.speedslot.es/producto/peugeot-208-rally-artic-2013/',
      is_in_stock: false,
      prices: { price: '7994', regular_price: '7994', currency_code: 'EUR', currency_minor_unit: 2 },
    };
    const fetchPage = jest.fn(async (url) => {
      const parsed = new URL(url);
      expect(parsed.searchParams.get('on_sale')).toBeNull();
      expect(parsed.searchParams.get('category')).toBe('22');
      const stock = parsed.searchParams.get('stock_status');
      const page = Number(parsed.searchParams.get('page'));
      if (stock === 'outofstock') return JSON.stringify(page === 1 ? [hidden, lastPage[0]] : []);
      if (stock === 'onbackorder') return JSON.stringify([]);
      expect(stock).toBeNull();
      return JSON.stringify(page === 1 ? fullPage : lastPage);
    });

    const products = await listWooCatalog('https://model-hobbyred.com', fetchPage, { category: 22 });

    expect(fetchPage).toHaveBeenCalledTimes(4);
    expect(products).toHaveLength(102);
    expect(products[100]).toMatchObject({
      sku: 'Referencia: AV52310',
      price: 67.5,
      regularPrice: 75,
      inStock: false,
    });
    expect(products[101]).toMatchObject({
      sku: 'SC6237R',
      price: 79.94,
      inStock: false,
    });
  });

  test('listWooCatalog repite el listado en cada categoría', async () => {
    const fetchPage = jest.fn(async () => '[]');
    await listWooCatalog('https://gdxslot.com', fetchPage, { categories: [15, 88] });
    const categories = fetchPage.mock.calls.map((call) => new URL(call[0]).searchParams.get('category'));
    expect(categories).toEqual(['15', '15', '15', '88', '88', '88']);
  });
});

describe('gdxslot', () => {
  test('la referencia sale de REF: o del final de una ficha corta, no del motor del texto largo', () => {
    expect(gdxProductHit({
      permalink: 'https://gdxslot.com/renault-5/',
      sku: '',
      name: 'Renault 5',
      is_in_stock: true,
      description: '<p>REF: E2126</p>',
      prices: { price: '6495', regular_price: '6495', currency_code: 'EUR', currency_minor_unit: 2 },
    })).toMatchObject({ sku: 'E2126', price: 64.95, inStock: true, categorySlugs: ['coches'] });

    expect(gdxProductHit({
      permalink: 'https://gdxslot.com/truck/',
      sku: '',
      name: 'Truck',
      is_in_stock: true,
      description: 'REF: TRUCK 90',
      prices: { price: '1000', currency_code: 'EUR', currency_minor_unit: 2 },
    }).sku).toBe('TRUCK90');

    expect(gdxProductHit({
      permalink: 'https://gdxslot.com/quattro/',
      sku: '',
      name: 'Audi Quattro',
      is_in_stock: false,
      description: 'Audi Quattro S1 E2 Rally Montecarlo 1986 Nº2 Version R SC-A66M02',
      prices: { price: '8000', currency_code: 'EUR', currency_minor_unit: 2 },
    }).sku).toBe('SCA66M02');

    const long = 'Porsche 911 GT3 RSR Grandes detalles exterior con interior completo. Motor caja larga SC-0011 de 20.000 rpm. Llantas traseras en aluminio y neumáticos standard para la versión de competición.';
    expect(gdxProductHit({
      permalink: 'https://gdxslot.com/porsche/',
      sku: '',
      name: 'Porsche 911',
      is_in_stock: true,
      description: long,
      prices: { price: '9000', currency_code: 'EUR', currency_minor_unit: 2 },
    }).sku).toBe('');
  });

  test('la búsqueda casa la referencia escrita en la descripción', async () => {
    const fetchPage = async () => JSON.stringify([{
      permalink: 'https://gdxslot.com/nsr/',
      sku: '',
      name: 'Porsche 992',
      is_in_stock: false,
      description: 'P992 GT3 REF: NSR0671AW',
      prices: { price: '7000', regular_price: '7000', currency_code: 'EUR', currency_minor_unit: 2 },
    }]);
    await expect(gdxLookup(fetchPage, 'NSR0671AW')).resolves.toMatchObject({
      sku: 'NSR0671AW',
      price: 70,
      inStock: false,
    });
  });
});

describe('joaquimoslot', () => {
  const search = `
    <div class="product-card"><a href="https://www.joaquimoslot.com/rally/otro-coche">otro</a></div>
    <div class="product-card"><a href="https://www.joaquimoslot.com/rally/superslot-h4555-subaru">H4555</a></div>
  `;
  const product = `
    <span class="text-precio">27,00€</span>
    <span class="key">Ref</span><span class="value">H4555</span>
    88 Unidades en stock
    <form class="add2cart"></form>
  `;

  test('elige la ficha que contiene la referencia y lee precio y stock', () => {
    expect(joaquiCandidates(search, 'H4555')).toEqual([
      'https://www.joaquimoslot.com/rally/superslot-h4555-subaru',
    ]);
    expect(parseJoaquiProduct(product, 'https://www.joaquimoslot.com/rally/superslot-h4555-subaru')).toMatchObject({
      price: 27,
      sku: 'H4555',
      inStock: true,
    });
  });
});

function cricCard({ sku, price, url, name, stock = 'in' }) {
  const pill = stock === 'out'
    ? '<span class="crk-sema-pill">Sin stock</span><a class="crk-avisar-btn" href="/avisar">Avisar</a>'
    : '<button class="crk-cart-btn">Comprar</button><span class="crk-sema-pill">Última unidad</span>';
  return `<article class="crk-card">
    <a href="${url}" class="crk-card__link"></a>
    <h2 class="crk-card-name">${name}</h2>
    <p class="crk-card-price">${price}</p>
    ${pill}
    <span class="crk-cat-card-ref">${sku}</span>
  </article>`;
}

describe('criccrac', () => {
  test('la búsqueda lee precio con IVA, referencia y stock de la ficha nueva', async () => {
    const fetchPage = jest.fn(async () => cricCard({
      sku: 'SC-6224RS',
      price: '89,52&nbsp;€',
      url: 'https://www.criccrac.com/p/sc-6224rs',
      name: 'A7R GT3',
    }));

    await expect(criccracLookup('SC-6224RS', fetchPage)).resolves.toMatchObject({
      productUrl: 'https://www.criccrac.com/p/sc-6224rs',
      price: 89.52,
      sku: 'SC-6224RS',
      inStock: true,
    });
    expect(parseCricProduct(
      `<script type="application/ld+json">{"@type":"Product","sku":"SC-6224RS","offers":{"price":"89.52","priceCurrency":"EUR","availability":"https://schema.org/InStock","url":"https://www.criccrac.com/p/sc-6224rs"}}</script>`,
      'https://www.criccrac.com/p/sc-6224rs',
    )).toMatchObject({ price: 89.52, sku: 'SC-6224RS', inStock: true });
    expect(parseCricProduct(
      '<span itemprop="price" content="89.52">89,52 €</span><meta itemprop="availability" content="http://schema.org/InStock" />',
      'https://www.criccrac.com/tienda/product/21082-sc-6224rs',
    )).toMatchObject({ price: 89.52, inStock: true });
    expect(parseCricProduct('<html></html>', 'https://www.criccrac.com/p/rota')).toBeNull();
  });

  test('un resultado sin botón de compra queda sin stock', async () => {
    const fetchPage = async () => cricCard({
      sku: 'SC-10256L',
      price: '15,20 €',
      url: 'https://www.criccrac.com/p/sc-10256l',
      name: 'Callaway GT3',
      stock: 'out',
    });
    await expect(criccracLookup('SC-10256L', fetchPage)).resolves.toMatchObject({
      sku: 'SC-10256L',
      price: 15.2,
      inStock: false,
    });
  });

  test('SC6350R se busca también como SC-6350R y no se queda con la variante RS', async () => {
    const fetchPage = jest.fn(async (url) => {
      const ref = new URL(url).searchParams.get('q');
      if (ref !== 'SC-6350R') return '<html></html>';
      return [
        cricCard({
          sku: 'SC-6350RS',
          price: '89,95 €',
          url: 'https://www.criccrac.com/p/sc-6350rs',
          name: 'Callaway RS',
        }),
        cricCard({
          sku: 'SC-6350R',
          price: '49,95 €',
          url: 'https://www.criccrac.com/p/sc-6350r',
          name: 'Callaway R',
        }),
      ].join('');
    });

    await expect(criccracLookup('SC6350R', fetchPage)).resolves.toMatchObject({
      productUrl: 'https://www.criccrac.com/p/sc-6350r',
      sku: 'SC-6350R',
      price: 49.95,
    });
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });
});

describe('listado en stock de criccrac', () => {
  const page = (sku, next) => cricCard({
    sku, price: '50,00 €', url: `https://www.criccrac.com/p/${sku.toLowerCase()}`, name: 'Coche',
  }) + (next ? '<a rel="next" href="#">Siguiente</a>' : '');

  test('pide solo coches en stock y sigue hasta la última página', async () => {
    const fetchPage = jest.fn(async (url) => {
      const params = new URL(url).searchParams;
      expect(params.get('stock')).toBe('1');
      if (params.get('page') !== '2') return page('NSR-0674', true);
      return page('BRM-220', false);
    });
    const products = await listCriccracStock(fetchPage);
    expect(products.map((hit) => [hit.sku, hit.inStock])).toEqual([['NSR-0674', true], ['BRM-220', true]]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  test('una página vacía a medias no se da por buena', async () => {
    const fetchPage = async (url) => (new URL(url).searchParams.get('page') ? '<html></html>' : page('NSR-0674', true));
    await expect(listCriccracStock(fetchPage)).rejects.toThrow('incompleto');
  });
});

describe('listado de evotec', () => {
  const card = (id, sku, stock) => `<li class="ajax_block_product item"><div>Avant Slot (Ref.:${sku})</div>
    <a class="product_img_link" href="https://evotecshop.com/en/gt/${id}-coche.html"></a>
    <h3><a href="https://evotecshop.com/en/gt/${id}-coche.html" title="296 GT3">296 GT3</a></h3>
    <span class="price" style="display: inline;">79,94€</span>
    ${stock ? `<span class="availability">${stock}</span>` : ''}
    ${stock === 'Available' ? '<a class="button ajax_add_to_cart_button exclusive" href="#">Add</a>' : '<span class="exclusive">Add</span>'}</li>`;
  const list = (cards, extra = '') => `<ul class="clear" id="product_list">${cards}</ul>${extra}`;

  test('distingue en stock, agotado y reserva', () => {
    const hits = evotecListingHits(list(card(1, 'AV52306', 'Available') + card(2, 'AV1', 'Out of stock') + card(3, 'AV2', '')));
    expect(hits.map((hit) => [hit.sku, hit.inStock])).toEqual([['AV52306', true], ['AV1', false], ['AV2', false]]);
    expect(hits[0]).toMatchObject({
      price: 79.94, name: '296 GT3', productUrl: 'https://evotecshop.com/en/gt/1-coche.html',
    });
  });

  test('pagina cada categoría y tolera que una desaparezca', async () => {
    const fetchPage = async (url) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname !== '/en/24-gt') return null;
      return searchParams.get('p') === '2'
        ? list(card(2, 'AV2', 'Available'))
        : list(card(1, 'AV1', 'Available'), '<a href="/en/24-gt?n=100&amp;p=2">2</a>');
    };
    expect((await listEvotecCatalog(fetchPage)).map((hit) => hit.sku)).toEqual(['AV1', 'AV2']);
    await expect(listEvotecCatalog(async () => null)).rejects.toThrow('vacío');
  });
});

describe('listado de ministry of hobby', () => {
  const card = (id, sku, stock) => `<article class="product-miniature js-product-miniature">
    <h3 class="h3 product-title"> <a href="https://www.ministryofhobby.com/es/gt/${id}-coche.html">Coche</a> </h3>
    <div class="product-reference text-muted">Ref: ${sku}</div>
    <span class="product-price" content="64.95">64,95 €</span> <span class="regular-price text-muted">79,95 €</span>
    ${stock ? '<button data-button-action="add-to-cart">Añadir</button>' : ''}</article>`;

  test('sin botón de compra es agotado, y se leen todas las páginas', async () => {
    expect(ministryListingHits(card(1, 'TRUCK91', true) + card(2, 'NSR0407AW', false))).toMatchObject([
      { sku: 'TRUCK91', price: 64.95, regularPrice: 79.95, inStock: true },
      { sku: 'NSR0407AW', inStock: false },
    ]);
    const fetchPage = async (url) => {
      if (!url.includes('48-coches-slot')) return null;
      return url.endsWith('page=2') ? card(2, 'B2222', true) : `${card(1, 'A1111', true)}<a href="?page=2">2</a>`;
    };
    expect((await listMinistryCatalog(fetchPage)).map((hit) => hit.sku)).toEqual(['A1111', 'B2222']);
  });
});

describe('listado de slot car union', () => {
  const card = (id, sku, status) => `<article data-id-product="${id}" class="mini_product_ctn ">
    <a href="https://www.slotcar-union.com/en/cars/${id}-coche-5063129022013.html" class="x"></a>
    <p class="stock_message_mini_product green_stock"> ${status}</p><h5>Coche</h5>
    <h6 class="ref_product_mini">Réf : ${sku}</h6>
    <span class="price" aria-label="Price"> 32,83&nbsp;€</span>
    <span class="regular-price" aria-label="Regular price"><small>Prix habituel :</small> <span>46,90&nbsp;€</span></span></article>`;

  test('lee referencia, EAN, precio y stock, y una reserva no cuenta como stock', () => {
    const hits = slotCarUnionListingHits(card(1, 'C4524', 'In stock') + card(2, 'C1', 'On pre-order') + card(3, 'C2', 'Out of stock'));
    expect(hits.map((hit) => hit.inStock)).toEqual([true, false, false]);
    expect(hits[0]).toMatchObject({ sku: 'C4524', gtin: '5063129022013', price: 32.83, regularPrice: 46.9 });
  });

  test('para en la primera página sin stock y espera entre páginas', async () => {
    const sleep = jest.fn(async () => {});
    const fetchPage = jest.fn(async (url) => {
      const page = Number(new URL(url).searchParams.get('page') || 1);
      return `${card(page, `REF${page}`, page < 3 ? 'In stock' : 'Out of stock')}<a href="?page=${page + 1}">sig</a>`;
    });
    expect(await listSlotCarUnionStock(fetchPage, { delayMs: 10000, sleep })).toHaveLength(3);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[10000], [10000]]);
  });
});

describe('listado de aloyshop', () => {
  test('da referencia y URL, sin stock, y salta los descatalogados', async () => {
    const card = (path, sku) => `<li class="ajax_block_product col"><a href="https://www.aloyshop.com/es/${path}.html"></a>
      <a class="product-name" href="#" title="Coche"></a><p itemprop="reference"> ${sku} </p></li>`;
    const products = await listAloyReferences(async () => card('gt/1-a', 'NSR0411 SW') + card('descatalogados/2-b', 'NSR0360'));
    expect(products).toEqual([{ productUrl: 'https://www.aloyshop.com/es/gt/1-a.html', sku: 'NSR0411 SW', name: 'Coche' }]);
  });
});

describe('htyc-slotshop', () => {
  const row = (sku, id) => ({
    identifier: { productId: id },
    slugs: { forRouteWithId: `coche-${sku}` },
    seo: {
      jsonLD: JSON.stringify({
        '@type': 'Product',
        sku,
        offers: { price: '54.99', priceCurrency: 'EUR', availability: 'http://schema.org/InStock' },
      }),
    },
  });

  test('lee el sku del JSON-LD y pagina el catálogo', async () => {
    expect(htycProductHit(row('A2130', 874))).toMatchObject({
      sku: 'A2130',
      price: 54.99,
      inStock: true,
      productUrl: 'https://www.htyc-slotshop.es/buscador/coche-A2130-p874',
    });
    const fetchImpl = jest.fn(async (_url, init) => {
      const { offset } = JSON.parse(init.body).pagination;
      const products = offset === 0
        ? Array.from({ length: 100 }, (_, index) => row(`S${index}`, index))
        : [row('A2130', 874)];
      return { ok: true, json: async () => ({ products }) };
    });

    const products = await listHtycProducts(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(products).toHaveLength(101);
    expect(products[100].sku).toBe('A2130');
  });
});

describe('slotmania', () => {
  test('declara que necesita Chrome para que el cron de Render la omita', () => {
    const adapter = catalogShopAdapters.find((item) => item.key === 'slotmania');
    expect(adapter).toMatchObject({
      requiresChrome: true,
      listProducts: expect.any(Function),
    });
  });

  const search = `
    <article class="product-miniature">
      <a href="https://slotmania.es/es/coches/1-otro.html">Otro</a>
    </article>
    <article class="product-miniature">
      <a href="https://slotmania.es/es/coches/11632-ford-rs200.html">SC6455</a>
    </article>
  `;
  const product = `
    <script type="application/ld+json">
      { "@type": "Product", "sku": "SC6455",
        "offers": { "price": "60.8", "priceCurrency": "EUR",
          "availability": "https://schema.org/InStock",
          "url": "https://slotmania.es/es/coches/11632-ford-rs200.html" } }
    </script>
    <span class="regular-price text-muted">74,95 €</span>
    <span class="js-product-availability badge product-available">Disponible</span>
  `;

  test('elige la ficha de la referencia y guarda el precio tachado', () => {
    expect(slotmaniaCandidates(search, 'SC6455')).toEqual([
      'https://slotmania.es/es/coches/11632-ford-rs200.html',
    ]);
    expect(parseSlotmaniaProduct(product, 'https://slotmania.es/es/coches/11632-ford-rs200.html')).toMatchObject({
      sku: 'SC6455',
      price: 60.8,
      regularPrice: 74.95,
      inStock: true,
    });
  });

  test('una ficha agotada no queda en stock', () => {
    const html = product.replace('product-available', 'product-unavailable').replace('InStock', 'OutOfStock');
    expect(parseSlotmaniaProduct(html, 'https://slotmania.es/es/coches/11632-ford-rs200.html').inStock).toBe(false);
  });

  test('el listado de coches trae referencia, precio y stock sin abrir la ficha', async () => {
    const card = (sku, stockClass) => `
      <article class="product-miniature">
        <a href="https://slotmania.es/es/coches/10263-${sku.toLowerCase()}.html">coche</a>
        <span class="badge ${stockClass}">estado</span>
        <h2 class="h3 product-title"><a href="https://slotmania.es/es/coches/10263-${sku.toLowerCase()}.html">Peugeot</a></h2>
        <div class="product-reference text-muted">${sku}</div>
        <span class="product-price" content="79.95">79,95 €</span>
      </article>`;
    const fetchPage = jest.fn(async (url) => {
      if (url.endsWith('?page=2')) {
        return `${card('SC6300R', 'product-unavailable')}`;
      }
      return `${card('SC6237R', 'product-available')}<a href="https://slotmania.es/es/168-coches?page=2">2</a>`;
    });

    const products = await listSlotmaniaCatalog(fetchPage);

    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(products).toEqual([
      expect.objectContaining({ sku: 'SC6237R', price: 79.95, inStock: true }),
      expect.objectContaining({ sku: 'SC6300R', price: 79.95, inStock: false }),
    ]);
  });

  test('el menú de coches no sigue hacia recambios', () => {
    const html = `
      <a href="https://slotmania.es/es/168-coches">COCHES</a>
      <a href="https://slotmania.es/es/713-brm">BRM</a>
      <a href="https://slotmania.es/es/642-coches-gt">Coches GT</a>
      <a href="https://slotmania.es/es/103-chasis">CHASIS</a>
      <a href="https://slotmania.es/es/648-scalextric">Scalextric</a>
    `;
    expect(slotmaniaCarCategories(html)).toEqual([
      'https://slotmania.es/es/168-coches',
      'https://slotmania.es/es/713-brm',
      'https://slotmania.es/es/642-coches-gt',
    ]);
  });
});

describe('aloyshop', () => {
  const search = `
    <ul class="product_list grid row">
      <li class="ajax_block_product">
        <a href="https://www.aloyshop.com/es/descatalogados/9671-corvette.html?search_query=NSR0006">viejo</a>
        <p itemprop="reference">DESCATALOGADO NSR0006 AW</p>
      </li>
      <li class="ajax_block_product">
        <a href="https://www.aloyshop.com/es/precio-neto/8942-corvette.html?search_query=NSR0006&results=2">coche</a>
        <p itemprop="reference">NSR0006</p>
      </li>
      <li class="ajax_block_product">
        <a href="https://www.aloyshop.com/es/precio-neto/1-otro.html?search_query=NSR0006">otro</a>
        <p itemprop="reference">OTRO1</p>
      </li>
    </ul>
  `;
  const product = `
    <span class="editable" itemprop="sku">NSR0006</span>
    <link itemprop="availability" href="http://schema.org/InStock">
    <span id="availability_value">En Stock. Envío inmediato.</span>
    <span id="our_price_display" itemprop="price">62,05 €</span>
    <span id="old_price_display">68,95 €</span>
  `;

  test('ignora descatalogados y el precio de búsqueda pegado en el enlace', () => {
    expect(aloyCandidates(search, 'NSR0006')).toEqual([
      'https://www.aloyshop.com/es/precio-neto/8942-corvette.html',
    ]);
    expect(parseAloyProduct(product, 'https://www.aloyshop.com/es/precio-neto/8942-corvette.html?search_query=NSR0006')).toMatchObject({
      productUrl: 'https://www.aloyshop.com/es/precio-neto/8942-corvette.html',
      sku: 'NSR0006',
      price: 62.05,
      regularPrice: 68.95,
      inStock: true,
    });
  });

  test('un texto de sin stock no se publica como disponible', () => {
    const html = product
      .replace('InStock', 'OutOfStock')
      .replace('En Stock. Envío inmediato.', 'Este producto ya no est&aacute; en stock');
    expect(parseAloyProduct(html, 'https://www.aloyshop.com/es/precio-neto/8942-corvette.html').inStock).toBe(false);
  });
});

describe('clickslot', () => {
  const product = {
    title: 'Porsche 911 RSR',
    handle: 'porsche-911-rsr',
    variants: [
      {
        id: 1,
        sku: 'SC-6122R',
        price: '79.94',
        compare_at_price: '89.95',
        available: false,
      },
      { id: 2, sku: '', price: '10.00', available: true },
    ],
  };

  test('products.json trae el precio en euros y el agotado', () => {
    expect(shopifyCatalogHits(product, 'https://clickslot.shop')).toEqual([
      expect.objectContaining({
        sku: 'SC-6122R',
        price: 79.94,
        regularPrice: 89.95,
        inStock: false,
        productUrl: 'https://clickslot.shop/products/porsche-911-rsr?variant=1',
      }),
    ]);
  });

  test('la colección de coches pagina y el .js confirma la referencia', async () => {
    const page = Array.from({ length: 250 }, (_, index) => ({
      title: `Coche ${index}`,
      handle: `coche-${index}`,
      variants: [{ id: index, sku: `SC${index}R`, price: '10.00', compare_at_price: null, available: true }],
    }));
    const last = [product];
    const fetchPage = jest.fn(async (url) => {
      if (String(url).includes('/search/suggest.json')) {
        return JSON.stringify({ resources: { results: { products: [{ handle: 'porsche-911-rsr' }] } } });
      }
      if (String(url).endsWith('.js')) {
        return JSON.stringify({
          title: product.title,
          handle: product.handle,
          variants: [{ id: 1, sku: 'SC-6122R', price: 7994, compare_at_price: null, available: true }],
        });
      }
      const parsed = new URL(url);
      expect(parsed.searchParams.get('limit')).toBe('250');
      return JSON.stringify({ products: parsed.searchParams.get('page') === '1' ? page : last });
    });

    const products = await listShopifyCollection('https://clickslot.shop', 'coches', fetchPage);
    expect(products).toHaveLength(251);
    expect(products[250]).toMatchObject({ sku: 'SC-6122R', inStock: false, price: 79.94 });

    await expect(shopifyLookup('https://clickslot.shop', fetchPage, 'SC6122R')).resolves.toMatchObject({
      sku: 'SC-6122R',
      price: 79.94,
      inStock: true,
    });
  });

  test('la ficha HTML lee el precio publicado', () => {
    const html = `ShopifyAnalytics.lib.track("Viewed Product",{"currency":"EUR","name":"Porsche","price":"79.94","sku":"SC-6122R","available":true},undefined);`;
    expect(parseShopifyProduct(html, 'https://clickslot.shop/products/porsche-911-rsr')).toMatchObject({
      sku: 'SC-6122R',
      price: 79.94,
      inStock: true,
    });
  });
});

describe('cocheslot', () => {
  const card = ({
    path, title, category, skuDiv, price, regular, stock,
  }) => `
    <article class="product-miniature">
      <a href="https://www.cocheslot.net/${path}">${title}</a>
      <div class="product-category-name text-muted">${category}</div>
      <h2 class="h3 product-title"><a href="https://www.cocheslot.net/${path}">${title}</a></h2>
      <div class="product-reference text-muted">${skuDiv}</div>
      <span class="product-price" content="${price}">${price} €</span>
      ${regular ? `<span class="regular-price text-muted">${regular}</span>` : ''}
      ${stock || '<span class="badge badge-warning d-none product-last-items">Últimas unidades en stock</span>'}
    </article>`;

  test('el código sale del título, no del id interno, y el recambio se descarta', () => {
    const html = [
      card({
        path: 'mercedes/6160-MERCEDES-C-CLASS-ITC-1996-REF-SLOTIT.html',
        title: 'MERCEDES C - CLASS - ITC 1996 REFSICA54A. SLOT.IT',
        category: 'MERCEDES',
        skuDiv: '6160',
        price: '64.99',
        regular: '79,99 €',
      }),
      card({
        path: 'ejes/1431-TREN-DE-RUEDAS.html',
        title: 'TREN DE RUEDAS POSTERIOR REF.8852 TECNITOYS',
        category: 'EJES',
        skuDiv: '1431',
        price: '4.99',
      }),
      card({
        path: 'nissan/1-nissan.html',
        title: 'NISSAN R89C Nº24 LE MANS 1984 REF.CA28H SLOT.IT',
        category: 'NISSAN',
        skuDiv: '1',
        price: '70.00',
        stock: '<span class="badge badge-danger">Agotado</span>',
      }),
    ].join('');

    const hits = cocheslotListingHits(html);
    expect(hits.map((hit) => hit.sku)).toEqual(['SICA54A', '8852', 'CA28H']);
    expect(hits[0]).toMatchObject({ price: 64.99, regularPrice: 79.99, inStock: true });
    expect(hits[2].inStock).toBe(false);
    expect(isSpareProduct(hits[0])).toBe(false);
    expect(isSpareProduct(hits[1])).toBe(true);
    expect(cocheslotCandidates(html, 'SICA54A')).toEqual([
      'https://www.cocheslot.net/mercedes/6160-MERCEDES-C-CLASS-ITC-1996-REF-SLOTIT.html',
    ]);
  });

  test('el listado pagina hasta que no hay página siguiente', async () => {
    const page = (sku, next) => `
      <article class="product-miniature">
        <a href="https://www.cocheslot.net/lotus/${sku}.html">Lotus REF.${sku} SUPERSLOT</a>
        <h2 class="h3 product-title"><a href="https://www.cocheslot.net/lotus/${sku}.html">Lotus REF.${sku}</a></h2>
        <div class="product-category-name">LOTUS</div>
        <span class="product-price" content="39.99">39,99 €</span>
      </article>
      ${next}`;
    const fetchPage = jest.fn(async (url) => (
      String(url).includes('page=2')
        ? page('H4301', '')
        : `${page('CA28H', '<a href="https://www.cocheslot.net/7919-vehiculos?page=2">2</a><a href="https://www.cocheslot.net/7919-vehiculos?page=20">20</a>')}`
    ));

    const products = await listCocheslotCatalog(fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(products.map((hit) => hit.sku)).toEqual(['CA28H', 'H4301']);
  });

  test('la ficha usa el precio del producto y no el de los relacionados', () => {
    const html = `
      <h1 class="h1 page-title"><span>MERCEDES C - CLASS - ITC 1996 REFSICA54A. SLOT.IT</span></h1>
      <div class="product-reference"><span>6160</span></div>
      <div class="product-prices js-product-prices">
        <span class="js-product-availability badge badge-warning product-last-items">Últimas unidades</span>
        <span class="product-price current-price-value" content="64.99">64,99 €</span>
        <span class="regular-price text-muted">79,99 €</span>
      </div>
      <article class="product-miniature">
        <span class="product-price" content="10.00">10,00 €</span>
      </article>
    `;
    expect(parseCocheslotProduct(html, 'https://www.cocheslot.net/mercedes/6160-coche.html?q=1')).toMatchObject({
      sku: 'SICA54A',
      price: 64.99,
      regularPrice: 79.99,
      inStock: true,
      productUrl: 'https://www.cocheslot.net/mercedes/6160-coche.html',
      categorySlugs: ['mercedes'],
    });
  });
});

describe('rocafort', () => {
  const euros = (value) => `<span class="amount"><bdi>${value}<span>&euro;</span></bdi></span>`;
  const row = (sku, slug, price, { regular = price, stock = true, category = 'coches-carrera' } = {}) => ({
    sku,
    permalink: `https://rocafort.com/producto/${slug}/`,
    name: slug,
    is_in_stock: stock,
    categories: [{ slug: category }],
    prices: { price, regular_price: regular, currency_code: 'EUR', currency_minor_unit: 2 },
  });
  const ficha = (price, stock = 'instock') => `
    <div data-elementor-type="product" class="elementor product type-product ${stock} product_cat-coches-carrera">
    <p class="price">${price}</p>`;
  const shop = (rows, page) => jest.fn(async (url) => {
    if (!url.includes('/wp-json/')) return page;
    return new URL(url).searchParams.get('stock_status') ? '[]' : JSON.stringify(rows);
  });
  const sale = `<del>${euros('49,99')}</del> <ins>${euros('39,95')}</ins>`;

  test('suma el 21 % y ajusta el céntimo que se pierde al redondear', () => {
    const cases = [[33.02, 39.95], [41.31, 49.99], [49.55, 59.95], [66.07, 79.95], [14.83, 17.95], [61.98, 75]];
    for (const [net, gross] of cases) expect(rocafortWithVat(net)).toBe(gross);
    expect(rocafortWithVat(null)).toBeNull();
  });

  test('lista por la API con IVA, sin la marca en la referencia y con el 200 de Carrera', async () => {
    const products = await listRocafortCatalog(shop([
      row('CARRERA-27846', 'sf-26', '4955'),
      row('SCALEXTRIC-U10453S300', 'bmw-m1', '3302', { regular: '4131', stock: false, category: 'coches-scalextric' }),
      row('CARRERA-20611', 'recta', '1649', { category: 'pistas-carrera' }),
    ], ficha(euros('59,95'))));

    expect(products[0]).toMatchObject({
      sku: '20027846', productUrl: 'https://rocafort.com/producto/sf-26/', price: 59.95, inStock: true,
    });
    expect(products[1]).toMatchObject({ sku: 'U10453S300', price: 39.95, regularPrice: 49.99, inStock: false });
    expect(products.map(isSpareProduct)).toEqual([false, false, true]);
  });

  test('no suma el IVA dos veces ni guarda precios que no cuadran', async () => {
    const rows = [row('CARRERA-27846', 'sf-26', '5995')];
    await expect(listRocafortCatalog(shop(rows, ficha(euros('59,95'))))).resolves.toMatchObject([{ price: 59.95 }]);
    await expect(listRocafortCatalog(shop(rows, ficha(euros('65,00'))))).rejects.toThrow('no cuadra con el IVA');
    await expect(listRocafortCatalog(shop(rows, '<html></html>'))).rejects.toThrow('no cuadra con el IVA');
  });

  test('la ficha da el precio con IVA y el stock', () => {
    const url = 'https://rocafort.com/producto/a/';
    expect(parseRocafortProduct(ficha(sale), url)).toMatchObject({
      price: 39.95, regularPrice: 49.99, inStock: true, categorySlugs: ['coches-carrera'],
    });
    expect(parseRocafortProduct(ficha(sale, 'outofstock'), url).inStock).toBe(false);
    expect(parseRocafortProduct('<html></html>', url)).toBeNull();
  });

  test('está registrada con listado', () => {
    const adapter = catalogShopAdapters.find((item) => item.key === 'rocafort');
    expect(adapter).toMatchObject({ confirmMissing: true, listProducts: expect.any(Function) });
  });
});

describe('scalextric', () => {
  const origin = 'https://scalextric.es';
  const card = (path, name, units) => `
    <article class="product-miniature js-product-miniature" data-id-product="1">
      <h2 class="h3 product-title"><a href="${origin}/${path}" content="${origin}/${path}">${name}</a></h2>
      <button data-button-action="add-to-cart">Comprar</button>
      ${units == null ? '' : `<input name="qty" available-qty="${units}">`}
    </article>`;
  const ficha = (sku, price, availability = 'InStock', extra = '') => `<body id="product">${extra}
    <script type="application/ld+json">${JSON.stringify({
    '@type': 'Product',
    name: 'Coche',
    sku,
    gtin13: '8436572915671',
    offers: { price, priceCurrency: 'EUR', availability: `https://schema.org/${availability}` },
  })}</script>`;
  const advance = 'coches-advance/443-ford-puma-8436572916364.html';
  const liqui = 'coches-classic/469-audi-liqui-moly-8436572915671.html';
  const skoda = 'coches-classic/475-skoda-fabia-8436572915671.html';
  const pages = {
    '19-coches-advance': `${card(advance, 'Ford Puma', 159)}<a href="?page=2">2</a>`,
    '19-coches-advance?page=2': card('coches-advance/837-audi-r8-8436572917347.html', 'Audi R8', -1),
    '26-coches-classic': card(liqui, 'Audi Liqui Moly', 5)
      + card(skoda, 'Skoda Fabia')
      + card('coches-classic/969-neumatico-universal-8436572917897.html', 'Neumático universal', 229),
    [advance]: ficha('E10582S300', '51.75', 'InStock', '<span class="regular-price">75,00 €</span>'),
    [liqui]: ficha('U10556S300', '58'),
  };
  const shop = (over = {}) => jest.fn(async (url) => ({ ...pages, ...over }[url.slice(origin.length + 1)] ?? null));

  test('lee la ficha de los coches con unidades y salta agotados, reservas y recambios', async () => {
    const fetchPage = shop();
    const products = await listScalextricStock(fetchPage, { delayMs: 0 });
    expect(products).toEqual([
      expect.objectContaining({
        sku: 'E10582S300', gtin: '8436572916364', price: 51.75, regularPrice: 75, inStock: true,
        productUrl: `${origin}/${advance}`,
      }),
      // Comparte código de barras con otro coche: solo vale su referencia.
      expect.objectContaining({ sku: 'U10556S300', gtin: null, price: 58 }),
    ]);
    expect(fetchPage).toHaveBeenCalledTimes(6);
  });

  test('una ficha caída se salta y un listado cortado no se da por bueno', async () => {
    const products = await listScalextricStock(shop({ [advance]: null }), { delayMs: 0 });
    expect(products.map((hit) => hit.sku)).toEqual(['U10556S300']);
    await expect(listScalextricStock(shop({ '19-coches-advance?page=2': null }), { delayMs: 0 }))
      .rejects.toThrow('Listado Scalextric incompleto');
    await expect(listScalextricStock(async () => null, { delayMs: 0 })).rejects.toThrow('vacío');
  });

  test('una reserva no es stock y no se confunde el precio de un recomendado', () => {
    const other = '<span class="regular-price" aria-label="Precio base">75,00 €</span>';
    const hit = parsePrestaProduct(ficha('U10617S300', '58', 'BackOrder', other), `${origin}/${liqui}`);
    expect(hit).toMatchObject({ price: 58, inStock: false });
    expect(hit).not.toHaveProperty('regularPrice');
  });

  test('un coche retirado redirige a su categoría y cuenta como desaparecido', async () => {
    const realFetch = global.fetch;
    const answer = (body) => { global.fetch = jest.fn(async () => ({ ok: true, status: 200, text: async () => body })); };
    try {
      answer('<body id="category" class="lang-es">');
      await expect(fetchScalextricPage(`${origin}/${advance}`)).resolves.toBeNull();
      answer(pages[advance]);
      await expect(fetchScalextricPage(`${origin}/${advance}`)).resolves.toContain('E10582S300');
    } finally {
      global.fetch = realFetch;
    }
  });

  test('está registrada con listado y va en paralelo', () => {
    const adapter = catalogShopAdapters.find((item) => item.key === 'scalextric');
    expect(adapter).toMatchObject({ confirmMissing: true, crawlDelayMs: 1000, listProducts: expect.any(Function) });
  });
});

describe('avantslot', () => {
  const origin = 'https://avantslot.com';
  const card = (slug, { price = '79,95 €', buy = true, regular = '' } = {}) => `
    <article class="product-miniature js-product-miniature" data-id-product="1">
      <ul class="product-flags">${buy ? '' : '<li class="product-flag out_of_stock">Agotado</li>'}</ul>
      ${buy ? '<button data-button-action="add-to-cart">Añadir</button>' : ''}
      <div class="product-title"><a href="${origin}/${slug}" content="${origin}/${slug}">Coche</a></div>
      ${regular && `<span class="regular-price" aria-label="Precio base">${regular}</span>`}
      <span class="price" aria-label="Precio">
        ${price}
      </span>
    </article>`;

  test('saca la referencia de la URL y deja fuera las marcas que solo distribuye', () => {
    const hits = avantSlotListingHits([
      card('1155-296-gt3-24h-spa-2024-51-slot-car-av52304b'),
      card('1223-renault-5-alpine-no16-wrc002b', { price: '99,95 €', regular: '139,95 €' }),
      card('1934-296-gt3-kessen-lm025-av52313', { buy: false }),
      card('1931-fiat-abarth-1000sp-yellow-clas0101'),
      card('1915-opel-manta-400-paris-dakar-1985-hcp-239'),
      card('1513-ferrari-testarossa-oc-22'),
      card('1675-suscripcion-anual-club'),
    ].join(''));
    expect(hits.map((hit) => [hit.sku, hit.price, hit.inStock])).toEqual([
      ['AV52304B', 79.95, true],
      ['WRC002B', 99.95, true],
      ['AV52313', 79.95, false],
      ['CLAS0101', 79.95, true],
    ]);
    expect(hits[1].regularPrice).toBe(139.95);
  });

  test('recorre las categorías sin repetir coches y no acepta un listado cortado', async () => {
    const pages = {
      '54-coches-on-track': `${card('1-a-av1001')}<a href="?page=2">2</a>`,
      '54-coches-on-track?page=2': card('2-b-av1002'),
      '55-coches-off-track': card('1-a-av1001') + card('3-c-av1003'),
    };
    const fetchPage = (over = {}) => async (url) => ({ ...pages, ...over }[url.split('/catalogo/')[1]] ?? null);
    const products = await listAvantSlotCatalog(fetchPage());
    expect(products.map((hit) => hit.sku)).toEqual(['AV1001', 'AV1002', 'AV1003']);
    await expect(listAvantSlotCatalog(fetchPage({ '54-coches-on-track?page=2': '' }))).rejects.toThrow('incompleto');
    await expect(listAvantSlotCatalog(async () => null)).rejects.toThrow('vacío');
  });

  test('un coche retirado da 403 y cuenta como desaparecido; otro fallo, no', async () => {
    const realFetch = global.fetch;
    try {
      global.fetch = jest.fn(async () => ({ ok: false, status: 429 }));
      await expect(fetchAvantSlotProduct(`${origin}/1-a-av1001`)).rejects.toThrow('HTTP 429');
      global.fetch = jest.fn(async () => { throw Object.assign(new Error('HTTP 403'), { status: 403 }); });
      await expect(fetchAvantSlotProduct(`${origin}/1-a-av1001`)).resolves.toBeNull();
    } finally {
      global.fetch = realFetch;
    }
  });

  test('está registrada con listado', () => {
    const adapter = catalogShopAdapters.find((item) => item.key === 'avantslot');
    expect(adapter).toMatchObject({ confirmMissing: true, listProducts: expect.any(Function) });
  });
});

describe('src', () => {
  const row = (handle, title, sku, available = true) => ({
    handle, title, variants: [{ id: 1, sku, price: '88.00', compare_at_price: null, available }],
  });
  const page = JSON.stringify({ products: [
    row('toyota-2020', 'TOYOTA 2020 LMP1', '50007'),
    row('reserva-audi', 'Reserva Audi Sport Quattro S1', 'R05001'),
    row('preventa-porsche-919', 'PORSCHE 919 HYBRID', '11002'),
    row('lancia', 'LANCIA DELTA S4', '04003', false),
  ] });

  test('lista coches con y sin stock y descarta las reservas', async () => {
    const fetchPage = jest.fn(async () => page);
    const products = await listSrcCatalog(fetchPage);
    expect(fetchPage.mock.calls[0][0]).toContain('https://src.es/collections/coches-por-marca/products.json');
    // Sin país, la tienda da dólares a un servidor de fuera de España.
    expect(fetchPage.mock.calls[0][0]).toContain('country=ES');
    // El Porsche fue preventa y conserva la URL, pero ya se vende.
    expect(products.map((hit) => [hit.sku, hit.inStock])).toEqual([['50007', true], ['11002', true], ['04003', false]]);
  });

  test('una referencia de otra marca no se busca en la tienda', async () => {
    const adapter = catalogShopAdapters.find((item) => item.key === 'src');
    const realFetch = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, text: async () => page }));
    try {
      await expect(adapter.findByReference({ reference: '50007', brand: 'Ninco' })).resolves.toBeNull();
      expect(global.fetch).not.toHaveBeenCalled();
      await expect(adapter.findByReference({ reference: 'SRC-50007', brand: 'SRC' }))
        .resolves.toMatchObject({ productUrl: 'https://src.es/products/toyota-2020', price: 88 });
    } finally {
      global.fetch = realFetch;
    }
  });
});
