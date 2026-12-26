<template>
  <ProductGrid
    :key="String($route.params.slug)"
    :category="String($route.params.slug)"
  />
</template>
