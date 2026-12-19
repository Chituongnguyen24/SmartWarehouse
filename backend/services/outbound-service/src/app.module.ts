import { OutboundQuantities1797500000000 } from './quantities';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { OutboundOrderModule } from './outbound-order/outbound-order.module';
import { OutboundOrder } from './outbound-order/outbound-order.entity';
import { OutboundOrderItem } from './outbound-order/outbound-order-item.entity';
import { OutboxEvent } from './outbox/outbox.entity';
import { OutboxModule } from './outbox/outbox.module';
import { SagaModule } from './saga/saga.module';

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
        database: config.get<string>('DB_NAME', 'sfwms_outbound'),
        entities: [OutboundOrder, OutboundOrderItem, OutboxEvent],
        migrations: [OutboundQuantities1797500000000],
        migrationsRun: true,
        synchronize: true,
      }),
    }),
    OutboxModule,
    SagaModule,
    OutboundOrderModule,
  ],
})
export class AppModule {}
