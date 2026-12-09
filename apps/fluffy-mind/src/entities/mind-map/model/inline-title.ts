import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: false, linkify: false });

// Titles sit inside topic selection buttons. Keep link labels and image alt text
// readable without nesting interactive elements or loading external images.
markdown.renderer.rules.link_open = () => '<span class="topic-link-label">';
markdown.renderer.rules.link_close = () => "</span>";
markdown.renderer.rules.image = (tokens, index, options, env, renderer) =>
  markdown.utils.escapeHtml(renderer.renderInlineAsText(tokens[index].children ?? [], options, env));

export function renderInlineTitle(title: string): string {
  // Preserve block fence lines as literal title text, including matching fences
  // that the inline parser could otherwise pair as a multiline code span.
  return title.split(/(^ {0,3}(?:`{3,}[^`\n]*|~{3,}[^~\n]*)$)/m)
    .map((part, index) => index % 2 ? markdown.utils.escapeHtml(part) : markdown.renderInline(part))
    .join("");
}
