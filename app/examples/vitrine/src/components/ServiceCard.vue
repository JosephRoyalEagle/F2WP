<script setup lang="ts">
import type { Service } from "@/data/services";
const { service, highlighted = false } = defineProps<{ service: Service; highlighted?: boolean }>();
</script>
<template>
  <article class="card" :class="{ highlighted }">
    <img :src="service.image" :alt="service.title" />
    <h3>{{ service.title }}</h3>
    <p>{{ service.text }}</p>
    <div class="price">Dès {{ service.price }} €</div>
    <RouterLink to="/contact" class="more">En savoir plus</RouterLink>
  </article>
</template>
<style scoped>
.card { background: #fff; border: 1px solid var(--color-line); border-radius: 12px; padding: 22px; }
.card img { width: 100%; height: 150px; object-fit: cover; border-radius: 8px; margin-bottom: 18px; }
.highlighted { border-color: var(--color-accent); }
.price { font-weight: 700; margin-bottom: 10px; }
.more { border-bottom: 1px solid currentColor; }
</style>
