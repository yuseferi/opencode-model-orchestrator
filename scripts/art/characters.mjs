// The cast: one little monster per role. Each function returns an SVG group whose origin is the
// point the character stands (or sits) on, so it can be placed on the terminal edge or the floor.
export const INK = '#1A1433'
export const COLORS = {
  main: '#2DD4BF', scout: '#38BDF8', builder: '#A3E635', architect: '#F472B6', reviewer: '#FBBF24',
}
const WHITE = '#F8FAFC'
const BELLY = 'rgba(255,255,255,0.28)'
const L = `stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"`

const eye = (x, y, r = 9, [lx, ly] = [1.5, 1]) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${WHITE}" ${L} stroke-width="3.5"/>` +
  `<circle cx="${x + lx}" cy="${y + ly}" r="${r * 0.52}" fill="${INK}"/>` +
  `<circle cx="${x + lx + r * 0.22}" cy="${y + ly - r * 0.26}" r="${r * 0.18}" fill="${WHITE}"/>`
const cheeks = (dx, y) =>
  `<ellipse cx="${-dx}" cy="${y}" rx="7" ry="4.5" fill="#FB7FB0" opacity="0.7"/><ellipse cx="${dx}" cy="${y}" rx="7" ry="4.5" fill="#FB7FB0" opacity="0.7"/>`
const grin = (x, y, w = 16) =>
  `<path d="M${x - w / 2} ${y} Q${x} ${y + w * 0.75} ${x + w / 2} ${y} Z" fill="${INK}"/>` +
  `<path d="M${x - w / 4} ${y + w * 0.33} Q${x} ${y + w * 0.6} ${x + w / 4} ${y + w * 0.33}" fill="#FB7185"/>`
const foot = (x, y, color) => `<ellipse cx="${x}" cy="${y}" rx="12" ry="7" fill="${color}" ${L} stroke-width="3.5"/>`
const arm = (d, color) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="12" stroke-linecap="round"/>` +
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`
const shadow = (rx = 40) => `<ellipse cx="0" cy="2" rx="${rx}" ry="7" fill="#000" opacity="0.28"/>`

/** main session: a teal blob with a headset, shouting the plan through a megaphone. */
export function main() {
  const c = COLORS.main
  return `<g>
    ${shadow(42)}
    ${foot(-16, -4, c)}${foot(16, -4, c)}
    ${arm('M-34 -48 C-52 -44 -56 -30 -50 -20', c)}
    <path d="M-36 -8 C-46 -40 -40 -92 0 -96 C40 -92 46 -40 36 -8 C24 0 -24 0 -36 -8 Z" fill="${c}" ${L}/>
    <ellipse cx="0" cy="-30" rx="22" ry="18" fill="${BELLY}"/>
    <text x="0" y="-22" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="20" font-weight="900" fill="${INK}">◆</text>
    ${eye(-13, -64, 9)}${eye(13, -64, 9)}
    ${cheeks(26, -50)}${grin(0, -50, 14)}
    <path d="M-40 -66 C-40 -112 40 -112 40 -66" fill="none" ${L} stroke-width="5"/>
    <rect x="-46" y="-74" width="12" height="20" rx="5" fill="#334155" ${L} stroke-width="3"/>
    <rect x="34" y="-74" width="12" height="20" rx="5" fill="#334155" ${L} stroke-width="3"/>
    <path d="M-40 -58 C-40 -40 -26 -40 -16 -42" fill="none" ${L} stroke-width="3"/><circle cx="-14" cy="-42" r="4" fill="#334155" ${L} stroke-width="2.5"/>
    ${arm('M34 -48 C50 -54 56 -64 60 -70', c)}
    <g transform="translate(62 -74) rotate(-22)">
      <path d="M0 -8 L34 -22 L34 22 L0 8 Z" fill="#F8FAFC" ${L} stroke-width="3.5"/>
      <rect x="-8" y="-8" width="10" height="16" rx="3" fill="#EF4444" ${L} stroke-width="3"/>
      <path d="M44 -20 l12 -8 M46 0 h14 M44 20 l12 8" stroke="${c}" stroke-width="4" stroke-linecap="round"/>
    </g>
  </g>`
}

