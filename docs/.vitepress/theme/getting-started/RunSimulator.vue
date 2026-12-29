<script setup lang="ts">
/** What one `okala run` does. Mirrors src/ops/run.ts and src/core/work.ts, for teaching only. */
import { computed, ref } from "vue";
import { useLang } from "../lang";

const STEPS_EN = ["Read GitHub", "Checks and merges", "Claude, one session per agent", "Book the cost"];
interface Case { label: string; active: number[]; claude: string; why: string }
const CASES_EN: Case[] = [
  { label: "Nothing waits", active: [0], claude: "no", why: "okala answers <code>nothing more to do for now</code>. It costs nothing." },
  { label: "A new issue", active: [0, 2, 3], claude: "yes", why: "Intake starts, then each next agent in its own session, up to the merge or to a gate that waits for you, within <code>budget.max_usd_per_run</code>." },
  { label: "You wrote /approve", active: [0, 2, 3], claude: "yes", why: "The spine reads your comment and moves the job on. The agent of the next stage then has work." },
  { label: "A merge is due", active: [0, 1], claude: "no", why: "The spine runs the checks again and merges by itself." },
  { label: "A job waits for you", active: [0], claude: "no", why: "Nothing moves until you answer on GitHub." },
  { label: "The last try moved nothing", active: [0], claude: "not yet", why: "okala waits 10 minutes before it tries that step again, then longer each time, up to 6 hours. Other jobs go on. <code>okala run --force</code> tries now." },
];
const STEPS_FR = ["Lire GitHub", "Vérifications et fusions", "Claude, une session par agent", "Enregistrer le coût"];
const CASES_FR: Case[] = [
  { label: "Rien n'attend", active: [0], claude: "non", why: "okala répond <code>nothing more to do for now</code>. Cela ne coûte rien." },
  { label: "Une nouvelle issue", active: [0, 2, 3], claude: "oui", why: "L'intake démarre, puis chaque agent suivant dans sa propre session, jusqu'à la fusion ou jusqu'à une porte qui t'attend, dans la limite de <code>budget.max_usd_per_run</code>." },
  { label: "Tu as écrit /approve", active: [0, 2, 3], claude: "oui", why: "Le spine lit ton commentaire et fait avancer le job. L'agent de l'étape suivante a alors du travail." },
  { label: "Une fusion est prête", active: [0, 1], claude: "non", why: "Le spine relance les vérifications et fusionne tout seul." },
  { label: "Un job t'attend", active: [0], claude: "non", why: "Rien n'avance tant que tu n'as pas répondu sur GitHub." },
  { label: "Le dernier essai n'a rien changé", active: [0], claude: "pas encore", why: "okala attend 10 minutes avant de réessayer cette étape, puis plus longtemps à chaque fois, jusqu'à 6 heures. Les autres jobs continuent. <code>okala run --force</code> réessaie tout de suite." },
];
const TEXTS = {
  en: { steps: STEPS_EN, cases: CASES_EN, situation: "Situation", runs: "runs", skipped: "skipped", claude: "Claude starts:" },
  fr: { steps: STEPS_FR, cases: CASES_FR, situation: "Situation", runs: "exécuté", skipped: "sauté", claude: "Claude démarre :" },
};
const lang = useLang();
const t = computed(() => TEXTS[lang.value]);
const index = ref(1);
const current = computed(() => t.value.cases[index.value]!);
</script>

<template>
  <div class="jl gs-run">
    <div class="gs-cases" role="group" :aria-label="t.situation">
      <button v-for="(c, i) in t.cases" :key="c.label" class="jl-btn" :class="{ primary: i === index }" :aria-pressed="i === index" @click="index = i">{{ c.label }}</button>
    </div>
    <ol class="gs-steps">
      <li v-for="(s, i) in t.steps" :key="s" :class="{ on: current.active.includes(i) }">{{ s }}<small>{{ current.active.includes(i) ? t.runs : t.skipped }}</small></li>
    </ol>
    <p aria-live="polite"><strong>{{ t.claude }} {{ current.claude }}.</strong> <span v-html="current.why" /></p>
  </div>
</template>
