<script setup lang="ts">
const content = useContent()
const theme = useState('theme', () => 'dark')
type InstallPrompt = Event & { prompt(): Promise<void> }
const install = shallowRef<InstallPrompt>()
function offer(event: Event) {
  event.preventDefault()
  install.value = event as InstallPrompt
}
function clear() {
  install.value = undefined
}
async function installStore() {
  const prompt = install.value
  clear()
  await prompt?.prompt()
}
onMounted(() => {
  window.addEventListener('beforeinstallprompt', offer)
  window.addEventListener('appinstalled', clear)
})
onUnmounted(() => {
  window.removeEventListener('beforeinstallprompt', offer)
  window.removeEventListener('appinstalled', clear)
})
</script>
<template>
  <footer>
    <nav aria-label="Navigasi bawah">
      <div class="identity">
        <NuxtLink class="brand" to="/"
          ><StoreImage :file="content.logo" width="36" height="36" /><template
            v-if="content.name === 'ItsNionStore'"
            >ItsNion<span>Store</span></template
          ><b v-else>{{ content.name }}</b></NuxtLink
        >
        <p>{{ content.tagline }}</p>
        <label
          >Tema toko
          <select v-model="theme">
            <option value="dark">Gelap</option>
            <option value="light">Terang</option>
            <option value="system">Ikuti sistem</option>
          </select>
        </label>
        <UButton v-if="install" @click="installStore"
          >Instal ItsNionStore</UButton
        >
      </div>
      <div>
        <h2>Jelajahi</h2>
        <NuxtLink to="/#produk">Katalog produk</NuxtLink>
        <NuxtLink to="/#blog">Blog</NuxtLink>
        <NuxtLink to="/#tentang">Tentang kami</NuxtLink>
      </div>
      <div>
        <h2>Butuh bantuan?</h2>
        <NuxtLink to="/status">Status layanan</NuxtLink>
        <NuxtLink class="help" to="/bantuan"
          >Pusat bantuan <span aria-hidden="true">→</span></NuxtLink
        >
        <NuxtLink to="/bantuan/pulihkan">Pulihkan invoice</NuxtLink>
        <NuxtLink
          v-if="content.articles.some((a) => a.slug === 'cara-top-up')"
          to="/blog/cara-top-up"
          >Cara top up</NuxtLink
        >
      </div>
      <div class="region">
        <h2>Wilayah</h2>
        <p><span class="flag" aria-hidden="true"></span>Indonesia · IDR</p>
        <a v-if="content.instagram" :href="content.instagram" rel="noreferrer"
          >Instagram</a
        >
        <a v-if="content.tiktok" :href="content.tiktok" rel="noreferrer"
          >TikTok</a
        >
        <a v-if="content.facebook" :href="content.facebook" rel="noreferrer"
          >Facebook</a
        >
      </div>
    </nav>
    <div class="legal">
      <nav aria-label="Kebijakan toko">
        <small>© {{ new Date().getFullYear() }} {{ content.name }}</small>
        <NuxtLink to="/ketentuan">Syarat &amp; Ketentuan</NuxtLink>
        <NuxtLink to="/privasi">Kebijakan Privasi</NuxtLink>
      </nav>
    </div>
  </footer>
</template>
<style scoped>
footer {
  color: white;
  background: linear-gradient(110deg, #36144c, #21122e);
  border-top: 1px solid #642788;
}
.identity label {
  margin-top: 12px;
  color: white;
}
.identity select {
  color: var(--ui-text);
}
footer > nav {
  display: grid;
  grid-template-columns: 1.6fr 1fr 1.2fr 1fr;
  align-items: start;
  padding: 44px 0 32px;
}
nav > div {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
h2 {
  font-size: 16px;
  font-weight: 750;
  margin-bottom: 10px;
}
footer nav a:not([class*='bg-']) {
  color: #e2d7ed;
  font-size: 14px;
  font-weight: 500;
  border: 0;
}
footer nav a:not([class*='bg-']):hover {
  color: white;
  text-decoration: underline;
}
footer nav a.brand:not([class*='bg-']) {
  color: white;
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -1px;
}
.identity p {
  max-width: 230px;
  line-height: 1.7;
  margin-top: 12px;
  color: #d8cbe3;
}
footer nav a.help:not([class*='bg-']) {
  background: #f6eaff;
  color: #451460;
  border-radius: 10px;
  font-weight: 750;
  gap: 12px;
  padding: 0 14px;
}
.help span {
  font-size: 20px;
}
.region p {
  color: white;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  margin: 0;
}
.flag {
  width: 24px;
  height: 16px;
  border-radius: 2px;
  background: linear-gradient(#ed2838 50%, white 50%);
}
.legal {
  background: #161219;
  border-top: 1px solid #423449;
}
small {
  margin-right: auto;
  color: #c3becb;
}
@media (max-width: 800px) {
  footer > nav {
    grid-template-columns: 1fr 1fr;
    gap: 24px 12px;
    padding: 28px 0 18px;
  }
  .identity,
  .region {
    grid-column: 1/-1;
  }
  .identity p {
    max-width: none;
    margin-top: 4px;
  }
  .region {
    flex-wrap: wrap;
    flex-direction: row;
    align-items: center;
    gap: 16px;
  }
  .region h2 {
    margin: 0;
  }
  .legal nav {
    gap: 0 16px;
    padding: 16px 0;
  }
  small {
    width: 100%;
  }
}
@media (max-width: 360px) {
  footer nav a.help:not([class*='bg-']) {
    padding: 0 8px;
    gap: 5px;
  }
}
</style>
