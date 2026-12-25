<script setup lang="ts">
withDefaults(defineProps<{ title: string; subtitle: string; eyebrow?: string; image: string }>(), { eyebrow: "Studio" });
</script>
<template>
  <section class="hero">
    <div class="container grid">
      <div class="copy">
        <span class="eyebrow">{{ eyebrow }}</span>
        <h1>{{ title }}</h1>
        <p class="lead">{{ subtitle }}</p>
        <div class="actions"><slot name="actions" /></div>
      </div>
      <img class="visual" :src="image" alt="Salon lumineux" />
    </div>
  </section>
</template>
<style scoped>
.hero { padding: 80px 0; }
.grid { display: grid; grid-template-columns: 1.1fr 1fr; gap: 56px; align-items: center; }
.eyebrow { display: inline-block; padding: 4px 12px; border-radius: 99px; background: #f0e2d6; color: var(--color-accent); font-size: 14px; margin-bottom: 16px; }
h1 { font-size: 52px; }
.lead { font-size: 20px; margin-bottom: 28px; }
.actions { display: flex; gap: 14px; }
.visual { width: 100%; height: 380px; object-fit: cover; border-radius: 14px; }
@media (max-width: 800px) { .grid { grid-template-columns: 1fr; } h1 { font-size: 38px; } }
</style>
