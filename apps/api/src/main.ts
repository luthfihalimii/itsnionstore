import { AutoRefund } from './modules/operations/auto-refund'
import { PublicStatus, StatusAdmin } from './modules/operations/status'
import { Archive, Editions } from './modules/operations/editions'
import { Monitor } from './modules/operations/monitor'
import { Insights } from './modules/operations/insights'
import 'reflect-metadata'
import { Telegram } from './modules/operations/telegram'
import { Analytics } from './modules/operations/analytics'
import { LoyaltyAdmin } from './modules/loyalty/admin'
import { CustomerLoyalty } from './modules/loyalty/customer'
import { RewardReview } from './modules/loyalty/rewards'
import { Google } from './modules/customers/google'
import { Library } from './modules/customers/library'
import { Customers } from './modules/customers/customer'
import { StoreTools, Offers } from './modules/catalog/campaigns'
import { ContentAdmin, PublicContent } from './modules/catalog/content'
import { Operations } from './modules/operations/operations'
import { Actions } from './modules/operations/actions'
import { Reports } from './modules/operations/reports'
import { Reconciliation } from './modules/operations/reconciliation'
import { Worker } from './jobs/worker'
import { configureMayar } from './modules/payments/mayar'
import { Gateways } from './modules/payments/gateways'
import { Payments } from './modules/payments/payments'
import { Webhooks } from './modules/payments/webhooks'
import { client, configure } from './modules/payments/doku'
import { Expiry } from './modules/orders/expire'
import { Shop } from './modules/catalog/shop'
import { Orders, checkOrderSettings } from './modules/orders/orders'
import {
  Controller,
  Get,
  Module,
  HttpException,
  ServiceUnavailableException,
  ValidationPipe,
} from '@nestjs/common'
import { APP_GUARD, NestFactory } from '@nestjs/core'
import { ScheduleModule } from '@nestjs/schedule'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { Prisma } from '@prisma/client'
import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common'
import type { Request, Response, NextFunction } from 'express'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { finalize } from 'rxjs'
import { Auth, Guard, Storefront, limit } from './modules/auth/auth'
import { hash, key } from './modules/auth/security'
import { CatalogController } from './modules/catalog/catalog'
import { Automation } from './modules/catalog/automation'
import { fixture, localPayments } from './modules/catalog/provider'
import { Scheduler } from './modules/catalog/sync'
import { db, amount, setting } from './db'

const usedVisitors = new Set<string>()
function publicReadIp(req: Request, proxy?: string, secret?: string) {
  const fallback = req.ip || 'unknown'
  const header = req.get('x-store-visitor')
  if (
    !secret ||
    !proxy ||
    !header ||
    req.socket.remoteAddress?.replace(/^::ffff:/, '') !== proxy
  )
    return fallback
  const match =
    /^(\d{13})\/([a-f0-9:.]{2,45})\/([a-f0-9-]{36})\/([a-z0-9+/]{43}=)$/i.exec(
      header,
    )
  if (
    !match ||
    !isIP(match[2]) ||
    usedVisitors.has(match[3]) ||
    Math.abs(Date.now() - Number(match[1])) > 30000
  )
    return fallback
  const mac = createHmac('sha256', secret)
    .update([match[1], match[2], match[3], req.method].join('/') + req.path)
    .digest()
  if (!timingSafeEqual(mac, Buffer.from(match[4], 'base64'))) return fallback
  const nonce = match[3]
  usedVisitors.add(nonce)
  setTimeout(() => usedVisitors.delete(nonce), 60001).unref()
  return match[2]
}

@Storefront()
@Controller('health')
class Health {
  @Get()
  async ready() {
    try {
      await db.$queryRaw`SELECT 1`
    } catch {
      throw new ServiceUnavailableException()
    }
    return { ok: true }
  }
}

