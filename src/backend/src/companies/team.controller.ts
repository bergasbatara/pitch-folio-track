import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Req,
  UseGuards,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { IsEmail, IsIn, IsString, Length } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { roles } from './access.interceptor';

class Role {
  @IsIn(roles) role!: string;
}
class Invitation extends Role {
  @IsEmail() email!: string;
}
class Accept {
  @IsString() @Length(43, 43) token!: string;
}
type Request = { user: { sub: string } };
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');
@UseGuards(JwtAuthGuard)
@Controller('companies')
export class TeamController {
  constructor(private readonly db: PrismaService) {}
  @Post(':companyId/select')
  async select(@Req() req: Request, @Param('companyId') companyId: string) {
    const result = await this.db.companyMember.updateMany({
      where: { userId: req.user.sub, companyId },
      data: { selectedAt: new Date() },
    });
    if (!result.count) throw new ForbiddenException();
    return { success: true };
  }
  @Get(':companyId/invitations')
  list(@Param('companyId') companyId: string) {
    return this.db.teamInvitation.findMany({
      where: { companyId },
      select: { id: true, email: true, role: true, expiresAt: true },
    });
  }
  @Post(':companyId/invitations')
  async invite(
    @Param('companyId') companyId: string,
    @Body() body: Invitation,
  ) {
    const email = body.email.trim().toLowerCase();
    if (
      await this.db.companyMember.findFirst({
        where: {
          companyId,
          user: { email: { equals: email, mode: 'insensitive' } },
        },
      })
    )
      throw new ConflictException('Pengguna sudah menjadi anggota');
    const token = randomBytes(32).toString('base64url');
    const data = {
      email,
      companyId,
      role: body.role,
      digest: digest(token),
      expiresAt: new Date(Date.now() + 72 * 3600000),
    };
    await this.db.teamInvitation.upsert({
      where: { companyId_email: { companyId, email } },
      create: data,
      update: { ...data, id: crypto.randomUUID() },
    });
    return { token, expiresAt: data.expiresAt };
  }
  @Delete(':companyId/invitations/:id')
  cancel(@Param('companyId') companyId: string, @Param('id') id: string) {
    return this.db.teamInvitation.deleteMany({ where: { id, companyId } });
  }
  @Post('accept-invitation')
  async accept(@Req() req: Request, @Body() dto: Accept) {
    const userId = req.user.sub;
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const where = {
        digest: digest(dto.token),
        email: user.email.toLowerCase(),
        expiresAt: { gt: new Date() },
      };
      const invitation = await tx.teamInvitation.findFirst({ where });
      if (!invitation || !(await tx.teamInvitation.deleteMany({ where })).count)
        throw new BadRequestException(
          'Undangan kedaluwarsa, digunakan, atau email berbeda',
        );
      const { companyId, role } = invitation;
      if (
        await tx.companyMember.findUnique({
          where: { userId_companyId: { companyId, userId } },
        })
      )
        throw new ConflictException('Sudah menjadi anggota');
      await tx.companyMember.create({
        data: { userId, companyId, role, selectedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: 'invitation_accepted',
          entity: 'CompanyMember',
          entityId: userId,
          metadata: { role },
        },
      });
      return { companyId };
    });
  }
  @Patch(':companyId/members/:id')
  async change(
    @Param('companyId') companyId: string,
    @Param('id') userId: string,
    @Body() body: Role,
  ) {
    const result = await this.db.companyMember.updateMany({
      where: { companyId, userId, role: { not: 'owner' } },
      data: { role: body.role },
    });
    if (!result.count)
      throw new ForbiddenException('Pemilik tidak dapat diubah');
    return { success: true };
  }
}
