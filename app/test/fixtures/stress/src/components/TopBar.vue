<template>
  <nav class="bar">
    <a href="/" class="logo"><img src="/logo.svg" alt="Logo" width="80" height="20" /> Marque</a>
    <ul class="menu"><li class="item"><a href="/" class="lnk">Accueil</a></li><li class="item"><a href="/a-propos#equipe" class="lnk">L'équipe -- 5 > 3</a></li></ul>
  </nav>
</template>
<style scoped>
.bar { display: flex; } .menu { display: flex; gap: 10px; } .menu > li > a:hover, .lnk:first-child { color: red; }
</style>
