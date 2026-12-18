import { ProductQuantities1797500000000 } from './quantities';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Product } from './product/product.entity';
import { ProductModule } from './product/product.module';
import { Category } from './category/category.entity';
import { CategoryModule } from './category/category.module';
import { Voucher } from './voucher/voucher.entity';
import { VoucherModule } from './voucher/voucher.module';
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
        database: config.get<string>('DB_NAME', 'sfwms_product'),
        entities: [Product, Category, Voucher],
        migrations: [ProductQuantities1797500000000],
        migrationsRun: true,
        synchronize: true,
      }),
    }),
    ProductModule,
    CategoryModule,
    VoucherModule,
    AuthModule,
  ],
})
export class AppModule {}

