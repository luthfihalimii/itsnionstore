<script setup lang="ts">
import type { Card } from '@topup/shared'
const content = useContent()
defineProps<{ product?: Card; step: number }>()
</script>
<template>
  <div class="buy-head">
    <StoreImage
      v-if="product"
      :file="productImage(product.icon, product.category, product.slug)"
      :fallback="cover(product.category, product.slug)"
    />
    <div>
      <small>{{ product?.category || 'Invoice' }} · {{ content.name }}</small>
      <slot />
      <ol aria-label="Tahap pembelian">
        <li
          v-for="(name, i) in ['Pilih', 'Konfirmasi', 'Invoice']"
          :key="name"
          :aria-current="step === i + 1 ? 'step' : undefined"
        >
          {{ name }}
        </li>
      </ol>
    </div>
  </div>
</template>
<style scoped>
.buy-head {
  display: flex;
  align-items: center;
  gap: clamp(14px, 3vw, 26px);
  background:
    radial-gradient(ellipse at 95% 0%, #80219c88, transparent 60%),
    linear-gradient(125deg, #351446, #211627);
  padding: clamp(16px, 3vw, 28px);
  border-radius: 18px;
  border: 1px solid #583165;
  margin: 10px 0 20px;
}
img {
  width: clamp(58px, 14vw, 108px);
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: 18%;
  box-shadow: 0 6px 16px #16082880;
}
small {
  color: #edbaff;
  font-weight: 700;
}
ol {
  display: flex;
  gap: 10px;
  font-size: 12px;
  flex-wrap: wrap;
  color: #dccce4;
}
li {
  border-top: 3px solid #795384;
  padding-top: 5px;
}
li[aria-current] {
  color: white;
  font-weight: 800;
  border-color: #df72ff;
}
@media (max-width: 420px) {
  ol {
    gap: 5px;
    font-size: 11px;
  }
  .buy-head {
    padding: 12px;
    gap: 10px;
  }
}
</style>
