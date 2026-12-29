<script setup lang="ts">
import { computed } from "vue";
import { useLang } from "../lang";
import { MAIN, SIDE, stagesByLang, state, routing, type Kind, type NodeId, type Risk, type StageInfo } from "./data";

const EN = {
  risk: "Risk", kind: "Kind", guards: "G3 guards", skipped: "skipped", designSkipped: "design skipped", checksRed: "checks red",
  aria: "okala job pipeline: intake, spec, design, build, gate, review, approve, merging, merged, with the side states needs-info, rejected and needs-human",
  legend: { move: "normal move", back: "back to build (next round)", side: "pause or stop" },
  pill: { you: "you", agent: "agent", script: "script", wait: "waiting", final: "final" } as Record<StageInfo["type"], string>,
  who: "Who works", file: "File to write", cmd: "Command to leave", next: "Can go to",
  mode: { auto: "auto", human: "human", skip: "skip" },
  with: "With", and: "and", is: "is", colon: ":",
  g1Human: ["the job stops in", "until an owner comments"], g1Auto: "goes straight on.",
  nextStage: "Next stage:", buildNext: "build (design skipped)",
  designSkip: ["At", "this stage is skipped:", "from spec goes straight to build."],
  reviewer: "the code reviewer runs on",
};
const FR: typeof EN = {
  risk: "Risque", kind: "Type", guards: "G3 garde-fous", skipped: "sautée", designSkipped: "conception sautée", checksRed: "échec",
  aria: "Chaîne d'un job okala : intake, spec, design, build, gate, review, approve, merging, merged, avec les états à part needs-info, rejected et needs-human",
  legend: { move: "avance normale", back: "retour en construction (tour suivant)", side: "pause ou arrêt" },
  pill: { you: "toi", agent: "agent", script: "script", wait: "en attente", final: "final" },
  who: "Qui travaille", file: "Fichier à écrire", cmd: "Commande pour sortir", next: "Peut aller vers",
  mode: { auto: "auto", human: "humaine", skip: "sautée" },
  with: "Avec", and: "et", is: "est", colon: " :",
  g1Human: ["le job s'arrête dans", "jusqu'à ce qu'un propriétaire commente"], g1Auto: "continue directement.",
  nextStage: "Étape suivante :", buildNext: "build (conception sautée)",
  designSkip: ["À", "cette étape est sautée :", "passe directement de spec à build."],
  reviewer: "le relecteur de code utilise",
};
const lang = useLang();
const t = computed(() => (lang.value === "fr" ? FR : EN));
const STAGES = computed(() => stagesByLang[lang.value]);

const W = 80;
const H = 44;
const Y = 96;
const X: Partial<Record<NodeId, number>> = {
  issue: 20, intake: 118, spec: 216, design: 314, build: 412, gate: 510, review: 608, approve: 706, merging: 804, merged: 902,
};
const SIDE_POS: Partial<Record<NodeId, { x: number; y: number }>> = {
  "needs-info": { x: 118, y: 226 }, rejected: { x: 280, y: 226 }, "needs-human": { x: 706, y: 226 },
};
const pos = (id: NodeId) => (X[id] !== undefined ? { x: X[id]!, y: Y } : SIDE_POS[id]!);

const RISKS: Risk[] = ["low", "medium", "high"];
const KINDS: Kind[] = ["feature", "bug", "chore", "docs"];

const r = computed(() => routing(state.risk, state.kind));
const skip = computed(() => r.value.design === "skip");
const info = computed(() => STAGES.value[state.selected]);

