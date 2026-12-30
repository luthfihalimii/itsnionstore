<script setup lang="ts">
type Estimate = {
  at: string
  observed: string | null
  effective: string | null
  through: string
} & (
  | { reason: string }
  | {
      daily: string
      hourly: string[]
      days: number
      group: string
      depletedAt: string | null
      low: string
      high: string
      predicted: string
      actual: string
      error: string
    }
)
const { data, error, busy, load } = useList<Estimate>(() => 'reports/deposit')
</script>
<template>
  <div class="heading">
    <h1>Kebutuhan deposit</h1>
    <NuxtLink to="/admin/laporan">Kembali ke laporan</NuxtLink
    ><UButton :loading="busy" @click="load">Perbarui data</UButton>
  </div>
  <p v-if="error" role="alert">{{ error }}</p>
  <template v-else-if="data">
    <p>Dihitung {{ wib(data.at) }} · Riwayat hingga {{ data.through }} WIB</p>
    <section class="panel">
      <h2>Saldo efektif · {{ rp(data.effective) }}</h2>
      <p>Proyeksi khusus DigiFlazz</p>
      <p>Saldo diperiksa {{ wib(data.observed) }}</p>
      <p v-if="'reason' in data" role="status">{{ data.reason }}</p>
      <template v-else>
        <dl>
          <div>
            <dt>Perkiraan saldo habis</dt>
            <dd>
              {{
                data.depletedAt
                  ? wib(data.depletedAt)
                  : 'Di luar proyeksi 28 hari'
              }}
            </dd>
          </div>
          <div>
            <dt>Rata-rata harian</dt>
            <dd>{{ rp(data.daily) }}</dd>
          </div>
          <div>
            <dt>Kisaran penggunaan harian</dt>
            <dd>{{ rp(data.low) }} – {{ rp(data.high) }}</dd>
          </div>
        </dl>
        <p>
          {{ data.group }} · {{ data.days }} hari pembanding. Estimasi memakai
          modal aktual per jam. Tidak ada transfer otomatis.
        </p>
      </template>
    </section>
    <div v-if="!('reason' in data)" class="split">
      <section class="panel">
        <h2>Uji prediksi kemarin</h2>
        <dl>
          <div>
            <dt>Prediksi</dt>
            <dd>{{ rp(data.predicted) }}</dd>
          </div>
          <div>
            <dt>Aktual</dt>
            <dd>{{ rp(data.actual) }}</dd>
          </div>
          <div>
            <dt>Aktual dikurangi prediksi</dt>
            <dd>{{ rp(data.error) }}</dd>
          </div>
        </dl>
      </section>
      <section class="panel">
        <h2>Rata-rata per jam WIB</h2>
        <dl>
          <div v-for="(cost, i) in data.hourly" :key="i">
            <dt>{{ String(i).padStart(2, '0') }}.00</dt>
            <dd>{{ rp(cost) }}</dd>
          </div>
        </dl>
      </section>
    </div>
  </template>
</template>
