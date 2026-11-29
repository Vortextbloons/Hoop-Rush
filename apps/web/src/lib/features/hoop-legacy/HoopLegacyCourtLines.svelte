<script lang="ts">
  let { class: className = '' }: { class?: string } = $props();
</script>

<svg
  class={['hl-court-lines', className]}
  viewBox="0 0 320 200"
  fill="none"
  aria-hidden="true"
  focusable="false"
>
  <g stroke="currentColor" stroke-width="1.5" stroke-linecap="square">
    <path d="M10 10h300v180H10z" />
    <path d="M10 62h300" />
    <circle cx="160" cy="10" r="42" />
    <path d="M44 190a116 116 0 0 1 232 0" />
    <path d="M30 190v-46M290 190v-46" />
    <path d="M112 190v-58h96v58" />
    <circle cx="160" cy="132" r="34" />
    <path d="M140 184h40" />
    <circle cx="160" cy="178" r="7" />
    <path d="M160 62v58" stroke-dasharray="3 5" />
  </g>
</svg>

<style>
  .hl-court-lines {
    display: block;
    width: 100%;
    height: auto;
  }
</style>