interface Edge { d: string; cls: string; marker: string }
const edges = computed<Edge[]>(() => {
  const list: Edge[] = [];
  for (let i = 0; i < MAIN.length - 1; i++) {
    const a = MAIN[i], b = MAIN[i + 1];
    const dim = skip.value && (a === "spec" || a === "design");
    list.push({ d: `M${X[a]! + W},${Y + H / 2} L${X[b]! - 2},${Y + H / 2}`, cls: dim ? "dim" : "", marker: "arr" });
  }
  if (skip.value) {
    const s = X.spec! + W / 2, b = X.build! + W / 2;
    list.push({ d: `M${s},${Y + H} C${s},${Y + H + 42} ${b},${Y + H + 42} ${b},${Y + H + 2}`, cls: "bypass", marker: "arrBrand" });
  }
  const back = (from: NodeId, h: number) => {
    const f = X[from]! + W / 2, b = X.build! + W / 2;
    list.push({ d: `M${f},${Y} C${f},${Y - h} ${b},${Y - h} ${b},${Y - 2}`, cls: "back", marker: "arrBad" });
  };
  back("gate", 48);
  back("review", 84);
  const ni = SIDE_POS["needs-info"]!, rj = SIDE_POS.rejected!, nh = SIDE_POS["needs-human"]!;
  list.push({ d: `M${X.intake! + W / 2},${Y + H} L${ni.x + W / 2},${ni.y - 2}`, cls: "side", marker: "arr" });
  list.push({ d: `M${X.intake! + W - 10},${Y + H} L${rj.x + 12},${rj.y - 2}`, cls: "side", marker: "arr" });
  list.push({ d: `M${X.approve! + W / 2},${Y + H} L${nh.x + W / 2},${nh.y - 2}`, cls: "side", marker: "arr" });
  return list;
});

interface Badge { id: NodeId; text: string; type: "human" | "auto" | "script" }
const badges = computed<Badge[]>(() => {
  const list: Badge[] = [{ id: "spec", text: `G1 ${t.value.mode[r.value.g1]}`, type: r.value.g1 === "human" ? "human" : "auto" }];
  if (!skip.value) list.push({ id: "design", text: `G2 ${t.value.mode[r.value.design]}`, type: r.value.design === "human" ? "human" : "auto" });
  list.push(
    { id: "gate", text: "script", type: "script" },
    { id: "review", text: r.value.reviewer, type: "auto" },
    { id: "approve", text: t.value.guards, type: "human" },
    { id: "merging", text: "script", type: "script" },
  );
  return list;
});

function nodeClass(id: NodeId) {
  return {
    side: SIDE.includes(id),
    skipped: id === "design" && skip.value,
    selected: id === state.selected,
    current: id === state.current,
  };
}
const select = (id: NodeId) => { state.selected = id; };
</script>

