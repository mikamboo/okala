import type { MarkdownOptions } from "vitepress";

/**
 * The copy button leaves out the comments of shell blocks: pasted in zsh, a
 * comment after a command becomes arguments of that command.
 */
export const skipCommentsOnCopy: NonNullable<MarkdownOptions["codeTransformers"]>[number] = {
  name: "okala:skip-comments-on-copy",
  span(node, _line, _column, _lineElement, token) {
    if (this.options.lang === "bash" && token.content.trimStart().startsWith("#")) this.addClassToHast(node, "vp-copy-ignore");
  },
};
