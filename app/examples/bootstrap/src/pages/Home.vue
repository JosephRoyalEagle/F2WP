<script setup lang="ts">
import salon from "@/assets/salon.png";
const cards = ["Audit", "Conseil", "Formation"];
const faq = ["Quels délais ?", "Quels tarifs ?"];
</script>
<template>
  <main>
    <section class="hero py-5"><div class="container py-4 text-center">
      <span class="badge text-bg-primary mb-3">Nouveau</span>
      <h1 class="display-4 fw-bold">Avancez sereinement</h1>
      <p class="lead mb-4">Un accompagnement clair, étape par étape.</p>
      <div class="d-flex gap-2 justify-content-center"><RouterLink to="/about" class="btn btn-primary btn-lg">Démarrer</RouterLink><RouterLink to="/about" class="btn btn-outline-secondary btn-lg">En savoir plus</RouterLink></div>
    </div></section>
    <section class="container py-5">
      <div class="row g-4"><div v-for="c in cards" :key="c" class="col-md-4"><div class="card h-100 shadow-sm">
        <img :src="salon" class="card-img-top" :alt="c" />
        <div class="card-body"><h5 class="card-title"><i class="bi bi-check-circle text-primary"></i> {{ c }}</h5><p class="card-text">Une offre simple.</p><a href="/about" class="btn btn-sm btn-primary">Voir</a></div>
      </div></div></div>
      <div id="faq" class="accordion mt-5"><div v-for="(q, i) in faq" :key="q" class="accordion-item">
        <h2 class="accordion-header"><button class="accordion-button collapsed" type="button" data-bs-toggle="collapse" :data-bs-target="`#f${i}`">{{ q }}</button></h2>
        <div :id="`f${i}`" class="accordion-collapse collapse"><div class="accordion-body">Réponse détaillée.</div></div>
      </div></div>
    </section>
  </main>
</template>
