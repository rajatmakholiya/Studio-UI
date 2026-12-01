import { useMemo, useState } from "react";
import { Download, ExternalLink, Info, Link2 } from "lucide-react";
import type { RedditDirectResult } from "@/lib/api";
import { downloadRowsCsv } from "@/lib/tableCsv";
import { titleFromPath } from "../pageTitle";
import { PlatformTotalStrip } from "./PlatformTotalStrip";

const SITE_ORIGIN = "https://www.essentiallysports.com";

const int = (n: number) => Math.round(n).toLocaleString("en-US");
// Per-article estimates are usually well under 1, so a fixed integer would show
// a column of zeros; one decimal keeps them comparable.
const est = (n: number) =>
  n >= 100 ? int(n) : n.toLocaleString("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function coverageGap(data: RedditDirectResult | null, startDate: string, endDate: string) {
  if (!data) return null;
  const { from, through } = data.coverage;
  if (!from || !through) return "No direct-traffic data has been synced yet.";
  if (startDate < from) return `Direct estimate starts ${from}; earlier days in this range are not counted.`;
  if (endDate > through) return `Direct estimate is synced through ${through}.`;
  return null;
}

/** Reddit total split into GA4-attributed sessions and the estimated direct share. */
export function RedditTotalStrip({
  ga4Sessions,
  data,
  loading,
}: {
  ga4Sessions: number;
  data: RedditDirectResult | null;
  loading?: boolean;
}) {
  return (
    <PlatformTotalStrip
      title="Reddit total incl. estimated direct"
      loading={loading && !data}
      segments={[
        { label: "GA4 Reddit sessions", value: ga4Sessions, color: "bg-orange-500" },
        {
          label: `Est. direct (1 per ${data?.ratio ?? 200})`,
          value: data ? Math.round(data.totals.estimated) : 0,
          color: "bg-amber-300 dark:bg-amber-200",
        },
      ]}
    />
  );
}