/** scout: a small cyan one-eyed blob, sitting with its legs dangling, peering through a spyglass. */
export function scout({ seated = true } = {}) {
  const c = COLORS.scout
  const legs = seated
    ? `<path d="M-12 -4 C-14 10 -10 18 -14 26" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round"/>
       <path d="M-12 -4 C-14 10 -10 18 -14 26" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round"/>
       <path d="M12 -4 C14 12 18 18 16 28" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round"/>
       <path d="M12 -4 C14 12 18 18 16 28" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round"/>
       ${foot(-16, 30, c)}${foot(18, 32, c)}`
    : `${shadow(34)}${foot(-13, -4, c)}${foot(13, -4, c)}`
  return `<g>
    ${legs}
    <path d="M-20 -58 L-28 -82 L-8 -64 Z M20 -58 L28 -82 L8 -64 Z" fill="${c}" ${L} stroke-width="3.5"/>
    <circle cx="0" cy="-34" r="34" fill="${c}" ${L}/>
    <ellipse cx="0" cy="-18" rx="18" ry="11" fill="${BELLY}"/>
    ${eye(0, -42, 15, [4, -1])}
    <path d="M-8 -16 Q0 -10 8 -16" fill="none" ${L} stroke-width="3.5"/>
    ${arm('M-30 -26 C-42 -22 -44 -10 -38 -4', c)}
    ${arm('M28 -30 C38 -40 44 -48 50 -54', c)}
    <g transform="translate(46 -56) rotate(-24)">
      <rect x="0" y="-7" width="26" height="14" rx="4" fill="#D4A373" ${L} stroke-width="3"/>
      <rect x="24" y="-10" width="22" height="20" rx="4" fill="#B08968" ${L} stroke-width="3"/>
      <ellipse cx="47" cy="0" rx="4" ry="10" fill="#C7F9FF" ${L} stroke-width="3"/>
    </g>
  </g>`
}

/** builder: a square lime monster with a big grin and a wrench raised for the next bolt. */
export function builder() {
  const c = COLORS.builder
  return `<g>
    ${shadow(44)}
    ${foot(-18, -4, c)}${foot(18, -4, c)}
    <path d="M-30 -96 L-36 -112 L-20 -100 Z M30 -96 L36 -112 L20 -100 Z" fill="${c}" ${L} stroke-width="3.5"/>
    <rect x="-40" y="-100" width="80" height="94" rx="20" fill="${c}" ${L}/>
    <rect x="-40" y="-38" width="80" height="12" fill="#92400E" ${L} stroke-width="3"/>
    <rect x="-12" y="-40" width="24" height="16" rx="3" fill="#FBBF24" ${L} stroke-width="3"/>
    ${eye(-15, -74, 10)}${eye(15, -74, 10)}
    <path d="M-16 -56 Q0 -42 16 -56 Z" fill="${WHITE}" ${L} stroke-width="3.5"/>
    <path d="M-6 -55 v5 M6 -55 v5" stroke="${INK}" stroke-width="2.5"/>
    <path d="M30 -104 q4 -8 8 0 q0 6 -4 7 q-4 -1 -4 -7 Z" fill="#7DD3FC" ${L} stroke-width="2"/>
    ${arm('M-38 -56 C-54 -52 -58 -36 -52 -26', c)}
    ${arm('M38 -60 C54 -66 60 -84 58 -96', c)}
    <g transform="translate(58 -100) rotate(28)">
      <rect x="-5" y="0" width="10" height="44" rx="4" fill="#CBD5E1" ${L} stroke-width="3"/>
      <path d="M-14 -2 A15 15 0 1 1 14 -2 L7 -2 L7 -14 L-7 -14 L-7 -2 Z" fill="#CBD5E1" ${L} stroke-width="3"/>
    </g>
  </g>`
}

