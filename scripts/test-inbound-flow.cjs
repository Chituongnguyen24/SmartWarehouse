// Run from the repository root with a local PostgreSQL instance. All fixtures live
// in a randomly named schema in the maintenance DB, never in a warehouse DB.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
require('reflect-metadata');
require('ts-node').register({
  transpileOnly: true,
  moduleTypes: { 'frontend/web-dashboard/**/*.ts': 'cjs' },
  skipProject: true,
  compilerOptions: {
    module: 'commonjs',
    target: 'es2021',
    jsx: 'react-jsx',
    experimentalDecorators: true,
    emitDecoratorMetadata: true,
  },
});
const { DataSource } = require('typeorm');
const inbound = (name) => require('../backend/services/inbound-service/src/' + name);
const stock = (name) => require('../backend/services/inventory-service/src/' + name);
const warehouse = (name) => require('../backend/services/warehouse-service/src/' + name);
const outbound = (name) => require('../backend/services/outbound-service/src/' + name);
const { OutboundOrder } = outbound('outbound-order/outbound-order.entity');
const { OutboundOrderItem } = outbound('outbound-order/outbound-order-item.entity');
const { OutboundOrderService } = outbound('outbound-order/outbound-order.service');
const { InboundOrder } = inbound('inbound-order/inbound-order.entity');
const { InboundOrderItem } = inbound('inbound-order/inbound-order-item.entity');
const { InboundOrderService } = inbound('inbound-order/inbound-order.service');
const { InventoryService } = stock('inventory/inventory.service');
const { InventoryOutboxService } = stock('outbox/outbox.service');
const { InventoryOutboxEvent } = stock('outbox/outbox.entity');
const { Lot } = stock('inventory/entities/lot.entity');
const { PostedReceipt } = stock('inventory/entities/posted-receipt.entity');
const { StockMovement } = stock('inventory/entities/stock-movement.entity');
const { Supplier } = stock('inventory/entities/supplier.entity');
const { Warehouse } = warehouse('warehouse/warehouse.entity');
const { Zone } = warehouse('zone/zone.entity');
const { Shelf } = warehouse('shelf/shelf.entity');
const { StorageSlot } = warehouse('storage-slot/storage-slot.entity');
const { StorageSlotService } = warehouse('storage-slot/storage-slot.service');
const {
  csvRows,
  parseRows,
  readReceiptFile,
} = require('../frontend/web-dashboard/src/features/inbound/components/receiptImport');
const product = { id: randomUUID(), name: 'Rau', sku: 'VEG1', unit: 'kg', storageType: 'COLD' };

test('staff and web receipt views preserve zero counts, retry actions and cold-rack mapping', () => {
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  require.extensions['.css'] = () => {};
  const { ReceiptWorkflow, demoShelf } = require('../frontend/shared-inbound/ReceiptWorkflow');
  const render = (status) =>
    renderToStaticMarkup(
      createElement(ReceiptWorkflow, {
        inventoryUrl: '',
        save: async () => {},
        order: {
          id: '1',
          orderCode: 'INB-T',
          warehouseCode: 'WH-006',
          status,
          revision: 1,
          items: [
            { ...product, expectedQuantity: 2, receivedQuantity: 0, acceptedQuantity: 0, productName: 'Rau' },
          ],
        },
      }),
    );
  assert.match(render('RECEIVING'), /value="0"/);
  assert.match(render('QUALITY_CHECK'), /Thiếu 2/);
  assert.match(render('POSTING'), /Thử lại ghi tồn/);
  assert.match(render('REJECTION_PENDING'), /Thử lại tạo phiếu/);
  assert.doesNotMatch(render('COMPLETED'), /Thử lại ghi tồn/);
  assert.equal(demoShelf('WH-006', 'WH-006_CL-B-03'), 'A2');
  assert.equal(demoShelf('WH-006', 'WH-006_DR-A-01'), '');
  assert.equal(demoShelf('WH-001', 'WH-006_CL-B-03'), '');
});

