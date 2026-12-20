import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity('checkout_jobs')
export class CheckoutJob {
  @PrimaryColumn('uuid')
  id: string;

  // An empty job is a compensation marker until the order and its work list commit together.
  @Column('jsonb')
  requests: {url:string; body:unknown}[];

  @UpdateDateColumn()
  updatedAt: Date;
}
