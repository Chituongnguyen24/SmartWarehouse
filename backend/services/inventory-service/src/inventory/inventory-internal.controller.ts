import { Ip, Controller, Headers, ForbiddenException, Post, Body, Get, Query, BadRequestException } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { ApiTags, ApiOperation } from '@nestjs/swagger';

@ApiTags('inventory-internal')
@Controller('internal/inventory')
export class InventoryInternalController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Post('reserve')
  @ApiOperation({ summary: 'Reserve inventory for an order (Internal API)' })
  async reserve(@Body() body: { items: { sku: string; quantity: number }[], warehouseId?: string; reservationId?: string }) {
    if (!body.items || body.items.length === 0) {
      throw new BadRequestException('Items array is required');
    }
    const allocations = await this.inventoryService.reserveInventory(body.items, body.warehouseId, body.reservationId);
    return { message: 'Inventory reserved successfully', allocations };
  }

  @Post('release-reservation')
  releaseReservation(@Body() body: { reservationId: string; actor?: string }, @Ip() ip: string,
    @Headers('x-warehouse-key') key: string, @Headers('origin') origin?: string) {
    this.checkInternal(ip, key, origin);
    return this.inventoryService.releaseReservation(body.reservationId, body.actor);
  }

  @Post('post-outbound')
  postOutbound(@Body() body: Parameters<InventoryService['postOutbound']>[0], @Ip() ip: string,
    @Headers('x-warehouse-key') key: string, @Headers('origin') origin?: string) {
    this.checkInternal(ip, key, origin);
    return this.inventoryService.postOutbound(body);
  }

  private checkInternal(ip: string, key: string, origin?: string) {
    const secret = process.env.WAREHOUSE_INTERNAL_KEY;
    const localDev = process.env.NODE_ENV !== 'production' && !origin &&
      ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(ip);
    if (secret ? key !== secret : !localDev || key !== 'local-service')
      throw new ForbiddenException('Chỉ cho phép dịch vụ nội bộ.');
  }

  @Get('warehouse-stock')
  @ApiOperation({ summary: 'Get available stock grouped by warehouse (Internal API)' })
  getWarehouseStock(@Query('skus') skus: string) {
    if (!skus) {
      throw new BadRequestException('skus parameter is required (comma-separated)');
    }
    const skuList = skus.split(',').map(s => s.trim());
    return this.inventoryService.getWarehouseStock(skuList);
  }
}
