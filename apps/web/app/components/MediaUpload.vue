<script setup lang="ts">
const model = defineModel<string>({ required: true })
defineProps<{ label: string }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const { api } = useAdmin()
const uploading = ref(false),
  error = ref('')
const previewError = ref('')
watch(model, () => {
  previewError.value = error.value = ''
})
const enabled = !!useRuntimeConfig().public.r2Url
async function upload(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  if (file.size > 2097152) {
    error.value = 'Ukuran gambar maksimal 2 MB.'
    return
  }
  const body = new FormData()
  body.append('file', file)
  uploading.value = true
  emit('busy', true)
  error.value = ''
  try {
    model.value = (await api<{ file: string }>('content/media', body)).file
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    uploading.value = false
    emit('busy', false)
  }
}
</script>
<template>
  <div class="upload">
    <img
      v-if="enabled && /^[a-zA-Z0-9_-]+\.(png|webp|jpe?g|avif)$/.test(model)"
      :src="mediaUrl(model)"
      @error="
        previewError =
          'Pratinjau belum tersedia. Periksa nama berkas dan domain R2.'
      "
      @load="previewError = ''"
      :alt="'Pratinjau ' + label"
      loading="lazy"
    />
    <label
      >Unggah {{ label
      }}<input
        type="file"
        :disabled="uploading || !enabled"
        accept="image/png,image/jpeg,image/webp"
        @change="upload"
    /></label>
    <small v-if="!enabled"
      >Atur NUXT_PUBLIC_R2_URL untuk mengaktifkan unggahan.</small
    >
    <small v-else role="status">{{
      uploading ? 'Mengunggah…' : 'PNG, JPEG, WebP · Maks. 2 MB'
    }}</small>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="previewError" role="status">{{ previewError }}</p>
  </div>
</template>
<style scoped>
.upload {
  min-width: 0;
  padding: 12px;
  background: #161a19;
  border-radius: 12px;
}
.upload img {
  height: 86px;
  max-width: 100%;
  object-fit: contain;
  margin-bottom: 8px;
}
input {
  max-width: 100%;
  width: 100%;
  font-size: 14px;
}
input::file-selector-button {
  background: #472357;
  color: white;
  padding: 10px;
  border-radius: 8px;
  margin-right: 8px;
  cursor: pointer;
}
</style>
