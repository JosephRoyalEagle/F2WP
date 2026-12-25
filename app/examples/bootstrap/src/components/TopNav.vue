<template>
  <nav class="navbar navbar-expand-lg bg-body-tertiary border-bottom">
    <div class="container">
      <RouterLink class="navbar-brand fw-bold" to="/">Cabinet Bleu</RouterLink>
      <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#menu" aria-controls="menu" aria-expanded="false"><span class="navbar-toggler-icon"></span></button>
      <div id="menu" class="collapse navbar-collapse">
        <ul class="navbar-nav ms-auto">
          <li class="nav-item"><RouterLink class="nav-link" to="/">Accueil</RouterLink></li>
          <li class="nav-item"><RouterLink class="nav-link" to="/about">À propos</RouterLink></li>
          <li class="nav-item dropdown"><a class="nav-link dropdown-toggle" href="#" data-bs-toggle="dropdown">Services</a><ul class="dropdown-menu"><li><RouterLink class="dropdown-item" to="/about">Audit</RouterLink></li><li><RouterLink class="dropdown-item" to="/about">Conseil</RouterLink></li></ul></li>
        </ul>
      </div>
    </div>
  </nav>
</template>
