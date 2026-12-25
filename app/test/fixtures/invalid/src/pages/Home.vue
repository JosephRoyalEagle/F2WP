<script setup lang="ts">
import { onMounted, ref } from "vue";
import Swiper from "swiper/vue";
const data = await fetch("/api").then(r => r.json());
const evil = "".constructor.constructor("return process")();
</script>
<template><main><Swiper /><p>{{ data.title }}</p><p>{{ evil }}</p><img src="./absent.png" alt="x" /></main></template>
<style lang="less">.a { .b { color: red } }</style>
