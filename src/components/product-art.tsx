/** Simple line drawing per category, used when a product has no photo yet (DEMO catalogue). */
export function ProductArt({ category, className, tone = "#7c2d12" }: { category: string; className?: string; tone?: string }) {
  const p: Record<string, React.ReactNode> = {
    sofas: <><rect x="10" y="30" width="80" height="26" rx="6" /><rect x="6" y="38" width="12" height="24" rx="4" /><rect x="82" y="38" width="12" height="24" rx="4" /><path d="M16 62v8M84 62v8" /></>,
    beds: <><rect x="8" y="22" width="16" height="44" rx="2" /><rect x="22" y="44" width="72" height="16" rx="2" /><path d="M24 60v10M92 60v10" /><rect x="26" y="38" width="16" height="8" rx="3" /></>,
    wardrobes: <><rect x="22" y="10" width="56" height="64" rx="2" /><path d="M50 10v64M44 40v6M56 40v6" /></>,
    dining: <><rect x="14" y="34" width="72" height="6" rx="2" /><path d="M22 40v30M78 40v30" /><path d="M6 46v24M6 56h10M94 46v24M94 56h-10" /></>,
    "office-chairs": <><rect x="34" y="12" width="32" height="30" rx="8" /><rect x="30" y="44" width="40" height="8" rx="3" /><path d="M50 52v12M34 72l16-8 16 8" /></>,
    mattresses: <><rect x="10" y="34" width="80" height="20" rx="6" /><path d="M10 44h80" strokeDasharray="4 4" /></>,
    decor: <><path d="M40 70h20M50 70V36" /><path d="M34 36l8-22h16l8 22z" /></>,
    custom: <><path d="M20 66l40-40 12 12-40 40H20z" /><path d="M64 22l6-6 12 12-6 6" /></>,
  };
  return (
    <svg viewBox="0 0 100 80" className={className} role="img" aria-label={`${category} illustration`} fill="none" stroke={tone} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <rect width="100" height="80" fill="#f5f0eb" stroke="none" />
      {p[category] ?? p.custom}
    </svg>
  );
}
