// Router policy shared by the hooks: which roles may keep a stronger requested model.
import { ROLES } from './config.mjs'

/**
 * Roles allowed to keep a stronger requested model. The older `allow_upgrade: false` still means none.
 * `allow_upgrade: true` was the old documented default and is ignored (it would let every role upgrade,
 * the cost leak upgrade_roles fixes); /mo-doctor warns about it.
 */
export function upgradeRoles(cfg) {
  const r = cfg.router || {}
  if (r.allow_upgrade === false) return []
  return Array.isArray(r.upgrade_roles) ? r.upgrade_roles.filter(x => ROLES.includes(x)) : []
}
