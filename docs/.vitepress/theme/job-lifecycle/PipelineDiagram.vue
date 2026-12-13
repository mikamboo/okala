<script setup lang="ts">
import { computed } from "vue";
import { MAIN, SIDE, STAGES, state, routing, type Kind, type NodeId, type Risk } from "./data";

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
const info = computed(() => STAGES[state.selected]);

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
  const list: Badge[] = [{ id: "spec", text: `G1 ${r.value.g1}`, type: r.value.g1 === "human" ? "human" : "auto" }];
  if (!skip.value) list.push({ id: "design", text: `G2 ${r.value.design}`, type: r.value.design === "human" ? "human" : "auto" });
  list.push(
    { id: "gate", text: "script", type: "script" },
    { id: "review", text: r.value.reviewer, type: "auto" },
    { id: "approve", text: "G3 guards", type: "human" },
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
        <span class="jl-label">Risk</span>
        <div class="jl-seg" role="group" aria-label="Risk">
          <button v-for="v in RISKS" :key="v" :aria-pressed="state.risk === v" @click="state.risk = v">{{ v }}</button>
        </div>
      </div>
      <div>
        <span class="jl-label">Kind</span>
        <div class="jl-seg" role="group" aria-label="Kind">
          <button v-for="v in KINDS" :key="v" :aria-pressed="state.kind === v" @click="state.kind = v">{{ v }}</button>
        </div>
      </div>
    </div>

    <div class="jl-diagram">
      <svg viewBox="0 0 1000 300" role="img" aria-label="okala job pipeline: intake, spec, design, build, gate, review, approve, merging, merged, with the side states needs-info, rejected and needs-human">
        <defs>
          <marker id="jl-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="jl-m" /></marker>
          <marker id="jl-arrBad" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="jl-m bad" /></marker>
          <marker id="jl-arrBrand" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="jl-m brand" /></marker>
        </defs>
        <path v-for="(e, i) in edges" :key="i" :d="e.d" :class="['jl-edge', e.cls]" :marker-end="`url(#jl-${e.marker})`" />
        <text v-if="skip" :x="(X.spec! + X.build! + W) / 2" :y="Y + H + 46" text-anchor="middle" class="jl-elabel brand">risk: low → design skipped</text>
        <text :x="(X.gate! + X.build! + W) / 2" :y="Y - 40" text-anchor="middle" class="jl-elabel bad">checks red</text>
        <text :x="(X.review! + X.build! + W) / 2" :y="Y - 67" text-anchor="middle" class="jl-elabel bad">CHANGES</text>

        <g
          v-for="id in [...MAIN, ...SIDE]" :key="id"
          :class="['jl-node', nodeClass(id)]" tabindex="0" role="button" :aria-label="STAGES[id].title"
          @click="select(id)" @keydown.enter.prevent="select(id)" @keydown.space.prevent="select(id)"
        >
          <rect :x="pos(id).x" :y="pos(id).y" :width="W" :height="H" rx="8" />
          <text :x="pos(id).x + W / 2" :y="pos(id).y + 19" text-anchor="middle">{{ STAGES[id].title }}</text>
          <text :x="pos(id).x + W / 2" :y="pos(id).y + 34" text-anchor="middle" class="sub">{{ id === "design" && skip ? "skipped" : STAGES[id].sub }}</text>
        </g>

        <g v-for="b in badges" :key="b.id" :class="['jl-badge', b.type]">
          <rect :x="pos(b.id).x + W / 2 - (b.text.length * 6.2 + 14) / 2" :y="pos(b.id).y - 24" :width="b.text.length * 6.2 + 14" height="18" rx="9" />
          <text :x="pos(b.id).x + W / 2" :y="pos(b.id).y - 11.5" text-anchor="middle">{{ b.text }}</text>
        </g>
      </svg>
    </div>
    <div class="jl-legend">
      <span><i class="jl-sw" />normal move</span>
      <span><i class="jl-sw bypass" />design skipped</span>
      <span><i class="jl-sw back" />back to build (next round)</span>
      <span><i class="jl-sw side" />pause or stop</span>
    </div>

    <div class="jl-panel" aria-live="polite">
      <h4>
        <code>{{ info.title }}</code>
        <span :class="['jl-pill', info.type]">{{ info.type === "wait" ? "waiting" : info.type }}</span>
      </h4>
      <p v-html="info.what" />
      <dl class="jl-grid">
        <dt>Who works</dt><dd v-html="info.who" />
        <dt>File to write</dt><dd v-html="info.file" />
        <dt>Command to leave</dt>
        <dd>
          <code v-if="info.cmd !== '—'" v-html="info.cmd" /><span v-else>—</span><br>
          <span class="jl-muted" v-html="info.cmdNote" />
        </dd>
        <dt>Can go to</dt>
        <dd>
          <div class="jl-next">
            <button v-for="n in info.next" :key="n" @click="select(n)">{{ STAGES[n].title }}</button>
            <span v-if="info.next.length === 0">—</span>
          </div>
        </dd>
      </dl>
      <p v-if="state.selected === 'spec'" class="jl-note">
        With <code>risk: {{ state.risk }}</code> and <code>kind: {{ state.kind }}</code>, G1 is <strong>{{ r.g1 }}</strong>:
        <template v-if="r.g1 === 'human'">the job stops in <code>needs-human</code> until an owner comments <code>/approve</code>.</template>
        <template v-else><code>advance</code> goes straight on.</template>
        Next stage: <strong>{{ skip ? "build (design skipped)" : "design" }}</strong>.
      </p>
      <p v-if="state.selected === 'design'" class="jl-note">
        <template v-if="skip">At <code>risk: low</code> this stage is skipped: <code>advance</code> from spec goes straight to build.</template>
        <template v-else>With <code>risk: {{ state.risk }}</code>, G2 is <strong>{{ r.design }}</strong>.</template>
      </p>
      <p v-if="state.selected === 'review'" class="jl-note">
        With <code>risk: {{ state.risk }}</code> the code reviewer runs on <strong>{{ r.reviewer }}</strong>.
      </p>
    </div>
  </div>
</template>
