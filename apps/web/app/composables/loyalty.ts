export const benefitNames = {
  member: 'Harga member',
  points: 'Poin',
  cashback: 'Cashback',
  referral: 'Voucher undangan',
}
export const tierNames = {
  member: 'Member',
  silver: 'Silver',
  gold: 'Gold',
  platinum: 'Platinum',
}
export type Tier = keyof typeof tierNames
export type LoyaltyPolicy = {
  version: number
  enabled: boolean
  period: number
  silver: number
  gold: number
  platinum: number
  pointsBps: number
  cashbackBps: number
  redeemCap: number
  rewardDays: number
  referralMinimum: number
  referralReward: number
  verificationDays: number
  partnerBps: number
  attributionDays: number
}
