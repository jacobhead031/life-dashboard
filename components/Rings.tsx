// The ring drawings. Dark mode shows full rings, light mode shows arcs rising like a sun:
// both are in the markup and CSS picks one off <html data-theme> (see .only-dark / .only-light).
import type { Rings } from "@/lib/rings";

const AREAS = ["body", "work", "life"] as const;
const pct = (v: number) => `${Math.round(v * 100)}%`;
export const ringLabel = (r: Rings) => `Body ${pct(r.body)}, Work ${pct(r.work)}, Life ${pct(r.life)}`;

/** Three concentric rings. `radii` outermost first. */
function RingSet({ r, cx, cy, radii, width }: { r: Rings; cx: number; cy: number; radii: number[]; width: number }) {
  return (
    <g fill="none" strokeWidth={width} strokeLinecap="round" transform={`rotate(-90 ${cx} ${cy})`}>
      {AREAS.map((a, i) => {
        const c = 2 * Math.PI * radii[i];
        return (
          <g key={a}>
            <circle cx={cx} cy={cy} r={radii[i]} className="ring-track" />
            {r[a] > 0 && <circle cx={cx} cy={cy} r={radii[i]} className={`ring-${a}`} strokeDasharray={`${r[a] * c} ${c}`} />}
          </g>
        );
      })}
    </g>
  );
}

/** Three half-arcs sitting on the line y = base. */
function ArcSet({ r, cx, base, radii, width }: { r: Rings; cx: number; base: number; radii: number[]; width: number }) {
  return (
    <g fill="none" strokeWidth={width}>
      {AREAS.map((a, i) => {
        const d = `M ${cx - radii[i]} ${base} A ${radii[i]} ${radii[i]} 0 0 1 ${cx + radii[i]} ${base}`;
        const len = Math.PI * radii[i];
        return (
          <g key={a}>
            <path d={d} className="ring-track" />
            {r[a] > 0 && <path d={d} className={`ring-${a}`} strokeDasharray={`${r[a] * len} ${len + 10}`} />}
          </g>
        );
      })}
    </g>
  );
}

/** The small one for the week strip. */
export function MiniRings({ r }: { r: Rings }) {
  return (
    <>
      <svg viewBox="0 0 48 48" className="mini-rings only-dark" aria-hidden>
        <RingSet r={r} cx={24} cy={24} radii={[20, 14, 8]} width={5} />
      </svg>
      <svg viewBox="0 0 56 30" className="mini-arcs only-light" aria-hidden>
        <ArcSet r={r} cx={28} base={28} radii={[24, 17, 10]} width={5} />
      </svg>
    </>
  );
}

const ISLANDS = (h: number) => (
  <>
    <path className="isle-near" d={`M0 ${h} C60 ${h - 26} 120 ${h - 30} 190 ${h - 16} C230 ${h - 26} 270 ${h - 22} 320 ${h} Z M40 ${h - 18}l14-34 14 34z M78 ${h - 22}l16-42 16 42z M120 ${h - 22}l13-30 13 30z M156 ${h - 18}l15-38 15 38z M204 ${h - 14}l12-28 12 28z M240 ${h - 12}l13-30 13 30z`} />
    <path className="isle-far" d={`M1010 ${h} C1060 ${h - 26} 1120 ${h - 30} 1200 ${h - 18} L1200 ${h} Z M1060 ${h - 18}l12-30 12 30z M1096 ${h - 22}l15-38 15 38z M1138 ${h - 22}l13-32 13 32z M1170 ${h - 18}l14-36 14 36z`} />
  </>
);

/** The coast behind the Today headline: dusk with rings in dark mode, sunrise with arcs in light. */
export function Scene({ r }: { r: Rings }) {
  const label = ringLabel(r);
  return (
    <>
      <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMax slice" className="scene only-dark" role="img" aria-label={`Dusk over the Maine coast. ${label}`}>
        <defs>
          <linearGradient id="sky-dusk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#131E33" /><stop offset="0.6" stopColor="#3D3A5E" /><stop offset="0.9" stopColor="#B9674D" /><stop offset="1" stopColor="#E9A552" />
          </linearGradient>
          <linearGradient id="sea-dusk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#6E4648" /><stop offset="1" stopColor="#121A28" />
          </linearGradient>
        </defs>
        <rect width="1200" height="312" fill="url(#sky-dusk)" />
        <rect y="310" width="1200" height="90" fill="url(#sea-dusk)" />
        <g strokeWidth="3" strokeLinecap="round" opacity="0.75">
          <path d="M836 326h128" className="ring-body" /><path d="M856 342h88" className="ring-work" /><path d="M872 358h56" className="ring-life" />
        </g>
        {ISLANDS(312)}
        <RingSet r={r} cx={900} cy={164} radii={[112, 88, 64]} width={18} />
      </svg>
      <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMax slice" className="scene only-light" role="img" aria-label={`Sunrise over the Maine coast. ${label}`}>
        <defs>
          <linearGradient id="sky-dawn" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#B7D3EE" /><stop offset="0.6" stopColor="#F3D9CB" /><stop offset="1" stopColor="#FFC78A" />
          </linearGradient>
          <linearGradient id="sea-dawn" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#8FB0C9" /><stop offset="1" stopColor="#4F7496" />
          </linearGradient>
        </defs>
        <rect width="1200" height="312" fill="url(#sky-dawn)" />
        <ArcSet r={r} cx={600} base={310} radii={[232, 196, 160]} width={24} />
        <circle cx="600" cy="310" r="120" fill="#FFF1D6" />
        <rect y="310" width="1200" height="90" fill="url(#sea-dawn)" />
        <path d="M520 328h160M548 346h104M500 364h200M566 382h68" stroke="#FFF1D6" strokeWidth="3" strokeLinecap="round" opacity="0.8" />
        {ISLANDS(312)}
      </svg>
    </>
  );
}
