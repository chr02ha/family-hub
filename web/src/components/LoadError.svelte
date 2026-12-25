<script lang="ts">
  // An admin list that could not be read says so and offers another try (never just an empty list).
  import { t } from '../lib/i18n.svelte';

  let { onretry }: { onretry: () => void } = $props();
</script>

<div class="fh-row" role="alert">
  <span class="fh-err">{t('admin.loadError')}</span>
  <button type="button" class="fh-btn" onclick={onretry}>{t('admin.retry')}</button>
</div>
