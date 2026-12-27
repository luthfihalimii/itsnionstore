<script setup lang="ts">
type Entry = { id: string; alias: string; masked: string; operator?: string }
type Value = {
  playerId: string
  zoneId?: string
  operator?: string
  slug: string
}
const props = defineProps<Value & { valid: boolean }>()
const emit = defineEmits<{ use: [value: Value] }>()
const { get } = useStore()
const { customer, post } = useCustomer()
const items = ref<Entry[]>([])
const selected = ref(''),
  alias = ref(''),
  message = ref(''),
  busy = ref(false)
const entry = computed(() => items.value.find((t) => t.id === selected.value))
watch(selected, () => {
  alias.value = entry.value?.alias || ''
  message.value = ''
})
async function load() {
  items.value = (
    await get<{ items: Entry[] }>(
      'customer/targets?accountId=' +
        customer.value?.id +
        '&slug=' +
        encodeURIComponent(props.slug),
    )
  ).items
}
onMounted(() =>
  load().catch(() => {
    message.value = 'Tujuan belum bisa dimuat.'
  }),
)
async function act(action: 'use' | 'save' | 'remove') {
  if (busy.value) return
  const id = selected.value
  const accountId = customer.value?.id
  const path = 'customer/targets' + (id ? '/' + id : '')
  busy.value = true
  message.value = ''
  try {
    if (action === 'use') {
      const { playerId, zoneId, operator } = props
      const value = await post<Value>(path + '/use', { accountId })
      if (
        playerId !== props.playerId ||
        zoneId !== props.zoneId ||
        operator !== props.operator
      )
        return
      if (value.slug !== props.slug) throw Error('Produk sudah berubah.')
      emit('use', value)
      message.value = 'Periksa kembali tujuan sebelum melanjutkan.'
      return
    }
    if (action === 'remove') {
      if (!window.confirm('Hapus tujuan ini dari akun?')) return
      await post(path + '/remove', { accountId })
    } else {
      if (
        id &&
        !window.confirm('Ganti tujuan tersimpan dengan isian saat ini?')
      )
        return
      await post(path, {
        accountId,
        slug: props.slug,
        alias: alias.value,
        playerId: props.playerId,
        zoneId: props.zoneId || undefined,
        operator: props.operator || undefined,
      })
    }
    selected.value = alias.value = ''
    await load()
    message.value =
      action === 'remove' ? 'Tujuan dihapus.' : 'Tujuan tersimpan.'
  } catch (e) {
    message.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="stack">
    <template v-if="items.length">
      <label
        >Pilih tujuan tersimpan<select :disabled="busy" v-model="selected">
          <option value="">Tujuan baru</option>
          <option v-for="t in items" :value="t.id" :key="t.id">
            {{ t.alias }} · {{ t.operator }} {{ t.masked }}
          </option>
        </select></label
      >
      <div v-if="entry" class="pair">
        <UButton type="button" :disabled="busy" @click="act('use')"
          >Gunakan tujuan</UButton
        >
        <UButton
          type="button"
          variant="link"
          :disabled="busy"
          @click="act('remove')"
          >Hapus tujuan</UButton
        >
      </div>
    </template>
    <label
      >Alias tujuan<UInput
        v-model.trim="alias"
        placeholder="Contoh: Rumah"
        maxlength="50"
        autocomplete="off"
    /></label>
    <UButton
      type="button"
      variant="outline"
      :disabled="busy || !alias || !valid"
      @click="act('save')"
      >{{ entry ? 'Perbarui tujuan' : 'Simpan tujuan' }}</UButton
    >
    <p role="status" v-if="message">{{ message }}</p>
  </div>
</template>
