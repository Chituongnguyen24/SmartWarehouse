import { amountColumn } from '../quantities';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { InboundOrder } from './inbound-order.entity';

@Entity('inbound_order_items')
export class InboundOrderItem {
  @Column({ nullable: true })
  returnCondition: string;

  @Column({ type: 'text', nullable: true })
  returnReason: string;

  @Column({ nullable: true })
  scannedSlot: string;

  @Column({ ...amountColumn, name: 'accepted_quantity', nullable: true })
  acceptedQuantity: number;

  @Column({ name: 'variance_reason', nullable: true })
  varianceReason: string;

  @Column({ name: 'batch_number', nullable: true })
  batchNumber: string;

  @Column({ name: 'storage_type', nullable: true })
  storageType: string;

  @Column({ type: 'float', nullable: true })
  minTemp: number;

  @Column({ type: 'float', nullable: true })
  maxTemp: number;

  @Column({ type: 'int', nullable: true })
  minShelfLifeDays: number;

  @Column({ type: 'float', nullable: true })
  measuredTemperature: number;

  @Column({ nullable: true })
  packageCondition: string;

  @Column({ nullable: true })
  qcReason: string;

  @Column({ nullable: true })
  shortageAction: string;

  @Column({ nullable: true })
  manufacturedDate: string;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => InboundOrder, order => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'inbound_order_id' })
  inboundOrder: InboundOrder;

  @Column({ name: 'sku' })
  sku: string;

  @Column({ name: 'product_name' })
  productName: string;

  @Column({ ...amountColumn, name: 'expected_quantity' })
  expectedQuantity: number;

  @Column({ nullable: true })
  unit: string;

  @Column({ name: 'unit_price', type: 'numeric', nullable: true })
  unitPrice: number;

  @Column({ ...amountColumn, name: 'received_quantity', nullable: true })
  receivedQuantity: number;

  @Column({ name: 'expiry_date', type: 'timestamp', nullable: true })
  expiryDate: Date;

  @Column({ default: 'PENDING' }) // PENDING, RECEIVED, STORED
  status: string;

  @Column({ name: 'lot_code', nullable: true })
  lotCode: string;

  @Column({ name: 'assigned_zone', nullable: true })
  assignedZone: string;

  @Column({ name: 'assigned_slot_id', nullable: true })
  assignedSlotId: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
