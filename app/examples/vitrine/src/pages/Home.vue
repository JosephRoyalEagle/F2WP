<script setup lang="ts">
import Hero from "@/components/Hero.vue";
import ServiceCard from "@/components/ServiceCard.vue";
import { services } from "@/data/services";
import hero from "@/assets/images/salon.png";
</script>
<template>
  <main>
    <Hero title="Des intérieurs qui respirent" subtitle="Nous dessinons des lieux simples, durables et lumineux." :image="hero">
      <template #actions>
        <RouterLink to="/contact" class="btn">Prendre rendez-vous</RouterLink>
        <RouterLink to="/services" class="btn btn--ghost">Nos services</RouterLink>
      </template>
    </Hero>
    <section class="section">
      <div class="container">
        <h2>Nos <em>services</em></h2>
        <div class="cards"><ServiceCard v-for="(s, i) in services" :key="s.title" :service="s" :highlighted="i === 1" /></div>
      </div>
    </section>
    <section class="section quote-band">
      <div class="container">
        <blockquote class="quote"><p>Un travail précis, à l'écoute, sans jamais forcer le trait.</p><cite class="author">Claire M.</cite></blockquote>
      </div>
    </section>
  </main>
</template>
<style scoped>
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 28px; }
.quote-band { background: url("@/assets/images/motif.svg") #efe6da; }
.quote { margin: 0; font-family: var(--font-title); font-size: 28px; text-align: center; }
.author { font-size: 16px; font-style: normal; color: var(--color-accent); }
@media (max-width: 800px) { .cards { grid-template-columns: 1fr; } }
</style>
