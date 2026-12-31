export const voucherCategories = [
  'Voucher game',
  'Voucher aplikasi',
  'Voucher hiburan',
]
export function isVoucher(category?: string | null) {
  return !!category && voucherCategories.includes(category)
}

export type Mode = 'RP' | 'PERCENT'
export type Mapping = 'ID' | 'ID_ZONE' | 'ID_PIPE_ZONE'
export interface Product {
  id: string
  version: number
  name: string
  slug: string
  category: string
  aliases: string[]
  icon: string
  sort: number
  guide: string
  mapping: Mapping
  example: string
  zone: string
}
export interface Price {
  total: string
  fee: string
  minimum: string
  contribution: string
  maxCost: string
  shortfall: string
}
export interface Specification {
  verified: boolean
  terms?: string
  verifiedAt?: string
  prefixes?: string
  quota?: string
  days?: number
  bonus?: string
  restrictions?: string
  destination?: 'Nomor meter' | 'ID pelanggan'
  digits?: number
}
export interface SkuRules {
  autoMargin: number
  autoLimit: number
  autoStep: number
  failRate: number
  failSamples: number
  waitMinutes: number
}
export interface Sku extends SkuRules {
  supplier: string
  routePriority: 'manual' | 'cost' | 'digiflazz' | 'nusademo'
  priceHeld: boolean
  heldUntil: string | null
  voucher?: { nominal: string; terms: string }
  spec: Specification | null
  id: string
  version: number
  code: string
  name: string
  brand: string
  category: string
  cost: string
  buyer: boolean
  seller: boolean
  stock: number | null
  present: boolean
  synced: string
  active: boolean
  available: boolean
  reasons: string[]
  label: string
  sort: number
  productId: string | null
  mode: Mode
  markup: string
  price: Price
}
export interface Balance {
  supplier: string
  enabled: boolean
  version: number
  secondary?: Balance | null
  fixture?: boolean
  balance: string | null
  observed: string | null
  catalogAt: string | null
  buffer: string
  warning: string
  reserved: string
  debit: string
  effective: string | null
  valid: boolean
  low: boolean
  catalogValid: boolean
  verified: boolean
}
export interface Sync {
  run: string
  state: 'RUNNING' | 'QUEUED' | 'DONE' | 'FAILED'
  result: null | {
    added: number
    changed: number
    missing: number
    problems: number
  }
}
export interface Catalog {
  offers: {
    skuId: string
    provider: string
    code: string
    nominal: number
    region: string
    mapping: string
    cost: string
    enabled: boolean
  }[]
  localPayments: boolean
  skus: Sku[]
  products: Product[]
  balance: Balance
  sync: Sync | null
  fixture: boolean
}
export interface Card {
  name: string
  slug: string
  category: string
  icon: string
  minimum: string | null
}
export interface Listing {
  categories: string[]
  products: Card[]
  hasMore: boolean
}
export interface Bill {
  period: string
  principal: string
  penalty: string
  serviceFee: string
  expiresAt: string
}
export interface BillQuote extends Bill {
  proof: string
  total: string
  priceVersion: number
}
export interface Choice {
  singleOnly?: boolean
  group?: string
  provider?: string
  interruption?: string
  walletFee?: string
  operator?: string
  terms?: string
  prefixes?: string[]
  destination?: string
  digits?: number
  skuId: string
  label: string
  priceVersion: number
  total: string
  available: boolean
}
export interface Detail extends Card {
  nickname?: 'required' | 'optional'
  choices: Choice[]
  example: string
  zone: string | null
  guide: string
}
export type Benefit = 'member' | 'points' | 'cashback' | 'referral'
export interface DiscountInput {
  skuId: string
  billNumber?: string
  billProof?: string
}
export interface MemberQuote {
  version: number
  tier: string
  discounts: Record<Benefit, string>
  points: string
  cashback: string
  priceVersion: number
  rewardDays: number
  redeemCap: number
}
export interface Purchase {
  billProof?: string
  extra?: {
    skuId: string
    phone: string
    priceVersion: number
    expectedTotal: string
  }
  benefit?: Benefit
  loyaltyVersion?: number
  visitId?: string
  nicknameProof?: string
  accountId?: string
  promoCode?: string
  repeatInvoice?: string
  skuId: string
  priceVersion: number
  expectedTotal: string
  destination?: {
    playerId?: string
    zoneId?: string
    phone?: string
    meter?: string
    customerId?: string
  }
}
export interface Ticket {
  bill?: Bill & { receipt: string | null }
  category: string
  lines?: {
    position: number
    product: string
    destinationMasked: string
    total: string
    discount: string
    status: string
    reference: string | null
  }[]
  benefit?: Benefit
  points?: string
  cashback?: string
  rewardDays?: number
  memberTier?: string
  claimed: boolean
  discount?: string
  promoCode?: string
  invoice: string
  product: string
  slug: string
  destinationMasked: string
  total: string
  createdAt: string
  expiresAt: string
  updatedAt: string
  gateway?: 'doku' | 'mayar' | null
  paymentStatus: 'PENDING' | 'EXPIRED' | 'PAID'
  fulfillmentStatus:
    | 'WAITING_PAYMENT'
    | 'QUEUED'
    | 'PROCESSING'
    | 'SUCCESS'
    | 'PARTIAL'
    | 'FAILED'
    | 'CANCELLED'
  caseStatus: 'NONE' | 'OPEN' | 'RESOLVED'
  proofUnderReview: boolean
  additionalPayments: string[]
  refunds: {
    primary: boolean
    reference: string
    amount: string
    status: 'REQUESTED' | 'IN_PROGRESS' | 'REFUNDED'
    requested: string
    started: string | null
    confirmed: string | null
  }[]
  completedAt: string | null
  resultAvailable: boolean
  reference: string | null
  support: string | null
  serverTime: string
  verifying: boolean
  actions: string[]
  version: number
}

export const serviceCategories = [
  'Game',
  'Pulsa',
  'Paket data',
  'Token PLN',
  'E-wallet',
  ...voucherCategories,
  'PLN Pascabayar',
  'PDAM',
  'BPJS',
  'Internet',
  'Angsuran',
  'Bundel',
]
export const serviceNames = { payment: 'Pembayaran', delivery: 'Pengiriman' }
export const serviceStates = {
  auto: 'Kembali ke pemantauan otomatis',
  degraded: 'Terlambat',
  maintenance: 'Pemeliharaan',
  down: 'Gangguan',
}
export interface ServiceEvent {
  category: string
  service: keyof typeof serviceNames
  state: keyof typeof serviceStates
  at: string
}
export interface ServiceReport {
  at: string
  history: ServiceEvent[]
  rows: { category: string; payment: string; delivery: string }[]
  monitoring: boolean
}
