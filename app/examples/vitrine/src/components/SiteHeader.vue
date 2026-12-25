<script setup lang="ts">
import logo from "@/assets/images/logo.svg";
</script>
<template>
  <header class="site-header">
    <div class="container bar">
      <RouterLink to="/" class="brand"><img :src="logo" alt="Atelier Lumen" width="150" height="36" /></RouterLink>
      <nav class="links" aria-label="Menu principal">
        <RouterLink :to="{ name: 'home' }">Accueil</RouterLink>
        <RouterLink to="/services">Services</RouterLink>
        <RouterLink to="/contact" class="cta">Contact</RouterLink>
      </nav>
    </div>
  </header>
</template>
<style scoped>
.site-header { border-bottom: 1px solid var(--color-line); background: #fff; }
.bar { display: flex; align-items: center; justify-content: space-between; min-height: 76px; }
.links { display: flex; gap: 28px; align-items: center; }
.links a { color: var(--color-ink); }
.links a.router-link-exact-active { color: var(--color-accent); }
.cta { font-weight: 700; }
</style>
