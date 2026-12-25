<template>
  <header class="sticky top-0 z-10 border-b border-gray-200 bg-white/90">
    <div class="max-w-5xl mx-auto px-6 w-full flex h-16 items-center justify-between">
      <RouterLink to="/" class="text-xl font-bold text-brand-dark">Verdure</RouterLink>
      <nav class="hidden items-center space-x-6 text-sm sm:flex">
        <RouterLink to="/" class="text-gray-600 hover:text-brand">Accueil</RouterLink>
        <RouterLink to="/about" class="text-gray-600 hover:text-brand">À propos</RouterLink>
        <RouterLink to="/about" class="rounded-lg bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-dark">Devis</RouterLink>
      </nav>
    </div>
  </header>
</template>
