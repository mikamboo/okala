import DefaultTheme from "vitepress/theme";
import type { Theme } from "vitepress";
import PipelineDiagram from "./job-lifecycle/PipelineDiagram.vue";
import JobWalkthrough from "./job-lifecycle/JobWalkthrough.vue";
import "./job-lifecycle/style.css";

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component("PipelineDiagram", PipelineDiagram);
    app.component("JobWalkthrough", JobWalkthrough);
  },
} satisfies Theme;
