<script setup lang="ts">
import type { Bill } from '@topup/shared'
defineProps<{ bill: Bill; category: string }>()
</script>
<template>
  <div>
    <dt>Periode</dt>
    <dd>{{ bill.period }} · 1 bulan</dd>
  </div>
  <div>
    <dt>{{ category === 'Angsuran' ? 'Angsuran' : 'Tagihan pokok' }}</dt>
    <dd>{{ rp(bill.principal) }}</dd>
  </div>
  <div>
    <dt>Denda</dt>
    <dd>{{ rp(bill.penalty) }}</dd>
  </div>
  <div>
    <dt>Biaya layanan sebelum diskon</dt>
    <dd>{{ rp(bill.serviceFee) }}</dd>
  </div>
  <div>
    <dt>Batas hasil cek</dt>
    <dd>{{ wib(bill.expiresAt) }}</dd>
  </div>
</template>