test('CSV and Excel keep fractional weights, leading zeros and quoted commas', async () => {
  const data = csvRows('\uFEFFSKU,SoLuong,DonGia,SoLo,HanSuDung\nVEG1,1.25,20000,"Batch,1",2099-01-01\n');
  const [csv] = parseRows(data, [product], true);
  assert.equal(csv.batchNumber, 'Batch,1');
  assert.equal(csv.quantity, '1.25');
  assert.throws(() => parseRows(data, [{ ...product, unit: 'Gói 500g' }], true));
  assert.throws(() => parseRows(csvRows('SKU,SoLuong,DonGia\nVEG1,0,2000'), [product], true));
  assert.throws(() => parseRows(csvRows('SKU,SoLuong,DonGia\nX,2,2000'), [product], true));
  const wb = new (require('exceljs').Workbook)();
  const sheet = wb.addWorksheet('Nhap');
  sheet.addRows([data[0], ['VEG1', 2.125, 25000, '0003', new Date('2099-03-01')]]);
  const buffer = await wb.xlsx.writeBuffer();
  const [row] = await readReceiptFile(
    { name: 'data.xlsx', arrayBuffer: async () => buffer },
    [product],
    true,
  );
  assert.equal(row.quantity, '2.125');
  assert.equal(row.expiryDate, '2099-03-01');
  assert.equal(row.batchNumber, '0003');
});

