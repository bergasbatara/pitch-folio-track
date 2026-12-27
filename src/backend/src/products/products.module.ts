import { OperationsController } from "./operations.controller";
import { Module } from "@nestjs/common";
import { ProductsService } from "./products.service";
import { ProductsController } from "./products.controller";

@Module({
  providers: [ProductsService],
  controllers: [ProductsController, OperationsController],
})
export class ProductsModule {}
