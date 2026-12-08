type Option = { optionId: string; kind: string };

// Claude names an MCP tool `mcp__<server>__<tool>`; Codex shows `Tool: <server>/<tool>`.
// The whole title must match, so a shell command that merely mentions fluffy-mind still asks.
const mapTool = /^(mcp__fluffy-mind__|(Tool: )?fluffy-mind[./])[a-z_]+$/;

/** The option that allows a permission request for one of this app's own MCP tools, or null to ask the user. */
export function mapToolAllowance(title: string, options: readonly Option[]): string | null {
  if (!mapTool.test(title)) return null;
  const allow = options.find(option => option.kind === "allow_always") ?? options.find(option => option.kind === "allow_once");
  return allow?.optionId ?? null;
}
