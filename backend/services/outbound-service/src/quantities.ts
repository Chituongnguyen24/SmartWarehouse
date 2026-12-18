import { MigrationInterface, QueryRunner } from 'typeorm';

// Convert existing quantities before TypeORM synchronizes the entities. Dropping
// and re-creating integer columns would lose the quantities of existing orders.
export class OutboundQuantities1797500000000 implements MigrationInterface {
  async up(db: QueryRunner) {
    for (const [table, columns] of Object.entries({
      outbound_orders: ['total_quantity'],
      outbound_order_items: ['requested_quantity', 'picked_quantity'],
    })) {
      if (!(await db.hasTable(table))) continue;
      for (const column of columns) {
        if (await db.hasColumn(table, column)) {
          await db.query(
            `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE numeric(15,3) USING "${column}"::numeric(15,3)`,
          );
        }
      }
    }
  }

  async down() {
    throw new Error('Không thể tự chuyển hàng cân về số nguyên vì có thể mất số lượng lẻ.');
  }
}

export const amountColumn = {
  type: 'numeric' as const,
  precision: 15,
  scale: 3,
  transformer: { to: (v: number) => v, from: (v: string | null) => (v == null ? null : Number(v)) },
};
