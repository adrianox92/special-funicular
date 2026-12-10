const {
  inventoryLineStockValue,
  inventoryStockValue,
} = require('../../lib/inventoryStockValue');

describe('inventoryStockValue', () => {
  test('5 unidades a 2 € suman 10; precio vacío es 0; cantidad 0 no entra', () => {
    expect(inventoryLineStockValue(2, 5)).toBe(10);
    expect(inventoryLineStockValue(null, 5)).toBe(0);
    expect(inventoryLineStockValue('', 5)).toBe(0);
    expect(inventoryLineStockValue('abc', 4)).toBe(0);
    expect(inventoryLineStockValue(2, 0)).toBe(0);
    expect(inventoryLineStockValue(2, -1)).toBe(0);

    expect(inventoryStockValue([
      { purchase_price: 2, quantity: 5 },
      { purchase_price: null, quantity: 3 },
      { purchase_price: 4, quantity: 0 },
    ])).toBe(10);
    expect(inventoryStockValue(null)).toBe(0);
    expect(inventoryStockValue([])).toBe(0);
  });
});
