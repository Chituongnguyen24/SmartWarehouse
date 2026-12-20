import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

export interface Allocation {
  sku: string;
  lotId: string;
  lotCode: string;
  slotId: string;
  zone: string;
  warehouseId: string;
  expiryDate: Date;
  requestedQuantity: number;
}

@Entity('stock_reservations')
export class Reservation {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid')
  revision: string;

  @Column('varchar')
  state: 'HELD' | 'RELEASED' | 'POSTED';

  @Column('jsonb')
  allocations: Allocation[];

  @UpdateDateColumn()
  updatedAt: Date;
}
