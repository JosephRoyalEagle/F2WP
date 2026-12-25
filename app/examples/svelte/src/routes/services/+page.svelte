<script lang="ts">
  let { data } = $props();
  const count = $derived(data.rows.length);
</script>

<svelte:head><title>Services | Bois Clair</title></svelte:head>

<main class="section">
  <div class="container">
    <h1>Services</h1>
    <p>{count} familles de meubles, <strong>sans stock</strong> : tout est <a href="/contact">fait à la commande</a>.</p>
    <table class="rates">
      <thead><tr><th>Meuble</th><th>À partir de</th></tr></thead>
      <tbody>{#each data.rows as row}<tr><td>{row.name}</td><td>{row.price}</td></tr>{/each}</tbody>
    </table>
    <h2>Questions fréquentes</h2>
    {#each data.faq as { q, a }}
      <details class="faq"><summary class="question">{q}</summary><p>{a}</p></details>
    {/each}
  </div>
</main>

<style>
  .rates { width: 100%; border-collapse: collapse; margin-bottom: 40px; }
  .rates th, .rates td { text-align: left; padding: 10px; border-bottom: 1px solid var(--color-line); }
  .faq { border-top: 1px solid var(--color-line); padding: 16px 0; }
  .question { font-weight: 700; cursor: pointer; }
</style>
