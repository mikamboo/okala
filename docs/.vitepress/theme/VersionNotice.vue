<script setup lang="ts">
import { useData } from "vitepress";
import type { SiteTheme } from "../version.js";

const { theme } = useData<SiteTheme>();
</script>

<template>
  <p v-if="theme.versionNotice" class="version-notice">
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
