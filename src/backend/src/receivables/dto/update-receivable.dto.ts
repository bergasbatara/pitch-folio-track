import { Transform } from "class-transformer";
import { IsDate, IsInt, IsOptional, IsString, Min } from "class-validator";

export class UpdateReceivableDto {
  @IsOptional()
  @IsString()
  paymentAccountCode?: string;

  @IsOptional()
  @Transform(({ value }) => new Date(value))
  @IsDate()
  paymentDate?: Date;

  @IsOptional()
  @IsInt()
  @Min(0)
  expectedPaidAmount?: number;

  @Transform(({ value }) => (value === undefined || value === null ? undefined : String(value).trim()))
  @IsOptional()
  @IsString()
  customerName?: string;

  @Transform(({ value }) => (value === undefined || value === null ? undefined : String(value).trim()))
  @IsOptional()
  @IsString()
  description?: string;

  @Transform(({ value }) => (value === undefined || value === null ? undefined : Number(value)))
  @IsOptional()
  @IsInt()
  @Min(1)
  amount?: number;

  @Transform(({ value }) => (value === undefined || value === null ? undefined : Number(value)))
  @IsOptional()
  @IsInt()
  @Min(0)
  paidAmount?: number;

  @Transform(({ value }) => (value ? new Date(value) : undefined))
  @IsOptional()
  @IsDate()
  dueDate?: Date;
}
