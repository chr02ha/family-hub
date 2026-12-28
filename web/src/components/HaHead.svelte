<script lang="ts">
  // Heading above the settings that only Home Assistant may change (styles/admin.css).
  import { mdiShieldLockOutline } from '@mdi/js';
  import { t } from '../lib/i18n.svelte';
  import P from './P.svelte';
</script>

<h3 class="ha-head"><P d={mdiShieldLockOutline} size="1.6rem" />{t('admin.haOnly')}</h3>
