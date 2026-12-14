import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, OneToMany, JoinColumn } from 'typeorm';
import { Zone } from '../zone/zone.entity';
import { StorageSlot } from '../storage-slot/storage-slot.entity';

@Entity('shelves')
export class Shelf {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  code: string;

  @Column()
  name: string;

  @Column({ name: 'max_slots', type: 'int', default: 20 })
  maxSlots: number;

  @Column({ name: 'max_capacity', type: 'int', default: 600 })
  maxCapacity: number;

  @Column({ name: 'warehouse_code', nullable: true })
  warehouseCode: string;

  @Column({ name: 'zone_type', nullable: true })
  zoneType: string;

  @Column({ name: 'is_deleted', default: false })
  isDeleted: boolean;

  @Column({ name: 'pos_x', type: 'float', nullable: true })
  posX: number | null;

  @Column({ name: 'pos_z', type: 'float', nullable: true })
  posZ: number | null;

  @Column({ type: 'int', default: 1 })
  floor: number;

  @Column({ name: 'current_slots_used', type: 'int', default: 0 })
  currentSlotsUsed: number;

  @Column({ name: 'zone_id', nullable: true })
  zoneId: string;

  @ManyToOne(() => Zone, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'zone_id' })
  zone: Zone;

  @OneToMany(() => StorageSlot, (slot) => slot.shelf)
  slots: StorageSlot[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
