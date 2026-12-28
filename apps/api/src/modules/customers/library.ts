import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  Query,
} from '@nestjs/common'
import { IsBoolean, IsUUID, Length, Matches, ValidateIf } from 'class-validator'
import type { Request } from 'express'
import { db } from '../../db'
import { Storefront, limit } from '../auth/auth'
import { key, open, seal } from '../auth/security'
import { validTarget, category } from '../catalog/categories'
import { requireCustomer } from './session'

class AccountInput {
  @IsUUID() accountId!: string
}
class ProductInput extends AccountInput {
  @Length(1, 100) @Matches(/^[a-z0-9-]+$/) slug!: string
}
class Favorite extends ProductInput {
  @IsBoolean() saved!: boolean
}
class Target extends ProductInput {
  @Length(1, 50) @Matches(/\S/) alias!: string
  @Matches(/^\d{1,32}$/) playerId!: string
  @ValidateIf((_, v) => v !== undefined) @Matches(/^\d{1,16}$/) zoneId?: string
  @ValidateIf((_, v) => v !== undefined) @Length(1, 100) operator?: string
}
@Storefront()
@Controller('customer')
export class Library {
  @Post('favorites') async favorite(@Req() req: Request, @Body() b: Favorite) {
    const customerId = await requireCustomer(req, db, b.accountId)
    const product = await db.product.findUniqueOrThrow({
      where: { slug: b.slug },
      select: { id: true },
    })
    const where = { customerId, productId: product.id }
    if (b.saved)
      await db.favorite.createMany({ data: [where], skipDuplicates: true })
    else await db.favorite.deleteMany({ where })
    return { ok: true }
  }
  @Get('targets') async list(
    @Req() req: Request,
    @Query('accountId') accountId: string,
    @Query('slug') slug?: string,
  ) {
    if (slug !== undefined && (typeof slug !== 'string' || slug.length > 100))
      throw new BadRequestException()
    const items = await db.savedTarget.findMany({
      where: {
        customerId: await requireCustomer(req, db, accountId || ''),
        product: { slug },
      },
      select: {
        id: true,
        alias: true,
        operator: true,
        masked: true,
        product: { select: { slug: true, name: true } },
      },
      orderBy: { alias: 'asc' },
    })
    return { items }
  }
  @Post(['targets', 'targets/:id']) async save(
    @Req() req: Request,
    @Body() b: Target,
    @Param('id') id?: string,
  ) {
    const customerId = await requireCustomer(req, db, b.accountId)
    const product = await db.product.findUniqueOrThrow({
      where: { slug: b.slug },
      include: { skus: { where: { active: true } } },
    })
    const game = product.category === 'Game'
    const phone = ['Pulsa', 'Paket data'].includes(product.category)
    if (
      (!game && !phone) ||
      phone !== !!b.operator ||
      (product.mapping !== 'ID') !== !!b.zoneId ||
      !product.skus.some(
        (s) =>
          category(s.category) === product.category &&
          (!phone || s.brand === b.operator) &&
          validTarget(s, b.playerId),
      )
    )
      throw new BadRequestException('Periksa produk, operator dan tujuan.')
    const data = {
      customerId,
      productId: product.id,
      alias: b.alias.trim(),
      operator: b.operator ?? null,
      category: product.category,
      mapping: product.mapping,
      destination: seal(
        JSON.stringify({ playerId: b.playerId, zoneId: b.zoneId }),
        key('DESTINATION_KEY'),
      ),
      masked:
        '••••' +
        (b.playerId.length > 4 ? b.playerId.slice(-4) : '') +
        (b.zoneId ? ' (••••)' : ''),
    }
    const select = { id: true }
    return id
      ? db.savedTarget.update({ where: { id, customerId }, data, select })
      : db.savedTarget.create({ data, select })
  }
  @Post('targets/:id/use') async use(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() b: AccountInput,
  ) {
    const customerId = await requireCustomer(req, db, b.accountId)
    limit('target:' + customerId, 30)
    const target = await db.savedTarget.findFirstOrThrow({
      where: { id, customerId },
      include: { product: true },
    })
    if (
      target.mapping !== target.product.mapping ||
      target.category !== target.product.category
    )
      throw new BadRequestException('Produk berubah. Periksa kembali tujuan.')
    const { playerId, zoneId } = JSON.parse(
      open(target.destination, key('DESTINATION_KEY')),
    )
    return {
      playerId,
      zoneId,
      operator: target.operator,
      slug: target.product.slug,
    }
  }
  @Post('targets/:id/remove') async remove(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() b: AccountInput,
  ) {
    await db.savedTarget.delete({
      where: { id, customerId: await requireCustomer(req, db, b.accountId) },
    })
    return { ok: true }
  }
}
