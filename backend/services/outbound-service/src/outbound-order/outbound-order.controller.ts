import { Ip, Controller, Get, Post, Put, Patch, Body, Param, Query, Headers, UnauthorizedException, ServiceUnavailableException, ForbiddenException } from '@nestjs/common';
import { OutboundOrderService } from './outbound-order.service';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';

@ApiTags('outbound-orders')
@Controller('outbound-orders')
export class OutboundOrderController {
  constructor(private service: OutboundOrderService) {}

  private async authenticatedUser(authorization: string) {
    if (!authorization?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Vui lòng đăng nhập để xử lý phiếu xuất.');
    }
    const base = process.env.USER_SERVICE_URL || 'http://localhost:3012';
    const response = await fetch(base + '/auth/me', {
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (!response || response.status >= 500) {
      throw new ServiceUnavailableException('Chưa xác minh được tài khoản. Vui lòng thử lại.');
    }
    if (!response.ok) throw new UnauthorizedException('Phiên đăng nhập đã hết hạn.');
    const user = await response.json();
    const name = user.name?.trim() || user.email?.trim();
    if (user.status !== 'ACTIVE' || !name || user.role === 'CUSTOMER') {
      throw new ForbiddenException('Tài khoản không thể xử lý phiếu xuất.');
    }
    return { ...user, name };
  }

  private async currentOperator(authorization: string) {
    const user = await this.authenticatedUser(authorization);
    const canExport = ['ADMIN', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF'].includes(user.role);
    if (!canExport) throw new ForbiddenException('Chỉ nhân sự kho được xử lý phiếu xuất.');
    return { name: user.name, role: user.role, inventoryAuth: authorization, warehouse:user.role === 'ADMIN' ? null : user.warehouseCode };
  }

  private async operatorFor(id: string, auth: string) {
    const actor = await this.currentOperator(auth);
    if (actor.warehouse && (await this.service.findOne(id)).warehouseCode !== actor.warehouse)
      throw new ForbiddenException('Phiếu không thuộc kho được phân công.');
    return actor;
  }

  @Post()
  @ApiOperation({ summary: 'Bước 1: Tạo yêu cầu xuất kho' })
  async create(@Body() body: any, @Headers('authorization') authorization: string,
    @Ip() ip:string, @Headers('x-warehouse-key') key:string, @Headers('origin') origin?:string) {
    if (/^(ECOMM-|TRF-EXP-)/.test(body.orderCode || '')) {
      this.checkInternal(ip,key,origin);
      if (!body.reservationId || !body.requestedBy) throw new ForbiddenException('Thiếu phân bổ của đơn gốc.');
      return this.service.create(body);
    }
    const actor = await this.currentOperator(authorization);
    if (actor.warehouse && actor.warehouse !== body.warehouseCode) throw new ForbiddenException();
    return this.service.create({
      ...body,
      requestedBy: actor.name,
      requesterName: body.requesterName?.trim() || actor.name,
    }, actor.inventoryAuth);
  }

  @Post('split-create')
  @ApiOperation({ summary: 'Tạo yêu cầu xuất kho với logic chia tách (Split Order) tự động' })
  async splitCreate(@Body() body: any, @Headers('authorization') auth:string) {
    const actor = await this.currentOperator(auth);
    if (actor.warehouse || /^(ECOMM-|TRF-EXP-)/.test(body.orderCode || '')) throw new ForbiddenException();
    return this.service.splitCreate(body);
  }

  private checkInternal(ip:string,key:string,origin?:string) {
    const secret = process.env.WAREHOUSE_INTERNAL_KEY;
    const localDev = process.env.NODE_ENV !== 'production' && !origin &&
      ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(ip);
    if (secret ? key !== secret : !localDev || key !== 'local-service')
      throw new ForbiddenException('Chỉ cho phép dịch vụ nội bộ.');
  }

  @Post('disposal-from-rejected-inbound')
  @ApiOperation({ summary: 'Tự động tạo lệnh xuất tiêu hủy từ phiếu nhập bị từ chối QC' })
  createDisposalFromRejectedInbound(@Body() body: any, @Ip() ip: string,
    @Headers('x-warehouse-key') key: string, @Headers('origin') origin?: string) {
    this.checkInternal(ip,key,origin);
    return this.service.createDisposalFromRejectedInbound(body);
  }

  @Post('rtv-from-rejected-inbound')
  @ApiOperation({ summary: 'Tự động tạo lệnh xuất trả Nhà Cung Cấp (RTV) từ phiếu nhập bị từ chối QC' })
  createRtvFromRejectedInbound(@Body() body: any, @Ip() ip: string,
    @Headers('x-warehouse-key') key: string, @Headers('origin') origin?: string) {
    this.checkInternal(ip,key,origin);
    return this.service.createRtvFromRejectedInbound(body);
  }

  @Post('calculate-nearest')
  @ApiOperation({ summary: 'Tính toán và chọn kho hàng gần nhất dựa trên tọa độ và tồn kho' })
  calculateNearest(@Body() body: { latitude: number; longitude: number; items: any[] }) {
    return this.service.calculateNearestWarehouse(body);
  }

  @Post('sync-lot-locations')
  @ApiOperation({ summary: 'Đồng bộ lại vị trí kệ và mã lô hàng thực tế cho toàn bộ đơn hàng' })
  syncLotLocations() {
    return this.service.syncLotLocationsForAllPendingOrders();
  }

  @Post('iot/locate-shelf')
  @ApiOperation({ summary: 'IoT: Phát lệnh tìm vị trí kệ hàng (Nháy đèn & Còi)' })
  locateShelf(
    @Body() body: { warehouseCode?: string; shelfCode: string; slotCode?: string; productName?: string; qty?: number; step?: number; totalSteps?: number; orderId?: string },
    @Headers('authorization') authHeader?: string,
  ) {
    return this.service.triggerIotLocateShelf(body, authHeader);
  }

  @Post('iot/chirp-shelf')
  @ApiOperation({ summary: 'IoT: Bóp còi Smartkey tìm kệ (như Smartkey xe máy/ô tô)' })
  chirpShelf(
    @Body() body: { warehouseCode?: string; shelfCode: string },
    @Headers('authorization') authHeader?: string,
  ) {
    return this.service.triggerIotChirpShelf(body, authHeader);
  }

  @Post('iot/complete-shelf')
  @ApiOperation({ summary: 'IoT: Hoàn tất lấy hàng tại kệ -> Tự động tắt đèn kệ' })
  completeShelf(
    @Body() body: { warehouseCode?: string; shelfCode: string; orderId?: string },
    @Headers('authorization') authHeader?: string,
  ) {
    return this.service.triggerIotCompleteShelf(body, authHeader);
  }

  @Post('iot/stop-shelf')
  @ApiOperation({ summary: 'IoT: Tắt đèn và còi kệ (Dừng định vị / hoàn tất kiểm kê)' })
  stopShelf(
    @Body() body: { warehouseCode?: string; shelfCode: string },
    @Headers('authorization') authHeader?: string,
  ) {
    return this.service.triggerIotStopShelf(body, authHeader);
  }

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách đơn xuất kho' })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'warehouseCode', required: false })
  findAll(@Query('status') status?: string, @Query('warehouseCode') warehouseCode?: string) {
    return this.service.findAll(status, warehouseCode);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Thống kê đơn xuất kho' })
  getStats() {
    return this.service.getStats();
  }

  @Get('locks')
  @ApiOperation({ summary: 'Lấy danh sách các đơn hàng đang bị khóa thao tác' })
  getLocks() {
    return this.service.getActiveLocks();
  }

  @Get('outbox/stats')
  @ApiOperation({ summary: 'Lấy thống kê Transactional Outbox Events (Pending, Processed, Failed)' })
  getOutboxStats() {
    return this.service.getOutboxStats();
  }

  @Post(':id/saga')
  @ApiOperation({ summary: 'Kích hoạt Distributed Saga Orchestrator cho đơn xuất kho (Reserve -> Transport -> Approve/Compensate)' })
  async executeSaga(@Param('id') id: string, @Headers('authorization') auth:string) {
    await this.operatorFor(id,auth);
    return this.service.executeSaga(id);
  }

  @Post(':id/lock')
  @ApiOperation({ summary: 'Khóa đơn hàng tránh thao tác đồng thời (Concurrency Mutex Lock)' })
  lockOrder(@Param('id') id: string, @Body() body: { userId: string; userName: string; role?: string }) {
    return this.service.lockOrder(id, body);
  }

  @Post(':id/unlock')
  @ApiOperation({ summary: 'Mở khóa đơn hàng' })
  unlockOrder(@Param('id') id: string, @Body() body?: { userId?: string }) {
    return this.service.unlockOrder(id, body?.userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Lấy chi tiết đơn xuất kho' })
  findOne(@Param('id') id: string) {
    return this.service.findOne(id);
  }

  @Put(':id/approve')
  @Post(':id/approve')
  @ApiOperation({ summary: 'Quản lý duyệt tiếp nhận đơn hàng và giao việc lấy hàng cho kho' })
  async approve(@Param('id') id: string, @Headers('authorization') auth: string) {
    await this.operatorFor(id, auth);
    return this.service.approve(id);
  }

  @Put(':id/fefo-suggestions')
  @ApiOperation({ summary: 'Bước 2-3: Áp dụng gợi ý FEFO cho đơn xuất' })
  async applyFefo(@Param('id') id: string, @Headers('authorization') auth: string, @Body() body?: {repick?:boolean}) {
    await this.operatorFor(id, auth);
    return this.service.applyFefoSuggestions(id, body?.repick === true);
  }

  @Put(':id/confirm-picking')
  @Post(':id/confirm-picking')
  @ApiOperation({ summary: 'Bước 4: Xác nhận đã lấy hàng -> Chuyển sang Đóng Gói (PACKED)' })
  async confirmPicking(@Param('id') id: string, @Headers('authorization') auth: string) {
    await this.operatorFor(id, auth);
    return this.service.confirmPicking(id);
  }

  @Put(':id/confirm')
  @Post(':id/confirm')
  @ApiOperation({ summary: 'Bước 5: Xác nhận xuất kho & Trừ tồn DB' })
  async confirm(@Param('id') id: string, @Headers('authorization') authorization: string) {
    const actor = await this.operatorFor(id, authorization);
    return this.service.confirm(id, actor.name, actor.inventoryAuth);
  }

  @Put(':id/assign-driver')
  @Post(':id/assign-driver')
  @ApiOperation({ summary: 'Phân công tài xế cho đơn xuất kho / tiêu hủy' })
  async assignDriver(@Param('id') id: string, @Body() body: any, @Headers('authorization') auth: string) {
    const actor = await this.operatorFor(id, auth);
    if (!['ADMIN', 'WAREHOUSE_MANAGER'].includes(actor.role)) throw new ForbiddenException('Chỉ quản lý được phân công tài xế.');
    const base = process.env.USER_SERVICE_URL || 'http://localhost:3012';
    const response = await fetch(base + '/users/drivers?status=ACTIVE', {
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    const staff = response?.ok ? await response.json().catch(() => null) : null;
    if (!Array.isArray(staff)) {
      throw new ServiceUnavailableException('Chưa kiểm tra được danh sách tài xế nội bộ. Vui lòng thử lại.');
    }
    const code = body?.assignedDriverId || body?.driverId;
    const driver = staff.find(person => person.code && person.code === code &&
      person.role === 'DRIVER' && person.status === 'ACTIVE');
    if (!driver) throw new ForbiddenException('Chỉ phân công cho nhân viên giao hàng C.T Mart đang hoạt động.');
    return this.service.assignDriver(id, {
      driverId: driver.code,
      driverName: driver.name,
      driverPhone: driver.phone,
      driverPlate: driver.licensePlate || body.assignedDriverPlate || body.driverPlate,
    });
  }

  @Put(':id/arrive')
  async arrive(@Param('id') id: string, @Headers('authorization') auth: string) {
    const driver = await this.authenticatedUser(auth);
    if (driver.role !== 'DRIVER') throw new ForbiddenException('Chỉ tài xế được báo đến kho.');
    return this.service.arriveForPickup(id, driver.code || driver.id);
  }

  @Put(':id/ship')
  @ApiOperation({ summary: 'Xác nhận bàn giao hàng cho tài xế tại kho' })
  async ship(@Param('id') id: string, @Headers('authorization') auth: string, @Body() body: any) {
    const actor = await this.operatorFor(id, auth);
    return this.service.ship(id, body?.driverId, body?.driverArrivedAt, actor.name);
  }

  @Post(':id/create-return-inbound')
  @ApiOperation({ summary: 'Tạo phiếu nhập hàng hoàn trong inbound-service cho đơn xuất kho' })
  async createReturnInbound(@Param('id') id: string, @Headers('authorization') auth: string) {
    await this.operatorFor(id, auth);
    const order = await this.service.findOne(id);
    if (!['FAILED_DELIVERY','RETURN_TO_WAREHOUSE'].includes(order.status)) throw new ForbiddenException('Đơn chưa chuyển về kho.');
    return this.service.createReturnInboundOrder(order);
  }

  @Patch(':id/status')
  @Put(':id/status')
  @ApiOperation({ summary: 'Cập nhật trạng thái đơn xuất kho' })
  updateStatus(@Param('id') id: string, @Body() body: any, @Headers('authorization') auth: string) {
    if (body?.status === 'CONFIRMED') return this.confirm(id, auth);
    if (body?.status === 'CANCELLED') return this.cancel(id, auth);
    return this.service.updateStatus(id, body?.status, body);
  }

  @Put(':id/deliver')
  @ApiOperation({ summary: 'Xác nhận giao hàng thành công (DELIVERED)' })
  deliver(@Param('id') id: string, @Body() body?: any) {
    return this.service.updateStatus(id, 'DELIVERED', body);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Chỉnh sửa thông tin phiếu xuất kho' })
  async update(@Param('id') id: string, @Body() body: any, @Headers('authorization') auth:string) {
    const actor = await this.operatorFor(id,auth);
    if (actor.warehouse && body.warehouseCode && body.warehouseCode !== actor.warehouse) throw new ForbiddenException();
    return this.service.updateOrder(id, body);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Chỉnh sửa thông tin phiếu xuất kho' })
  async updatePut(@Param('id') id: string, @Body() body: any, @Headers('authorization') auth:string) {
    const actor = await this.operatorFor(id,auth);
    if (actor.warehouse && body.warehouseCode && body.warehouseCode !== actor.warehouse) throw new ForbiddenException();
    return this.service.updateOrder(id, body);
  }

  @Post(':id/stop-fulfillment')
  stop(@Param('id') id: string, @Body() body: { returned?: boolean }, @Ip() ip: string,
    @Headers('x-warehouse-key') key: string, @Headers('origin') origin?: string) {
    this.checkInternal(ip,key,origin);
    return this.service.stopFulfillment(id, body?.returned === true);
  }

  @Put(':id/cancel')
  @ApiOperation({ summary: 'Hủy đơn xuất kho & Hoàn kho (PUT)' })
  async cancel(@Param('id') id: string, @Headers('authorization') auth: string, @Body() input?: {returnedToShelf?:boolean}) {
    await this.operatorFor(id, auth);
    return this.service.cancel(id, auth, input?.returnedToShelf === true);
  }

  @Post(':id/cancel')
  cancelPost(@Param('id') id: string, @Headers('authorization') auth: string) {
    return this.cancel(id, auth);
  }
}
