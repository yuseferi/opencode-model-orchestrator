// The policy side of the OpenCode TUI HUD. It is bundled to dist/tui-data.js (no JSX) so tui.tsx,
// which OpenCode compiles with its own Solid runtime, can import one self-contained module.
export { hudChip, hudParts, subagents, isRunning, routingSavings } from "./lib/opencode/tui.mjs"
import { loadConfigCached, validateConfig } from "./lib/opencode/config.mjs"
import { activePreset } from "./lib/core/config.mjs"
import { readRoleStatus } from "./lib/opencode/session.mjs"
export { readPriceBook as loadPrices } from "./lib/opencode/session.mjs"

/** The active preset name, the number of config problems and the roles without a model, for the HUD. */
export function loadPreset(dir) {
  const { cfg } = loadConfigCached(dir)
  return { name: activePreset(cfg).name, errors: validateConfig(cfg).length, unresolved: readRoleStatus(dir) }
}