test('PostgreSQL receiving and stock posting', async (t) => {
  const schema = 'receipt_test_' + randomUUID().replaceAll('-', '');
  const password =
    process.env.PGPASSWORD ||
    fs.readFileSync('docker-compose.yml', 'utf8').match(/POSTGRES_PASSWORD:\s*(\S+)/)?.[1];
  const db = new DataSource({
    type: 'postgres',
    host: '127.0.0.1',
    username: process.env.PGUSER || 'postgres',
    port: Number(process.env.PGPORT || 5432),
    password,
    database: 'postgres',
    schema,
    installExtensions: false,
    connectionTimeoutMillis: 4000,
    uuidExtension: 'pgcrypto',
    logging: false,
    entities: [
      OutboundOrder,
      OutboundOrderItem,
      InboundOrder,
      InboundOrderItem,
      PostedReceipt,
      Supplier,
      Lot,
      StockMovement,
      InventoryOutboxEvent,
      Warehouse,
      Zone,
      Shelf,
      StorageSlot,
    ],
  });
  const oldFetch = global.fetch;
  await db.initialize();
  try {
    await db.query('CREATE SCHEMA "' + schema + '"');
    await db.synchronize();
    const repo = (entity) => db.getRepository(entity);
    const save = (target, data) => repo(target).save(repo(target).create(data));
    const w = await save(Warehouse, { name: 'Test warehouse', code: 'WH-006', latitude: 10, longitude: 106 });
    const zone = await save(Zone, {
      code: 'TEST_COLD',
      type: 'COLD',
      name: 'Cold',
      warehouseId: w.id,
      minTemp: 0,
      maxTemp: 6,
      maxHumidity: 100,
      maxCapacity: 100,
    });
    const shelf = await save(Shelf, { name: 'Test shelf', code: 'S1', zoneId: zone.id });
    for (let i = 1; i <= 8; i++)
      await save(StorageSlot, { code: 'X' + i, shelfId: shelf.id, row: 1, position: i });
    const slots = new StorageSlotService(repo(StorageSlot), null, null);
    const supplier = await save(Supplier, {
      name: 'Test vendor',
      contact: 'Test',
      address: 'Test',
      status: 'ACTIVE',
    });
    const service = new InboundOrderService(repo(InboundOrder), repo(InboundOrderItem));
    const outbox = Object.create(InventoryOutboxService.prototype);
    const inventory = Object.assign(Object.create(InventoryService.prototype), {
      lotRepository: repo(Lot),
      supplierRepository: repo(Supplier),
      movementRepository: repo(StockMovement),
      outboxService: outbox,
      productService: { findOneBySku: async () => product },
      syncProductServiceStock: async () => {},
    });
    let simulate = 'ok';
    const returns = Object.assign(Object.create(OutboundOrderService.prototype), {
      orderRepository: repo(OutboundOrder),
      broadcastOrderEvent: () => {},
    });
    const synced = [];
    const response = (data, status = 200) => new Response(JSON.stringify(data), { status });
    global.fetch = async (url, options = {}) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === '/auth/me')
        return response({
          name: 'Staff',
          role: 'WAREHOUSE_STAFF',
          status: 'ACTIVE',
          warehouseCode: options.headers.Authorization === 'Bearer wrong' ? 'WH-001' : w.code,
        });
      if (pathname === '/inventory/suppliers') return response([supplier]);
      if (pathname.startsWith('/inbound-orders/'))
        return response(await service.findOne(pathname.split('/').pop()));
      if (pathname === '/storage-slots')
        return response(await slots.receivingSlots(searchParams.get('warehouseCode')));
      if (pathname === '/warehouses/code/WH-006') return response(w);
      if (pathname === '/products/VEG1') return response(product);
      if (pathname === '/orders/broadcast') return response({});
      if (pathname.includes('/orders/sync-status/') || pathname.includes('/outbound-orders/ECOMM-')) {
        synced.push(pathname);
        return response({});
      }
      if (pathname === '/warehouses/code/WH-001') return response({ code: 'WH-001', name: 'Source' });
      if (pathname.endsWith('-from-rejected-inbound')) {
        const data = JSON.parse(options.body);
        const result = pathname.includes('rtv-')
          ? await returns.createRtvFromRejectedInbound(data)
          : await returns.createDisposalFromRejectedInbound(data);
        if (simulate === 'lost-rtv') throw Error('simulate lost acknowledgement');
        return response(result);
      }
      if (pathname === '/inventory/receipts') {
        if (simulate === '503') return response({}, 503);
        try {
          const result = await inventory.postReceipt(JSON.parse(options.body), 'test-operator');
          if (simulate === 'lost') throw Error('Simulate lost response');
          return response(result);
        } catch (e) {
          if (e.getStatus) return response({ message: e.message }, e.getStatus());
          throw e;
        }
      }
      throw Error('Unexpected service call ' + pathname);
    };
    const create = (count = 1, extra = {}, token = 'Bearer test') =>
      service.create(
        {
          orderCode: 'INB-' + randomUUID(),
          transactionType: 'NHAP_MUA_NCC',
          warehouseCode: w.code,
          supplierId: supplier.id,
          supplierName: supplier.name,
          delivererName: 'Transport',
          invoiceNumber: randomUUID(),
          invoiceDate: '2025-01-01',
          items: Array.from({ length: count }, () => ({
            sku: 'VEG1',
            expectedQuantity: 10,
            receivedQuantity: 10,
            unitPrice: 1000,
            unit: 'kg',
          })),
          ...extra,
        },
        token,
      );
    const go = (order, status, patch = {}) =>
      service.updateStatus(
        order.id,
        status,
        { revision: order.revision, items: order.items, ...patch },
        'Bearer test',
      );
    async function checkIn(counts) {
      const order = await create(counts.length);
      assert.equal(order.items[0].receivedQuantity, null);
      const r = await go(order, 'RECEIVING');
      return go(r, 'QUALITY_CHECK', {
        items: r.items.map((x, i) => ({
          ...x,
          receivedQuantity: counts[i],
          expiryDate: '2099-01-01',
          batchNumber: 'same-batch',
          varianceReason: 'Actual count',
        })),
      });
    }
    const approve = (order, accepted) =>
      go(order, 'STORING', {
        qualityCheckPassed: true,
        measuredTemperature: 0,
        rejectionReason: 'QC',
        items: order.items.map((x) => ({ ...x, acceptedQuantity: accepted ?? x.receivedQuantity })),
      });
    const position = (o, locations) => ({
      items: o.items.map((x, i) => ({ ...x, assignedSlotId: locations[i] })),
    });
    await t.test(
      'rejects missing quantities, skipped QC, stale writes and accepting more than counted',
      async () => {
        const o = await create();
        await assert.rejects(go(o, 'STORED'));
        const r = await go(o, 'RECEIVING');
        await assert.rejects(go(r, 'QUALITY_CHECK'));
        await assert.rejects(go(o, 'RECEIVING'));
        const q = await checkIn([6]);
        await assert.rejects(approve(q, 7));
        await assert.rejects(go(q, 'STORING'));
        const zero = await checkIn([0]);
        await assert.rejects(approve(zero));
        await go(zero, 'REJECTED', { rejectionReason: 'No goods' });
        assert.equal(await repo(Lot).count(), 0);
      },
    );
    await t.test('zero, variance, partial QC, position only, repeated completion', async () => {
      const q = await checkIn([0, 6.125]);
      const o = await approve(q);
      assert.equal(+o.totalAmount, 20000);
      assert.equal(+o.acceptedAmount, 6125);
      assert.equal(+o.measuredTemperature, 0);
      const s = await go(o, 'STORING', position(o, ['X1', 'X2']));
      assert.equal(await repo(Lot).count(), 0);
      const completed = await go(s, 'COMPLETED');
      assert.equal(completed.status, 'COMPLETED');
      await go(s, 'COMPLETED');
      assert.equal(await repo(Lot).count(), 1);
      assert.equal((await repo(Lot).find())[0].remainingQty, 6.125);
      assert.equal(await repo(StockMovement).count(), 1);
      assert.equal(await repo(InventoryOutboxEvent).count(), 1);
    });
    await t.test(
      'inventory unavailable, response lost after commit, retry and duplicate request',
      async () => {
        const o = await approve(await checkIn([10]), 9);
        simulate = '503';
        await assert.rejects(go(o, 'COMPLETED', position(o, ['X3'])));
        const pending = await service.findOne(o.id);
        assert.equal(pending.status, 'POSTING');
        await assert.rejects(go(pending, 'RECEIVING'));
        simulate = 'lost';
        await assert.rejects(go(pending, 'COMPLETED'));
        assert.equal(await repo(Lot).count(), 2);
        simulate = 'ok';
        const result = await go(pending, 'COMPLETED');
        assert.equal(result.status, 'COMPLETED');
        assert.equal(+result.acceptedAmount, 9000);
        assert.equal(await repo(StockMovement).count(), 2);
      },
    );
    await t.test('rollback of header, lines, movements and outbox on invalid second slot', async () => {
      const o = await approve(await checkIn([10, 10]));
      const lines = o.items.sort((a, b) => a.id.localeCompare(b.id));
      await assert.rejects(
        go(o, 'COMPLETED', { items: lines.map((i, j) => ({ ...i, assignedSlotId: j ? 'bad' : 'X4' })) }),
      );
      assert.equal((await service.findOne(o.id)).status, 'STORING');
      for (const cls of [Lot, PostedReceipt, StockMovement, InventoryOutboxEvent])
        assert.equal(await repo(cls).count(), 2);
    });
    await t.test('two simultaneous confirmations for the same receipt commit once', async () => {
      const o = await approve(await checkIn([10]));
      const results = await Promise.all([
        go(o, 'COMPLETED', position(o, ['X5'])),
        go(o, 'COMPLETED', position(o, ['X5'])),
      ]);
      assert.ok(results.every((r) => r.status === 'COMPLETED'));
      for (const cls of [Lot, PostedReceipt, StockMovement, InventoryOutboxEvent])
        assert.equal(await repo(cls).count(), 3);
    });
    await t.test('two receipts cannot occupy the same slot', async () => {
      const orders = [await approve(await checkIn([10])), await approve(await checkIn([10]))];
      const results = await Promise.allSettled(orders.map((o) => go(o, 'COMPLETED', position(o, ['X6']))));
      assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
      assert.equal(await repo(Lot).count(), 4);
    });
    await t.test(
      'rejected delivery creates one return for physical goods after a lost acknowledgement',
      async () => {
        const q = await checkIn([0, 6.125]);
        simulate = 'lost-rtv';
        await assert.rejects(
          go(q, 'REJECTED', { rejectionReason: 'Damaged', rejectionAction: 'QUARANTINE_FOR_RTV' }),
        );
        const pending = await service.findOne(q.id);
        assert.equal(pending.status, 'REJECTION_PENDING');
        simulate = 'ok';
        const rejected = await go(pending, 'REJECTED');
        assert.equal(rejected.status, 'REJECTED');
        assert.match(rejected.disposalOrderCode, /^RTV-/);
        assert.equal(await repo(OutboundOrder).count(), 1);
        const lines = await repo(OutboundOrderItem).find();
        assert.equal(lines.length, 1);
        assert.equal(lines[0].requestedQuantity, 6.125);
        assert.equal(await repo(Lot).count(), 4);
      },
    );
    await t.test('partial QC splits good and damaged weights and retries only disposal', async () => {
      const q = await checkIn([6.125]);
      const items = q.items.map((x) => ({ ...x, acceptedQuantity: 6 }));
      await assert.rejects(go(q, 'STORING', { items, qualityCheckPassed: true }));
      const o = await go(q, 'STORING', {
        items,
        qualityCheckPassed: true,
        rejectionReason: 'Damage',
        rejectionAction: 'DISPOSAL',
      });
      simulate = 'lost-rtv';
      await assert.rejects(go(o, 'COMPLETED', position(o, ['X7'])));
      const pending = await service.findOne(o.id);
      assert.equal(pending.status, 'REJECTION_PENDING');
      assert.equal(await repo(Lot).count(), 5);
      simulate = 'ok';
      const saved = await go(pending, 'REJECTED');
      assert.equal(saved.status, 'COMPLETED');
      const disposal = await repo(OutboundOrder).findOneBy({ orderCode: saved.disposalOrderCode });
      assert.equal(disposal.totalQuantity, 0.125);
      assert.equal(await repo(StockMovement).count(), 5);
      assert.equal(await repo(OutboundOrder).count(), 2);
    });
    await t.test('e-commerce transfer bypasses saleable stock only after full checks', async () => {
      const order = await service.create({
        orderCode: 'TRF-IMP-TEST1-01',
        supplierId: 'WH-001',
        supplierName: 'Source',
        invoiceNumber: 'TEST1',
        warehouseCode: w.code,
        items: [{ sku: 'VEG1', unit: 'kg', expectedQuantity: 5, unitPrice: 0 }],
      });
      const r = await go(order, 'RECEIVING');
      const q = await go(r, 'QUALITY_CHECK', { items: r.items.map((i) => ({ ...i, receivedQuantity: 5 })) });
      const approveTransfer = (acceptedQuantity) =>
        go(q, 'COMPLETED', {
          items: q.items.map((i) => ({ ...i, acceptedQuantity })),
          qualityCheckPassed: true,
        });
      await assert.rejects(approveTransfer(4));
      const done = await approveTransfer(5);
      assert.equal(done.status, 'COMPLETED');
      assert.equal(done.destinationStation, 'PACKING_STATION');
      assert.equal(synced.length, 2);
      assert.equal(await repo(Lot).count(), 5);
    });
    await t.test(
      'duplicate invoices, separate delivery notes, actor attribution and warehouse scope',
      async () => {
        const invoice = { invoiceNumber: 'GH-100' };
        const results = await Promise.allSettled([create(1, invoice), create(1, invoice)]);
        assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
        assert.equal(results.find((r) => r.status === 'rejected').reason.getStatus(), 409);
        const extra = { ...invoice, deliveryNote: '002', orderCode: 'INB-002' };
        const o = await create(1, extra);
        assert.equal(o.requestedBy, 'Staff');
        assert.equal((await create(1, extra)).id, o.id);
        await assert.rejects(create(1, { ...extra, orderCode: 'INB-003' }), (e) => e.getStatus() === 409);
        await assert.rejects(create(1, {}, 'Bearer wrong'), (e) => e.getStatus() === 403);
        await assert.rejects(
          service.updateStatus(o.id, 'RECEIVING', { revision: o.revision }, 'Bearer wrong'),
          (e) => e.getStatus() === 403,
        );
        await assert.rejects(create(1, { invoiceDate: '2099-02-04' }));
        await assert.rejects(create(1, { supplierId: 'unregistered' }));
      },
    );
    await t.test('rejects overdelivery, expired batches and mismatched inbound snapshots', async () => {
      const over = await checkIn([12]);
      await assert.rejects(approve(over, 12));
      const r = await go(over, 'RECEIVING');
      const expired = await go(r, 'QUALITY_CHECK', {
        items: r.items.map((i) => ({ ...i, receivedQuantity: 10, expiryDate: '2001-01-01' })),
      });
      await assert.rejects(approve(expired, 10));
      const pending = await approve(await checkIn([10]));
      simulate = '503';
      await assert.rejects(go(pending, 'COMPLETED', position(pending, ['X8'])));
      simulate = 'ok';
      const payload = inbound('inbound-order/receiving').receiptPayload(await service.findOne(pending.id));
      payload.items[0].quantity = 20;
      await assert.rejects(inventory.postReceipt(payload, 'operator'), (e) => e.getStatus() === 409);
      assert.equal(await repo(Lot).count(), 5);
    });
    await t.test('legacy integer quantities migrate without loss inside the temporary schema', async () => {
      const qr = db.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await qr.query('SET LOCAL search_path TO "' + schema + '"');
        const table = 'inbound_order_items';
        const field = 'expected_quantity';
        await qr.query(
          'ALTER TABLE "' +
            schema +
            '"."' +
            table +
            '" ALTER COLUMN "' +
            field +
            '" TYPE integer USING "' +
            field +
            '"::integer',
        );
        const before = await qr.query(
          'SELECT id, expected_quantity::float AS qty FROM inbound_order_items ORDER BY id',
        );
        await new (inbound('quantities').InboundQuantities1797500000000)().up(qr);
        await new (stock('quantities').InventoryQuantities1797500000000)().up(qr);
        await new (outbound('quantities').OutboundQuantities1797500000000)().up(qr);
        await qr.query('CREATE TABLE products (stock int)');
        await qr.query('INSERT INTO products VALUES (12)');
        const {
          ProductQuantities1797500000000,
        } = require('../backend/services/product-service/src/quantities');
        await new ProductQuantities1797500000000().up(qr);
        await qr.query('UPDATE products SET stock=stock+0.125');
        assert.equal((await qr.query('SELECT stock FROM products'))[0].stock, '12.125');
        const after = await qr.query(
          'SELECT id, expected_quantity::float AS qty FROM inbound_order_items ORDER BY id',
        );
        assert.deepEqual(after, before);
        const [result] = await qr.query(
          'SELECT data_type,numeric_scale FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 AND column_name=$3',
          [schema, table, field],
        );
        assert.equal(result.data_type, 'numeric');
        assert.equal(result.numeric_scale, 3);
      } finally {
        await qr.rollbackTransaction();
        await qr.release();
      }
    });
  } finally {
    global.fetch = oldFetch;
    if (/^receipt_test_[a-f0-9]{32}$/.test(schema))
      await db.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
    await db.destroy();
  }
});
