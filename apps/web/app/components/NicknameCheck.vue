<script setup lang="ts">
import type { Detail } from '@topup/shared'
import type { Nickname } from '~/composables/store'
const props = defineProps<{
  product: Detail
  playerId: string
  zoneId: string
  repeatInvoice?: string
  valid: boolean
  result?: Nickname
}>()
const emit = defineEmits<{ change: [result?: Nickname] }>()
const { post } = useCustomer()
let revision = 0
watch(
  () => [props.playerId, props.zoneId, props.product.slug],
  () => {
    revision++
    emit('change')
  },
)
async function check() {
  const current = ++revision
  emit('change', { pending: true })
  try {
    const response = await post<
      | { found: false }
      | { found: true; name: string; simulation: boolean; proof: string }
    >('nickname', {
      slug: props.product.slug,
      ...(props.repeatInvoice
        ? { repeatInvoice: props.repeatInvoice }
        : { playerId: props.playerId, zoneId: props.zoneId || undefined }),
    })
    if (current !== revision) return
    emit('change', response.found ? response : { invalid: true })
  } catch (error) {
    if (current === revision)
      emit('change', { error: (error as Error).message })
  }
}
</script>
<template>
  <div class="stack">
    <UButton
      type="button"
      variant="outline"
      :disabled="!valid"
      :loading="result?.pending"
      @click="check"
      >Cek nickname</UButton
    >
    <div role="status">
      <p v-if="result?.name" class="ok">
        {{ result.simulation ? 'Nickname simulasi' : 'Nickname terverifikasi' }}
        · <bdi>{{ result.name }}</bdi>
      </p>
      <p v-else-if="result?.invalid" role="alert">
        ID atau zona tidak ditemukan. Periksa kembali tujuan.
      </p>
      <p v-else-if="result?.error" role="alert">{{ result.error }}</p>
      <p v-else-if="result?.pending">Memeriksa nickname…</p>
      <p v-else>
        {{
          product.nickname === 'required'
            ? 'Cek nickname wajib sebelum memesan.'
            : 'Cek nickname opsional. Pastikan tujuan benar.'
        }}
      </p>
    </div>
  </div>
</template>
