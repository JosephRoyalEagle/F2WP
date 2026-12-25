<script setup lang="ts">
import Panel from "../components/Panel.vue";
const rows = [{ a: "1 < 2 & 3", b: 2 }, { a: "C:\\dossier 'x' \"y\"", b: 3 }];
const total = rows.map(r => r.b).filter(n => n > 1).length;
</script>
<template>
  <main>
    <h1 id="top" class="t">Total : <span class="n">{{ total }}</span> <br /> fin</h1>
    <Panel big title="Un"><template #head="{ label }"><h3>{{ label }}!</h3></template>Texte nu <b>gras</b><ul><li>x<ul><li>y</li></ul></li></ul></Panel>
    <Panel tone="b" />
    <template v-for="({ a, b }, i) in rows" :key="i"><p v-if="b > 2" class="r">{{ a }}</p><p v-else>{{ a }} {{ i }}</p></template>
    <figure class="fig"><img class="pic" src="/logo.svg" alt="" /><figcaption class="cap">Légende <em>x</em></figcaption></figure>
    <a href="/a-propos" class="imglink"><img src="/logo.svg" alt="lien" /></a>
    <a href="/a-propos" class="ico"><svg viewBox="0 0 1 1"><path d="M0 0h1"/></svg> Icône</a>
    <a href="/a-propos" class="tuile"><div><h3>Tuile</h3><p>Texte</p></div></a>
    <pre><code>const a = "&lt;b&gt;";
  if (a) {}</code></pre>
    <hr class="sep" />
    <ol class="ol"><li class="li1">un</li><li>deux <a href="/logo.svg" target="_blank" rel="noopener">f</a></li></ol>
    <ul class="grid"><li><h3>Bloc</h3><p>dans li</p></li></ul>
    <form class="f"><label>Nom <input name="n" required /></label><button>OK</button></form>
    <aside><p></p><div class="vide"></div></aside>
    <details open class="d"><summary>Q</summary>Réponse <i>simple</i></details>
    <blockquote>Nu</blockquote>
    <div class="mix">Du texte <strong>et</strong> <p>un bloc</p> puis <a href="#top">ancre</a></div>
  </main>
</template>
