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
const { OrderService } = require('../backend/services/order-service/src/order/order.service');
const { Order } = require('../backend/services/order-service/src/order/entities/order.entity');
const { OrderItem } = require('../backend/services/order-service/src/order/entities/order-item.entity');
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
const product = { id: randomUUID(), name: 'Rau', sku: 'VEG1', unit: 'kg', storageType: 'COLD', minTemp: 0, maxTemp: 6, minShelfLifeDays: 3 };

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
      Order, OrderItem,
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
      if (pathname.endsWith('/stop-fulfillment')) {
        const { returned } = JSON.parse(options.body);
        return response(await returns.stopFulfillment(pathname.split('/')[2], returned));
      }
      if (pathname === '/internal/inventory/release-reservation')
        return response(await inventory.releaseReservation(JSON.parse(options.body).reservationId));
      if (pathname === '/inbound-orders') return response(await service.create(JSON.parse(options.body)));
      if (pathname === '/auth/me')
        return response({
          name: 'Staff',
          role: options.headers.Authorization === 'Bearer manager' ? 'WAREHOUSE_MANAGER' : 'WAREHOUSE_STAFF',
          id: 'staff',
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
      if (pathname === '/outbound-orders/BR-001') return response({id:'source-id',orderCode:'BR-001',status:'CONFIRMED',
        warehouseCode:'WH-001',destination:'WH-006', items:[{sku:product.sku,requestedQuantity:10}]});
      if (pathname === '/orders/abcd1234') return response({id:'abcd1234-1234-1234-1234-123456789000',
        status:'COMPLETED', assignedWarehouseCode:w.code, items:[{sku:product.sku,quantity:2}]});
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
          receivedQuantity: counts[i], shortageAction: 'CLOSE_SHORT',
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
        items: order.items.map((x) => ({ ...x, packageCondition: 'PACKED_OK', measuredTemperature: 0, qcReason: 'QC', acceptedQuantity: accepted ?? x.receivedQuantity })),
      });
    const position = (o, locations) => ({
      items: o.items.map((x, i) => ({ ...x, assignedSlotId: locations[i], scannedSlot: locations[i] })),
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
        go(o, 'COMPLETED', { items: lines.map((i, j) => ({ ...i, assignedSlotId: j ? 'bad' : 'X4', scannedSlot:j ? 'bad' : 'X4' })) }),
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
      const items = q.items.map((x) => ({ ...x, packageCondition: 'PACKED_OK', measuredTemperature: 0, qcReason: 'QC', acceptedQuantity: 6 }));
      await assert.rejects(go(q, 'STORING', { items: items.map(i => ({...i, qcReason: ''})), qualityCheckPassed: true }));
      const o = await go(q, 'STORING', {
        items,
        qualityCheckPassed: true,
        rejectionReason: 'Damage',
        rejectionAction: 'DISPOSAL',
      });
      simulate = 'lost-rtv';
      const hold = await go(o, 'COMPLETED', position(o, ['X7']));
      assert.equal(hold.status,'QUARANTINED');
      await assert.rejects(go(hold,'APPROVE_DISPOSAL',{reason:'Hỏng'}), /quản lý/);
      await assert.rejects(service.updateStatus(o.id,'APPROVE_DISPOSAL',{revision:hold.revision, reason:'Hỏng'},'Bearer manager'),/Chưa xác nhận/);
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
      const q = await go(r, 'QUALITY_CHECK', { items: r.items.map((i) => ({ ...i, receivedQuantity: 5, batchNumber: 'TRANSFER', expiryDate: '2099-01-01' })) });
      const approveTransfer = (acceptedQuantity) =>
        go(q, 'COMPLETED', {
          items: q.items.map((i) => ({ ...i, packageCondition: 'PACKED_OK', measuredTemperature: 0, acceptedQuantity })),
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
      const receiving = await go(await create(), 'RECEIVING');
      const short = { ...receiving.items[0], receivedQuantity: 5, varianceReason: 'Thiếu' };
      await assert.rejects(go(receiving,'QUALITY_CHECK',{items:[short]}), /giao bù/);
      const soon = await go(receiving,'QUALITY_CHECK',{items:[{...short,shortageAction:'AWAIT_REPLACEMENT',
        batchNumber:'SHORT', expiryDate:new Date(Date.now()+31*3600000).toISOString().slice(0,10)}]});
      await assert.rejects(approve(soon), /hạn còn lại/);
      const pair = await checkIn([10, 10]);
      for (const bad of [{measuredTemperature: 8}, {packageCondition: 'DAMAGED'}, {measuredTemperature: null}]) {
        const items = pair.items.map((i, index) => ({...i, acceptedQuantity: 10, packageCondition: 'PACKED_OK', measuredTemperature: 0, ...(index ? bad : {})}));
        await assert.rejects(go(pair, 'STORING', {items, qualityCheckPassed: true}));
      }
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
    await t.test('paid cancellation restores original lots once, picking waits, returns require QC', async () => {
      const sales = Object.assign(Object.create(OrderService.prototype), {
        orderRepository: repo(Order), logger: console,
      });
      const snapshot = async () => (await repo(Lot).find({order:{id:'ASC'}})).map(l => [l.id, l.remainingQty]);
      const before = await snapshot();
      const makeOrder = async (status) => {
        const id = randomUUID();
        const orderCode = 'ECOMM-' + id.slice(0,8).toUpperCase();
        await inventory.reserveInventory([{sku: product.sku, quantity: 1}], w.code, id);
        await save(Order, { id, reservationId:id, status, isPaid:true, totalAmount:25000,
          transactionId:'TXN12345678', paymentMethod:'MOMO', assignedWarehouseCode:w.code });
        const job = await save(OutboundOrder, {orderCode, status, warehouseCode:w.code});
        await save(OutboundOrderItem,{outboundOrderId:job.id, sku:product.sku, requestedQuantity:1, productName:product.name});
        return id;
      };
      const id = await makeOrder('PENDING');
      assert.notDeepEqual(await snapshot(), before);
      const result = await sales.cancelOrder(id);
      assert.equal(result.restockStatus,'RESTORED');
      assert.equal(result.refundStatus,'SIMULATED_REFUNDED');
      assert.equal(Number(result.refundAmount),25000);
      await sales.cancelOrder(id);
      await inventory.releaseReservation(id);
      assert.deepEqual(await snapshot(), before);
      const picking = await makeOrder('PICKING');
      assert.equal((await sales.cancelOrder(picking)).restockStatus,'WAITING_PUTAWAY');
      assert.notDeepEqual(await snapshot(), before);
      await sales.finishRestock(picking,'staff',w.code);
      assert.deepEqual(await snapshot(),before);
      const packed = await makeOrder('PACKED');
      await assert.rejects(sales.cancelOrder(packed));
      const failed = await makeOrder('FAILED_DELIVERY');
      const held = await snapshot();
      await assert.rejects(sales.cancelOrder(failed));
      assert.equal((await sales.cancelOrder(failed,{cancelledBy:'STAFF'})).restockStatus,'RETURN_QC');
      const receipt = await repo(InboundOrder).findOneByOrFail({orderCode:'RET-ECOMM-'+failed.slice(0,8).toUpperCase()});
      assert.equal(receipt.status,'PENDING');
      assert.equal(receipt.transactionType,'HANG_TRA_LAI');
      assert.deepEqual(await snapshot(),held);
    });
    await t.test('manual returns check the sale, total across lots and duplicate documents', async () => {
      const request = {transactionType:'HANG_TRA_LAI',warehouseCode:w.code, invoiceNumber:'#ABCD1234',supplierName:'Customer'};
      const line = {sku:product.sku,expectedQuantity:1,unit:product.unit};
      const receive = count => service.create({...request,items:Array(count).fill(line)}, 'Bearer test');
      await assert.rejects(receive(3), /SKU/);
      const receipt = await receive(2);
      assert.equal(receipt.expectedDate,null);
      assert.equal(receipt.arrivedAt,null);
      await assert.rejects(receive(1), /đã có phiếu/);
      const counted = await go(receipt,'RECEIVING');
      assert.ok(counted.arrivedAt);
      const counts = {items:counted.items.map((i,n)=>({...i,
        batchNumber:'RET'+n,expiryDate:'2099-01-01',receivedQuantity:1}))};
      await assert.rejects(go(counted,'QUALITY_CHECK',counts), /Không thể chuyển/);
      const inspection = await go(counted,'RETURN_INSPECTION',counts);
      await assert.rejects(go(inspection,'QUALITY_CHECK'), /đối chiếu/);
      const check = await go(inspection,'QUALITY_CHECK',{items:inspection.items.map(i=>({...i,
        returnCondition:i.batchNumber==='RET0'?'OPENED':'INTACT',returnReason:'Khách đổi ý'}))});
      await assert.rejects(approve(check,1), /cách ly/);
      const qc = await go(check,'STORING',{qualityCheckPassed:true,rejectionAction:'DISPOSAL',
        items:check.items.map(i=>({...i,acceptedQuantity:i.returnCondition==='INTACT'?1:0,measuredTemperature:2,
          packageCondition:'PACKED_OK',qcReason:i.returnCondition==='INTACT' ? '' : 'Đã mở'}))});
      const done = await go(qc,'COMPLETED',position(qc,['X8','X8']));
      assert.equal(done.status,'QUARANTINED');
      assert.equal((await repo(Lot).findOneByOrFail({location:'X8'})).remainingQty,1);
    });
    await t.test('purchase order locks delivery totals, reopens shortages, checks QR and audit trail', async () => {
      await assert.rejects(create(1,{purchaseOnly:true}), /quản lý/);
      const po = await create(1,{purchaseOnly:true},'Bearer manager');
      const delivery = (order,n,qty) => go(order,'DELIVERY',{deliveryNote:'note'+n, invoiceDate:'2025-01-01',
        invoiceNumber:'inv',delivererName:'Carrier',items:[{sku:product.sku, expectedQuantity:qty}]});
      const [a,b] = await Promise.all([delivery(po,1,6),delivery(po,1,6)]);
      assert.equal(a.id,b.id);
      const current = await service.findOne(po.id);
      await assert.rejects(delivery(current,2,5),/vượt/);
      const second = await delivery(current,2,4);
      assert.equal(second.purchaseOrderId,po.id);
      const receiving = await go(a,'RECEIVING');
      const check = await go(receiving,'QUALITY_CHECK',{items:receiving.items.map(i=>({...i,receivedQuantity:5,
        varianceReason:'Thiếu',shortageAction:'AWAIT_REPLACEMENT',batchNumber:'PO1',expiryDate:'2099-01-01'}))});
      const put = await approve(check);
      await assert.rejects(go(put,'COMPLETED',{items:put.items.map(i=>({...i,assignedSlotId:'X1',scannedSlot:'X2'}))}),/QR/);
      const back = await go(put,'RECEIVING');
      const qc = await go(back,'QUALITY_CHECK',{items:back.items.map(i=>({...i,receivedQuantity:5,expiryDate:'2099-01-01',shortageAction:'AWAIT_REPLACEMENT',varianceReason:'Thiếu'}))});
      await go(qc,'REJECTED',{rejectionReason:'Hỏng', rejectionAction:'RETURN_TO_SUPPLIER_AT_DOCK'});
      const view = (await service.findAll(w.code)).find(i=>i.id===po.id);
      assert.equal(view.balance[0].remaining,6);
      assert.equal(view.balance[0].pending,4);
      assert.equal(view.history.length,3);
    });
    await t.test('branch shipment cannot be received twice or altered', async () => {
      const transfer = {transactionType:'DIEU_CHUYEN',supplierId:'WH-001',invoiceNumber:'BR-001'};
      await assert.rejects(create(2,transfer),/khớp SKU/);
      await create(1,transfer);
      await assert.rejects(create(1,transfer),/đã có phiếu/);
    });
    await t.test('surplus requires a unique report, QR verification and manager posting', async () => {
      await assert.rejects(service.authorizedWarehouse('Bearer wrong',w.code),/kho khác/);
      const data={transactionType:'KIEM_KE_THUA',invoiceNumber:'AUD-01',supplierId:'AUDIT',supplierName:'Audit'};
      const request=await create(1,data);
      await assert.rejects(create(1,data), /đã có phiếu/);
      const receiving=await go(request,'RECEIVING');
      const qc=await go(receiving,'QUALITY_CHECK',{items:receiving.items.map(i=>({...i,receivedQuantity:10,
        batchNumber:'AUD',expiryDate:'2099-01-01'}))});
      const put=await approve(qc);
      await assert.rejects(go(put,'COMPLETED',position(put,['X1'])),/quản lý/);
      await assert.rejects(service.updateStatus(put.id,'COMPLETED',{revision:put.revision,items:put.items.map(i=>({...i,
        assignedSlotId:'X1'}))},'Bearer manager'),/QR/);
      const slot = (await inventory.receivingSlots(w.code))[0].code;
      const submitted = {revision:put.revision,...position(put,[slot])};
      const saved = await service.updateStatus(put.id,'COMPLETED',submitted,'Bearer manager');
      assert.equal(saved.status,'COMPLETED');
      await service.updateStatus(put.id,'COMPLETED',submitted,'Bearer manager');
      const lot=await repo(Lot).findOneByOrFail({location:slot});
      assert.equal(lot.remainingQty,10);
      await assert.rejects(inventory.adjustLotQuantity({lotId:lot.id,actualQuantity:lot.remainingQty+1}),/kiểm kê thừa/);
    });
    await t.test('on-site receiving timestamps once and ignores scheduled date', async () => {
      const arrival = await create(1,{receiveNow:true,expectedDate:'2099-11-12'});
      assert.equal(arrival.status,'RECEIVING');
      assert.equal(arrival.expectedDate,null);
      assert.ok(arrival.arrivedAt);
      const qc = await go(arrival,'QUALITY_CHECK',{items:arrival.items.map(i=>({...i,receivedQuantity:10}))});
      const recounted = await go(qc,'RECEIVING');
      assert.equal(+recounted.arrivedAt,+arrival.arrivedAt);
    });
    await t.test('outbound FEFO splits lots, rolls back shortages and posts once on retry', async () => {
      const warehouseCode = 'WH-TEST';
      const createLot = (code, expiry, quantity) => save(Lot, {
        lotCode:code, productId:product.id, warehouseCode, zone:'COOL', location:code,
        importDate:new Date(), supplierId:supplier.id, createdBy:'test',
        expiryDate:new Date(expiry), quantity, remainingQty:quantity,
      });
      const a = await createLot('A-test','2098-01-01',1.25);
      const b = await createLot('B-test','2099-01-01',2);
      const expired = await createLot('C-test','2001-01-01',1);
      const qty = async lot => (await repo(Lot).findOneByOrFail({id:lot.id})).remainingQty;
      const job = await save(OutboundOrder,{orderCode:'TEST-OUT', warehouseCode, status:'PENDING'});
      await save(OutboundOrderItem,{outboundOrderId:job.id, sku:product.sku, requestedQuantity:2});
      const dispatch = Object.assign(Object.create(OutboundOrderService.prototype), {
        orderRepository:repo(OutboundOrder), itemRepository:repo(OutboundOrderItem),
        rmqChannel:{publish:async()=>{}}, syncStatusToOrderService:async()=>{}, broadcastOrderEvent:()=>{},
      });
      const original = global.fetch;
      let request;
      global.fetch = async (url, options) => {
        if (url.includes('/inventory/fefo?')) return response(await inventory.getSmartFefoSuggestions(product.sku,2,warehouseCode));
        if (url.endsWith('/post-outbound')) {
          request = JSON.parse(options.body);
          try { return response(await inventory.postOutbound(request)); }
          catch (err) {return response({message:err.message},409);}
        }
        return response({});
      };
      try {
        await repo(OutboundOrder).update(job.id,{status:'PACKED'});
        await repo(OutboundOrderItem).update({outboundOrderId:job.id},{pickedQuantity:2});
        await assert.rejects(dispatch.applyFefoSuggestions(job.id),/phân bổ/);
        const picking = await dispatch.applyFefoSuggestions(job.id,true);
        assert.deepEqual(picking.items.map(i=>i.requestedQuantity).sort(),[0.75,1.25]);
        assert.ok(picking.items.every(i=>!i.pickedQuantity));
        await assert.rejects(dispatch.confirm(job.id,'test'),/đóng gói/);
        await dispatch.confirmPicking(job.id);
        await dispatch.updateStatus(job.id,'PACKED');
        await repo(Lot).update(b.id,{remainingQty:0});
        await assert.rejects(dispatch.confirm(job.id,'test'),/B-test/);
        assert.equal(await qty(a),1.25);
        assert.equal((await dispatch.findOne(job.id)).status,'PACKED');
        await repo(Lot).update(b.id,{remainingQty:2});
        await dispatch.confirm(job.id,'test');
        await dispatch.confirm(job.id,'test');
        assert.equal((await inventory.postOutbound(request)).replay,true);
        assert.equal(await qty(a),0);
        assert.equal(await qty(b),1.25);
        const line = {lotCode:expired.lotCode,sku:product.sku,quantity:1};
        await assert.rejects(inventory.postOutbound({...request,id:randomUUID(),lines:[line]}),/hạn sử dụng/);
        await assert.rejects(inventory.postOutbound({...request,id:randomUUID(),warehouseCode:'OTHER'}),/không khớp/);
        const qc = await dispatch.createRtvFromRejectedInbound({orderCode:'INB-TEST-QC',warehouseCode,
          items:[{sku:product.sku,requestedQuantity:1,batchNumber:b.lotCode}]});
        await dispatch.approve(qc.id);
        await dispatch.confirmPicking(qc.id);
        await dispatch.updateStatus(qc.id,'PACKED');
        await dispatch.confirm(qc.id,'test');
        assert.equal(await qty(b),1.25);
      } finally {global.fetch = original;}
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
