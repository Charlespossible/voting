// A thumbprint drawn from nested ridges: loops at the core, opening into arches below.
const ridges = Array.from({ length: 9 }, (_, i) => {
  const r = 2 + i * 3.1;
  const sway = Math.sin(i * 1.7) * 1.2;
  const top = 34 - r * 1.15;
  const foot = 44 + r * 0.95;
  return `M${32 - r} ${foot} C${32 - r - 1.5} ${40 - r * 0.2}, ${32 - r * 1.05 + sway} ${top}, ${32 + sway} ${top} S${32 + r + 1.5} ${40 - r * 0.2}, ${32 + r} ${foot}`;
});
const gaps = ['60', '19 2 40', '31 2.5 50', '14 2 38 2 60', '44 3 80', '22 2 52 2 80', '70 2.5 90', '35 2 61 3 90', '90 3 90'];

export function Thumbprint({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 80" className={`text-ink ${className}`} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <clipPath id="thumb"><ellipse cx="32" cy="40" rx="27" ry="36" /></clipPath>
      <g clipPath="url(#thumb)">
        {ridges.map((d, i) => <path key={d} d={d} strokeDasharray={gaps[i]} />)}
        {[0, 1, 2, 3].map((i) => <path key={i} d={`M4 ${64 + i * 4} Q32 ${54 + i * 4.6} 60 ${64 + i * 4}`} strokeDasharray={`${17 + i * 9} 2 60`} />)}
      </g>
    </svg>
  );
}
