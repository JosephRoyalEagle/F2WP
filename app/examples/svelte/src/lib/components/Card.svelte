<script lang="ts">
  import type { Snippet } from "svelte";
  interface Props { title: string; image: string; highlighted?: boolean; children: Snippet; footer?: Snippet<[string]> }
  let { title, image, highlighted = false, children, footer }: Props = $props();
</script>

<article class={["card", { highlighted }]}>
  <img src={image} alt={title} />
  <h3>{title}</h3>
  {@render children()}
  {@render footer?.(title)}
</article>

<style>
  .card { background: #fff; border: 1px solid var(--color-line); border-radius: 12px; padding: 22px; }
  .card img { width: 100%; height: 150px; object-fit: cover; border-radius: 8px; margin-bottom: 18px; }
  .card :global(p) { margin-bottom: 10px; }
  .highlighted { border-color: var(--color-accent); }
</style>
