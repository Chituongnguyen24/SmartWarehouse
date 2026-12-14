import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';
import { Zone } from '../zone/zone.entity';

@Entity('warehouses')
export class Warehouse {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  code: string; // e.g., WH-001, WH-002

  @Column()
  name: string;

  @Column({ type: 'text', nullable: true })
  address: string;

  @Column({ type: 'float' })
  latitude: number;

  @Column({ type: 'float' })
  longitude: number;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @Column({ nullable: true })
  phone: string;

  @Column({ name: 'manager_name', nullable: true })
  managerName: string;

  @Column({ name: 'manager_email', nullable: true })
  managerEmail: string;

  @Column({ name: 'cool_zone_min_temp', type: 'float', default: 0 })
  coolZoneMinTemp: number;

  @Column({ name: 'cool_zone_max_temp', type: 'float', default: 4 })
  coolZoneMaxTemp: number;

  @Column({ name: 'frozen_zone_min_temp', type: 'float', default: -22 })
  frozenZoneMinTemp: number;

  @Column({ name: 'frozen_zone_max_temp', type: 'float', default: -18 })
  frozenZoneMaxTemp: number;

  @Column({ name: 'dry_zone_min_temp', type: 'float', default: 18 })
  dryZoneMinTemp: number;

  @Column({ name: 'dry_zone_max_temp', type: 'float', default: 28 })
  dryZoneMaxTemp: number;

  @Column({ name: 'max_rack_capacity', type: 'int', default: 350 })
  maxRackCapacity: number;

  @Column({ name: 'total_racks', type: 'int', default: 6 })
  totalRacks: number;

  @Column({ name: 'service_radius_km', type: 'float', default: 12 })
  serviceRadiusKm: number;

  @OneToMany(() => Zone, (zone) => zone.warehouse)
  zones: Zone[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
