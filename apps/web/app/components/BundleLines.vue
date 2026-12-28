<script setup lang="ts">
import type { Ticket } from '@topup/shared'
defineProps<{ lines: NonNullable<Ticket['lines']> }>()
</script>
<template>
  <section class="stack">
    <h2>Rincian bundel</h2>
    <article class="record" v-for="l in lines" :key="l.position">
      <strong>{{ l.position }}. {{ l.product }}</strong>
      <p>Tujuan {{ l.destinationMasked }} · {{ rp(l.total) }}</p>
      <p v-if="l.discount !== '0'">
        Sudah termasuk potongan {{ rp(l.discount) }}
      </p>
      <p>
        {{ labels[l.status] }}
        <span v-if="l.reference">· {{ l.reference }}</span>
      </p>
      <slot :line="l" />
    </article>
  </section>
</template>
