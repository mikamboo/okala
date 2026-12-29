/**
 * The page of `okala watch --web`: receives each state and draws it. Text goes
 * in as text, never as HTML, and elements stay in place so that focus,
 * animations and a selection survive a new state.
 */
import type { WatchState } from "../core/watch.js";
import { parseMarkdown, type Block, type Inline } from "./markdown.js";
import { pageView, type Capsule, type Gate, type Link, type PageView, type Station } from "./view.js";

const SVG = "http://www.w3.org/2000/svg";

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`the page has no #${id}`);
  return element;
}
function html(tag: string, className = ""): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}
function svg(tag: string, attributes: Readonly<Record<string, string | number>> = {}): SVGElement {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}
/** Writes only what changed: a screen reader and a selection notice every write. */
function put(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
function attribute(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}
function part(element: Element, name: string): Element {
  const found = element.querySelector(`.${name}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}
function show(element: HTMLElement, visible: boolean): void {
  element.hidden = !visible;
}

/** One child of `parent` per item, kept from one state to the next by its key. */
function keep<Item>(parent: Element, items: readonly Item[], keyOf: (item: Item, index: number) => string, make: (item: Item) => Element, update: (element: Element, item: Item) => void): void {
  const old = new Map(Array.from(parent.children, (child) => [child.getAttribute("data-key"), child]));
  items.forEach((item, index) => {
    const key = keyOf(item, index);
    let element = old.get(key);
    old.delete(key);
    if (element === undefined) {
      element = make(item);
      element.setAttribute("data-key", key);
    }
    update(element, item);
    if (parent.children[index] !== element) parent.insertBefore(element, parent.children[index] ?? null);
  });
  for (const element of old.values()) element.remove();
}

function icon(size: number): SVGElement {
  const drawing = svg("svg", { width: size, height: size, viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" });
  drawing.append(svg("path"));
  return drawing;
}
const drawIcon = (parent: Element, path: string): void => { attribute(part(parent, "icon").querySelector("path") ?? parent, "d", path); };

function link(element: HTMLElement, { text, href }: Link): void {
  put(element, text);
  attribute(element, "href", href);
}

/** The head over an agent's tile; its eyes light up while it works. */
function makeHead(): Element {
  const head = svg("g", { class: "head" });
  head.append(
    svg("path", { d: "M0-55V-61M-8-37V-31M8-37V-31", class: "joints" }), svg("circle", { cy: -62.5, r: 2.5, class: "lamp" }),
    svg("rect", { x: -18, y: -55, width: 36, height: 20, rx: 7, class: "skull" }),
    svg("rect", { x: -10.5, y: -48, width: 6, height: 6, rx: 2, class: "eye" }), svg("rect", { x: 4.5, y: -48, width: 6, height: 6, rx: 2, class: "eye" }),
  );
  return head;
}

function makeStation({ x, agent }: Station): Element {
  const group = svg("g", { transform: `translate(${String(x)} 166)` });
  const drawing = svg("path", { transform: "translate(-16.2 -16.2) scale(1.35)", class: "sign" });
  const nod = svg("g", { class: "nod" });
  nod.append(drawing);
  group.append(
    svg("rect", { x: -39, y: -39, width: 78, height: 78, rx: 25, class: "halo" }),
    ...(agent ? [makeHead()] : []),
    svg("rect", { x: -29, y: -29, width: 58, height: 58, rx: 17, class: "tile" }),
    svg("rect", { x: -34, y: -34, width: 68, height: 68, rx: 21, pathLength: 100, class: "ring" }),
    nod, svg("text", { y: 58, class: "name" }), svg("text", { y: 77, class: "sub" }),
  );
  return group;
}
function drawStation(element: Element, station: Station): void {
  attribute(element, "class", `station ${station.look}`);
  attribute(part(element, "sign"), "d", station.icon);
  put(part(element, "name"), station.name);
  put(part(element, "sub"), station.sub);
}

function makeGate({ x }: Gate): Element {
  const group = svg("g", { transform: `translate(${String(x)} 166)` });
  group.append(svg("rect", { x: -10, y: -14, width: 20, height: 28, class: "gap" }), svg("path", { class: "door" }), svg("text", { y: 58, class: "name" }), svg("text", { y: 77, class: "sub" }));
  return group;
}
function drawGate(element: Element, gate: Gate): void {
  attribute(element, "class", `gate ${gate.look}${gate.open ? " open" : ""}`);
  attribute(part(element, "door"), "d", gate.open ? "M0-30V-20M0 20V30" : "M0-30V30");
  put(part(element, "name"), gate.name);
  put(part(element, "sub"), gate.sub);
}

function makeCapsule(): Element {
  const group = svg("g");
  group.append(svg("rect", { x: -24, y: -13, width: 48, height: 26, rx: 13, class: "body" }), svg("path", { d: "M-6 13H6L0 20z", class: "tip" }), svg("text", { y: 5, class: "name" }));
  return group;
}
function drawCapsule(element: Element, capsule: Capsule): void {
  attribute(element, "class", `capsule ${capsule.look}${capsule.chosen ? " chosen" : ""}${capsule.y > 200 ? " below" : ""}`);
  // A style, not an attribute, so that the move is animated.
  (element as SVGElement).style.transform = `translate(${String(capsule.x)}px, ${String(capsule.y)}px)`;
  put(part(element, "name"), capsule.name);
}

/** A cookie, because the port changes at each start and other storage is tied to it. */
const THEME = "okala-theme";
const themes = ["light", "dark", "system"] as const;
function drawTheme(theme: string): void {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  for (const one of themes) attribute(byId(`theme-${one}`), "aria-pressed", String(one === theme));
}
for (const theme of themes) {
  byId(`theme-${theme}`).addEventListener("click", () => {
    document.cookie = `${THEME}=${theme}; path=/; max-age=31536000; samesite=strict`;
    drawTheme(theme);
  });
}
drawTheme(themes.find((theme) => document.cookie.split("; ").includes(`${THEME}=${theme}`)) ?? "system");

let received: { readonly state: WatchState; readonly skewMs: number } | undefined;
let chosen: string | null = null;

const reader = byId("reader") as HTMLDialogElement;
let opened = 0;

/** Shows what an agent wrote over the page; a click with a modifier key opens it in a tab instead. */
function write(parent: Element, content: readonly Inline[]): void {
  for (const inline of content) {
    if (inline.kind === "text") {
      parent.append(inline.text);
      continue;
    }
    const element = html(inline.kind);
    if ("text" in inline) element.textContent = inline.text;
    else write(element, inline.content);
    parent.append(element);
  }
}

function written(tag: string, content: readonly Inline[]): HTMLElement {
  const element = html(tag);
  write(element, content);
  return element;
}

function drawBlock(block: Block): HTMLElement {
  switch (block.kind) {
    case "facts": {
      const facts = html("dl");
      for (const [name, value] of block.facts) {
        const fact = html("div");
        fact.append(written("dt", [{ kind: "text", text: name }]), written("dd", [{ kind: "text", text: value }]));
        facts.append(fact);
      }
      return facts;
    }
    case "heading":
      // The title of the dialog is an h2.
      return written(`h${Math.min(6, Math.max(3, block.level + 1))}`, block.content);
    case "paragraph":
      return written("p", block.content);
    case "code": {
      const code = html("pre");
      code.textContent = block.text;
      return code;
    }
    case "list": {
      const list = html(block.start === null ? "ul" : "ol");
      if (block.start !== null) list.setAttribute("start", String(block.start));
      for (const { done, blocks } of block.items) {
        const item = html("li", done === null ? "" : "box");
        if (done !== null) {
          const box = html("input") as HTMLInputElement;
          box.type = "checkbox";
          box.checked = done;
          box.disabled = true;
          item.append(box);
        }
        item.append(...blocks.map(drawBlock));
        list.append(item);
      }
      return list;
    }
    case "quote": {
      const quote = html("blockquote");
      quote.append(...block.blocks.map(drawBlock));
      return quote;
    }
    case "table": {
      const table = html("table");
      const line = (tag: string, cells: readonly (readonly Inline[])[]): HTMLElement => {
        const row = html("tr");
        row.append(...cells.map((cell) => written(tag, cell)));
        return row;
      };
      const head = html("thead");
      const body = html("tbody");
      head.append(line("th", block.head));
      body.append(...block.rows.map((row) => line("td", row)));
      table.append(head, body);
      const frame = html("div", "table");
      frame.append(table);
      return frame;
    }
    case "rule":
      return html("hr");
  }
}

/** Past this, a page of elements would be slow: the file shows as it is. */
const MAX_FORMATTED = 200_000;
let fileText = "";
let raw = false;
const CHECK = "M5 13l5 5L20 6";
const COPY = "M9 9h11v11H9zM5 15H4V4h11v1";

function name(button: HTMLElement, label: string): void {
  attribute(button, "aria-label", label);
  attribute(button, "title", label);
}
function copied(label: string, path: string): void {
  name(byId("reader-copy"), label);
  drawIcon(byId("reader-copy"), path);
}

function drawFile(): void {
  const long = fileText.length > MAX_FORMATTED;
  const formatted = !raw && !long;
  const mode = byId("reader-raw") as HTMLButtonElement;
  const target = byId("reader-text");
  attribute(mode, "aria-checked", String(!formatted));
  mode.disabled = long;
  mode.title = long ? "This file is too long for a preview" : formatted ? "Show the code" : "Show the preview";
  copied("Copy the text", COPY);
  if (formatted) target.replaceChildren(...parseMarkdown(fileText).map(drawBlock));
  else {
    const text = html("pre", "raw");
    text.textContent = fileText;
    target.replaceChildren(text);
  }
  target.scrollTop = 0;
}

byId("reader-raw").addEventListener("click", () => {
  raw = !raw;
  drawFile();
});

byId("reader-copy").addEventListener("click", () => {
  navigator.clipboard.writeText(fileText).then(() => { copied("Copied", CHECK); }, () => { copied("The browser refused the copy", COPY); });
});

function openFile(event: MouseEvent): void {
  if (event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  const from = event.currentTarget as HTMLAnchorElement;
  const mine = ++opened;
  put(byId("reader-title"), `${from.title}, ${from.closest("li")?.querySelector(".who")?.textContent ?? ""}`);
  attribute(byId("reader-open"), "href", from.href);
  (byId("reader-copy") as HTMLButtonElement).disabled = true;
  fileText = "Reading…";
  drawFile();
  reader.showModal();
  void fetch(from.href).then((response) => response.text()).catch(() => "okala watch does not answer: is it still running?").then((text) => {
    // The answer to an earlier click must not replace this one.
    if (mine !== opened) return;
    fileText = text;
    (byId("reader-copy") as HTMLButtonElement).disabled = false;
    drawFile();
  });
}

function drawJobs(view: PageView): void {
  keep(byId("jobs"), view.jobs, ({ id }) => id, ({ id }) => {
    const button = html("button", "job");
    const words = html("span", "words");
    const line = html("span", "line-two");
    line.append(html("span", "label"), html("span", "text"));
    words.append(html("b", "id"), html("span", "title"), line);
    const mark = html("span", "mark");
    mark.append(icon(20));
    button.append(mark, words, html("span", "cost number"));
    button.addEventListener("click", () => {
      chosen = id;
      draw();
    });
    return button;
  }, (element, job) => {
    attribute(element, "class", `job ${job.status}`);
    drawIcon(element, job.icon);
    put(part(element, "label"), job.label);
    attribute(element, "aria-pressed", String(job.chosen));
    put(part(element, "id"), job.id);
    put(part(element, "title"), job.title);
    put(part(element, "text"), job.text);
    put(part(element, "cost"), job.cost);
  });
}

function drawJob(job: PageView["job"]): void {
  show(byId("details"), job !== null);
  show(byId("side"), job !== null);
  show(byId("empty"), job === null);
  if (job === null) return;
  put(byId("job-title"), job.title);
  put(byId("job-meta"), job.meta);
  link(byId("issue"), job.issue);
  show(byId("pr"), job.pr !== null);
  if (job.pr !== null) link(byId("pr"), job.pr);
  keep(byId("steps"), job.steps, (_, index) => String(index), () => {
    const row = html("li");
    const file = html("a", "file");
    file.addEventListener("click", openFile);
    const what = html("span", "what");
    what.append(html("span", "text"), file);
    row.append(icon(18), html("span", "who"), what, html("span", "took number"), html("span", "cost number"));
    return row;
  }, (element, step) => {
    attribute(element, "class", step.look);
    drawIcon(element, step.icon);
    for (const name of ["who", "text", "took", "cost"] as const) put(part(element, name), step[name]);
    const file = part(element, "file") as HTMLAnchorElement;
    show(file, step.file !== null);
    show(part(element, "text") as HTMLElement, step.file === null);
    if (step.file !== null) {
      link(file, { text: step.text, href: step.file.href });
      attribute(file, "title", step.file.text);
    }
  });
  put(byId("note"), job.note);
  keep(byId("workers"), job.workers, ({ who }) => who, () => {
    const card = html("div", "worker");
    const head = html("div", "head");
    head.append(icon(24), html("b", "who"), html("span", "took number"));
    card.append(head, html("ol", "actions"));
    return card;
  }, (element, worker) => {
    drawIcon(element, worker.icon);
    put(part(element, "who"), worker.who);
    put(part(element, "took"), worker.took);
    keep(part(element, "actions"), worker.actions, (_, index) => String(index), () => html("li"), put);
  });
  const { ask } = job;
  show(byId("ask"), ask !== null);
  if (ask !== null) {
    put(byId("ask-title"), ask.title);
    put(byId("ask-why"), ask.why);
    keep(byId("ask-answers"), ask.answers, ({ say }) => say, () => {
      const row = html("li");
      row.append(html("code", "say"), html("span", "effect"));
      return row;
    }, (element, answer) => {
      put(part(element, "say"), answer.say);
      put(part(element, "effect"), answer.effect);
    });
    link(byId("ask-link"), ask.link);
  }
  put(byId("job-spent"), job.spent);
  put(byId("job-budget"), job.budget);
  byId("job-share").style.width = `${String(Math.round(job.share * 100))}%`;
}

function draw(): void {
  if (received === undefined) return;
  const view = pageView(received.state, chosen, Date.now() + received.skewMs);
  if (document.title !== view.title) document.title = view.title;
  put(byId("repo"), view.repo);
  put(byId("run"), view.run.text);
  attribute(byId("run"), "class", view.run.look);
  put(byId("run-spent"), view.spent);
  put(byId("run-budget"), view.budget);
  put(byId("run-which"), view.which);
  put(byId("read-at"), view.readAt);
  put(byId("notice"), view.notice);
  show(byId("notice"), view.notice !== "");
  attribute(byId("trail"), "d", `M0 166H${String(view.trail.to)}`);
  attribute(byId("trail"), "class", view.trail.look);
  attribute(byId("flow"), "d", `M0 166H${String(view.trail.to)}`);
  attribute(byId("flow"), "class", view.trail.look);
  keep(byId("stations"), view.stations, ({ id }) => id, makeStation, drawStation);
  keep(byId("gates"), view.gates, ({ id }) => id, makeGate, drawGate);
  keep(byId("capsules"), view.capsules, ({ id }) => id, makeCapsule, drawCapsule);
  const below = (from: number): number => view.capsules.filter(({ x, y }) => y > 200 && (from === 0 ? x < 590 : x > 590)).length;
  const [queued, merged] = [below(0), below(1)];
  put(byId("queued-word"), queued === 0 ? "" : "queued");
  attribute(byId("queued-word"), "x", String(58 + queued * 54));
  put(byId("merged-word"), merged === 0 ? "" : "merged");
  attribute(byId("merged-word"), "x", String(1118 - merged * 54));
  drawJobs(view);
  drawJob(view.job);
}

/** Nothing may look alive once the states stop. */
function lost(stopped: boolean): void {
  show(byId("lost"), stopped);
  document.body.classList.toggle("stopped", stopped);
}

const events = new EventSource("events");
events.addEventListener("message", (event: MessageEvent<string>) => {
  // Checked by the server, which sends nothing else.
  const { state, now } = JSON.parse(event.data) as { state: WatchState; now: number };
  // Under WSL, the clock of the browser can be away from the one that wrote the times.
  received = { state, skewMs: now - Date.now() };
  lost(false);
  show(byId("waiting"), false);
  show(byId("content"), true);
  draw();
});
events.addEventListener("error", () => {
  show(byId("waiting"), false);
  lost(true);
});
setInterval(() => { if (byId("lost").hidden) draw(); }, 1000);
