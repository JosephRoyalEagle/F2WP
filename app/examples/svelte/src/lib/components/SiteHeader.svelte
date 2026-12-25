<script lang="ts">
  import { page } from "$app/state";
  const links = [{ href: "/", label: "Accueil" }, { href: "/services", label: "Services" }, { href: "/contact", label: "Contact" }];
</script>

<header class="site-header">
  <div class="container bar">
    <a href="/"><img src="/logo.svg" alt="Bois Clair" width="150" height="36" /></a>
    <nav aria-label="Menu principal">
      <ul class="links">
        {#each links as { href, label } (href)}
          <li class:current={page.url.pathname === href}><a {href}>{label}</a></li>
        {/each}
      </ul>
    </nav>
  </div>
</header>

<style>
  .site-header { border-bottom: 1px solid var(--color-line); background: #fff; }
  .bar { display: flex; align-items: center; justify-content: space-between; min-height: 76px; }
  .links { display: flex; gap: 28px; margin: 0; padding: 0; list-style: none; }
  .links a { color: var(--color-ink); }
  .current { border-bottom: 2px solid var(--color-accent); }
  .current a { color: var(--color-accent); }
</style>
