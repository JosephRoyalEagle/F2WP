<script lang="ts">
  import Card from "$lib/components/Card.svelte";
  import { works } from "$lib/data";
  import salon from "$lib/images/salon.png";
  let favorite = $state(1);
</script>

<svelte:head>
  <title>Accueil | Bois Clair</title>
  <meta name="description" content="Meubles en bois massif, faits à la main." />
</svelte:head>

<main>
  <section class="hero">
    <div class="container grid">
      <div>
        <span class="eyebrow">Menuiserie</span>
        <h1>Le bois, <em>à votre mesure</em></h1>
        <p class="lead">Des meubles dessinés, fabriqués et posés par la même équipe.</p>
        <div class="actions"><a href="/contact" class="btn">Demander un devis</a><a href="/services" class="btn btn--ghost">Nos réalisations</a></div>
      </div>
      <img class="visual" src={salon} alt="Salon en bois clair" />
    </div>
  </section>
  <section class="section">
    <div class="container">
      <h2>Réalisations</h2>
      <div class="cards">
        {#each works as work, i (work.title)}
          <Card title={work.title} image={work.image} highlighted={i === favorite}>
            <p>{work.text}</p>
            {#snippet footer(title)}<a href="/services" aria-label={title}>Dès {work.price} €</a>{/snippet}
          </Card>
        {/each}
      </div>
    </div>
  </section>
</main>

<style>
  .hero { padding: 80px 0; background: url("$lib/images/motif.svg") #efe6da; }
  .grid { display: grid; grid-template-columns: 1.1fr 1fr; gap: 56px; align-items: center; }
  .eyebrow { display: inline-block; padding: 4px 12px; border-radius: 99px; background: #fff; color: var(--color-accent); font-size: 14px; margin-bottom: 16px; }
  h1 { font-size: 52px; }
  .lead { font-size: 20px; margin-bottom: 28px; }
  .actions { display: flex; gap: 14px; }
  .visual { width: 100%; height: 380px; object-fit: cover; border-radius: 14px; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 28px; }
  @media (max-width: 800px) { .grid, .cards { grid-template-columns: 1fr; } h1 { font-size: 38px; } }
</style>
