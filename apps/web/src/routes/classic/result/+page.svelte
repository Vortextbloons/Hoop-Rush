<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { clearClassicDraftState } from '#lib/classic-draft.js';
  import ResultPage from '#lib/features/challenge/challenge-result.svelte';
  async function runAgain() {
    await clearClassicDraftState();
    void goto(resolve('classic/'));
  }
</script>

<svelte:head>
  <title>Challenge result | Quick Play | Hoop Rush</title>
</svelte:head>

<ResultPage onRunAgain={runAgain} />