export function RedditDirectSection({
  data,
  loading,
  startDate,
  endDate,
}: {
  data: RedditDirectResult | null;
  loading?: boolean;
  startDate: string;
  endDate: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const pages = data?.pages ?? [];
  const visible = showAll ? pages : pages.slice(0, 25);
  const maxDaily = useMemo(
    () => Math.max(1, ...(data?.daily ?? []).map((d) => d.estimated)),
    [data],
  );
  const gap = coverageGap(data, startDate, endDate);
  const ratio = data?.ratio ?? 200;

  const exportCsv = () => {
    if (!data) return;
    downloadRowsCsv(
      ["Section", "Mapped Page", "Page Path", "Days with Reddit traffic", "Reddit Sessions", "Direct Sessions", "Direct Pageviews", `Est. Reddit Direct (1 per ${ratio})`],
      data.pages.map((r) => [
        r.section,
        r.pageName ?? "",
        r.page_path,
        r.days,
        r.redditSessions,
        r.directSessions,
        r.directPageviews,
        r.estimated.toFixed(2),
      ]),
      `reddit-direct-${startDate}-to-${endDate}.csv`,
    );
  };

  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 flex flex-col overflow-hidden">
      <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex flex-wrap items-start justify-between gap-3 bg-gray-50/50 dark:bg-gray-900/50">
        <div className="flex items-start gap-2 min-w-0">
          <div className="hidden sm:block p-1.5 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
            <Link2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800 dark:text-gray-100 text-sm">
              Direct Traffic <span className="font-normal text-gray-500">(estimated)</span>
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 max-w-2xl">
              Links in Reddit comments and sub-threads often reach us with no referrer, so GA4 records them as
              Direct. For every article that got Reddit traffic on a day, each {ratio} direct sessions it got that
              day count as 1 Reddit visit. Homepage excluded.
            </p>
          </div>
        </div>
        <button
          onClick={exportCsv}
          disabled={!pages.length}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" /> CSV
        </button>
      </div>

      {gap && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
          <Info className="w-3.5 h-3.5 shrink-0" /> {gap}
        </div>
      )}

      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3 p-4">
        {[
          { label: "Promoted articles", value: data ? int(data.totals.pages) : "–", hint: "had Reddit traffic in range" },
          { label: "Reddit sessions on them", value: data ? int(data.totals.redditSessions) : "–", hint: "GA4, landing page" },
          { label: "Direct sessions on them", value: data ? int(data.totals.directSessions) : "–", hint: "same days only" },
          { label: "Est. Reddit direct", value: data ? int(data.totals.estimated) : "–", hint: `direct ÷ ${ratio}`, accent: true },
        ].map((k) => (
          <div
            key={k.label}
            className={`min-w-0 rounded-lg border p-3 ${k.accent
              ? "border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-900/10"
              : "border-gray-100 dark:border-gray-800"}`}
          >
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{k.label}</div>
            <div className="text-base sm:text-lg font-bold text-gray-900 dark:text-white tabular-nums break-all">{loading && !data ? "…" : k.value}</div>
            <div className="text-[10px] text-gray-400">{k.hint}</div>
          </div>
        ))}
      </div>

      {!!data?.daily.length && (
        <div className="px-4 pb-4">
          <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-2">Est. Reddit direct by day</div>
          <div className="flex items-end gap-1 h-20">
            {data.daily.map((d) => (
              <div
                key={d.date}
                className="flex-1 min-w-0 flex flex-col items-center justify-end h-full group relative"
                title={`${d.date}: ${est(d.estimated)} est. (${int(d.directSessions)} direct on ${d.pages} articles)`}
              >
                <div
                  className="w-full max-w-[28px] rounded-t bg-amber-300 dark:bg-amber-400/70 group-hover:bg-amber-400"
                  style={{ height: `${Math.max(2, (d.estimated / maxDaily) * 100)}%` }}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-gray-400 mt-1">
            <span>{data.daily[0].date}</span>
            <span>{data.daily[data.daily.length - 1].date}</span>
          </div>
        </div>
      )}

      <div className="overflow-x-auto max-h-[520px] overflow-y-auto border-t border-gray-100 dark:border-gray-800">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-gray-50 dark:bg-gray-800 text-gray-500 dark:text-gray-400">
            <tr>
              <th className="px-4 py-2 text-left font-semibold">Article</th>
              <th className="px-4 py-2 text-right font-semibold whitespace-nowrap">Reddit sessions</th>
              <th className="px-4 py-2 text-right font-semibold whitespace-nowrap">Direct sessions</th>
              <th className="px-4 py-2 text-right font-semibold whitespace-nowrap">Est. Reddit direct</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {visible.map((r) => (
              <tr key={r.page_path} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                <td className="px-4 py-2 max-w-0 w-full">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="shrink-0 rounded bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 text-[10px] font-semibold text-gray-500">
                      {r.section}
                    </span>
                    <a
                      href={`${SITE_ORIGIN}${r.page_path}`}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate font-medium text-gray-800 dark:text-gray-100 hover:text-orange-600"
                      title={r.page_path}
                    >
                      {r.pageName || titleFromPath(r.page_path)}
                    </a>
                    <ExternalLink className="w-3 h-3 shrink-0 text-gray-300" />
                  </div>
                </td>
                <td className="px-4 py-2 text-right text-gray-600 dark:text-gray-400 tabular-nums">{int(r.redditSessions)}</td>
                <td className="px-4 py-2 text-right text-gray-600 dark:text-gray-400 tabular-nums">{int(r.directSessions)}</td>
                <td className="px-4 py-2 text-right font-semibold text-amber-700 dark:text-amber-400 tabular-nums">{est(r.estimated)}</td>
              </tr>
            ))}
            {!visible.length && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-gray-400">
                  {loading ? "Loading…" : "No Reddit-promoted articles in this range."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pages.length > 25 && (
        <button
          onClick={() => setShowAll((v) => !v)}
          className="py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 border-t border-gray-100 dark:border-gray-800"
        >
          {showAll ? "Show top 25" : `Show all ${pages.length} articles`}
        </button>
      )}
    </div>
  );
}
