import { IsIn, IsInt, IsString, IsUUID, Matches, Max, MaxLength, Min } from "class-validator";

export class CashMovementDto {
  @IsUUID()
  requestId!: string;

  @IsIn(["cash_in", "cash_out", "cash_transfer"])
  kind!: "cash_in" | "cash_out" | "cash_transfer";

  @IsString()
  cashAccountId!: string;

  @IsString()
  otherAccountId!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @IsInt()
  @Min(1)
  @Max(2147483647)
  amount!: number;

  @IsString()
  @Matches(/\S/)
  @MaxLength(250)
  memo!: string;
}