<template>
  <div class="jl">
    <div class="jl-controls">
      <div>
        <span class="jl-label">{{ t.risk }}</span>
        <div class="jl-seg" role="group" :aria-label="t.risk">
          <button v-for="v in RISKS" :key="v" :aria-pressed="state.risk === v" @click="state.risk = v">{{ v }}</button>
        </div>
      </div>
      <div>
        <span class="jl-label">{{ t.kind }}</span>
        <div class="jl-seg" role="group" :aria-label="t.kind">
          <button v-for="v in KINDS" :key="v" :aria-pressed="state.kind === v" @click="state.kind = v">{{ v }}</button>
        </div>
      </div>
    </div>

    <div class="jl-diagram">
      <svg viewBox="0 0 1000 300" role="img" :aria-label="t.aria">
        <defs>
          <marker id="jl-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="jl-m" /></marker>
          <marker id="jl-arrBad" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="jl-m bad" /></marker>
          <marker id="jl-arrBrand" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="jl-m brand" /></marker>
        </defs>
        <path v-for="(e, i) in edges" :key="i" :d="e.d" :class="['jl-edge', e.cls]" :marker-end="`url(#jl-${e.marker})`" />
        <text v-if="skip" :x="(X.spec! + X.build! + W) / 2" :y="Y + H + 46" text-anchor="middle" class="jl-elabel brand">risk: low → {{ t.designSkipped }}</text>
        <text :x="(X.gate! + X.build! + W) / 2" :y="Y - 40" text-anchor="middle" class="jl-elabel bad">{{ t.checksRed }}</text>
        <text :x="(X.review! + X.build! + W) / 2" :y="Y - 67" text-anchor="middle" class="jl-elabel bad">CHANGES</text>

        <g
          v-for="id in [...MAIN, ...SIDE]" :key="id"
          :class="['jl-node', nodeClass(id)]" tabindex="0" role="button" :aria-label="STAGES[id].title"
          @click="select(id)" @keydown.enter.prevent="select(id)" @keydown.space.prevent="select(id)"
        >
          <rect :x="pos(id).x" :y="pos(id).y" :width="W" :height="H" rx="8" />
          <text :x="pos(id).x + W / 2" :y="pos(id).y + 19" text-anchor="middle">{{ STAGES[id].title }}</text>
          <text :x="pos(id).x + W / 2" :y="pos(id).y + 34" text-anchor="middle" class="sub">{{ id === "design" && skip ? t.skipped : STAGES[id].sub }}</text>
        </g>

        <g v-for="b in badges" :key="b.id" :class="['jl-badge', b.type]">
          <rect :x="pos(b.id).x + W / 2 - (b.text.length * 6.2 + 14) / 2" :y="pos(b.id).y - 24" :width="b.text.length * 6.2 + 14" height="18" rx="9" />
          <text :x="pos(b.id).x + W / 2" :y="pos(b.id).y - 11.5" text-anchor="middle">{{ b.text }}</text>
        </g>
      </svg>
    </div>
    <div class="jl-legend">
      <span><i class="jl-sw" />{{ t.legend.move }}</span>
      <span><i class="jl-sw bypass" />{{ t.designSkipped }}</span>
      <span><i class="jl-sw back" />{{ t.legend.back }}</span>
      <span><i class="jl-sw side" />{{ t.legend.side }}</span>
    </div>

    <div class="jl-panel" aria-live="polite">
      <h4>
        <code>{{ info.title }}</code>
        <span :class="['jl-pill', info.type]">{{ t.pill[info.type] }}</span>
      </h4>
      <p v-html="info.what" />
      <dl class="jl-grid">
        <dt>{{ t.who }}</dt><dd v-html="info.who" />
        <dt>{{ t.file }}</dt><dd v-html="info.file" />
        <dt>{{ t.cmd }}</dt>
        <dd>
          <code v-if="info.cmd !== '—'" v-html="info.cmd" /><span v-else>—</span><br>
          <span class="jl-muted" v-html="info.cmdNote" />
        </dd>
        <dt>{{ t.next }}</dt>
        <dd>
          <div class="jl-next">
            <button v-for="n in info.next" :key="n" @click="select(n)">{{ STAGES[n].title }}</button>
            <span v-if="info.next.length === 0">—</span>
          </div>
        </dd>
      </dl>
      <p v-if="state.selected === 'spec'" class="jl-note">
        {{ t.with }} <code>risk: {{ state.risk }}</code> {{ t.and }} <code>kind: {{ state.kind }}</code>, G1 {{ t.is }} <strong>{{ t.mode[r.g1] }}</strong>{{ t.colon }}
        <template v-if="r.g1 === 'human'">{{ t.g1Human[0] }} <code>needs-human</code> {{ t.g1Human[1] }} <code>/approve</code>.</template>
        <template v-else><code>advance</code> {{ t.g1Auto }}</template>
        {{ t.nextStage }} <strong>{{ skip ? t.buildNext : "design" }}</strong>.
      </p>
      <p v-if="state.selected === 'design'" class="jl-note">
        <template v-if="skip">{{ t.designSkip[0] }} <code>risk: low</code> {{ t.designSkip[1] }} <code>advance</code> {{ t.designSkip[2] }}</template>
        <template v-else>{{ t.with }} <code>risk: {{ state.risk }}</code>, G2 {{ t.is }} <strong>{{ t.mode[r.design] }}</strong>.</template>
      </p>
      <p v-if="state.selected === 'review'" class="jl-note">
        {{ t.with }} <code>risk: {{ state.risk }}</code>, {{ t.reviewer }} <strong>{{ r.reviewer }}</strong>.
      </p>
    </div>
  </div>
</template>
