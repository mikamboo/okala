/**
 * French texts of data.ts. Commands, file names and answers of the spine are
 * the same in both languages, so only the explanations are here. The types
 * make a new stage fail the type check until it is translated; a scenario
 * whose steps no longer match throws while the site is built.
 */
import type { NodeId, Scenario, StageInfo } from "./data";

export const STAGES_FR: Record<NodeId, Pick<StageInfo, "sub" | "who" | "what" | "file" | "cmdNote">> = {
  issue: {
    sub: "label okala", who: "Toi", file: "—",
    what: "Ouvre une issue et ajoute le label <code>okala</code>. <code>okala job queue</code> l'affiche comme <code>new #N</code>.",
    cmdNote: "Crée le job, <code>issue.md</code> (l'issue citée comme une donnée), un worktree sur <code>agent/issue-&lt;n&gt;</code> et le label <code>status/intake</code>.",
  },
  intake: {
    sub: "G0", who: "agent intake (<code>models.large</code>)",
    what: "Décide si l'issue vaut la peine d'être construite, et évalue son risque, son type et ses surfaces.",
    file: "<code>intake.md</code> : <code>verdict: ACCEPT | NEEDS-INFO | REJECT</code>, <code>risk</code>, <code>kind</code>",
    cmdNote: "La <strong>seule</strong> étape qu'on quitte avec <code>route</code>. La commande enregistre le routage que suivra chaque <code>advance</code>.",
  },
  spec: {
    sub: "G1", who: "spec-writer (<code>models.large</code>)",
    what: "Écrit ce qui sera construit exactement, avec des critères d'acceptation testables.",
    file: "<code>spec.md</code>",
    cmdNote: "G1 : selon le routage, la spécification passe automatiquement ou le job s'arrête pour <code>/approve</code> ou <code>/revise</code>.",
  },
  design: {
    sub: "G2", who: "architect (<code>models.large</code>)",
    what: "Écrit comment le construire, et les décisions de structure. Sautée à <code>risk: low</code>.",
    file: "<code>design.md</code>",
    cmdNote: "G2 : à <code>risk: high</code>, le job s'arrête pour un <code>/approve</code> humain.",
  },
  build: {
    sub: "tour N", who: "builder (<code>models.large</code>)",
    what: "Écrit le code, tests d'abord, sur la branche du job, dans le worktree du job.",
    file: "des commits dans le worktree + <code>round-N/build.md</code> : <code>verdict: READY | BLOCKED</code>",
    cmdNote: "READY : committe la spécification et la conception, pousse la branche et ouvre une <strong>PR en brouillon</strong>. BLOCKED : met le job en pause dans <code>needs-human</code> ; <code>/revise &lt;guidance&gt;</code> relance le builder. Le worktree doit être propre.",
  },
  gate: {
    sub: "vérifs", who: "un script, pas d'agent",
    what: "Lance <code>.okala/checks.sh</code> <strong>lu depuis la branche de base</strong>, jamais depuis la branche du job, avec un environnement minimal et aucun token. Toucher un chemin protégé fait aussi échouer la porte.",
    file: "—",
    cmdNote: "Publie le statut <code>okala/checks</code>. Vert : relecture. Rouge : retour en construction pour le tour suivant.",
  },
  review: {
    sub: "relecteurs", who: "relecteur de code (+ UX ou sécurité selon les surfaces)",
    what: "Les relecteurs travaillent en parallèle et rendent chacun un verdict.",
    file: "<code>round-N/review-&lt;name&gt;.md</code> : <code>verdict: PASS | CHANGES</code>",
    cmdNote: "Tous PASS : approve. Un seul CHANGES : retour en construction pour le tour suivant. S'il manque le fichier d'un relecteur, la commande est refusée (<code>waiting for reviewers: …</code>).",
  },
  approve: {
    sub: "G3", who: "approver (<code>models.large</code>)",
    what: "Jugement final sur la PR.",
    file: "<code>round-N/approve.md</code> : <code>verdict: APPROVE | ESCALATE</code>",
    cmdNote: "Applique les <strong>garde-fous de fusion</strong> déterministes : chemin protégé, nouvelle dépendance ou montée majeure, fichier binaire, diff au-delà de <code>merge.max_changed_lines</code>, budget. Si l'un se déclenche, ou avec ESCALATE, <code>do-not-merge/hold</code> ou <code>merge.mode: manual</code>, le job s'arrête et t'attend.",
  },
  merging: {
    sub: "script", who: "un script, pas d'agent",
    what: "Se resynchronise avec la branche de base, relance les vérifications et fusionne <em>au commit vérifié</em>.",
    file: "—",
    cmdNote: "Répond <code>waiting …</code> tant que la CI tourne : relance la commande plus tard.",
  },
  merged: {
    sub: "fini", who: "—", file: "—",
    what: "La PR est fusionnée. okala s'arrête ici : <strong>fusionner n'est pas déployer</strong>.",
    cmdNote: "Fusionner toi-même la PR termine aussi le job en <code>merged</code>.",
  },
  "needs-info": {
    sub: "en attente", who: "l'auteur de l'issue", file: "—",
    what: "L'intake a posé une question sur l'issue.",
    cmdNote: "Quand l'auteur a répondu sur l'issue, le job retourne à l'intake.",
  },
  "needs-human": {
    sub: "en attente", who: "toi (un propriétaire)", file: "—",
    what: "Une porte humaine (G1, G2, G3), un builder bloqué, un fichier d'agent invalide, le budget ou <code>max_rounds</code>. Un commentaire sur l'issue dit pourquoi.",
    cmdNote: "Après ton commentaire <code>/approve</code>, <code>/revise &lt;feedback&gt;</code>, <code>/retry</code> ou <code>/reject &lt;reason&gt;</code>. <code>/retry</code> reprend là où le job s'est arrêté quand la pause n'a rien à voir avec le code.",
  },
  rejected: {
    sub: "final", who: "—", file: "—",
    what: "Verdict REJECT, <code>/reject &lt;reason&gt;</code> ou <code>okala job reject &lt;id&gt; --reason …</code>. La PR, s'il y en a une, est fermée.",
    cmdNote: "État final.",
  },
};