/** architect: a tall pink thinker in a beret with a drafting compass and a lightbulb idea. */
export function architect() {
  const c = COLORS.architect
  return `<g>
    ${shadow(40)}
    ${foot(-15, -4, c)}${foot(15, -4, c)}
    <path d="M-34 -10 C-46 -60 -34 -132 0 -136 C34 -132 46 -60 34 -10 C22 0 -22 0 -34 -10 Z" fill="${c}" ${L}/>
    <ellipse cx="0" cy="-40" rx="20" ry="22" fill="${BELLY}"/>
    <path d="M-30 -126 C-30 -150 26 -154 32 -130 C20 -122 -18 -120 -30 -126 Z" fill="#6D28D9" ${L} stroke-width="3.5"/>
    <circle cx="2" cy="-148" r="5" fill="#6D28D9" ${L} stroke-width="3"/>
    ${eye(-12, -100, 9, [0, -2])}${eye(12, -100, 9, [0, -2])}
    ${cheeks(24, -84)}
    <path d="M-6 -82 Q0 -78 6 -82" fill="none" ${L} stroke-width="3.5"/>
    ${arm('M30 -74 C44 -72 46 -88 36 -96', c)}
    ${arm('M-32 -66 C-50 -62 -56 -50 -58 -40', c)}
    <g transform="translate(-60 -40)">
      <circle cx="0" cy="-2" r="5" fill="#94A3B8" ${L} stroke-width="2.5"/>
      <path d="M-2 2 L-18 44 M2 2 L16 44" ${L} stroke-width="4"/>
      <path d="M-2 2 L-18 44 M2 2 L16 44" stroke="#CBD5E1" stroke-width="1.5" stroke-linecap="round"/>
    </g>
    <g transform="translate(46 -170)">
      <path d="M-12 4 C-20 -12 -10 -26 0 -26 C10 -26 20 -12 12 4 L8 12 L-8 12 Z" fill="#FDE68A" ${L} stroke-width="3"/>
      <rect x="-8" y="12" width="16" height="9" rx="2" fill="#94A3B8" ${L} stroke-width="3"/>
      <path d="M-22 -26 l-6 -6 M22 -26 l6 -6 M0 -34 v-8 M-30 -6 h-8 M30 -6 h8" stroke="#FDE68A" stroke-width="3" stroke-linecap="round"/>
    </g>
  </g>`
}

/** reviewer: a round amber monster squinting through a magnifying glass that makes one eye huge. */
export function reviewer() {
  const c = COLORS.reviewer
  return `<g>
    ${shadow(42)}
    ${foot(-16, -4, c)}${foot(16, -4, c)}
    <circle cx="0" cy="-48" r="44" fill="${c}" ${L}/>
    <path d="M-26 -84 C-30 -100 -18 -104 -14 -90 M8 -92 C10 -106 24 -104 20 -88" fill="none" ${L} stroke-width="3.5"/>
    <ellipse cx="0" cy="-30" rx="22" ry="14" fill="${BELLY}"/>
    ${eye(-16, -58, 9, [-2, 0])}
    <path d="M-10 -32 h18" ${L} stroke-width="3.5"/>
    <path d="M-30 -74 l14 4" ${L} stroke-width="3.5"/>
    ${arm('M-40 -40 C-54 -36 -56 -22 -48 -14', c)}
    ${arm('M38 -36 C50 -36 54 -46 50 -56', c)}
    <g transform="translate(16 -60)">
      <path d="M22 18 L44 42" stroke="${INK}" stroke-width="12" stroke-linecap="round"/>
      <path d="M22 18 L44 42" stroke="#92400E" stroke-width="6" stroke-linecap="round"/>
      <circle cx="0" cy="0" r="24" fill="#C7F9FF" opacity="0.75" ${L}/>
      ${eye(0, 0, 15, [-3, 0])}
      <path d="M-14 -10 a18 18 0 0 1 10 -8" fill="none" stroke="${WHITE}" stroke-width="3" stroke-linecap="round" opacity="0.8"/>
    </g>
  </g>`
}

export const CAST = { main, scout, builder, architect, reviewer }
