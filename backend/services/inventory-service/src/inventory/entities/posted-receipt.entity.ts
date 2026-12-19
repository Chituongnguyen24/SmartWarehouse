import { Entity, PrimaryColumn, Column, CreateDateColumn } from 'typeorm';

// Survives lot depletion so an old receipt cannot recreate stock on a retry.
@Entity('posted_receipts')
export class PostedReceipt {
  @PrimaryColumn('uuid')
  id: string;

  @Column()
  fingerprint: string;

  @Column({ type: 'jsonb' })
  lines: { itemId: string; lotCode: string; lotId: string; quantity: number }[];

  @CreateDateColumn({ name: 'posted_at' })
  postedAt: Date;
}
