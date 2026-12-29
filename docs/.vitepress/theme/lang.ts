import { computed, type ComputedRef } from "vue";
import { useData } from "vitepress";

export type Lang = "en" | "fr";

/** Language of the page a component is shown on. */
export function useLang(): ComputedRef<Lang> {
  const { lang } = useData();
  return computed(() => (lang.value.startsWith("fr") ? "fr" : "en"));
}
