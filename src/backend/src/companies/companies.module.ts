import {DataController} from './data.controller';
import {OpeningBalanceItemsService} from '../opening-balance-items/opening-balance-items.service';
import {ProductsService} from '../products/products.service';
import {TeamController} from "./team.controller";
import { Module } from "@nestjs/common";
import { CompaniesService } from "./companies.service";
import { CompaniesController } from "./companies.controller";

@Module({
  providers: [CompaniesService,ProductsService,OpeningBalanceItemsService],
  controllers: [CompaniesController,TeamController,DataController],
})
export class CompaniesModule {}
