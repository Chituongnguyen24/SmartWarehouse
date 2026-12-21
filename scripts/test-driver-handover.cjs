// Run after npm run build -w backend/services/outbound-service
const test = require('node:test');
const assert = require('node:assert/strict');
const { OutboundOrderService } = require('../backend/services/outbound-service/dist/outbound-order/outbound-order.service');
const { OutboundOrderController } = require('../backend/services/outbound-service/dist/outbound-order/outbound-order.controller');

test('Only management may dispatch and warehouse staff must verify the current pickup', async t => {
  const service = Object.create(OutboundOrderService.prototype);
  const controller = new OutboundOrderController(service);
  const order = { id: 'fixture', warehouseCode: 'WH-006', status: 'PACKED' };
  const events = [];
  service.findOne = async () => order;
  service.saveActive = async current => current;
  service.broadcastOrderEvent = () => {};
  service.syncStatusToOrderService = async (_, status) => events.push(status);
  const staff = [
    { role: 'WAREHOUSE_MANAGER', code: 'manager' },
    { role: 'WAREHOUSE_STAFF', code: 'staff' },
    { role: 'DRIVER', code: 'A' },
    { role: 'DRIVER', code: 'B' },
  ].map(user => ({ name: user.code, status: 'ACTIVE', warehouseCode: 'WH-006', phone: '0900000000', ...user }));
  t.mock.method(global, 'fetch', async (url, options) => {
    if (url.endsWith('/auth/me')) {
      return Response.json(staff.find(person => 'Bearer ' + person.code === options.headers.Authorization));
    }
    if (url.includes('/users/drivers')) return Response.json(staff.filter(u => u.role === 'DRIVER'));
    if (url.endsWith('/orders/broadcast')) return Response.json({});
    throw new Error('Unexpected request ' + url);
  });
  const assign = (driverId, actor = 'manager') => controller.assignDriver(order.id, {
    driverId, driverName: 'forged', driverPlate: 'TEST', status: 'SHIPPED',
  }, 'Bearer ' + actor);
  const arrive = id => controller.arrive(order.id, 'Bearer ' + id);
  const ship = body => controller.ship(order.id, 'Bearer staff', body);
  const blocked = (promise, code = 409) => assert.rejects(promise, e => e.getStatus?.() === code);

  await blocked(assign('A'));
  Object.assign(order, { status: 'CONFIRMED', confirmedAt: new Date() });
  await blocked(ship({}));
  await blocked(assign('A', 'staff'), 403);
  await blocked(assign('external'), 403);
  await blocked(service.updateStatus(order.id, 'SHIPPED'));
  await assign('A');
  assert.equal(order.assignedDriverName, 'A');
  assert.equal(order.status, 'READY_FOR_DELIVERY');
  await blocked(ship({ driverId: 'A' }));
  await blocked(arrive('B'));
  await blocked(arrive('staff'), 403);
  await arrive('A');
  const stale = { driverId: 'A', driverArrivedAt: order.driverArrivedAt.toISOString() };
  await assign('B');
  assert.equal(order.driverArrivedAt, null);
  await blocked(ship(stale));
  await arrive('B');
  await blocked(ship(stale));
  const current = { driverId: 'B', driverArrivedAt: order.driverArrivedAt.toISOString() };
  await blocked(ship({ ...current, driverArrivedAt: 'outdated' }));
  assert.deepEqual(events, []);
  await ship(current);
  assert.equal(order.status, 'SHIPPED');
  assert.equal(order.handedOverBy, 'staff');
  await blocked(ship(current));
  await blocked(assign('A'), 400);
  assert.deepEqual(events, ['DELIVERING']);
});
