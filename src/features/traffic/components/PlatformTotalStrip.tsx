export interface TotalSegment {
  label: string;
  value: number;
  /** Tailwind background class for the swatch and bar slice. */
  color: string;
}

const int = (n: number) => Math.round(n).toLocaleString("en-US");

/**
 * A platform total that is never shown without its parts. Used where the tab
 * adds traffic from outside the platform's GA4 sources (Reddit's estimated
 * direct, Facebook's ads), so the combined figure always carries its split.
 */
export function PlatformTotalStrip({
  title,
  segments,
  loading,
}: {
  title: string;
  segments: TotalSegment[];
  loading?: boolean;
}) {
  const total = segments.reduce((t, s) => t + Math.round(s.value), 0);
  const share = (v: number) => (total > 0 ? (Math.round(v) / total) * 100 : 0);

  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 shadow-sm p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {title}
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
            {loading ? "…" : int(total)}
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
          {segments.map((s) => (
            <div key={s.label} className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-sm ${s.color}`} />
              <span className="text-gray-600 dark:text-gray-300">{s.label}</span>
              <span className="font-semibold text-gray-900 dark:text-white tabular-nums">{int(s.value)}</span>
              <span className="text-gray-400 tabular-nums">{share(s.value).toFixed(1)}%</span>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
        {segments.map((s) => (
          <div
            key={s.label}
            className={s.color}
            // Kept visible at tiny shares so a slice never disappears entirely.
            style={{ width: Math.round(s.value) > 0 ? `max(${share(s.value)}%, 3px)` : 0 }}
          />
        ))}
      </div>
    </div>
  );
}
