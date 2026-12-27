import { IsEmail, IsIn, IsOptional, IsString } from "class-validator";

export class AddMemberDto {
  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  @IsIn(["accountant","cashier","sales_admin","warehouse","member"])
  role?: string;
}
