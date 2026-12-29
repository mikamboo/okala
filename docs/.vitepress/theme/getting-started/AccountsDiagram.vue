<script setup lang="ts">
/** Who runs what, and with which secret. Mirrors docs/os-users.md and the sudo rules of src/io/layout.ts. */
import { computed, ref } from "vue";
import { useLang } from "../lang";

interface AccountText { sub: string; runs: string; holds: string; cannot: string }
interface Account extends AccountText { x: number; y: number }
const EN: Record<string, Account> = {
  you: { x: 20, y: 40, sub: "your account", runs: "The installation, and <code>okala run</code>, with your own <code>sudo</code> password", holds: "Your keys and logins, which okala never uses", cannot: "—" },
  "okala-agent": { x: 280, y: 40, sub: "Claude", runs: "Claude Code: spec, code, reviews", holds: "A Claude token", cannot: "Read the GitHub token, push or merge. It can only ask the spine, which refuses illegal moves" },
  okala: { x: 540, y: 40, sub: "the spine", runs: "Job states, pushes, pull requests, merges", holds: "The GitHub token, for the repositories you registered", cannot: "Act as administrator" },
  "okala-checks": { x: 540, y: 180, sub: "your tests", runs: "<code>.okala/checks.sh</code>, on a fresh copy of the commit", holds: "Nothing", cannot: "Read any token, or run a command as another account" },
};
const FR: Record<keyof typeof EN, AccountText> = {
  you: { sub: "ton compte", runs: "L'installation, et <code>okala run</code>, avec ton propre mot de passe <code>sudo</code>", holds: "Tes clés et tes connexions, qu'okala n'utilise jamais", cannot: "—" },
  "okala-agent": { sub: "Claude", runs: "Claude Code : spécification, code, relectures", holds: "Un token Claude", cannot: "Lire le token GitHub, pousser ou fusionner. Il ne peut que demander au spine, qui refuse les mouvements interdits" },
  okala: { sub: "le spine", runs: "L'état des jobs, les push, les pull requests, les fusions", holds: "Le token GitHub, pour les dépôts que tu as enregistrés", cannot: "Agir comme administrateur" },
  "okala-checks": { sub: "tes tests", runs: "<code>.okala/checks.sh</code>, sur une copie neuve du commit", holds: "Rien", cannot: "Lire un token, ou lancer une commande avec un autre compte" },
};
const TEXTS = {
  en: { runs: "Runs", holds: "Holds", cannot: "Cannot", starts: "starts the checks", you: "you", aria: "You start okala-agent with okala run. okala-agent asks okala with okala-job. okala talks to GitHub with the token, and starts okala-checks." },
  fr: { runs: "Exécute", holds: "Détient", cannot: "Ne peut pas", starts: "lance les vérifications", you: "toi", aria: "Tu lances okala-agent avec okala run. okala-agent demande à okala avec okala-job. okala parle à GitHub avec le token, et lance okala-checks." },
};
const lang = useLang();
const t = computed(() => TEXTS[lang.value]);
const accounts = computed(() => lang.value === "en" ? EN : Object.fromEntries(Object.entries(EN).map(([name, a]): [string, Account] => [name, { ...a, ...FR[name] }])));
const nameOf = (id: string) => (id === "you" ? t.value.you : id);
const W = 170;
const H = 56;
const selected = ref("okala");
const info = computed(() => accounts.value[selected.value]!);
const select = (name: string) => { selected.value = name; };
</script>

<template>
  <div class="jl">
    <div class="jl-diagram">
      <svg viewBox="0 0 960 260" role="img" :aria-label="t.aria">
        <defs><marker id="gs-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="jl-m" /></marker></defs>
        <path class="jl-edge" d="M190,68 L278,68" marker-end="url(#gs-arr)" />
        <text class="jl-elabel" x="234" y="58" text-anchor="middle">okala run</text>
        <path class="jl-edge" d="M450,68 L538,68" marker-end="url(#gs-arr)" />
        <text class="jl-elabel" x="494" y="58" text-anchor="middle">okala-job</text>
        <path class="jl-edge" d="M710,68 L798,68" marker-end="url(#gs-arr)" />
        <text class="jl-elabel" x="754" y="58" text-anchor="middle">token</text>
        <path class="jl-edge" d="M625,96 L625,178" marker-end="url(#gs-arr)" />
        <text class="jl-elabel" x="635" y="142">{{ t.starts }}</text>
        <g class="jl-node side gs-fixed"><rect x="800" y="40" width="130" :height="H" rx="8" /><text x="865" y="73" text-anchor="middle">GitHub</text></g>
        <g
          v-for="(a, name) in accounts" :key="name" :class="['jl-node', { selected: name === selected }]"
          tabindex="0" role="button" :aria-label="`${nameOf(name)}: ${a.sub}`" :aria-pressed="name === selected"
          @click="select(name)" @keydown.enter.prevent="select(name)" @keydown.space.prevent="select(name)"
        >
          <rect :x="a.x" :y="a.y" :width="W" :height="H" rx="8" />
          <text :x="a.x + W / 2" :y="a.y + 24" text-anchor="middle">{{ nameOf(name) }}</text>
          <text :x="a.x + W / 2" :y="a.y + 42" text-anchor="middle" class="sub">{{ a.sub }}</text>
        </g>
      </svg>
    </div>
    <div class="jl-panel" aria-live="polite">
      <h4><code>{{ nameOf(selected) }}</code></h4>
      <dl class="jl-grid">
        <dt>{{ t.runs }}</dt><dd v-html="info.runs" />
        <dt>{{ t.holds }}</dt><dd v-html="info.holds" />
        <dt>{{ t.cannot }}</dt><dd v-html="info.cannot" />
      </dl>
    </div>
  </div>
</template>
