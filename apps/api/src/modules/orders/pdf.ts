import type { Order } from '@prisma/client'

type Details = Pick<
  Order,
  | 'invoice'
  | 'product'
  | 'createdAt'
  | 'paymentStatus'
  | 'fulfillmentStatus'
  | 'discount'
  | 'total'
> & {
  bill?: { period: string; receipt: string | null }
  lines?: { product: string; position: number; total: bigint; status: string }[]
  refunds: { status: string; amount: bigint; primary: boolean }[]
}

const status: Record<string, string> = {
  PENDING: 'Belum dibayar',
  PAID: 'Dibayar',
  EXPIRED: 'Kedaluwarsa',
  WAITING_PAYMENT: 'Belum dikirim',
  QUEUED: 'Dalam antrean',
  PROCESSING: 'Diproses',
  SUCCESS: 'Berhasil',
  FAILED: 'Gagal',
  PARTIAL: 'Terkirim sebagian',
  CANCELLED: 'Dibatalkan',
  REQUESTED: 'Diajukan',
  IN_PROGRESS: 'Diproses',
  REFUNDED: 'Dana dikembalikan',
}
const rupiah = (n: bigint) => 'Rp' + n.toLocaleString('id-ID')
const wib = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  dateStyle: 'long',
  timeStyle: 'short',
})

export function invoicePdf(o: Details) {
  const lines = [
    o.invoice,
    wib.format(o.createdAt) + ' WIB',
    '',
    'PRODUK',
    ...(o.product.replace(/\s+/g, ' ').match(/.{1,62}(?: |$)|.{1,62}/gu) || []),
    '',
    ...(o.lines ?? []).flatMap((l) => [
      l.position + '. ' + l.product.slice(0, 60),
      status[l.status] + ' / ' + rupiah(l.total),
    ]),
    'Harga awal     ' + rupiah(o.total + o.discount),
    'Potongan       ' + rupiah(o.discount),
    'Total          ' + rupiah(o.total),
    '',
    'Pembayaran     ' + status[o.paymentStatus],
    (o.bill ? 'Pelunasan      ' : 'Pengiriman     ') +
      status[o.fulfillmentStatus],
    ...(o.bill
      ? [
          'Periode        ' + o.bill.period,
          'Bukti bayar    ' + (o.bill.receipt ?? 'Belum tersedia'),
        ]
      : []),
    '',
    'PENGEMBALIAN DANA',
    ...o.refunds.map(
      (r) =>
        (r.primary ? 'Utama' : 'Tambahan') +
        ' / ' +
        status[r.status] +
        ' / ' +
        rupiah(r.amount),
    ),
  ]
  if (!o.refunds.length) lines.push('Tidak ada')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ]
  const pages: string[] = []
  while (lines.length) {
    pages.push(objects.length + 1 + ' 0 R')
    const content = [
      '0.26 0.08 0.36 rg 0 740 595 102 re f',
      'BT 1 1 1 rg /H 23 Tf 48 782 Td (ItsNionStore   /   Invoice) Tj ET',
      'BT 0.12 0.08 0.2 rg /F 12 Tf 20 TL 48 696 Td',
      ...lines.splice(0, 31).map((line) => {
        // shortcut: WinAnsi covers Indonesian text, embed a Unicode font for multilingual catalogs.
        const text = line
          .replace(/[^ -~\u00a0-\u00ff]/gu, '?')
          .replace(/[()\\]/g, '\\$&')
        return '(' + text + ') Tj T*'
      }),
      'ET',
      'BT /H 10 Tf 48 46 Td (Periksa status terbaru di halaman invoice.   /   ' +
        pages.length +
        ') Tj ET',
    ].join('\n')
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 3 0 R /H 4 0 R >> >> /Contents ' +
        (objects.length + 2) +
        ' 0 R >>',
      '<< /Length ' +
        content.length +
        ' >>\nstream\n' +
        content +
        '\nendstream',
    )
  }
  objects[1] =
    '<< /Type /Pages /Kids [' +
    pages.join(' ') +
    '] /Count ' +
    pages.length +
    ' >>'
  let pdf = '%PDF-1.4\n'
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  for (const [i, object] of objects.entries()) {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += i + 1 + ' 0 obj\n' + object + '\nendobj\n'
  }
  return Buffer.from(
    pdf +
      xref +
      'trailer\n<< /Size ' +
      (objects.length + 1) +
      ' /Root 1 0 R >>\nstartxref\n' +
      pdf.length +
      '\n%%EOF\n',
    'latin1',
  )
}
