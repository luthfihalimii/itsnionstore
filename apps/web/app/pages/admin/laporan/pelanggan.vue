<script setup lang="ts">
type Cohort = {
  month: string
  guest: boolean
  total: number
  eligible: number
  returning: number
}
const { data, error, busy, load } = useList<{ at: string; rows: Cohort[] }>(
  () => 'reports/customers',
)
</script>
<template>
  <div class="heading">
    <h1>Analitik pelanggan</h1>
    <NuxtLink to="/admin/laporan">Kembali ke laporan</NuxtLink
    ><UButton :loading="busy" @click="load">Perbarui data</UButton>
  </div>
  <p v-if="error" role="alert">{{ error }}</p>
  <template v-if="data">
    <p>
      Dihitung {{ wib(data.at) }} menurut bulan pengiriman sukses pertama.
      Persentase hanya memakai pembeli yang sudah melewati 30 hari penuh.
    </p>
    <div class="split">
      <section
        v-for="guest in [false, true]"
        :key="String(guest)"
        class="panel"
      >
        <h2>{{ guest ? 'Sesi tamu' : 'Akun pelanggan' }}</h2>
        <p v-if="guest">
          Satu orang dapat memakai beberapa sesi. Pergantian perangkat atau
          cookie dapat membuat pembelian ulang tidak terhubung.
        </p>
        <p v-else>
          Invoice yang diklaim dihitung pada akun pemilik saat ini. Hanya
          pesanan lunas dan terkirim penuh yang dihitung.
        </p>
        <p v-if="!data.rows.some((row) => row.guest === guest)">
          Belum ada pembelian sukses.
        </p>
        <article
          v-for="row in data.rows.filter((row) => row.guest === guest)"
          :key="row.month"
          class="record"
        >
          <div class="pair">
            <strong>{{ row.month }}</strong
            ><strong>{{
              row.eligible
                ? ((row.returning * 100) / row.eligible).toFixed(1) +
                  '% kembali'
                : 'Belum cukup data'
            }}</strong>
          </div>
          <p>
            {{ row.returning }} dari {{ row.eligible }} membeli lagi dalam 30
            hari.
          </p>
          <p>
            {{ row.total }} pembeli baru · {{ row.total - row.eligible }} masih
            dalam masa pengamatan
          </p>
        </article>
      </section>
    </div>
  </template>
</template>