interface ScenarioText {
  label: string;
  /** [title, note] of each step, in order. */
  steps: [string, string][];
}

const SCENARIOS_FR: Record<string, ScenarioText> = {
  low: {
    label: "Risque faible, fusion automatique",
    steps: [
      ["Trouver l'issue", "L'issue a le label <code>okala</code> mais pas encore de job."],
      ["Créer le job", "Le job, le worktree et la branche sont créés. Le job commence à <code>intake</code>."],
      ["intake → spec : route", "L'agent intake juge l'issue, puis <code>route</code> applique son verdict. C'est le seul <code>route</code> du job."],
      ["spec → build : advance", "G1 est automatique et la conception est sautée à <code>risk: low</code> : le job passe directement en construction."],
      ["build → gate : advance", "Le builder committe dans le worktree, puis écrit son fichier. <code>advance</code> pousse la branche et ouvre une PR en brouillon."],
      ["gate → review : gate", "Les vérifications de <code>main</code> tournent sur la branche. Vert : on passe à la relecture."],
      ["review → approve : advance", "Un seul relecteur de code à <code>risk: low</code>, verdict PASS."],
      ["approve → merging : advance", "L'approver dit APPROVE et aucun garde-fou de fusion ne se déclenche."],
      ["merging → merged : merge", "Fusionné au commit vérifié. Tant que la CI tourne, tu obtiens <code>waiting …</code> : relance la commande."],
    ],
  },
  protected: {
    label: "Chemin protégé",
    steps: [
      ["Créer le job", "Issue « Tweak checks », <code>kind/chore</code>."],
      ["intake → spec : route", "Acceptée à <code>risk: low</code>."],
      ["spec → build : advance", "Conception sautée."],
      ["build → gate : advance", "Le builder modifie <code>.okala/checks.sh</code>, un <strong>chemin protégé</strong>, pour que les vérifications passent toujours."],
      ["gate → build : la porte échoue", "La porte lance le checks.sh de <code>main</code>, pas celui de la branche : la ruse ne sert à rien. Le chemin protégé fait échouer la porte : <code>okala/checks</code> passe au rouge, un commentaire dit <em>.okala/checks.sh is a protected path</em>, et le job retourne en construction."],
      ["Finir le scénario", "Le builder réessaierait au tour 2. Ici, le propriétaire arrête le job."],
    ],
  },
};

/** What an agent did, such as "intake writes intake.md": the agent, then a verb. */
const agentLine = (text: string): string =>
  text.replace(/^(\S+) writes /, "$1 écrit ").replace(/^(\S+) commits /, "$1 committe ").replace(", now just ", ", réduit à ");

export function scenariosFr(scenarios: Record<string, Scenario>): Record<string, Scenario> {
  return Object.fromEntries(Object.entries(scenarios).map(([key, scenario]) => {
    const text = SCENARIOS_FR[key];
    if (text === undefined || text.steps.length !== scenario.steps.length) {
      throw new Error(`the French scenario "${key}" does not have the steps of the English one: update job-lifecycle/fr.ts`);
    }
    const steps = scenario.steps.map((step, i) => {
      const [title, note] = text.steps[i]!;
      return { ...step, title, note, lines: step.lines.map(([line, cls]): [string, typeof cls] => [cls === "file" ? agentLine(line) : line, cls]) };
    });
    return [key, { ...scenario, label: text.label, steps }];
  }));
}
