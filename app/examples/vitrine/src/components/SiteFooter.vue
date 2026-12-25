<script setup lang="ts">
const year = new Date().getFullYear();
</script>
<template>
  <footer class="site-footer">
    <div class="container foot">
      <p>© {{ year }} Atelier Lumen</p>
      <ul class="foot-links">
        <li><RouterLink to="/services">Services</RouterLink></li>
        <li><a href="https://example.com" target="_blank" rel="noopener">Instagram</a></li>
      </ul>
    </div>
  </footer>
</template>
<style scoped>
.site-footer { background: var(--color-ink); color: #fff; padding: 36px 0; }
.foot { display: flex; justify-content: space-between; align-items: center; }
.foot p { margin: 0; }
.foot-links { list-style: none; display: flex; gap: 20px; margin: 0; padding: 0; }
.foot-links a { color: #fff; }
</style>
