<script setup lang="ts">
const { api } = useAdmin()
const { get } = useStore()
const content = useContent()
const form = ref<StoreContent>()
const products = ref<string[]>()
const productsFailed = ref(false)
const version = ref(0),
  busy = ref(false),
  uploads = ref(0),
  error = ref(''),
  notice = ref('')
const fields = { logo: 'logo', favicon: 'favicon' } as const
const contacts = {
  supportUrl: 'Kontak CS',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
} as const
const lists = { slides: 'Banner', articles: 'Artikel' } as const
async function loadProducts() {
  productsFailed.value = false
  try {
    products.value = await get<string[]>('sitemap-products')
  } catch {
    productsFailed.value = true
  }
}
async function load() {
  error.value = ''
  try {
    const result = await api<{ version: number; data: StoreContent | null }>(
      'content',
    )
    version.value = result.version
    form.value = result.data ?? defaultContent()
    await loadProducts()
  } catch (e) {
    error.value = (e as Error).message
  }
}
onMounted(load)
const editing = shallowRef<object>()
const preview = shallowRef<object>()
function add(key: keyof typeof lists) {
  notice.value = ''
  const entry = { starts: '', ends: '', title: '', file: '', published: false }
  if (key === 'slides')
    form.value!.slides.unshift({
      ...entry,
      alt: '',
      campaign: '',
      accent: '',
      text: '',
      action: 'Pilih Produk',
      to: '#produk',
    })
  else
    form.value!.articles.unshift({
      ...entry,
      slug: '',
      tag: 'Panduan',
      archived: false,
      productSlug: '',
      body: '',
    })
  editing.value = form.value![key][0]
}
function remove(key: keyof typeof lists, i: number) {
  notice.value = ''
  form.value![key].splice(i, 1)
}
function move(
  list: StoreContent[keyof typeof lists][number][],
  index: number,
  step: number,
) {
  notice.value = ''
  const target = index + step
  ;[list[index], list[target]] = [list[target]!, list[index]!]
}
function track(value: boolean) {
  notice.value = ''
  uploads.value += value ? 1 : -1
}
async function save() {
  if (!form.value || busy.value || uploads.value) return
  busy.value = true
  notice.value = error.value = ''
  try {
    const data = toRaw(form.value)
    if (new Blob([JSON.stringify(data)]).size > 94000)
      throw Error(
        'Konten melebihi 94 KB. Persingkat artikel sebelum menyimpan.',
      )
    if (new Set(data.articles.map((a) => a.slug)).size !== data.articles.length)
      throw Error('Slug artikel harus unik.')
    const result = await api<{ version: number }>(
      'content',
      { version: version.value, data },
      'PATCH',
    )
    version.value = result.version
    const published = await get<{ data: StoreContent }>('content')
    content.value = published.data
    notice.value = 'Perubahan tersimpan.'
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <h1>Konten toko</h1>
  <p v-if="!form && error" role="alert">
    {{ error }} <UButton @click="load">Coba lagi</UButton>
  </p>
  <USkeleton v-else-if="!form" class="h-64" aria-label="Memuat konten" />
  <form v-else class="cms" @submit.prevent="save" @input="notice = ''">
    <fieldset :disabled="busy">
      <section class="panel stack">
        <h2>Identitas toko</h2>
        <label
          >Nama toko<UInput v-model.trim="form.name" required maxlength="36"
        /></label>
        <label
          >Deskripsi singkat<UInput v-model="form.tagline" maxlength="160"
        /></label>
        <div class="split">
          <div v-for="(label, key) in fields" :key="key" class="stack">
            <label
              >Nama berkas {{ label
              }}<UInput
                v-model.trim="form[key]"
                pattern="[a-zA-Z0-9_\x2d]{1,64}[.](webp|png|jpe?g|avif)"
                placeholder="Kosongkan untuk ikon bawaan"
                maxlength="69"
            /></label>
            <MediaUpload :label="label" v-model="form[key]" @busy="track" />
          </div>
        </div>
      </section>
      <section class="panel stack">
        <h2>Bantuan dan media sosial</h2>
        <label
          >Jam layanan<UInput v-model.trim="form.supportHours" maxlength="100"
        /></label>
        <div class="split">
          <label v-for="(label, key) in contacts" :key="key"
            >{{ label
            }}<UInput
              type="url"
              pattern="https://.+"
              v-model.trim="form[key]"
              maxlength="500"
              placeholder="https://"
          /></label>
        </div>
      </section>
      <section v-for="(label, key) in lists" :key="key" class="panel stack">
        <div class="pair">
          <h2>{{ label }} · {{ form[key].length }}</h2>
          <UButton
            type="button"
            :disabled="
              !!uploads || form[key].length >= (key === 'slides' ? 12 : 50)
            "
            @click="add(key)"
            >Tambah {{ label.toLowerCase() }}</UButton
          >
        </div>
        <template v-if="key === 'articles' && !products">
          <p v-if="productsFailed" role="alert">
            Daftar produk gagal dimuat.
            <UButton type="button" @click="loadProducts"
              >Muat ulang produk</UButton
            >
          </p>
          <p v-else role="status">Memuat daftar produk…</p>
        </template>
        <p v-if="!form[key].length" class="empty">
          Belum ada {{ label.toLowerCase() }}.
        </p>
        <details
          v-for="(item, i) in form[key]"
          :key="i"
          :open="item === editing"
        >
          <summary>
            {{ i + 1 }}. {{ item.title || label + ' baru' }} ·
            {{
              'slug' in item && item.archived
                ? 'Arsip'
                : item.published
                  ? 'Terbit'
                  : 'Draf'
            }}
          </summary>
          <div class="stack">
            <label
              >Judul<UInput
                v-model.trim="item.title"
                required
                :maxlength="key === 'slides' ? 38 : 100"
            /></label>
            <template v-if="'slug' in item">
              <div class="split">
                <label
                  >Slug artikel<UInput
                    v-model.trim="item.slug"
                    required
                    maxlength="80"
                    pattern="[a-z0-9]+(\x2d[a-z0-9]+)*"
                /></label>
                <label
                  >Kategori<UInput
                    v-model.trim="item.tag"
                    required
                    maxlength="32"
                /></label>
              </div>
              <label
                >Isi artikel<textarea
                  v-model="item.body"
                  rows="8"
                  required
                  maxlength="12000"
                />
              </label>
              <label
                >Produk terkait<select
                  v-model="item.productSlug"
                  :disabled="!products"
                >
                  <option value="">Katalog umum</option>
                  <option
                    v-if="
                      item.productSlug && !products?.includes(item.productSlug)
                    "
                    :value="item.productSlug"
                  >
                    {{ item.productSlug }} ·
                    {{ products ? 'nonaktif' : 'status belum diketahui' }}
                  </option>
                  <option v-for="p in products" :key="p" :value="p">
                    {{ p }}
                  </option>
                </select></label
              >
              <small
                >Jelaskan lokasi ID, zona, dan syarat produk. Jika produk tutup,
                pembaca diarahkan ke katalog.</small
              >
              <UButton
                type="button"
                variant="outline"
                :aria-expanded="preview === item"
                @click="preview = preview === item ? undefined : item"
                >Pratinjau artikel</UButton
              ><ArticleBody v-if="preview === item" :article="item" preview />
              <label class="publish"
                ><input
                  type="checkbox"
                  v-model="item.archived"
                  @change="item.published = false"
                />Arsipkan artikel</label
              >
            </template>
            <template v-else>
              <label
                >Sorotan judul<UInput v-model="item.accent" maxlength="38"
              /></label>
              <label
                >Deskripsi banner<UInput v-model="item.text" maxlength="140"
              /></label>
              <label
                >Teks alternatif gambar<UInput
                  v-model.trim="item.alt"
                  maxlength="140"
                  placeholder="Kosongkan untuk memakai judul"
              /></label>
              <label
                >Kode kampanye (opsional)<UInput
                  v-model.trim="item.campaign"
                  maxlength="40"
                  pattern="[a-z][a-z0-9\x2d]{2,39}"
                  placeholder="libur-sekolah"
              /></label>
              <div class="split">
                <label
                  >Teks tombol<UInput
                    required
                    v-model.trim="item.action"
                    maxlength="32"
                /></label>
                <label
                  >Tujuan tombol<UInput
                    required
                    v-model.trim="item.to"
                    maxlength="140"
                /></label>
              </div>
              <small
                >Gunakan #produk, #blog, #tentang, /bantuan, /produk/slug,
                /kategori/Game atau /blog/slug.</small
              >
            </template>
            <label
              >Nama berkas gambar<UInput
                v-model.trim="item.file"
                required
                pattern="[a-zA-Z0-9_\x2d]{1,64}[.](webp|png|jpe?g|avif)"
                maxlength="69"
                placeholder="hero.webp"
            /></label>
            <MediaUpload
              :label="'gambar ' + label.toLowerCase()"
              v-model="item.file"
              @busy="track"
            />
            <div class="split">
              <label
                >Mulai tayang (WIB)<input
                  type="datetime-local"
                  v-model="item.starts" /></label
              ><label
                >Akhir tayang (WIB)<input
                  type="datetime-local"
                  v-model="item.ends"
              /></label>
            </div>
            <small>Kosongkan untuk tayang tanpa batas waktu.</small>
            <template v-if="'action' in item">
              <strong>Pratinjau ponsel</strong>
              <div class="feature preview">
                <StoreBanner :slide="item" :active="i" preview />
              </div>
            </template>
            <label v-if="!('slug' in item && item.archived)" class="publish"
              ><input type="checkbox" v-model="item.published" />
              Terbitkan</label
            >
            <div class="pair">
              <UButton
                type="button"
                variant="outline"
                :disabled="!!uploads || !i"
                @click="move(form[key], i, -1)"
                >Naik</UButton
              >
              <UButton
                type="button"
                variant="outline"
                :disabled="!!uploads || i === form[key].length - 1"
                @click="move(form[key], i, 1)"
                >Turun</UButton
              >
              <UButton
                type="button"
                color="error"
                variant="soft"
                :disabled="!!uploads"
                @click="remove(key, i)"
                >Hapus {{ label.toLowerCase() }}</UButton
              >
            </div>
          </div>
        </details>
      </section>
    </fieldset>
    <div class="panel pair save">
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else role="status">
        {{
          uploads
            ? 'Mengunggah gambar…'
            : notice || 'Hanya konten bertanda Terbit yang tampil di toko.'
        }}
      </p>
      <UButton type="submit" :loading="busy" :disabled="!!uploads"
        >Simpan konten</UButton
      >
    </div>
  </form>
</template>
<style scoped>
details {
  border-top: 1px solid var(--ui-border);
}
summary {
  cursor: pointer;
  padding: 16px 0;
  color: #e5afff;
  font-weight: 700;
}
.publish {
  display: flex;
  align-items: center;
  gap: 12px;
}
.publish input {
  width: 20px;
  accent-color: #bf00ff;
}
textarea {
  background: #17191c;
  border: 1px solid var(--ui-border);
  padding: 12px;
  border-radius: 8px;
}
.save {
  position: sticky;
  bottom: 0;
  z-index: 2;
  box-shadow: 0 -10px 30px #0003;
}
.save p {
  font-size: 14px;
  flex: 1 1 220px;
}
.cms :is(fieldset, .split > *, label) {
  min-width: 0;
}
.cms input,
.cms textarea {
  scroll-margin-bottom: 168px;
}
</style>
