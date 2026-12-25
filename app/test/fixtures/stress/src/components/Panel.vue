<script setup lang="ts">
import { ref, computed } from "vue";
interface Props { title?: string; tone?: "a" | "b"; big?: boolean }
const props = withDefaults(defineProps<Props>(), { title: "Défaut", tone: "a" });
const open = ref(false);
const label = computed(() => props.title.toUpperCase());
function toggle() { open.value = !open.value; }
</script>
<template>
  <div :class="['panel', `panel--${tone}`, { big }]" :style="{ '--n': 2, paddingTop: '4px' }">
    <slot name="head" :label="label"><h4>{{ label }}</h4></slot>
    <slot />
    <button type="button" class="tgl" @click="toggle">Voir</button>
    <p v-if="open">Caché</p><p v-else>Fermé</p>
  </div>
</template>
<style>
.panel--a > .tgl:hover::before { content: "x"; }
.panel p + p, .panel button { margin: 0; }
@media (max-width: 500px) { .panel { & .tgl { color: blue; } } }
</style>
