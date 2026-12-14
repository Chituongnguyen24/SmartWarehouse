import { Injectable, OnModuleInit, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Shelf } from './shelf.entity';
import { ZoneService } from '../zone/zone.service';

@Injectable()
export class ShelfService implements OnModuleInit {
  constructor(
    @InjectRepository(Shelf)
    private shelfRepository: Repository<Shelf>,
    private zoneService: ZoneService,
  ) {}

  async onModuleInit() {
    // Auto-seed shelves for each zone
    const zones = await this.zoneService.findAll();
    const shelfSeeds = {
      COLD: [
        { code: 'CL-A', name: 'Kệ A - Kho lạnh', maxSlots: 20, floor: 1 },
        { code: 'CL-B', name: 'Kệ B - Kho lạnh', maxSlots: 20, floor: 1 },
        { code: 'CL-C', name: 'Kệ C - Kho lạnh', maxSlots: 20, floor: 2 },
      ],
      FROZEN: [
        { code: 'FR-A', name: 'Kệ A - Kho đông', maxSlots: 16, floor: 1 },
        { code: 'FR-B', name: 'Kệ B - Kho đông', maxSlots: 16, floor: 1 },
      ],
      DRY: [
        { code: 'DR-A', name: 'Kệ A - Kho khô', maxSlots: 30, floor: 1 },
        { code: 'DR-B', name: 'Kệ B - Kho khô', maxSlots: 30, floor: 1 },
        { code: 'DR-C', name: 'Kệ C - Kho khô', maxSlots: 20, floor: 2 },
      ],
    };

    for (const zone of zones) {
      const zoneType = zone.code.includes('_') ? zone.code.split('_')[1] : zone.code;
      const seeds = shelfSeeds[zoneType];
      if (!seeds) continue;

      const prefix = zone.code.includes('_') ? zone.code.split('_')[0] : '';

      for (const seed of seeds) {
        const uniqueShelfCode = prefix ? `${prefix}_${seed.code}` : seed.code;
        const exists = await this.shelfRepository.findOneBy({ code: uniqueShelfCode });
        if (!exists) {
          try {
            await this.shelfRepository.save(this.shelfRepository.create({
              ...seed,
              code: uniqueShelfCode,
              zoneId: zone.id,
            }));
            console.log(`[SHELF SERVICE] Seeded shelf: ${uniqueShelfCode} in zone ${zone.code}`);
          } catch (e) {
            // Ignore duplicate keys during seeding
          }
        }
      }
    }
  }

  async findAll(): Promise<Shelf[]> {
    return this.shelfRepository.find({ relations: ['zone'] });
  }

  async findByZone(zoneId: string): Promise<Shelf[]> {
    return this.shelfRepository.find({ where: { zoneId } });
  }

  async findOne(id: string): Promise<Shelf> {
    const shelf = await this.shelfRepository.findOne({ where: { id }, relations: ['zone'] });
    if (!shelf) throw new NotFoundException(`Shelf with ID ${id} not found`);
    return shelf;
  }

  async create(dto: Partial<Shelf>): Promise<Shelf> {
    if (dto.code) {
      const existing = await this.shelfRepository.findOneBy({ code: dto.code });
      if (existing) {
        await this.shelfRepository.update(existing.id, { ...dto, isDeleted: false });
        return this.findOne(existing.id);
      }
    }
    return this.shelfRepository.save(this.shelfRepository.create(dto));
  }

  async findByWarehouse(warehouseCode: string): Promise<Shelf[]> {
    return this.shelfRepository.find({ where: { warehouseCode } });
  }

  async upsertRackState(dto: {
    code: string;
    name: string;
    warehouseCode: string;
    zoneType: string;
    maxCapacity: number;
    isDeleted?: boolean;
  }): Promise<Shelf> {
    const existing = await this.shelfRepository.findOneBy({ code: dto.code });
    if (existing) {
      await this.shelfRepository.update(existing.id, {
        name: dto.name,
        warehouseCode: dto.warehouseCode,
        zoneType: dto.zoneType,
        maxCapacity: dto.maxCapacity,
        isDeleted: dto.isDeleted ?? false,
      });
      return this.findOne(existing.id);
    }
    return this.shelfRepository.save(
      this.shelfRepository.create({
        code: dto.code,
        name: dto.name,
        warehouseCode: dto.warehouseCode,
        zoneType: dto.zoneType,
        maxCapacity: dto.maxCapacity,
        isDeleted: dto.isDeleted ?? false,
      }),
    );
  }

  async update(id: string, dto: Partial<Shelf>): Promise<Shelf> {
    await this.shelfRepository.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    const shelf = await this.shelfRepository.findOne({ where: { id } });
    if (shelf) {
      await this.shelfRepository.remove(shelf);
    }
    return { deleted: true };
  }
}
