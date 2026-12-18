import { amountColumn } from '../quantities';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';
import { InboundOrderItem } from './inbound-order-item.entity';

@Entity('inbound_orders')
export class InboundOrder {
  @Column({ type: 'uuid', nullable: true })
  purchaseOrderId: string;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  history: { at: string; actor: string; actorId: string; role: string; action: string; detail: string }[];

  @Column({ nullable: true })
  disposalApprovedBy: string;

  @Column({ name: 'transaction_type', nullable: true })
  transactionType: string;

  @Column({ name: 'invoice_date', type: 'date', nullable: true })
  invoiceDate: string;

  @Column({ name: 'supplier_tax_code', nullable: true })
  supplierTaxCode: string;

  @Column({ name: 'requested_by', nullable: true })
  requestedBy: string;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ name: 'accepted_amount', type: 'numeric', nullable: true })
  acceptedAmount: number;

  @Column({ name: 'request_hash', nullable: true })
  requestHash: string;

  @Column({ name: 'delivery_note', nullable: true })
  deliveryNote: string;

  @Column({ name: 'document_key', nullable: true, unique: true })
  documentKey: string;

  @Column({ name: 'counted_by', nullable: true })
  countedBy: string;

  @Column({ name: 'checked_by', nullable: true })
  checkedBy: string;

  @Column({ name: 'revision', default: 0 })
  revision: number;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'order_code', unique: true })
  orderCode: string;

  @Column({ name: 'supplier_id' })
  supplierId: string;

  @Column({ name: 'supplier_name' })
  supplierName: string;

  @Column({ name: 'invoice_number', nullable: true })
  invoiceNumber: string;

  @Column({ name: 'deliverer_name', nullable: true })
  delivererName: string;

  @Column({ name: 'total_amount', type: 'numeric', default: 0 })
  totalAmount: number;

  @Column({ default: 'PENDING' }) // PENDING, RECEIVING, QUALITY_CHECK, STORING, COMPLETED
  status: string;

  @Column({ name: 'expected_date', type: 'timestamp', nullable: true })
  expectedDate: Date;

  @Column({ name: 'arrived_at', type: 'timestamptz', nullable: true })
  arrivedAt: Date;

  @Column({ name: 'received_date', type: 'timestamp', nullable: true })
  receivedDate: Date;

  @Column({ name: 'total_items', default: 0 })
  totalItems: number;

  @Column({ ...amountColumn, name: 'total_quantity', default: 0 })
  totalQuantity: number;

  @Column({ name: 'quality_check_passed', default: false })
  qualityCheckPassed: boolean;

  @Column({ name: 'package_condition', nullable: true }) // PACKED_OK, NEEDS_PACKING
  packageCondition: string;

  @Column({ name: 'destination_station', nullable: true, default: 'STORAGE_SHELF' }) // STORAGE_SHELF, PACKING_STATION
  destinationStation: string;

  @Column({ name: 'packing_note', nullable: true })
  packingNote: string;

  @Column({ name: 'rejection_reason', nullable: true })
  rejectionReason: string;

  @Column({ name: 'rejection_liability', nullable: true })
  rejectionLiability: string; // CUSTOMER, DRIVER, WAREHOUSE, SUPPLIER

  @Column({ name: 'rejection_action', nullable: true })
  rejectionAction: string; // RETURN_TO_SUPPLIER_AT_DOCK, QUARANTINE_FOR_RTV, DISPOSAL

  @Column({ name: 'measured_temperature', type: 'numeric', nullable: true })
  measuredTemperature: number;

  @Column({ name: 'evidence_photo_url', nullable: true })
  evidencePhotoUrl: string;

  @Column({ name: 'disposal_order_code', nullable: true })
  disposalOrderCode: string;

  @Column({ name: 'warehouse_id', nullable: true })
  warehouseId: string;

  @Column({ name: 'warehouse_code', nullable: true })
  warehouseCode: string;

  @OneToMany(() => InboundOrderItem, item => item.inboundOrder, { cascade: true, eager: true })
  items: InboundOrderItem[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
