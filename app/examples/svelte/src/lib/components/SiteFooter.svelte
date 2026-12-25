<script lang="ts">
  const year = new Date().getFullYear();
</script>

<footer class="site-footer">
  <div class="container foot"><p>© {year} Bois Clair</p><a href="mailto:atelier@example.com">Écrire à l'atelier</a></div>
</footer>

<style>
  .site-footer { background: var(--color-ink); color: #fff; padding: 36px 0; }
  .foot { display: flex; justify-content: space-between; align-items: center; }
  .foot p { margin: 0; }
  .foot a { color: #fff; }
</style>
