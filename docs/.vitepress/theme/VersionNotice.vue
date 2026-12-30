<script setup lang="ts">
import { computed } from "vue";
import { useData } from "vitepress";
import type { SiteTheme } from "../version.js";

/** The home page opens with its hero, so the notice goes to its end. */
const props = defineProps<{ home?: boolean }>();
const { theme, page } = useData<SiteTheme>();
const here = computed(() => /^(fr\/)?index\.md$/.test(page.value.relativePath) === props.home);
</script>

<template>
  <p v-if="theme.versionNotice && here" class="version-notice">
    {{ theme.versionNotice.text }}
    <a :href="theme.versionNotice.link" target="_blank" rel="noreferrer">{{ theme.versionNotice.linkText }}</a>
  </p>
</template>

<style scoped>
.version-notice {
  margin-bottom: 24px;
  padding: 8px 16px;
  border-radius: 8px;
  background: var(--vp-c-default-soft);
  color: var(--vp-c-text-2);
  font-size: 14px;
  line-height: 24px;
}

.version-notice a {
  color: var(--vp-c-brand-1);
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
}
</style>
