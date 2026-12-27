import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { PrismaService } from '../prisma/prisma.service';

export const roles = [
  'accountant',
  'cashier',
  'sales_admin',
  'warehouse',
  'member',
];
const finance = [
  'reports',
  'accounts',
  'journals',
  'receivables',
  'payables',
  'purchases',
  'purchase-categories',
  'customers',
  'suppliers',
  'sales',
  'products',
  'fixed-assets',
  'taxes',
  'tax-codes',
  'tax-register',
  'audit-logs',
  'opening-balance-items',
  'operations',
];
export function allowed(
  role: string,
  module: string,
  method: string,
  action: string,
) {
  if (role === 'owner') return true;
  const read = method === 'GET' || method === 'HEAD';
  if (module === 'select' && method === 'POST') return true;
  if (read && (!module || module === 'subscription')) return true;
  if (role === 'accountant' && module === 'reports' && action === 'consultation' && method === 'POST') return true;
  if (role === 'accountant')
    return read
      ? finance.includes(module)
      : [
          'journals',
          'receivables',
          'payables',
          'purchases',
          'purchase-categories',
          'customers',
          'suppliers',
          'sales',
          'tax-register',
          'tax-codes',
        ].includes(module);
  if (role === 'warehouse')
    return read
      ? [
          'products',
          'suppliers',
          'purchases',
          'purchase-categories',
          'tax-codes',
        ].includes(module) ||
          (module === 'operations' && action === 'stock')
      : method === 'POST' && module === 'products';
  if (role === 'sales_admin' || role === 'cashier') {
    if (read)
      return [
        'products',
        'sales',
        'customers',
        'tax-codes',
        'receivables',
      ].includes(module);
    if (module === 'sales') return method === 'POST' && action === '';
    if (module === 'customers')
      return (
        method === 'POST' || (role === 'sales_admin' && method === 'PATCH')
      );
    return module === 'receivables' && role === 'cashier' && method === 'PATCH';
  }
  return ['member', 'admin'].includes(role) && read && finance.includes(module);
}

@Injectable()
export class AccessInterceptor implements NestInterceptor {
  constructor(private readonly db: PrismaService) {}
  async intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest();
    const companyId = req.params?.companyId;
    if (companyId) {
      const userId = req.user?.sub;
      if (!userId) throw new ForbiddenException();
      const member = await this.db.companyMember.findUnique({
        where: { userId_companyId: { userId, companyId } },
      });
      // Use the registered Nest route, not a URL or a client-supplied role.
      const path = [context.getClass(), context.getHandler()]
        .map((c) => Reflect.getMetadata(PATH_METADATA, c))
        .join('/')
        .split('/')
        .filter(Boolean);
      const i = path.indexOf(':companyId');
      if (
        !member ||
        i < 0 ||
        !allowed(
          member.role,
          path[i + 1] ?? '',
          req.method,
          path.slice(i + 2).join('/'),
        )
      )
        throw new ForbiddenException('Peran Anda tidak memiliki akses');
      if (
        member.role === 'cashier' &&
        path[i + 1] === 'receivables' &&
        req.method === 'PATCH'
      ) {
        const keys = [
          'paidAmount',
          'expectedPaidAmount',
          'paymentDate',
          'paymentAccountCode',
        ];
        if (
          !req.body?.paidAmount ||
          Object.keys(req.body).some((k) => !keys.includes(k))
        )
          throw new ForbiddenException('Kasir hanya dapat mencatat pembayaran');
      }
    }
    return next.handle();
  }
}
