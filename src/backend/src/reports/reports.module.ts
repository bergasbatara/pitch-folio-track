import { AnalyticsController } from "./analytics.controller";
import { MailModule } from "../mail/mail.module";
import { Module } from "@nestjs/common";
import { ReportsController } from "./reports.controller";
import { ReportsService } from "./reports.service";
import { PrismaModule } from "../prisma/prisma.module";

@Module({
  imports: [PrismaModule, MailModule],
  controllers: [ReportsController, AnalyticsController],
  providers: [ReportsService],
})
export class ReportsModule {}
