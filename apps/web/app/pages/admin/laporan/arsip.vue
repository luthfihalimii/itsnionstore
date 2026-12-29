<script setup lang="ts">
const fields = {
  receipts: 'Penerimaan bruto',
  sales: 'Penjualan bersih',
  cost: 'Modal aktual',
  fees: 'Biaya aktual',
  estimated: 'Biaya estimasi',
  feeDifference: 'Selisih biaya aktual terhadap estimasi',
  refunds: 'Refund',
  contribution: 'Kontribusi',
}
type Edition = {
  id: number
  startDay: string
  endDay: string
  revision: number
  at: string
  summary: Record<keyof typeof fields, string | null> & {
    estimatedContribution: boolean
  }
}
const route = useRoute()
const { api } = useAdmin()
const { data, error, busy, load } = useList<Edition[]>(
  () => 'reports/editions' + queryString(route.query),
)
const problem = ref('')
async function download(id: number) {
  problem.value = ''
  try {
    const row = await api<Edition>('reports/editions/' + id)
    const csv = [
      'Mulai WIB,Akhir WIB,Revisi,Diterbitkan UTC,' +
        Object.values(fields).join(',') +
        ',Kontribusi sementara',
      [
        row.startDay,
        row.endDay,
        row.revision,
        row.at,
        ...(Object.keys(fields) as (keyof typeof fields)[]).map(
          (key) => row.summary[key] ?? 'Belum tersedia',
        ),
        row.summary.estimatedContribution ? 'Ya' : 'Tidak',
      ].join(','),
    ].join('\r\n')
    const a = document.createElement('a')
    a.download =
      'laporan-' +
      row.startDay +
      '-' +
      row.endDay +
      '-r' +
      row.revision +
      '.csv'
    a.href = URL.createObjectURL(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    )
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  } catch (e) {
    problem.value = (e as Error).message
  }
}
</script>
<template>
  <div class="heading">
    <h1>Arsip keuangan</h1>
    <NuxtLink to="/admin/laporan">Kembali ke laporan</NuxtLink
    ><UButton :loading="busy" @click="load">Perbarui data</UButton>
  </div>
  <p>
    Ringkasan harian dan mingguan (Senin–Minggu) dalam WIB. Settlement susulan
    dapat menghasilkan revisi baru.
  </p>
  <p v-if="error || problem" role="alert">{{ error || problem }}</p>
  <section v-if="data && !error" class="panel">
    <p v-if="!data.length">Belum ada laporan terbit.</p>
    <article v-for="r in data" :key="r.id" class="record">
      <div class="pair">
        <strong
          >{{
            r.startDay === r.endDay ? r.startDay : r.startDay + ' – ' + r.endDay
          }}
          · Revisi {{ r.revision }}</strong
        ><UButton variant="outline" @click="download(r.id)">Unduh CSV</UButton>
      </div>
      <p>
        {{ wib(r.at) }} ·
        {{
          r.summary.estimatedContribution
            ? 'Kontribusi sementara'
            : 'Ringkasan IDR'
        }}
      </p>
      <details>
        <summary>Rincian keuangan</summary>
        <dl>
          <div v-for="(label, key) in fields" :key="key">
            <dt>{{ label }}</dt>
            <dd>{{ rp(r.summary[key]) }}</dd>
          </div>
        </dl>
      </details>
    </article>
    <div class="heading">
      <NuxtLink v-if="route.query.before" to="/admin/laporan/arsip"
        >Terbaru</NuxtLink
      >
      <NuxtLink
        v-if="data.length === 30"
        :to="'/admin/laporan/arsip?before=' + data.at(-1)?.id"
        >Lebih lama</NuxtLink
      >
    </div>
  </section>
</template>
