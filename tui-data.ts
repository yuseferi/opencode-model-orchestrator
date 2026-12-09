// The policy side of the OpenCode TUI HUD. It is bundled to dist/tui-data.js (no JSX) so tui.tsx,
// which OpenCode compiles with its own Solid runtime, can import one self-contained module.
export { hudChip, hudParts, subagents, isRunning, routingSavings } from "./lib/opencode/tui.mjs"
import { loadConfigCached, validateConfig } from "./lib/opencode/config.mjs"
import { activePreset } from "./lib/core/config.mjs"
export { readPriceBook as loadPrices } from "./lib/opencode/session.mjs"

/** The active preset name and the number of config problems, for the HUD chip. */
export function loadPreset(dir) {
  const { cfg } = loadConfigCached(dir)
  return { name: activePreset(cfg).name, errors: validateConfig(cfg).length }
}
