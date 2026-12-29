/**
 * What the files of the agents look like: a small reader of Markdown.
 * It gives plain data that the page turns into elements, never HTML, because
 * agents are not trusted: a tag or a comment in their text shows as text, and
 * a link shows its address without being one.
 */

export type Inline =
  | { readonly kind: "text" | "code"; readonly text: string }
  | { readonly kind: "strong" | "em"; readonly content: readonly Inline[] };

export interface Item {
  /** `null`: not a box to tick. */
  readonly done: boolean | null;
  readonly blocks: readonly Block[];
}

export type Block =
  | { readonly kind: "facts"; readonly facts: readonly (readonly [name: string, value: string])[] }
  | { readonly kind: "heading"; readonly level: number; readonly content: readonly Inline[] }
  | { readonly kind: "paragraph"; readonly content: readonly Inline[] }
  | { readonly kind: "code"; readonly text: string }
  /** `start`: its first number, `null` for bullets. */
  | { readonly kind: "list"; readonly start: number | null; readonly items: readonly Item[] }
  | { readonly kind: "quote"; readonly blocks: readonly Block[] }
  | { readonly kind: "table"; readonly head: readonly (readonly Inline[])[]; readonly rows: readonly (readonly (readonly Inline[])[])[] }
  | { readonly kind: "rule" };

