import DefaultTheme from "vitepress/theme";
import type { Theme } from "vitepress";
import { h } from "vue";
import VersionNotice from "./VersionNotice.vue";
import PipelineDiagram from "./job-lifecycle/PipelineDiagram.vue";
import JobWalkthrough from "./job-lifecycle/JobWalkthrough.vue";
import AccountsDiagram from "./getting-started/AccountsDiagram.vue";
import RunSimulator from "./getting-started/RunSimulator.vue";
import "./brand.css";
import "./home/style.css";
import "./job-lifecycle/style.css";
import "./getting-started/style.css";

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, { "doc-before": () => h(VersionNotice), "doc-footer-before": () => h(VersionNotice, { home: true }) }),
  enhanceApp({ app }) {
    app.component("PipelineDiagram", PipelineDiagram);
    app.component("JobWalkthrough", JobWalkthrough);
    app.component("AccountsDiagram", AccountsDiagram);
    app.component("RunSimulator", RunSimulator);
  },
} satisfies Theme;