@Module({
  controllers: [
    Health,
    PublicStatus,
    StatusAdmin,
    Auth,
    Customers,
    LoyaltyAdmin,
    CustomerLoyalty,
    Google,
    Library,
    CatalogController,
    Automation,
    ContentAdmin,
    StoreTools,
    Offers,
    PublicContent,
    Shop,
    Orders,
    Payments,
    Gateways,
    Webhooks,
    Operations,
    Actions,
    AutoRefund,
    Reports,
    Analytics,
    Insights,
    Archive,
  ],
  providers: [{ provide: APP_GUARD, useClass: Guard }],
})
class AdminModule {}
@Module({
  imports: [AdminModule, ScheduleModule.forRoot()],
  providers: [
    Scheduler,
    Expiry,
    Worker,
    Reconciliation,
    Monitor,
    Editions,
    RewardReview,
    Telegram,
  ],
})
class App {}
export async function createApp(jobs = true) {
  const origin = setting('WEB_ORIGIN')
  const url = new URL(origin)
  if (
    origin !== url.origin ||
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      ))
  )
    throw Error('WEB_ORIGIN harus berupa origin HTTPS atau HTTP lokal.')
  const proxy = process.env.TRUSTED_PROXY_IP?.trim()
  if (proxy && !isIP(proxy)) throw Error('TRUSTED_PROXY_IP')
  const visitorKey = process.env.WORKER_VISITOR_KEY
  if (visitorKey && (!proxy || !/^[a-f0-9]{64}$/i.test(visitorKey)))
    throw Error('WORKER_VISITOR_KEY / TRUSTED_PROXY_IP')
  key()
  checkOrderSettings()
  configure()
  configureMayar()
  let source = 'fixture'
  if (!fixture()) {
    source = 'digiflazz:' + setting('DIGIFLAZZ_USERNAME')
    setting('DIGIFLAZZ_KEY')
  } else if (!localPayments()) source = 'fixture:doku:' + hash(client())
  if (process.env.MAYAR_ENABLED === 'true')
    source += ':mayar:' + hash(client() + ':' + setting('MAYAR_MERCHANT_ID'))
  for (const k of [
    'CHANNEL_FEE',
    'MIN_MARGIN',
    'BALANCE_BUFFER',
    'BALANCE_WARNING',
  ])
    amount(k)
  for (const k of ['SESSION_MINUTES', 'CHALLENGE_MINUTES'])
    if (!amount(k) || amount(k) > 525600n) throw Error(k)
  const bound = await db.account.updateMany({
    where: { id: 1, OR: [{ source: null }, { source }] },
    data: { source },
  })
  if (!bound.count)
    throw Error(
      'Gunakan database terpisah untuk setiap akun supplier, simulasi lokal dan DOKU Sandbox.',
    )
  const app = await NestFactory.create(jobs ? App : AdminModule, {
    rawBody: true,
    logger: ['error', 'warn'],
  })
  app.setGlobalPrefix('api/v1')
  if (proxy) app.getHttpAdapter().getInstance().set('trust proxy', proxy)
  app
    .getHttpAdapter()
    .getInstance()
    .set('json replacer', (_: string, v: unknown) =>
      typeof v === 'bigint' ? String(v) : v,
    )
  app.enableCors({ origin, credentials: true })
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.set('Cache-Control', 'private, no-store')
    next()
  })
  const publicReads = new Map<string, number>()
  let activeReads = 0
  app.useGlobalInterceptors({
    intercept(ctx, next) {
      const req = ctx.switchToHttp().getRequest<Request>()
      const controller = ctx.getClass()
      if (
        (req.method !== 'GET' && req.method !== 'HEAD') ||
        ![Shop, PublicStatus, PublicContent, Offers].some(
          (type) => type === controller,
        )
      )
        return next.handle()
      const ip = publicReadIp(req, proxy, visitorKey)
      const active = publicReads.get(ip) ?? 0
      if (active >= 3 || activeReads >= 4)
        throw new HttpException('Toko sedang sibuk. Coba lagi.', 429)
      limit('public-read:' + controller.name + ':' + ip, 120)
      publicReads.set(ip, active + 1)
      activeReads++
      return next.handle().pipe(
        finalize(() => {
          activeReads--
          const remaining = publicReads.get(ip)! - 1
          if (remaining) publicReads.set(ip, remaining)
          else publicReads.delete(ip)
        }),
      )
    },
  })
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) =>
        errors.some((e) => e.property === 'destination')
          ? new UnprocessableEntityException({
              code: 'INVALID_DESTINATION',
              message: 'Periksa ID pemain dan zona.',
            })
          : new BadRequestException('Periksa isian formulir.'),
      transform: true,
    }),
  )
  app.useGlobalFilters({
    catch(error: unknown, host) {
      const res = host.switchToHttp().getResponse<Response>()
      const traceId = randomUUID()
      let status = 500,
        message = 'Terjadi gangguan. Coba lagi.'
      if (error instanceof HttpException) {
        status = error.getStatus()
        message = error.message
      } else if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2025', 'P2002'].includes(error.code)
      ) {
        status = error.code === 'P2025' ? 404 : 409
        message =
          status === 404 ? 'Data tidak ditemukan.' : 'Data sudah terdaftar.'
      }
      const detail = error instanceof HttpException ? error.getResponse() : null
      if (detail && typeof detail === 'object' && 'code' in detail) {
        res.status(status).json({ ...detail, traceId })
        return
      }
      if (status === 401) message = 'Sesi, sandi, atau kode tidak valid.'
      if (status === 400 && message === 'Bad Request Exception')
        message = 'Periksa isian formulir.'
      if (status === 500)
        console.error(traceId, error instanceof Error ? error.name : 'Error')
      res.status(status).json({
        traceId,
        message,
        code:
          message === 'VERSION_CONFLICT'
            ? message
            : (
                {
                  400: 'INVALID_INPUT',
                  401: 'UNAUTHORIZED',
                  403: 'FORBIDDEN',
                  404: 'NOT_FOUND',
                  409: 'CONFLICT',
                  429: 'RATE_LIMIT',
                } as Record<number, string>
              )[status] || 'INTERNAL',
      })
    },
  })
  if (process.env.NODE_ENV !== 'production') {
    const spec = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Toko • Tahap A–E')
        .setVersion('1')
        .addCookieAuth('__Host-admin', undefined, '__Host-admin')
        .addCookieAuth('__Host-guest', undefined, '__Host-guest')
        .build(),
    )
    SwaggerModule.setup('docs', app, spec)
  }
  return app
}
if (require.main === module)
  createApp().then((app) => app.listen(Number(process.env.PORT || 3001)))
