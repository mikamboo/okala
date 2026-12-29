<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useLang } from "../lang";
import { LEAVE, refusal, scenariosByLang, state, type SpineCommand } from "./data";

const TEXTS = {
  en: {
    scenario: "Scenario", back: "Back", next: "Next step", step: "Step", colon: ":", quiz: "Quiz:",
    question: ["the job is at", ". Which spine command moves it on?"], right: "✓ Right.", leaves: ["At", "the job leaves with", ". Press"],
    refuses: "✗ The spine refuses", still: "(exit code 3) and the job does not move:",
  },
  fr: {
    scenario: "Scénario", back: "Retour", next: "Étape suivante", step: "Étape", colon: " :", quiz: "Quiz :",
    question: ["le job est à l'étape", ". Quelle commande du spine le fait avancer ?"], right: "✓ Exact.", leaves: ["À l'étape", "le job sort avec", ". Appuie sur"],
    refuses: "✗ Le spine refuse", still: "(code de sortie 3) et le job n'avance pas :",
  },
};
const lang = useLang();
const t = computed(() => TEXTS[lang.value]);
const scenarios = computed(() => scenariosByLang[lang.value]);

const COMMANDS: SpineCommand[] = ["route", "advance", "gate", "merge"];
const scenarioKey = ref("low");
const step = ref(0);
const answer = ref<SpineCommand | null>(null);

const scenario = computed(() => scenarios.value[scenarioKey.value]);
const current = computed(() => scenario.value.steps[step.value]);
const expected = computed(() => LEAVE[current.value.stage]);

/** Moves the diagram along with the walkthrough. Only after a click, so loading the page does not change it. */
function sync() {
  state.risk = scenario.value.risk;
  state.kind = scenario.value.kind;
  state.current = current.value.stage;
  state.selected = current.value.stage;
}
function go(delta: number) {
  step.value = Math.min(Math.max(step.value + delta, 0), scenario.value.steps.length - 1);
  sync();
}
function pick(key: string) {
  scenarioKey.value = key;
  step.value = 0;
  sync();
}
watch([scenarioKey, step], () => { answer.value = null; });
onMounted(() => { state.current = null; });
</script>

<template>
  <div class="jl jl-sim">
    <div class="jl-sim-head">
      <div>
        <span class="jl-label">{{ t.scenario }}</span>
        <div class="jl-seg" role="group" :aria-label="t.scenario">
          <button v-for="(s, key) in scenarios" :key="key" :aria-pressed="scenarioKey === key" @click="pick(key)">{{ s.label }}</button>
        </div>
      </div>
      <div class="jl-buttons">
        <button class="jl-btn" :disabled="step === 0" @click="go(-1)">{{ t.back }}</button>
        <button class="jl-btn primary" :disabled="step === scenario.steps.length - 1" @click="go(1)">{{ t.next }}</button>
      </div>
    </div>
    <div class="jl-sim-body">
      <div class="jl-progress">
        <i v-for="(_, i) in scenario.steps" :key="i" :class="{ done: i <= step }" />
      </div>
      <p class="jl-step-title">{{ t.step }} {{ step + 1 }} / {{ scenario.steps.length }}{{ t.colon }} {{ current.title }}</p>
      <p class="jl-step-note" v-html="current.note" />
      <div class="jl-term"><template v-for="([text, cls], i) in current.lines" :key="i"><span v-if="cls" :class="cls">{{ text }}</span><template v-else><span class="p">$</span> {{ text }}</template>{{ i < current.lines.length - 1 ? "\n" : "" }}</template></div>

      <div v-if="expected" class="jl-quiz">
        <strong>{{ t.quiz }}</strong> {{ t.question[0] }} <code>{{ current.stage }}</code>{{ t.question[1] }}
        <div class="jl-row">
          <button v-for="c in COMMANDS" :key="c" class="jl-btn" @click="answer = c"><code>okala job {{ c }}</code></button>
        </div>
        <div class="jl-feedback" aria-live="polite">
          <template v-if="answer === expected">
            <span class="ok">{{ t.right }}</span> {{ t.leaves[0] }} <code>{{ current.stage }}</code> {{ t.leaves[1] }} <code>okala job {{ answer }}</code>{{ t.leaves[2] }} <strong>{{ t.next }}</strong>.
          </template>
          <template v-else-if="answer">
            <span class="bad">{{ t.refuses }}</span> {{ t.still }}
            <code>refused {{ scenario.job }}: {{ refusal(answer, scenario.job, current.stage) }}</code>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
