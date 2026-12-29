import { localTime, wibDate } from './campaigns'
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  ServiceUnavailableException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Type, instanceToPlain } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsObject,
  IsUrl,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator'
import { randomUUID } from 'node:crypto'
import { audit, db } from '../../db'
import { type AdminRequest, limit, Storefront } from '../auth/auth'

const media = /^[a-zA-Z0-9_-]{1,64}\.(webp|png|jpe?g|avif)$/
const https = {
  protocols: ['https'],
  require_protocol: true,
  disallow_auth: true,
}
const filled = (_: unknown, v: unknown) => v !== ''

class Entry {
  @ValidateIf((_, v) => v !== undefined && v !== '')
  @Matches(localTime)
  starts?: string
  @ValidateIf((_, v) => v !== undefined && v !== '')
  @Matches(localTime)
  ends?: string
  @Matches(/\S/) @MaxLength(100) title!: string
  @Matches(media) file!: string
  @IsBoolean() published!: boolean
}
class Slide extends Entry {
  @ValidateIf((_, v) => v !== undefined)
  @MaxLength(140)
  alt?: string
  @ValidateIf((_, v) => v !== undefined && v !== '')
  @Matches(/^[a-z][a-z0-9-]{2,39}$/)
  campaign?: string
  @MaxLength(38) accent!: string
  @MaxLength(140) text!: string
  @Matches(/\S/) @MaxLength(32) action!: string
  @Matches(
    /^(?:#(?:produk|blog|tentang)|\/(?:bantuan|kategori\/(?:Game|Pulsa|Paket%20data|Token%20PLN)|(?:produk|blog)\/[a-z0-9-]+)?)$/,
  )
  @MaxLength(140)
  to!: string
}
class Article extends Entry {
  @ValidateIf((_, v) => v !== undefined) @IsBoolean() archived?: boolean
  @ValidateIf((_, v) => v !== undefined && v !== '')
  @Matches(/^[a-z0-9-]{1,100}$/)
  productSlug?: string
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(80) slug!: string
  @Matches(/\S/) @MaxLength(32) tag!: string
  @Matches(/\S/) @MaxLength(12000) body!: string
}
class Content {
  @Matches(/\S/) @MaxLength(36) name!: string
  @MaxLength(160) tagline!: string
  @ValidateIf(filled) @Matches(media) logo!: string
  @ValidateIf(filled) @Matches(media) favicon!: string
  @MaxLength(100) supportHours!: string
  @ValidateIf(filled) @IsUrl(https) @MaxLength(500) supportUrl!: string
  @ValidateIf(filled) @IsUrl(https) @MaxLength(500) instagram!: string
  @ValidateIf(filled) @IsUrl(https) @MaxLength(500) tiktok!: string
  @ValidateIf(filled) @IsUrl(https) @MaxLength(500) facebook!: string
  @IsArray()
  @ArrayMaxSize(12)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => Slide)
  slides!: Slide[]
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique((a: Article) => a?.slug)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => Article)
  articles!: Article[]
}
class Update {
  @IsInt() @Min(0) version!: number
  @IsObject() @ValidateNested() @Type(() => Content) data!: Content
}
function read() {
  return db.storeContent.findUniqueOrThrow({
    where: { id: 1 },
    select: { version: true, data: true },
  })
}
@Storefront()
@Controller('content')
export class PublicContent {
  @Get() async get() {
    const { data } = await read()
    if (!data) return { data: null }
    const content = data as unknown as Content
    const now = new Date()
    const visible = (e: Entry) =>
      e.published &&
      (!e.starts || wibDate(e.starts) <= now) &&
      (!e.ends || wibDate(e.ends) > now)
    const articles = content.articles.filter((a) => !a.archived && visible(a))
    const targets = content.slides
      .filter((s) => s.to.startsWith('/produk/'))
      .map((s) => s.to.slice(8))
      .concat(articles.flatMap((a) => (a.productSlug ? [a.productSlug] : [])))
    const products = targets.length
      ? await db.product.findMany({
          where: { slug: { in: targets }, skus: { some: { active: true } } },
          select: { slug: true },
        })
      : []
    return {
      data: {
        ...content,
        slides: content.slides.filter(
          (s) =>
            visible(s) &&
            (!s.to.startsWith('/produk/') ||
              products.some((p) => s.to === '/produk/' + p.slug)) &&
            (!s.to.startsWith('/blog/') ||
              articles.some((a) => s.to === '/blog/' + a.slug)),
        ),
        articles: articles.map((a) => ({
          ...a,
          productSlug: products.some((p) => p.slug === a.productSlug)
            ? a.productSlug
            : undefined,
        })),
      },
    }
  }
}
@Controller('admin/content')
export class ContentAdmin {
  @Get() get() {
    return read()
  }
  @Patch() async save(@Req() req: AdminRequest, @Body() input: Update) {
    const data = instanceToPlain(input.data)
    if (Buffer.byteLength(JSON.stringify(input)) > 95000)
      throw new BadRequestException('Konten terlalu panjang.')
    for (const e of [...input.data.slides, ...input.data.articles]) {
      const start = e.starts ? wibDate(e.starts) : null,
        end = e.ends ? wibDate(e.ends) : null
      if (start && end && start >= end)
        throw new BadRequestException('Waktu akhir harus setelah waktu mulai.')
    }
    const codes = [
      ...new Set(
        input.data.slides.flatMap((s) => (s.campaign ? [s.campaign] : [])),
      ),
    ]
    if (
      codes.length &&
      (await db.campaign.count({ where: { code: { in: codes } } })) !==
        codes.length
    )
      throw new BadRequestException(
        'Daftarkan kode kampanye di Analitik kampanye terlebih dahulu.',
      )
    for (const s of input.data.slides) {
      if (
        s.published &&
        s.to.startsWith('/blog/') &&
        !input.data.articles.some(
          (a) => (a.published || a.archived) && '/blog/' + a.slug === s.to,
        )
      )
        throw new BadRequestException(
          'Banner aktif harus mengarah ke artikel yang terbit.',
        )
    }
    return db.$transaction(async (tx) => {
      const version = input.version + 1
      const result = await tx.storeContent.updateMany({
        where: { id: 1, version: input.version },
        data: { version, data },
      })
      if (!result.count) throw new ConflictException('VERSION_CONFLICT')
      await audit(tx, req.actor, 'CONTENT_UPDATE', 'store', { version })
      return { version }
    })
  }
  @Post('media')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 },
    }),
  )
  async upload(
    @Req() req: AdminRequest,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    limit('media:' + req.actor, 30)
    const b = file?.buffer
    const ext =
      b &&
      b.length > 24 &&
      (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
      b.toString('latin1', 12, 16) === 'IHDR'
        ? 'png'
        : b.subarray(0, 3).toString('hex') === 'ffd8ff' &&
            b.subarray(-2).toString('hex') === 'ffd9'
          ? 'jpeg'
          : b.toString('latin1', 0, 4) === 'RIFF' &&
              b.toString('latin1', 8, 15) === 'WEBPVP8' &&
              b.readUInt32LE(4) + 8 === b.length
            ? 'webp'
            : '')
    if (!ext || !file || file.mimetype !== 'image/' + ext)
      throw new BadRequestException('Gunakan gambar PNG, JPEG atau WebP.')
    const {
      CLOUDFLARE_ACCOUNT_ID: id,
      R2_BUCKET: bucket,
      CLOUDFLARE_R2_TOKEN: token,
    } = process.env
    if (
      !id ||
      !/^[a-f0-9]{32}$/i.test(id) ||
      !bucket ||
      !/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(bucket) ||
      !token
    )
      throw new ServiceUnavailableException(
        'Penyimpanan R2 belum dikonfigurasi.',
      )
    const name = randomUUID().replaceAll('-', '') + '.' + ext
    const url =
      'https://api.cloudflare.com/client/v4/accounts/' +
      id +
      '/r2/buckets/' +
      bucket +
      '/objects/media/' +
      name
    try {
      const res = await fetch(url, {
        method: 'PUT',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': file.mimetype,
        },
        body: new Uint8Array(file.buffer),
      })
      if (!res.ok || !(await res.json()).success) throw Error()
    } catch {
      throw new ServiceUnavailableException('Unggahan R2 gagal. Coba lagi.')
    }
    await audit(db, req.actor, 'MEDIA_UPLOAD', name)
    return { file: name }
  }
}
