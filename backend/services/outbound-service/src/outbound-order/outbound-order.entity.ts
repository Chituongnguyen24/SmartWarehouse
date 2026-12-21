import { amountColumn } from '../quantities';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';
import { OutboundOrderItem } from './outbound-order-item.entity';

/**
 * OutboundOrder Entity — Đơn xuất kho
 * Workflow: PENDING → PICKING → PACKED → SHIPPED → CONFIRMED | CANCELLED
 */
export interface HoldCommand {
  revision: string;
  nextStatus: string;
  warehouse: string;
  lines: {
    sku: string;
    productName: string;
    unit?: string;
    requestedQuantity: number;
    preferredLotId?: string;
    excludeLotCodes?: string[];
    preservedPicked?: number;
  }[];
  changes?: {requesterName?:string; destination?:string; notes?:string};
}

export interface SubstitutionRequest {
  itemId: string;
  sourceSku: string;
  sourceName: string;
  sourceLotCode?: string;
  requestedQuantity: number;
  proposedSku: string;
  proposedName: string;
  proposedUnit?: string;
  proposedPriceDiff?: number;
  reason?: string;
  requestedBy: string;
  requestedAt: string;
  status: 'PENDING_MANAGER' | 'APPROVED' | 'REJECTED';
}

@Entity('outbound_orders')
export class OutboundOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({name:'reservation_id', type:'uuid', nullable:true})
  reservationId?: string;

  @Column({name:'hold_revision', type:'uuid', nullable:true})
  holdRevision?: string;

  @Column({name:'hold_command', type:'jsonb', nullable:true})
  holdCommand?: HoldCommand;

  @Column({ name: 'order_code', unique: true })
  orderCode: string; // e.g., "OB-20260623-001"

  @Column({ type: 'varchar', default: 'PENDING' })
  status: string; // PENDING | PICKING | PACKED | SHIPPED | CONFIRMED | CANCELLED

  @Column({ name: 'requested_by', nullable: true })
  requestedBy: string; // User ID or Customer ID

  @Column({ name: 'requester_name', nullable: true })
  requesterName: string;

  @Column({ type: 'text', nullable: true })
  destination: string; // Quầy bán / chi nhánh / khách hàng

  @Column({ name: 'total_items', type: 'int', default: 0 })
  totalItems: number;

  @Column({ name: 'total_quantity', ...amountColumn, default: 0 })
  totalQuantity: number;

  @Column({ name: 'warehouse_id', nullable: true })
  warehouseId: string;

  @Column({ name: 'warehouse_code', nullable: true })
  warehouseCode: string;

  @Column({ type: 'float', nullable: true })
  latitude: number;

  @Column({ type: 'float', nullable: true })
  longitude: number;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ name: 'confirmed_by', nullable: true })
  confirmedBy: string;

  @Column({ name: 'confirmed_at', type: 'timestamp', nullable: true })
  confirmedAt: Date;

  @Column({ name: 'assigned_driver_id', nullable: true })
  assignedDriverId: string;

  @Column({ name: 'assigned_driver_name', nullable: true })
  assignedDriverName: string;

  @Column({ name: 'assigned_driver_phone', nullable: true })
  assignedDriverPhone: string;

  @Column({ name: 'assigned_driver_plate', nullable: true })
  assignedDriverPlate: string;

  @Column({ name: 'delivery_sequence', type: 'int', nullable: true })
  deliverySequence: number | null;

  @Column({ name: 'route_id', nullable: true })
  routeId: string | null;

  @Column({ name: 'customer_phone', nullable: true })
  customerPhone: string;

  @Column({ name: 'total_amount', type: 'double precision', default: 0 })
  totalAmount: number;

  @Column({ name: 'payment_status', default: 'UNPAID' })
  paymentStatus: 'UNPAID' | 'PAID';

  @Column({ name: 'payment_method', default: 'COD' })
  paymentMethod: string;

  @Column({ name: 'paid_at', type: 'timestamp', nullable: true })
  paidAt: Date | null;

  @Column({ name: 'pod_photo_url', type: 'text', nullable: true })
  podPhotoUrl: string;

  @Column({ name: 'failure_reason', type: 'text', nullable: true })
  failureReason: string;

  @Column({ name: 'failure_photo_url', type: 'text', nullable: true })
  failurePhotoUrl: string;

  @Column({ name: 'substitution_requests', type: 'jsonb', nullable: true })
  substitutionRequests?: SubstitutionRequest[];

  @OneToMany(() => OutboundOrderItem, (item) => item.outboundOrder)
  items: OutboundOrderItem[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
