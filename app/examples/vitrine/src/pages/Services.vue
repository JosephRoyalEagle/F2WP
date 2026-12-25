<script setup lang="ts">
import { services, faq } from "@/data/services";
</script>
<template>
  <main class="section">
    <div class="container">
      <h1>Services</h1>
      <p>De la première idée à la remise des clés. <strong>Devis gratuit</strong>, <RouterLink to="/contact">écrivez-nous</RouterLink>.</p>
      <ul class="checks"><li v-for="s in services" :key="s.title">{{ s.title }}, dès {{ s.price }} €</li></ul>
      <RouterLink to="/contact" class="tile"><h3>Un projet ?</h3><p>Parlons-en autour d'un café.</p></RouterLink>
      <h2 id="faq">Questions fréquentes</h2>
      <details v-for="f in faq" :key="f.q" class="faq"><summary class="question">{{ f.q }}</summary><p>{{ f.a }}</p></details>
      <table class="rates"><thead><tr><th>Offre</th><th>Durée</th></tr></thead><tbody><tr><td>Conseil</td><td>2 h</td></tr><tr><td>Conception</td><td>6 semaines</td></tr></tbody></table>
    </div>
  </main>
</template>
<style scoped>
.checks { padding-left: 20px; margin: 0 0 32px; }
.checks li { margin-bottom: 6px; }
.tile { display: block; padding: 26px; border-radius: 12px; background: #fff; border: 1px solid var(--color-line); color: var(--color-ink); margin-bottom: 48px; }
.tile p { margin: 0; }
.faq { border-top: 1px solid var(--color-line); padding: 16px 0; }
.question { font-weight: 700; cursor: pointer; }
.rates { width: 100%; border-collapse: collapse; margin-top: 40px; }
.rates th, .rates td { text-align: left; padding: 10px; border-bottom: 1px solid var(--color-line); }
</style>
