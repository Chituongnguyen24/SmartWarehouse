import { Controller, Get, Post, Put, Delete, Body, Query, Param, UseGuards, Request, BadRequestException, ForbiddenException } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../auth/user-role.enum';
import { ApiBearerAuth, ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryController {
  constructor(private inventoryService: InventoryService) {}

  @Get('movements')
  @ApiOperation({ summary: 'Get stock movements / audit trail for accounting & loss prevention' })
  getMovements(@Query('limit') limit?: number) {
    return this.inventoryService.findMovements(limit ? Number(limit) : 100);
  }

  @Get('suppliers')
  @ApiOperation({ summary: 'Get all suppliers with multi-parameter filtering' })
  @ApiQuery({ name: 'search', required: false, description: 'Search by name, code, taxCode, phone' })
  @ApiQuery({ name: 'status', required: false, description: 'Filter by status (ACTIVE, INACTIVE, ALL)' })
  @ApiQuery({ name: 'category', required: false, description: 'Filter by category (RAU_CU_QUA, THIT_CA_TUOI, etc.)' })
  getSuppliers(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('category') category?: string,
  ) {
    return this.inventoryService.findAllSuppliers({ search, status, category });
  }

  @Get('suppliers/:id')
  @ApiOperation({ summary: 'Get supplier details and linked inventory stats' })
  getSupplierById(@Param('id') id: string) {
    return this.inventoryService.findSupplierById(id);
  }

  @Post('suppliers')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.WAREHOUSE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Register a new supplier' })
  createSupplier(@Body() body: any) {
    return this.inventoryService.createSupplier(body);
  }

  @Put('suppliers/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.WAREHOUSE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update a supplier' })
  updateSupplier(@Param('id') id: string, @Body() body: any) {
    return this.inventoryService.updateSupplier(id, body);
  }

  @Delete('suppliers/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Delete or deactivate a supplier (Admin only)' })
  async deleteSupplier(@Param('id') id: string) {
    return this.inventoryService.deleteSupplier(id);
  }

  @Get('lots')
  @ApiOperation({ summary: 'Get active warehouse lots with filtering and pagination' })
  getLots(
    @Query('warehouseCode') warehouseCode?: string,
    @Query('zone') zone?: string,
    @Query('limit') limit?: number,
    @Query('search') search?: string,
  ) {
    return this.inventoryService.findAllLots({
      warehouseCode,
      zone,
      limit: limit ? Number(limit) : undefined,
      search,
    });
  }

  @Get('receiving-slots')
  receivingSlots(@Query('warehouseCode') warehouse: string) {
    return this.inventoryService.receivingSlots(warehouse);
  }

  @Post('receipts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.WAREHOUSE_MANAGER, UserRole.ADMIN)
  postReceipt(@Body() body: any, @Request() req: any) {
    if (req.user.role !== UserRole.ADMIN && (!req.user.warehouseCode || req.user.warehouseCode !== body?.warehouseCode))
      throw new ForbiddenException('Bạn không có quyền nhập hàng vào kho này.');
    return this.inventoryService.postReceipt(body, req.user.id);
  }

  @Post('lots/export')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.WAREHOUSE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Export/consume stock from a lot' })
  exportStock(@Body() body: any, @Request() req: any) {
    return this.inventoryService.exportStock({
      ...body,
      performedBy: req?.user?.id || 'system-staff',
    });
  }

  @Delete('lots/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.WAREHOUSE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Xóa hoàn toàn lô hàng khỏi cơ sở dữ liệu và giải phóng kệ' })
  deleteLot(@Param('id') id: string) {
    return this.inventoryService.deleteLot(id);
  }

  @Get('substitutes')
  @ApiOperation({ summary: 'Suggest alternative lots (same SKU) and top 2-3 equivalent SKUs' })
  getSubstitutes(
    @Query('sku') sku: string,
    @Query('warehouseCode') warehouseCode: string,
    @Query('quantity') quantity?: string,
    @Query('excludeLotCode') excludeLotCode?: string,
  ) {
    if (!sku) throw new BadRequestException('Thiếu tham số sku.');
    return this.inventoryService.suggestSubstitutions({
      sku,
      warehouseCode: warehouseCode || 'WH-006',
      quantity: quantity ? Number(quantity) : 1,
      excludeLotCode,
    });
  }

  @Post('substitutions/suggest')
  @ApiOperation({ summary: 'Suggest alternative lots and top 2-3 equivalent SKUs (POST)' })
  suggestSubstitutions(
    @Body() body: { sku: string; warehouseCode?: string; quantity?: number; excludeLotCode?: string },
  ) {
    if (!body?.sku) throw new BadRequestException('Thiếu tham số sku.');
    return this.inventoryService.suggestSubstitutions({
      sku: body.sku,
      warehouseCode: body.warehouseCode || 'WH-006',
      quantity: Number(body.quantity || 1),
      excludeLotCode: body.excludeLotCode,
    });
  }

  @Get('fefo')
  @ApiOperation({ summary: 'Get smart FEFO extraction suggestions for a product' })
  @ApiQuery({ name: 'sku', type: String, example: 'MILK-DALAT-1L' })
  @ApiQuery({ name: 'quantity', type: Number, example: 50 })
  @ApiQuery({ name: 'warehouseId', type: String, required: false, example: 'WH-001' })
  getFefoSuggestions(
    @Query('sku') sku: string,
    @Query('quantity') quantity: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    if (!sku || !quantity) {
      throw new BadRequestException('sku and quantity parameters are required');
    }
    return this.inventoryService.getSmartFefoSuggestions(sku, Number(quantity), warehouseId);
  }

  @Get('warehouse-stock')
  @ApiOperation({ summary: 'Get available stock of products grouped by warehouse' })
  @ApiQuery({ name: 'skus', type: String, example: 'MILK-DALAT-1L,NOODLE-HAOHAO' })
  getWarehouseStock(@Query('skus') skus: string) {
    if (!skus) {
      throw new BadRequestException('skus parameter is required (comma-separated)');
    }
    const skuList = skus.split(',').map(s => s.trim());
    return this.inventoryService.getWarehouseStock(skuList);
  }

  @Get('expiry-alert')
  @ApiOperation({ summary: 'Get expiry alert report' })
  @ApiQuery({ name: 'days', type: Number, required: false, example: 7 })
  getExpiryAlert(@Query('days') days: string) {
    const filterDays = days ? parseInt(days) : 7;
    return this.inventoryService.getExpiryAlertReport(filterDays);
  }

  @Get('flashsale-suggestions')
  @ApiOperation({ summary: 'Get smart Flash Sale clearance suggestions based on lots, expiry and stock' })
  @ApiQuery({ name: 'warehouseCode', required: false, example: 'WH-006' })
  getFlashSaleSuggestions(@Query('warehouseCode') warehouseCode?: string) {
    return this.inventoryService.getFlashSaleSuggestions(warehouseCode);
  }

  @Put('lots/:id/risk')
  @Roles(UserRole.WAREHOUSE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Update a lot\'s risk score and status (called by AI service)' })
  updateLotRisk(
    @Param('id') id: string,
    @Body() body: { riskScore: number; status: string },
  ) {
    return this.inventoryService.updateLotRisk(id, body.riskScore, body.status as any);
  }

  @Post('lots/:id/adjust')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.WAREHOUSE_STAFF, UserRole.WAREHOUSE_MANAGER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Adjust stock quantity of a lot after cycle count' })
  adjustLotQuantity(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.inventoryService.adjustLotQuantity({
      lotId: id,
      warehouseCode: req.user.role === UserRole.ADMIN ? undefined : req.user.warehouseCode || 'UNASSIGNED',
      actualQuantity: body.actualQuantity,
      reason: body.reason,
      performedBy: req?.user?.id || 'system-mgr',
    });
  }
}
