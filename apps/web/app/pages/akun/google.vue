<script setup lang="ts">
const { post } = useCustomer()
const route = useRoute()
onMounted(async () => {
  const { state, code } = route.query
  history.replaceState(history.state, '', '/akun/google')
  try {
    await post('customer/google/finish', { state, code: code || '' })
    location.replace('/akun')
  } catch {
    location.replace('/akun?batal=1')
  }
})
</script>
<template><p role="status">Memeriksa akses Google…</p></template>
