<script setup lang="ts">
import {
  serviceCategories,
  serviceNames,
  serviceStates,
  type ServiceEvent,
} from '@topup/shared'
const { api } = useAdmin()
const { data, error, load, busy } = useList<{
  version: number
  notices: ServiceEvent[]
}>(() => 'service-status')
const form = reactive({
  category: 'Game',
  service: 'delivery',
  state: 'maintenance',
})
const saving = ref(false),
  note = ref('')
async function publish() {
  if (!data.value || saving.value || busy.value) return
  saving.value = true
  note.value = ''
  try {
    await api('service-status', { ...form, version: data.value.version })
    note.value = 'Pemberitahuan diterbitkan.'
    await load()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <div class="heading">
    <h1>Status layanan</h1>
    <NuxtLink to="/status">Lihat halaman publik</NuxtLink>
  </div>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="note" role="status">{{ note }}</p>
  <div class="split">
    <form class="panel stack self-start" @submit.prevent="publish">
      <h2>Terbitkan pemberitahuan</h2>
      <p>
        Status manual tetap tampil sampai Anda mengembalikannya ke pemantauan
        otomatis. Pemberitahuan tidak menghentikan transaksi.
      </p>
      <label
        >Kategori<select v-model="form.category">
          <option v-for="item in serviceCategories" :key="item">
            {{ item }}
          </option>
        </select></label
      >
      <label
        >Layanan<select v-model="form.service">
          <option v-for="(name, k) in serviceNames" :key="k" :value="k">
            {{ name }}
          </option>
        </select></label
      >
      <label
        >Kondisi<select v-model="form.state">
          <option v-for="(name, k) in serviceStates" :key="k" :value="k">
            {{ name }}
          </option>
        </select></label
      >
      <div class="pair">
        <UButton
          type="submit"
          :loading="saving"
          :disabled="busy || !!error || !data"
          >Terbitkan status</UButton
        ><UButton variant="outline" :disabled="saving" @click="load"
          >Muat ulang</UButton
        >
      </div>
    </form>
    <section class="panel">
      <h2>Riwayat publikasi</h2>
      <p v-if="!data?.notices.length">Belum ada pemberitahuan.</p>
      <article v-for="(event, i) in data?.notices" :key="i" class="record">
        <strong
          >{{ event.category }} · {{ serviceNames[event.service] }}</strong
        >
        <p>{{ serviceStates[event.state] }} · {{ wib(event.at) }}</p>
      </article>
    </section>
  </div>
</template>
