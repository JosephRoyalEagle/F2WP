<script setup lang="ts">
const n = [1, 2, 3, 4];
</script>
<template>
  <main class="bg-ink-50 py-16">
    <div class="mx-auto max-w-5xl space-y-8 px-6">
      <h1 class="text-5xl font-extrabold text-ink-900">Studio Mauve</h1>
      <p class="text-lg text-ink-600">Tailwind 3 et Sass.</p>
      <div class="flex space-x-3"><a href="/about" class="btn">Découvrir</a><a href="#suite" class="btn btn-alt">Suite</a></div>
      <div id="suite" class="tiles"><div v-for="i in n" :key="i" class="panel"><h3 class="panel__title">Offre {{ i }}</h3><p class="mt-2 text-sm text-ink-500">Détail de l'offre.</p></div></div>
    </div>
  </main>
</template>
<style scoped lang="scss">
@use "@/styles/tokens" as *;
.tiles { display: grid; gap: $gap; grid-template-columns: repeat(2, 1fr); @media (max-width: 600px) { grid-template-columns: 1fr; } }
.btn-alt { background: #fff; color: #581c87; &:hover { color: #3b0764; } }
</style>
