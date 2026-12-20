import { Ip, Controller, ForbiddenException, Headers, Get, Post, Patch, Body, Param, NotFoundException, Query } from '@nestjs/common';
import { InboundOrderService } from './inbound-order.service';
import { MLDemandForecastingService } from './ml-demand-forecasting.service';
import { ExternalMarketIntelligenceService } from './external-market-intelligence.service';

@Controller('inbound-orders')
export class InboundOrderController {
  constructor(
    private readonly inboundOrderService: InboundOrderService,
    private readonly mlDemandForecastingService: MLDemandForecastingService,
    private readonly externalMarketIntelligenceService: ExternalMarketIntelligenceService,
  ) {}

  // ── AI & ML DEMAND FORECASTING ENDPOINTS ──
  @Get('ai-forecast')
  async getAIForecast(
    @Query('recalculate') recalculate?: string,
    @Query('warehouseCode') warehouseCode?: string,
    @Query('eventId') eventId?: string,
  ) {
    try {
      const force = recalculate === 'true';
      return await this.mlDemandForecastingService.getForecast(warehouseCode, force, eventId);
    } catch (err) {
      console.error('[InboundOrderController] Error in getAIForecast:', err);
      throw err;
    }
  }

  @Get('ai-forecast/market-insights')
  async getMarketInsights(@Query('eventId') eventId?: string) {
    return this.externalMarketIntelligenceService.generateMarketInsights(eventId);
  }

  @Get('ai-forecast/sku/:sku')
  async getSkuForecast(
    @Param('sku') sku: string,
    @Query('warehouseCode') warehouseCode?: string,
    @Query('eventId') eventId?: string,
  ) {
    const result = await this.mlDemandForecastingService.getSkuForecast(sku, warehouseCode, eventId);
    if (!result) throw new NotFoundException(`Forecast data not found for SKU: ${sku}`);
    return result;
  }

  @Post('ai-forecast/recalculate')
  async recalculateForecast(
    @Query('warehouseCode') warehouseCode?: string,
    @Query('eventId') eventId?: string,
  ) {
    return this.mlDemandForecastingService.computeFullForecast(warehouseCode, eventId);
  }

  // ── STANDARD INBOUND ORDER ENDPOINTS ──
  @Get()
  async findAll(@Query('warehouseCode') warehouseCode: string, @Headers('authorization') auth:string) {
    return this.inboundOrderService.findAll(await this.inboundOrderService.authorizedWarehouse(auth,warehouseCode));
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Headers('authorization') auth:string, @Ip() ip:string,
    @Headers('x-warehouse-key') key:string, @Headers('origin') origin?:string) {
    if (!auth) this.checkInternal(ip,key,origin);
    const order = await this.inboundOrderService.findOne(id);
    if (!order) throw new NotFoundException('Inbound order not found');
    if (auth) await this.inboundOrderService.authorizedWarehouse(auth,order.warehouseCode);
    return order;
  }

  private checkInternal(ip: string, key: string, origin?: string) {
    const secret = process.env.WAREHOUSE_INTERNAL_KEY;
    const localDev = process.env.NODE_ENV !== 'production' && !origin &&
      ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(ip);
    if (secret ? key !== secret : !localDev || key !== 'local-service')
      throw new ForbiddenException('Chỉ cho phép dịch vụ nội bộ.');
  }

  @Post()
  async create(@Body() createDto: any, @Headers('authorization') authorization: string,
    @Ip() ip: string, @Headers('x-warehouse-key') key: string, @Headers('origin') origin?: string) {
    if (/^(RET-|TRF-IMP-)/.test(String(createDto.orderCode || '').trim())) this.checkInternal(ip, key, origin);
    return this.inboundOrderService.create(createDto, authorization);
  }

  @Post('stop-transfer/:key')
  stopTransfer(@Param('key') transferKey: string, @Ip() ip: string,
    @Headers('x-warehouse-key') key: string, @Headers('origin') origin?: string) {
    this.checkInternal(ip, key, origin);
    return this.inboundOrderService.stopTransfer(transferKey);
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Headers('authorization') authorization: string,
    @Body() body: any,
  ) {
    return this.inboundOrderService.updateStatus(id, body.status, body, authorization);
  }
}
