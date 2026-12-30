import {
  Controller,
  Get,
  Query,
  Param,
  NotFoundException,
} from '@nestjs/common'
import { ApiPropertyOptional } from '@nestjs/swagger'
import {
  IsOptional,
  IsString,
  MaxLength,
  IsInt,
  Min,
  Max,
} from 'class-validator'
import { Type } from 'class-transformer'
import type { Product, Sku, Prisma } from '@prisma/client'
import { overview } from '../operations/suppliers'
import { db } from '../../db'
import { Storefront } from '../auth/auth'
import { describe } from './categories'
import { balance, view } from './rules'
import { nicknamePolicy } from './nickname'

class Search {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) q?: string
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  category?: string
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1
}
const available = { skus: { some: { active: true } } }
const include = {
  skus: { where: { active: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.ProductInclude
function product(
  p: Product & { skus: Sku[] },
  funds: Awaited<ReturnType<typeof balance>>,
  routable = false,
) {
  const choices = p.skus.map((s) => {
    const item = view(s, funds)
    return {
      skuId: s.id,
      ...describe(s),
      ...(p.category === 'E-wallet' && item.available
        ? { walletFee: item.price.total - BigInt(s.label) }
        : {}),
      ...(s.supplier === 'nusademo' || s.routePriority !== 'manual'
        ? { singleOnly: true }
        : {}),
      priceVersion: s.version,
      total: item.price.total,
      available: s.routePriority === 'manual' ? item.available : routable,
    }
  })
  const minimum = choices.reduce<bigint | null>(
    (min, c) =>
      c.available && (min === null || c.total < min) ? c.total : min,
    null,
  )
  return {
    name: p.name,
    nickname: nicknamePolicy(p)?.mode,
    slug: p.slug,
    category: p.category,
    icon: p.icon,
    minimum,
    choices,
    guide: p.guide,
    example: p.example,
    zone: p.mapping === 'ID' ? null : p.zone,
  }
}
@Storefront()
@Controller('products')
export class Shop {
  @Get() list(@Query() search: Search) {
    return db.$transaction(
      async (tx) => {
        const q = search.q?.trim().toLowerCase() || ''
        const category = search.category || ''
        const groups = await tx.collection.findMany({
          where: { published: true },
          orderBy: [{ sort: 'asc' }, { name: 'asc' }],
        })
        const group = groups.find((g) => g.name === category)
        const categories = await tx.product.findMany({
          where: available,
          select: { category: true },
          distinct: ['category'],
          orderBy: { category: 'asc' },
        })
        const matches = await tx.$queryRaw<{ id: string }[]>`
 SELECT p.id FROM "Product" p
 WHERE (${category}='' OR p.category=${category} OR p.slug=ANY(${group?.slugs ?? []}::text[]))
 AND EXISTS (SELECT 1 FROM "Sku" s WHERE s."productId"=p.id AND s.active)
 AND (strpos(lower(p.name),${q})>0 OR EXISTS (SELECT FROM unnest(p.aliases) AS alias WHERE strpos(lower(alias),${q})>0) OR EXISTS (SELECT FROM "Sku" s WHERE s."productId"=p.id AND s.active AND strpos(lower(s.brand),${q})>0))
 ORDER BY p.sort,p.id LIMIT 25 OFFSET ${(search.page - 1) * 24}`
        const products = await tx.product.findMany({
          where: { id: { in: matches.slice(0, 24).map((p) => p.id) } },
          include,
          orderBy: [{ sort: 'asc' }, { id: 'asc' }],
        })
        const funds = await balance(tx)
        const routable =
          products.some((p) =>
            p.skus.some((s) => s.routePriority !== 'manual'),
          ) && !!(await overview(tx, 'preview')).recommended
        return {
          categories: [
            ...groups.map((g) => g.name),
            ...categories.map((c) => c.category),
          ],
          hasMore: matches.length > 24,
          products: products.map((p) => {
            const { name, slug, category, icon, minimum } = product(
              p,
              funds,
              routable,
            )
            return { name, slug, category, icon, minimum }
          }),
        }
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  @Get('bundle/options') async extras() {
    const products = await db.product.findMany({
      where: { ...available, category: { in: ['Pulsa', 'Paket data'] } },
      include,
      orderBy: { name: 'asc' },
    })
    const funds = await balance(db)
    return products.flatMap((p) =>
      product(p, funds)
        .choices.filter((c) => c.available)
        .map((c) => ({ ...c, name: p.name })),
    )
  }
  @Get(':slug') detail(@Param('slug') slug: string) {
    return db.$transaction(
      async (tx) => {
        const p = await tx.product.findFirst({
          where: { slug, ...available },
          include,
        })
        if (!p) throw new NotFoundException()
        const routable =
          p.skus.some((s) => s.routePriority !== 'manual') &&
          !!(await overview(tx, 'preview')).recommended
        return product(p, await balance(tx), routable)
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
}
