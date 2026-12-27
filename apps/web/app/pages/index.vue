<script setup lang="ts">
const search = useState('search', () => '')
const content = useContent()
const slides = computed(() => content.value.slides)
const flashes = useFlashes()
const active = ref(0)
const slide = computed(() => slides.value[active.value] ?? slides.value[0])
</script>
<template>
  <section v-if="!search && slide" class="feature" aria-label="Pilihan toko">
    <div class="hero">
      <StoreImage
        :key="active"
        :file="slide.file"
        fallback="hero.webp"
        fetchpriority="high"
        :class="{ alternate: active }"
      />
      <div class="pitch" aria-live="polite">
        <h1>
          {{ slide.title }}<br /><span>{{ slide.accent }}</span>
        </h1>
        <p>{{ slide.text }}</p>
        <NuxtLink class="hero-action" :to="slide.to"
          >{{ slide.action }} <span aria-hidden="true">→</span></NuxtLink
        >
      </div>
      <div v-if="slides.length > 1" class="arrows">
        <button
          aria-label="Banner sebelumnya"
          @click="active = (active + slides.length - 1) % slides.length"
        >
          ‹
        </button>
        <button
          aria-label="Banner berikutnya"
          @click="active = (active + 1) % slides.length"
        >
          ›
        </button>
      </div>
    </div>
    <div v-if="slides.length > 1" class="dots">
      <button
        v-for="(_, i) in slides"
        :key="i"
        :aria-label="'Banner ' + (i + 1)"
        :aria-pressed="i === active"
        @click="active = i"
      ></button>
    </div>
  </section>
  <section class="stack flash" v-if="!search && flashes.length">
    <h2>Flash sale</h2>
    <div class="tiles">
      <NuxtLink
        class="tile"
        v-for="f in flashes"
        :key="f.code"
        :to="{ path: '/produk/' + f.slug, query: { flash: f.code } }"
      >
        <strong>{{ f.name }} · {{ f.label }}</strong
        ><span v-if="f.remaining"
          ><s>{{ rp(f.total) }}</s></span
        >
        <strong>{{
          rp(
            f.remaining
              ? String(BigInt(f.total) - BigInt(f.discount))
              : f.total,
          )
        }}</strong>
        <span
          >{{ f.remaining ? 'Sisa ' + f.remaining : 'Kuota habis' }} ·
          {{ saleTime(f.seconds) }}</span
        >
      </NuxtLink>
    </div>
  </section>
  <ProductGrid />
  <section id="blog">
    <h2>Blog {{ content.name }}</h2>
    <p v-if="!content.articles.length" class="empty">
      Belum ada artikel terbit.
    </p>
    <div v-else class="stories">
      <NuxtLink
        v-for="article in content.articles"
        :key="article.slug"
        :to="'/blog/' + article.slug"
      >
        <StoreImage
          :file="article.file"
          fallback="blog-0.webp"
          loading="lazy"
        />
        <small>{{ article.tag }}</small>
        <h3>{{ article.title }}</h3>
      </NuxtLink>
    </div>
  </section>
  <StoreBenefits />
</template>