/** Past these, the text is shown without its marks: nobody writes so for a reader. */
const MAX_DEPTH = 8;
const MAX_INLINE = 5_000;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})(?: +(.*?))?(?: +#+)? *$/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])( {1,4}(?=\S)| *$| )/;
const TABLE_LINE = /^ {0,3}\|?(?: *:?-+:? *\|)+(?: *:?-+:? *)?$/;
const LINK = /^!?\[([^[\]]*)\]\(([^()\s]*)\)/;

/** The marks inside a line: code, bold, italics. */
export function parseInline(source: string, depth = 0): Inline[] {
  if (source.length > MAX_INLINE || depth > MAX_DEPTH) return [{ kind: "text", text: source }];
  const found: Inline[] = [];
  let plain = "";
  const add = (inline: Inline): void => {
    if (plain !== "") found.push({ kind: "text", text: plain });
    plain = "";
    found.push(inline);
  };
  let at = 0;
  while (at < source.length) {
    const char = source[at] ?? "";
    const rest = source.slice(at);
    if (char === "\\" && /^\\[!-/:-@[-`{-~]/.test(rest)) {
      plain += source[at + 1] ?? "";
      at += 2;
      continue;
    }
    if (char === "`") {
      const mark = /^`+/.exec(rest)?.[0] ?? char;
      const end = closing(source, mark, at + mark.length);
      if (end === -1) {
        plain += mark;
        at += mark.length;
        continue;
      }
      const text = source.slice(at + mark.length, end);
      add({ kind: "code", text: /^ .*\S.* $/.test(text) ? text.slice(1, -1) : text });
      at = end + mark.length;
      continue;
    }
    if (char === "[" || rest.startsWith("![")) {
      const link = LINK.exec(rest);
      if (link !== null) {
        const [, name = "", address = ""] = link;
        plain += name === "" || name === address ? address : `${name} (${address})`;
        at += link[0].length;
        continue;
      }
    }
    if (char === "*" || char === "_") {
      const mark = /^(\*+|_+)/.exec(rest)?.[0] ?? char;
      const end = mark.length > 2 ? -1 : emphasisEnd(source, mark, at);
      if (end !== -1) {
        add({ kind: mark.length === 2 ? "strong" : "em", content: parseInline(source.slice(at + mark.length, end), depth + 1) });
        at = end + mark.length;
        continue;
      }
      plain += mark;
      at += mark.length;
      continue;
    }
    plain += char;
    at += 1;
  }
  if (plain !== "") found.push({ kind: "text", text: plain });
  return found;
}

/** Where the same run of backquotes closes, or -1. */
function closing(source: string, mark: string, from: number): number {
  for (let at = source.indexOf(mark, from); at !== -1; ) {
    let end = at;
    while (source[end] === "`") end += 1;
    if (end - at === mark.length) return at;
    at = source.indexOf(mark, end);
  }
  return -1;
}

/** Where bold or italics end, or -1 when the mark is only a character, as in `a_b` or `src/**`. */
function emphasisEnd(source: string, mark: string, at: number): number {
  const start = at + mark.length;
  if (/[\p{L}\p{N}/]/u.test(source[at - 1] ?? "") || /^\s?$/.test(source[start] ?? "")) return -1;
  const char = mark[0];
  for (let end = start; end < source.length; end += 1) {
    if (source[end] === "\\") {
      end += 1;
      continue;
    }
    if (source[end] === "`") {
      const run = /^`+/.exec(source.slice(end))?.[0] ?? "`";
      const close = closing(source, run, end + run.length);
      end = (close === -1 ? end : close) + run.length - 1;
      continue;
    }
    if (source[end] !== char) continue;
    let after = end;
    while (source[after] === char) after += 1;
    if (after - end === mark.length && !/\s/.test(source[end - 1] ?? "") && !/[\p{L}\p{N}/]/u.test(source[after] ?? "")) return end;
    end = after - 1;
  }
  return -1;
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.split("\n");
  const end = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  if (end === -1) return parseBlocks(lines, 0);
  const facts = lines.slice(1, end).filter((line) => line.trim() !== "").map((line) => {
    const colon = line.indexOf(":");
    return colon === -1 ? (["", line.trim()] as const) : ([line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const);
  });
  return [{ kind: "facts", facts }, ...parseBlocks(lines.slice(end + 1), 0)];
}

function parseBlocks(lines: readonly string[], depth: number): Block[] {
  if (depth > MAX_DEPTH) return [{ kind: "paragraph", content: [{ kind: "text", text: lines.join(" ").trim() }] }];
  const blocks: Block[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] ?? "";
    const next = lines[at + 1];
    const fence = FENCE.exec(line)?.[1];
    const heading = HEADING.exec(line);
    if (line.trim() === "") {
      at += 1;
    } else if (fence !== undefined) {
      const indent = line.indexOf(fence);
      const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},} *$`);
      const body: string[] = [];
      for (at += 1; at < lines.length && !close.test(lines[at] ?? ""); at += 1) body.push(outdent(lines[at] ?? "", indent));
      at += 1;
      blocks.push({ kind: "code", text: body.join("\n") });
    } else if (heading !== null) {
      blocks.push({ kind: "heading", level: heading[1]?.length ?? 1, content: parseInline(heading[2] ?? "") });
      at += 1;
    } else if (RULE.test(line)) {
      blocks.push({ kind: "rule" });
      at += 1;
    } else if (QUOTE.test(line)) {
      const body: string[] = [];
      for (; QUOTE.test(lines[at] ?? ""); at += 1) body.push((lines[at] ?? "").replace(QUOTE, ""));
      blocks.push({ kind: "quote", blocks: parseBlocks(body, depth + 1) });
    } else if (ITEM.test(line)) {
      const list = parseList(lines, at, depth);
      blocks.push(list.block);
      at = list.next;
    } else if (startsTable(line, next)) {
      const head = cells(line);
      const rows: Inline[][][] = [];
      for (at += 2; (lines[at] ?? "").includes("|"); at += 1) {
        const row = cells(lines[at] ?? "");
        rows.push(head.map((_, index) => row[index] ?? []));
      }
      blocks.push({ kind: "table", head, rows });
    } else {
      const words = [line.trim()];
      for (at += 1; at < lines.length && !startsBlock(lines[at] ?? "", lines[at + 1]); at += 1) words.push((lines[at] ?? "").trim());
      blocks.push({ kind: "paragraph", content: parseInline(words.join(" ")) });
    }
  }
  return blocks;
}

function startsBlock(line: string, next: string | undefined): boolean {
  return line.trim() === "" || FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line) || startsTable(line, next);
}

function startsTable(line: string, next: string | undefined): boolean {
  return next !== undefined && line.includes("|") && next.length <= MAX_INLINE && TABLE_LINE.test(next) && cells(line).length === cells(next).length;
}

function parseList(lines: readonly string[], from: number, depth: number): { block: Block; next: number } {
  const first = ITEM.exec(lines[from] ?? "")?.[2] ?? "-";
  const family = first.slice(-1);
  const items: Item[] = [];
  let at = from;
  while (at < lines.length) {
    const line = lines[at] ?? "";
    const marker = ITEM.exec(line);
    if (marker === null || marker[2]?.slice(-1) !== family || RULE.test(line)) break;
    const width = marker[0].length;
    const box = /^\[([ xX])\] +/.exec(line.slice(width));
    const body = [line.slice(width + (box?.[0].length ?? 0))];
    for (at += 1; at < lines.length; at += 1) {
      const inside = lines[at] ?? "";
      const blank = inside.trim() === "";
      const indented = inside.length - inside.trimStart().length >= Math.min(width, 2);
      // A line that goes on without its indent still belongs to the paragraph above it.
      const goesOn = !blank && (lines[at - 1] ?? "").trim() !== "" && !startsBlock(inside, lines[at + 1]);
      if (!blank && !indented && !goesOn) break;
      body.push(outdent(inside, width));
    }
    items.push({ done: box === null ? null : box[1] !== " ", blocks: parseBlocks(body, depth + 1) });
  }
  return { block: { kind: "list", start: /\d/.test(first) ? Number.parseInt(first, 10) : null, items }, next: at };
}

/** `line` without its first `width` spaces, as far as it has them. */
function outdent(line: string, width: number): string {
  return line.slice(Math.min(width, line.length - line.trimStart().length));
}

function cells(line: string): Inline[][] {
  const row = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return row.split(/(?<!\\)\|/).map((cell) => parseInline(cell.trim().replaceAll("\\|", "|")));
}
