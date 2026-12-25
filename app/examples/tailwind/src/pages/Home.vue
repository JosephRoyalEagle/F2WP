<script setup lang="ts">
import salon from "@/assets/salon.png";
const items = [["Conception", "Plans et choix des plantes."], ["Plantation", "Une équipe dédiée sur place."], ["Entretien", "Quatre visites par an."]];
</script>
<template>
  <main>
    <section class="bg-linear-to-br from-teal-50 to-white py-20">
      <div class="container-page grid items-center gap-12 md:grid-cols-2">
        <div class="space-y-6">
          <span class="chip">Paysagiste</span>
          <h1 class="font-display text-4xl leading-tight font-bold tracking-tight text-gray-900 md:text-6xl">Des jardins vivants</h1>
          <p class="max-w-md text-lg text-gray-600">Nous créons des espaces verts <strong class="text-gray-900">sobres en eau</strong>.</p>
          <div class="flex space-x-4">
            <RouterLink to="/about" class="rounded-lg bg-brand px-6 py-3 font-semibold text-white shadow-lg transition hover:bg-brand-dark">Commencer</RouterLink>
            <RouterLink to="/about" class="rounded-lg border border-gray-300 px-6 py-3 font-semibold text-gray-700">Nos projets</RouterLink>
          </div>
        </div>
        <img :src="salon" alt="Jardin" class="h-80 w-full rounded-2xl object-cover shadow-xl" />
      </div>
    </section>
    <section class="py-20">
      <div class="container-page">
        <h2 class="mb-10 text-center font-display text-3xl font-bold">Nos services</h2>
        <div class="grid gap-6 md:grid-cols-3">
          <div v-for="[t, d] in items" :key="t" class="group rounded-xl border border-gray-200 p-6 hover:border-brand">
            <div class="mb-4 h-1 w-12 bg-brand"></div>
            <h3 class="mb-2 text-lg font-semibold group-hover:text-brand">{{ t }}</h3>
            <p class="text-gray-600">{{ d }}</p>
            <RouterLink to="/about" class="mt-4 inline-block text-sm font-medium text-brand underline-offset-4 hover:underline">Détails</RouterLink>
          </div>
        </div>
      </div>
    </section>
  </main>
</template>
