import { Reservation } from './inventory/entities/reservation.entity';
import { InventoryQuantities1797500000000 } from './quantities';
import { PostedReceipt } from './inventory/entities/posted-receipt.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { InventoryModule } from './inventory/inventory.module';
import { Lot } from './inventory/entities/lot.entity';
import { Supplier } from './inventory/entities/supplier.entity';
import { StockMovement } from './inventory/entities/stock-movement.entity';
import { InventoryOutboxEvent } from './outbox/outbox.entity';
import { InventoryOutboxModule } from './outbox/outbox.module';
import { AuthModule } from './auth/auth.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DB_HOST', 'localhost'),
        port: config.get<number>('DB_PORT', 5432),
        username: config.get<string>('DB_USER', 'postgres'),
        password: config.get<string>('DB_PASSWORD', 'postgres'),
        database: config.get<string>('DB_NAME', 'sfwms_inventory'),
        entities: [Reservation, Lot, Supplier, StockMovement, InventoryOutboxEvent, PostedReceipt],
        migrations: [InventoryQuantities1797500000000],
        migrationsRun: true,
        synchronize: true,
      }),
    }),
    InventoryOutboxModule,
    InventoryModule,
    AuthModule,
  ],
})
export class AppModule {}
