import { useMemo, useState } from "react";
import { Download, ExternalLink, Info, Megaphone } from "lucide-react";
import type { FacebookAdsResult } from "@/lib/api";
import { downloadRowsCsv } from "@/lib/tableCsv";
import { titleFromPath } from "../pageTitle";
import { PlatformTotalStrip } from "./PlatformTotalStrip";

const SITE_ORIGIN = "https://www.essentiallysports.com";
const int = (n: number) => Math.round(n).toLocaleString("en-US");

/** Facebook total with organic traffic and paid ads shown as separate parts. */
export function FacebookTotalStrip({
  organicSessions,
  ads,
  loading,
}: {
  organicSessions: number;
  ads: FacebookAdsResult | null;
  loading?: boolean;
}) {
  return (
    <PlatformTotalStrip
      title="Facebook total incl. paid ads"
      loading={loading && !ads}
      segments={[
        { label: "Organic (pages + referrals)", value: organicSessions, color: "bg-blue-600" },
        { label: "Paid ads", value: ads?.sessions ?? 0, color: "bg-sky-400" },
      ]}
    />
  );
}

/**
 * Facebook paid ads, deliberately NOT in the Facebook tab's figures above it —
 * the API re-tags them facebook-ads at sync so no platform filter counts them.
 */
export function FacebookAdsSection({
  ads,
  loading,
  startDate,
  endDate,
}: {
  ads: FacebookAdsResult | null;
  loading?: boolean;
  startDate: string;
  endDate: string;
}) {
  const [showAllPages, setShowAllPages] = useState(false);
  const maxDaily = useMemo(() => Math.max(1, ...(ads?.daily ?? []).map((d) => d.sessions)), [ads]);
  const pages = ads ? (showAllPages ? ads.pages : ads.pages.slice(0, 5)) : [];
  const viewsPartial = !!ads && (!ads.viewsFrom || ads.viewsFrom > startDate) && ads.sessions > 0;

  const exportCsv = () => {
    if (!ads) return;
    downloadRowsCsv(
      ["Campaign", "Sessions"],
      ads.campaigns.map((c) => [c.name, c.sessions]),
      `facebook-paid-ads-${startDate}-to-${endDate}.csv`,
    );
  };

  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 overflow-hidden">
      <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex flex-wrap items-start justify-between gap-3 bg-gray-50/50 dark:bg-gray-900/50">
        <div className="flex items-start gap-2 min-w-0">
          <div className="hidden sm:block p-1.5 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 shadow-sm">
            <Megaphone className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800 dark:text-gray-100 text-sm">
              Paid ads <span className="font-normal text-gray-500">(Facebook)</span>
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 max-w-2xl">
              Meta ad campaigns tagged facebook / social or paid-traffic, running since 24 Nov 2026. Tracked
              separately and <span className="font-semibold">not included</span> in the Facebook sessions, tables
              and landing pages above, which are organic pages and referrals only.
            </p>
          </div>
        </div>
        <button
          onClick={exportCsv}
          disabled={!ads?.campaigns.length}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" /> CSV
        </button>
      </div>

      {!ads ? (
        <div className="p-8 text-center text-xs text-gray-400">
          {loading ? "Loading…" : "Couldn't load paid ad traffic."}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 p-4">
          <div className="min-w-0">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">Sessions</div>
                <div className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{int(ads.sessions)}</div>
              </div>
              <div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">Views</div>
                <div className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{int(ads.views)}</div>
              </div>
            </div>
            {viewsPartial && (
              <div className="mt-1 flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400">
                <Info className="w-3 h-3 shrink-0" />
                {ads.viewsFrom ? `Views counted from ${ads.viewsFrom} only.` : "Views not synced yet."}
              </div>
            )}
            {ads.daily.length > 0 && (
              <div className="mt-3">
                <div className="flex items-end gap-0.5 h-16">
                  {ads.daily.map((d) => (
                    <div key={d.date} className="flex-1 min-w-0 flex items-end h-full" title={`${d.date}: ${int(d.sessions)} sessions`}>
                      <div
                        className="w-full rounded-t bg-sky-400 opacity-80 hover:opacity-100"
                        style={{ height: `${Math.max(3, (d.sessions / maxDaily) * 100)}%` }}
                      />
                    </div>
                  ))}
                </div>
                <div className="flex justify-between text-[10px] text-gray-400 mt-1">
                  <span>{ads.daily[0].date}</span>
                  <span>{ads.daily[ads.daily.length - 1].date}</span>
                </div>
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1">By campaign</div>
            <table className="w-full text-xs">
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {ads.campaigns.slice(0, 10).map((c) => (
                  <tr key={c.name}>
                    <td className="py-1 pr-2 max-w-0 w-full truncate text-gray-700 dark:text-gray-200" title={c.name}>{c.name}</td>
                    <td className="py-1 text-right tabular-nums text-gray-600 dark:text-gray-400">{int(c.sessions)}</td>
                    <td className="py-1 pl-2 text-right tabular-nums text-gray-400 w-12">
                      {ads.sessions ? ((c.sessions / ads.sessions) * 100).toFixed(0) : 0}%
                    </td>
                  </tr>
                ))}
                {!ads.campaigns.length && (
                  <tr><td className="py-3 text-center text-gray-400">No paid ad sessions in this range.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1">Landing pages</div>
            {pages.length ? (
              <table className="w-full text-xs">
                <thead className="text-[10px] text-gray-400">
                  <tr>
                    <th className="text-left font-medium pb-1">Page</th>
                    <th className="text-right font-medium pb-1">Sessions</th>
                    <th className="text-right font-medium pb-1 pl-2">Views</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {pages.map((p) => (
                    <tr key={p.page_path}>
                      <td className="py-1 pr-2 max-w-0 w-full">
                        <a
                          href={`${SITE_ORIGIN}${p.page_path}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 min-w-0 text-gray-700 dark:text-gray-200 hover:text-blue-600"
                          title={p.page_path}
                        >
                          <span className="truncate">{titleFromPath(p.page_path)}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 text-gray-300" />
                        </a>
                      </td>
                      <td className="py-1 text-right tabular-nums text-gray-600 dark:text-gray-400">{int(p.sessions)}</td>
                      <td className="py-1 pl-2 text-right tabular-nums text-gray-600 dark:text-gray-400">{int(p.pageviews)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="py-3 text-xs text-gray-400">No landing pages synced for this range.</div>
            )}
            {ads.pages.length > 5 && (
              <button
                onClick={() => setShowAllPages((v) => !v)}
                className="mt-1 text-[11px] font-semibold text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
              >
                {showAllPages ? "Show top 5" : `Show top ${ads.pages.length}`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
