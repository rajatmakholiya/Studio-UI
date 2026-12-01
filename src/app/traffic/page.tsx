"use client";

import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { useRole } from "@/hooks/useRole";
import {
  MousePointer2,
  Users,
  Eye,
  Activity,
  RefreshCcw,
  Calendar,
  ChevronRight,
  X,
  Database,
  UserCheck,
  Settings,
  ArrowLeft,
  Trash2,
  Pencil,
  Check,
  Plus,
  UploadCloud,
  Loader2,
  LayoutList,
  Briefcase,
  Search,
  Download,
  Link2,
  GitCompareArrows,
  Filter
} from "lucide-react";

import { StatCard } from "@/components/ui/StatCard";
import { Headlines } from "@/components/ui/Headlines";
import { cn } from "@/lib/utils";
import { CountryStats } from "@/components/ui/CountryStats";
import { TrafficChart } from "@/features/traffic/components/TrafficChart";
import { TrafficTable } from "@/features/traffic/components/TrafficTable";
import { TopPagesTable } from "@/features/traffic/components/TopPagesTable";
// Reddit direct-traffic estimate (direct sessions ÷ 200) is paused — the method didn't hold up. Re-enable here, in useTrafficData and in the 7 PM sync.
// import { RedditDirectSection, RedditTotalStrip } from "@/features/traffic/components/RedditDirectPanel";
import { FacebookAdsSection, FacebookTotalStrip } from "@/features/traffic/components/FacebookAdsPanel";
import { TrafficSummaryTable } from "@/features/traffic/components/TrafficSummaryTable";
import { PathMappingsPanel } from "@/features/traffic/components/PathMappingsPanel";
import { CompareView } from "@/features/traffic/components/CompareView";
import { useTrafficData } from "@/features/traffic/hooks/useTrafficData";
import { parseTrackingLink } from "@/lib/page-mapping-match";
import { downloadMappingsCsv } from "@/features/traffic/mappingCsv";
import {
  fetchPageMappings,
  createPageMapping,
  deletePageMapping,
  deleteAllPageMappings,
  updatePageMapping,
  batchUpdatePageMappingTeam,
  importPageMappingsCSV,
  importLegacyDataCSV,
} from "@/lib/api";
import { MappingEntry } from "@/data/page-mapping";
import {
  DEFAULT_PLATFORM_KEY,
  PLATFORM_LABEL_OPTIONS,
  TRAFFIC_PLATFORMS,
  platformKeyFromLabel,
  platformKeyFromSource,
  platformKeysForMapping,
  platformLabel,
  type TrafficPlatformKey,
} from "@/lib/traffic-platforms";

interface MappingWithId extends MappingEntry {
  id?: number;
}

// Sentinel for the team dropdown — an empty value already means "no filter",
// so rows with no team need a distinct token.
const TEAM_UNASSIGNED = "__unassigned__";

const filterSelectClass =
  "max-w-[200px] truncate rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent py-1.5 pl-2.5 pr-7 text-xs font-medium text-gray-700 dark:text-gray-300 focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400";

// utm_campaign is whatever the link carried, so a mangled link can make it a
// whole URL or a pasted query string. A native <select> and its popup size to
// the longest option, so labels are clipped in the middle (keeps both ends
// readable) while the option value stays the full string for filtering.
const CAMPAIGN_LABEL_MAX = 48;
function campaignLabel(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= CAMPAIGN_LABEL_MAX) return flat;
  const head = Math.ceil((CAMPAIGN_LABEL_MAX - 1) * 0.6);
  const tail = CAMPAIGN_LABEL_MAX - 1 - head;
  return `${flat.slice(0, head)}…${flat.slice(-tail)}`;
}

export function MappingsView({ onBack, onMappingsChanged }: { onBack: () => void, onMappingsChanged?: () => void }) {
  const { canAccess } = useRole();
  const isAdmin = canAccess("admin");

  const [mappings, setMappings] = useState<MappingWithId[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"mappings" | "teams" | "paths">("mappings");
  const [searchQuery, setSearchQuery] = useState("");

  const [platformFilter, setPlatformFilter] = useState<TrafficPlatformKey | "">("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [isDeletingAll, setIsDeletingAll] = useState(false);

  // Inline row editing, keyed by the deduped row key (a "row" is all UTM-medium
  // mappings sharing that page and utm_term). Edits cascade to every underlying
  // id so the row's category/team/platform/name stay consistent.
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    category: "",
    team: "",
    platform: "Facebook",
    pageName: "",
    utmTerm: "",
  });

  // New Mapping State
  const [newCategory, setNewCategory] = useState("");
  const [newTeam, setNewTeam] = useState("");
  const [newPlatform, setNewPlatform] = useState("Facebook");
  const [newPageName, setNewPageName] = useState("");
  const [newMediums, setNewMediums] = useState("");
  const [newCampaign, setNewCampaign] = useState("");
  const [newTerm, setNewTerm] = useState("");
  const [newLink, setNewLink] = useState("");
  const newLinkInvalid = newLink.trim() !== "" && !parseTrackingLink(newLink);

  // Fills Platform / Medium / Campaign / Term from a pasted link. Fields the
  // link doesn't carry are cleared, so a normal-post link pasted after an
  // autopost one doesn't keep the old campaign and create the wrong row.
  const applyTrackingLink = (raw: string) => {
    const parsed = parseTrackingLink(raw);
    if (!parsed) return false;
    setNewMediums(parsed.medium);
    setNewCampaign(parsed.campaign ?? "");
    setNewTerm(parsed.term ?? "");
    const platformKey = parsed.source ? platformKeyFromSource(parsed.source) : undefined;
    if (platformKey) setNewPlatform(platformLabel(platformKey));
    return true;
  };

  // Upload States
  const [isUploadingMapping, setIsUploadingMapping] = useState(false);
  const [isUploadingAnalytics, setIsUploadingAnalytics] = useState(false);
  const mappingFileInputRef = useRef<HTMLInputElement>(null);
  const analyticsFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadMappings();
  }, []);

  const loadMappings = async () => {
    setLoading(true);
    try {
      const data = await fetchPageMappings();
      setMappings(data);
      onMappingsChanged?.();
    } catch (error) {
      console.error("Failed to load mappings", error);
    }
    setLoading(false);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPageName || !newMediums) return;

    const mediumsArray = newMediums
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const newEntry: MappingEntry = {
      category: newCategory || "Uncategorized",
      team: newTeam.trim() || null,
      platform: newPlatform,
      pageName: newPageName,
      // Derived from the platform so the row lands on the right tab — there is
      // no utmSource field in this form.
      utmSource: platformKeyFromLabel(newPlatform) ?? DEFAULT_PLATFORM_KEY,
      utmMediums: mediumsArray,
      utmCampaign: newCampaign.trim() || null,
      utmTerm: newTerm.trim() || null,
    };

    try {
      await createPageMapping(newEntry);
      setNewPageName("");
      setNewMediums("");
      setNewTeam("");
      setNewCampaign("");
      setNewTerm("");
      setNewLink("");
      loadMappings();
    } catch (err) {
      console.error("Failed to add mapping", err);
    }
  };

  const handleDelete = async (id?: number) => {
    if (!id) return;
    if (confirm("Are you sure you want to delete this mapping?")) {
      await deletePageMapping(id);
      loadMappings();
    }
  };

  const handleUpdateTeam = async (
    id: number | undefined,
    currentTeam: string | null | undefined,
  ) => {
    if (!id) return;
    const updatedTeam = prompt("Enter new team name:", currentTeam || "");
    if (updatedTeam !== null) {
      try {
        await updatePageMapping(id, { team: updatedTeam.trim() || null });
        loadMappings();
      } catch (err) {
        console.error("Failed to update team", err);
        alert("Failed to update team");
      }
    }
  };

  const handleAssignTeam = async (ids: number | number[], teamName: string) => {
    const idList = Array.isArray(ids) ? ids : [ids];
    try {
      const updated = await batchUpdatePageMappingTeam(idList, teamName);
      setMappings(updated);
      onMappingsChanged?.();
    } catch (err) {
      console.error("Failed to assign team", err);
      alert("Failed to assign team");
    }
  };

  const handleRemoveFromTeam = async (ids: number | number[]) => {
    const idList = Array.isArray(ids) ? ids : [ids];
    if (confirm("Remove this page from the team?")) {
      try {
        const updated = await batchUpdatePageMappingTeam(idList, null);
        setMappings(updated);
        onMappingsChanged?.();
      } catch (err) {
        console.error("Failed to remove from team", err);
        alert("Failed to remove from team");
      }
    }
  };

  const handleMappingFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingMapping(true);
    try {
      const res = await importPageMappingsCSV(file);
      alert(res.message || "Page mappings imported successfully!");
      loadMappings();
    } catch (err: any) {
      console.error(err);
      alert(err.response?.data?.message || "Failed to import mappings");
    } finally {
      setIsUploadingMapping(false);
      if (mappingFileInputRef.current) mappingFileInputRef.current.value = "";
    }
  };

  const handleAnalyticsFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingAnalytics(true);
    try {
      const res = await importLegacyDataCSV(file);
      alert(res.message || "Legacy analytics data imported successfully!");
    } catch (err: any) {
      console.error(err);
      alert(err.response?.data?.message || "Failed to import analytics data");
    } finally {
      setIsUploadingAnalytics(false);
      if (analyticsFileInputRef.current)
        analyticsFileInputRef.current.value = "";
    }
  };

  // Dedupe the flat directory list by pageName. Multiple mapping rows for the
  // same page (one per utmMedium group) are merged into a single row whose
  // UTM Mediums chip list is the union of all rows' mediums.
  //
  // utm_term is part of the key: a page's normal and autoposted rows share the
  // same mediums, so merging them would hide exactly the difference the term
  // column exists to show.
  const dedupedMappings = useMemo(() => {
    const byName = new Map<string, {
      key: string;
      ids: number[];
      category: string;
      team: string | null | undefined;
      platform: string;
      pageName: string;
      utmSource: string;
      utmMediums: string[];
      utmTerm: string | null;
    }>();
    mappings.forEach((m) => {
      const key = `${m.pageName}\u0000${(m.utmTerm || "").trim().toLowerCase()}`;
      const existing = byName.get(key);
      if (existing) {
        if (m.id != null) existing.ids.push(m.id);
        // Merge utm mediums, dedupe
        for (const med of m.utmMediums || []) {
          if (!existing.utmMediums.includes(med)) existing.utmMediums.push(med);
        }
      } else {
        byName.set(key, {
          key,
          ids: m.id != null ? [m.id] : [],
          category: m.category,
          team: m.team,
          platform: m.platform,
          pageName: m.pageName,
          utmSource: m.utmSource,
          utmMediums: [...(m.utmMediums || [])],
          utmTerm: m.utmTerm?.trim() || null,
        });
      }
    });
    return Array.from(byName.values());
  }, [mappings]);

  // The single filter predicate, shared by the table and the CSV export so a
  // download always contains exactly the rows on screen.
  //
  // Platform is resolved through platformKeysForMapping() rather than compared
  // to the `platform` column, so the filter agrees with which tab a row
  // actually resolves on — the table holds rows where the platform label and
  // utmSource disagree.
  const rowMatches = useCallback(
    (m: {
      category?: string;
      team?: string | null;
      platform?: string | null;
      utmSource?: string | null;
      pageName: string;
      utmMediums?: string[];
      utmTerm?: string | null;
    }) => {
      if (platformFilter && !platformKeysForMapping(m).includes(platformFilter)) {
        return false;
      }
      if (categoryFilter && (m.category || "").trim() !== categoryFilter) {
        return false;
      }
      if (teamFilter) {
        const team = m.team?.trim() || "";
        if (teamFilter === TEAM_UNASSIGNED ? team !== "" : team !== teamFilter) {
          return false;
        }
      }

      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return [m.category, m.team, m.platform, m.pageName, m.utmTerm, ...(m.utmMediums || [])]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    },
    [platformFilter, categoryFilter, teamFilter, searchQuery],
  );

  const hasActiveFilters =
    Boolean(platformFilter || categoryFilter || teamFilter) || searchQuery.trim() !== "";

  const clearFilters = () => {
    setPlatformFilter("");
    setCategoryFilter("");
    setTeamFilter("");
    setSearchQuery("");
  };

  const filteredMappings = useMemo(
    () => dedupedMappings.filter(rowMatches),
    [dedupedMappings, rowMatches],
  );

  // Dropdown options come from the data rather than a fixed list, so a category
  // or team that only exists in imported rows is still selectable.
  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    mappings.forEach((m) => {
      const c = (m.category || "").trim();
      if (c) set.add(c);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [mappings]);

  const hasUnassigned = useMemo(
    () => mappings.some((m) => !m.team?.trim()),
    [mappings],
  );

  // Export the raw mapping rows (not the deduped view) so a downloaded file
  // round-trips back through "Upload Page Mappings". Respects the search box
  // and the platform/category/team filters.
  const exportRows = useMemo(() => mappings.filter(rowMatches), [mappings, rowMatches]);

  const handleDownloadCsv = () => downloadMappingsCsv(exportRows);

  // Irreversible and unfiltered — it always clears the whole table, never just
  // the filtered view, so the typed confirmation states the real total.
  const handleDeleteAll = async () => {
    if (mappings.length === 0) return;
    const answer = prompt(
      `This permanently deletes ALL ${mappings.length} page mapping rows.\n` +
        `Traffic tables will fall back to raw UTM mediums until mappings are re-imported.\n\n` +
        `Type DELETE ALL to confirm.`,
    );
    if (answer?.trim().toUpperCase() !== "DELETE ALL") return;

    setIsDeletingAll(true);
    try {
      const res = await deleteAllPageMappings();
      clearFilters();
      await loadMappings();
      alert(`Deleted ${res.deleted} page mappings.`);
    } catch (err) {
      console.error("Failed to delete all mappings", err);
      const message = (err as { response?: { data?: { message?: string } } })
        ?.response?.data?.message;
      alert(message || "Failed to delete all mappings");
    } finally {
      setIsDeletingAll(false);
    }
  };

  const handleDeletePage = async (ids: number[]) => {
    if (ids.length === 0) return;
    const msg = ids.length === 1
      ? 'Are you sure you want to delete this mapping?'
      : `This page has ${ids.length} mapping rows (one per UTM group). Delete all of them?`;
    if (!confirm(msg)) return;
    try {
      await Promise.all(ids.map((id) => deletePageMapping(id)));
      loadMappings();
    } catch (err) {
      console.error('Failed to delete mapping(s)', err);
      alert('Failed to delete mapping(s)');
    }
  };

  const startEdit = (m: {
    key: string;
    pageName: string;
    category: string;
    team: string | null | undefined;
    platform: string;
    utmTerm: string | null;
  }) => {
    setEditingKey(m.key);
    setEditForm({
      category: m.category || "",
      team: m.team || "",
      platform: m.platform || "Facebook",
      pageName: m.pageName || "",
      utmTerm: m.utmTerm || "",
    });
  };

  const cancelEdit = () => setEditingKey(null);

  const handleSaveEdit = async (ids: number[]) => {
    const platformKey = platformKeyFromLabel(editForm.platform);
    const payload = {
      category: editForm.category.trim() || "Uncategorized",
      team: editForm.team.trim() || null,
      platform: editForm.platform,
      pageName: editForm.pageName.trim(),
      utmTerm: editForm.utmTerm.trim() || null,
      // Keep utmSource in step with the platform, otherwise switching a page's
      // platform leaves it resolving on its old tab.
      ...(platformKey ? { utmSource: platformKey } : {}),
    };
    if (!payload.pageName) {
      alert("Page name cannot be empty");
      return;
    }
    try {
      await Promise.all(ids.map((id) => updatePageMapping(id, payload)));
      setEditingKey(null);
      loadMappings();
      onMappingsChanged?.();
    } catch (err) {
      console.error("Failed to update mapping", err);
      alert("Failed to update mapping");
    }
  };

  // Dedupe mappings by pageName within each team group. The page_mappings
  // table can hold multiple rows per pageName (e.g. different utmMediums),
  // but the team assignment UI should show each page once — matching the
  // aggregated traffic table.
  const groupedByTeam = useMemo(() => {
    const grouped: Record<string, { pageName: string; ids: number[]; sample: MappingWithId }[]> = {};
    mappings.forEach((m) => {
      const teamName = m.team?.trim() || "Unassigned";
      if (!grouped[teamName]) grouped[teamName] = [];
      const bucket = grouped[teamName];
      const existing = bucket.find((p) => p.pageName === m.pageName);
      if (existing) {
        if (m.id != null) existing.ids.push(m.id);
      } else {
        bucket.push({
          pageName: m.pageName,
          ids: m.id != null ? [m.id] : [],
          sample: m,
        });
      }
    });
    // Sort each bucket alphabetically by pageName for stable display
    Object.values(grouped).forEach((arr) =>
      arr.sort((a, b) => a.pageName.localeCompare(b.pageName)),
    );
    return grouped;
  }, [mappings]);

  const activeTeams = Object.keys(groupedByTeam)
    .filter((t) => t !== "Unassigned")
    .sort();

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-300 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="p-2 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full transition-colors shadow-sm border border-gray-200 dark:border-gray-700"
          >
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">
              Settings & Mappings
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Configure UTM tracking maps and team assignments.
            </p>
          </div>
        </div>

        <div className="flex items-center bg-gray-100 dark:bg-gray-800 p-1 rounded-lg border border-gray-200 dark:border-gray-700 w-fit">
          <button
            onClick={() => setViewMode("mappings")}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${viewMode === "mappings"
              ? "bg-white dark:bg-gray-900 shadow-sm text-blue-600 dark:text-blue-400"
              : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
              }`}
          >
            <LayoutList className="w-4 h-4" /> Directory
          </button>
          <button
            onClick={() => setViewMode("teams")}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${viewMode === "teams"
              ? "bg-white dark:bg-gray-900 shadow-sm text-indigo-600 dark:text-indigo-400"
              : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
              }`}
          >
            <Users className="w-4 h-4" /> Teams
          </button>
          <button
            onClick={() => setViewMode("paths")}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-bold transition-all ${viewMode === "paths"
              ? "bg-white dark:bg-gray-900 shadow-sm text-orange-600 dark:text-orange-400"
              : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
              }`}
          >
            <Link2 className="w-4 h-4" /> Landing Pages
          </button>
        </div>
      </div>

      {viewMode === "paths" ? (
        <PathMappingsPanel onChanged={onMappingsChanged} />
      ) : viewMode === "mappings" ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-gray-900 p-5 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 flex flex-col">
              <h2 className="text-sm font-bold mb-1 flex items-center gap-2 text-gray-900 dark:text-white">
                <UploadCloud className="w-5 h-5 text-blue-500" /> Upload Page
                Mappings
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 flex-1">
                Import a CSV to bulk-add page mappings, one tracking link per
                row. Columns match Download CSV: category, team, platform,
                pageName, trackingLink, pageUrl. Platform can be left blank;
                it is read from the link.
              </p>
              <input
                type="file"
                accept=".csv"
                className="hidden"
                ref={mappingFileInputRef}
                onChange={handleMappingFileUpload}
              />
              <button
                onClick={() => mappingFileInputRef.current?.click()}
                disabled={isUploadingMapping}
                className="flex items-center justify-center gap-2 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-900 dark:text-white px-3.5 py-1.5 rounded-lg text-xs font-bold transition disabled:opacity-50"
              >
                {isUploadingMapping ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UploadCloud className="w-4 h-4" />
                )}
                {isUploadingMapping ? "Uploading..." : "Select Mappings CSV"}
              </button>
            </div>

            <div className="bg-white dark:bg-gray-900 p-5 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 flex flex-col">
              <h2 className="text-sm font-bold mb-1 flex items-center gap-2 text-gray-900 dark:text-white">
                <UploadCloud className="w-5 h-5 text-green-500" /> Upload Legacy
                Analytics
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 flex-1">
                Import raw daily UTM analytics data via CSV to append historical
                traffic figures.
              </p>
              <input
                type="file"
                accept=".csv"
                className="hidden"
                ref={analyticsFileInputRef}
                onChange={handleAnalyticsFileUpload}
              />
              <button
                onClick={() => analyticsFileInputRef.current?.click()}
                disabled={isUploadingAnalytics}
                className="flex items-center justify-center gap-2 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-900 dark:text-white px-3.5 py-1.5 rounded-lg text-xs font-bold transition disabled:opacity-50"
              >
                {isUploadingAnalytics ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UploadCloud className="w-4 h-4" />
                )}
                {isUploadingAnalytics
                  ? "Processing..."
                  : "Select Legacy Data CSV"}
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 p-5 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800">
            <h2 className="text-sm font-bold mb-4 text-gray-900 dark:text-white">
              Add Single Mapping
            </h2>
            <form
              onSubmit={handleAdd}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end"
            >
              <div className="space-y-1 sm:col-span-2 lg:col-span-4">
                <label className="text-xs font-bold uppercase text-gray-500">
                  Tracking Link
                </label>
                <input
                  className={cn(
                    "w-full p-2 text-xs rounded-lg border bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white",
                    newLinkInvalid
                      ? "border-amber-400 dark:border-amber-500/60"
                      : "border-gray-200 dark:border-gray-700",
                  )}
                  value={newLink}
                  onChange={(e) => {
                    setNewLink(e.target.value);
                    applyTrackingLink(e.target.value);
                  }}
                  placeholder="?utm_source=threads&utm_medium=daytonaracingdigest&utm_campaign=threads&utm_term=autopost"
                  spellCheck={false}
                />
                <p
                  className={cn(
                    "text-[11px]",
                    newLinkInvalid ? "text-amber-600 dark:text-amber-400" : "text-gray-400 dark:text-gray-500",
                  )}
                >
                  {newLinkInvalid
                    ? "No utm_medium found. Paste the full link or its ?utm_… part."
                    : "Paste a link or just its UTM part. Platform, Medium, Campaign and Term fill in below."}
                </p>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase text-gray-500">
                  Category
                </label>
                <input
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="e.g. USS"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase text-gray-500">
                  Team
                </label>
                <input
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
                  value={newTeam}
                  onChange={(e) => setNewTeam(e.target.value)}
                  placeholder="e.g. Design Team"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase text-gray-500">
                  Platform
                </label>
                <select
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
                  value={newPlatform}
                  onChange={(e) => setNewPlatform(e.target.value)}
                >
                  {PLATFORM_LABEL_OPTIONS.map((label) => (
                    <option key={label} value={label}>{label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase text-gray-500">
                  Page Name
                </label>
                <input
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
                  value={newPageName}
                  onChange={(e) => setNewPageName(e.target.value)}
                  placeholder="Display Name"
                />
              </div>
              <div className="space-y-1 sm:col-span-2 lg:col-span-2">
                <label className="text-xs font-bold uppercase text-gray-500">
                  UTM Mediums (comma separated)
                </label>
                <input
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
                  value={newMediums}
                  onChange={(e) => {
                    // A link pasted here instead of the box above splits the same way.
                    if (!/utm_/i.test(e.target.value) || !applyTrackingLink(e.target.value)) {
                      setNewMediums(e.target.value);
                    }
                  }}
                  placeholder="uss_page_1, uss_page_2"
                />
              </div>
              <div className="space-y-1">
                <label
                  className="text-xs font-bold uppercase text-gray-500"
                  title="Blank for normal posts. Autoposted links carry one (e.g. threads), and it is what keeps their traffic separate."
                >
                  UTM Campaign
                </label>
                <input
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
                  value={newCampaign}
                  onChange={(e) => setNewCampaign(e.target.value)}
                  placeholder="blank = normal posts"
                />
              </div>
              <div className="space-y-1">
                <label
                  className="text-xs font-bold uppercase text-gray-500"
                  title="Blank for normal posts, autopost for automated posts"
                >
                  UTM Term
                </label>
                <input
                  className="w-full p-2 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white"
                  value={newTerm}
                  onChange={(e) => setNewTerm(e.target.value)}
                  placeholder="e.g. autopost"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end mt-2">
                <button
                  type="submit"
                  className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 rounded-lg text-xs font-bold transition-colors"
                >
                  <Plus className="w-4 h-4" /> Add Mapping
                </button>
              </div>
            </form>
          </div>

          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 overflow-hidden">
            <datalist id="edit-team-options">
              {activeTeams.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <div className="flex flex-col gap-3 px-4 py-2.5 border-b border-gray-200 dark:border-gray-800">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-sm font-semibold">Page Mappings</h2>
                  <span className="text-[11px] text-gray-500 dark:text-gray-400">
                    {hasActiveFilters
                      ? `${filteredMappings.length} of ${dedupedMappings.length} pages`
                      : `${dedupedMappings.length} pages`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative w-full max-w-xs">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search category, team, page, UTM..."
                      className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent py-1.5 pl-9 pr-3 text-xs focus:border-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-400"
                    />
                  </div>
                  {isAdmin && (
                    <>
                      <button
                        onClick={handleDownloadCsv}
                        disabled={exportRows.length === 0}
                        title={
                          hasActiveFilters
                            ? `Download the ${exportRows.length} filtered mapping rows as CSV`
                            : "Download all mapping rows as CSV"
                        }
                        className="flex items-center gap-2 bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-gray-900 dark:text-white px-2.5 py-1.5 rounded-lg text-xs font-medium transition disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" />
                        Download CSV
                      </button>
                      <button
                        onClick={handleDeleteAll}
                        disabled={mappings.length === 0 || isDeletingAll}
                        title="Permanently delete every page mapping"
                        className="flex items-center gap-2 border border-red-200 dark:border-red-900/50 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 px-2.5 py-1.5 rounded-lg text-xs font-medium transition disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        {isDeletingAll ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                        {isDeletingAll ? "Deleting..." : "Delete All"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Filter className="w-3.5 h-3.5 text-gray-400" />
                <select
                  value={platformFilter}
                  onChange={(e) =>
                    setPlatformFilter(e.target.value as TrafficPlatformKey | "")
                  }
                  className={filterSelectClass}
                >
                  <option value="">All platforms</option>
                  {TRAFFIC_PLATFORMS.map((p) => (
                    <option key={p.key} value={p.key}>{p.label}</option>
                  ))}
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className={filterSelectClass}
                >
                  <option value="">All categories</option>
                  {categoryOptions.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={teamFilter}
                  onChange={(e) => setTeamFilter(e.target.value)}
                  className={filterSelectClass}
                >
                  <option value="">All teams</option>
                  {activeTeams.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                  {hasUnassigned && (
                    <option value={TEAM_UNASSIGNED}>Unassigned</option>
                  )}
                </select>
                {hasActiveFilters && (
                  <button
                    onClick={clearFilters}
                    className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900 dark:hover:text-white transition-colors"
                  >
                    <X className="w-3.5 h-3.5" /> Clear
                  </button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left whitespace-nowrap">
                <thead className="bg-gray-50 dark:bg-gray-800/80 text-gray-500 dark:text-gray-400 font-bold uppercase text-[11px] border-b border-gray-200 dark:border-gray-700">
                  <tr>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5">Team</th>
                    <th className="px-4 py-2.5">Platform</th>
                    <th className="px-4 py-2.5">Page Name</th>
                    <th className="px-4 py-2.5">UTM Mediums</th>
                    <th className="px-4 py-2.5">UTM Term</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {loading ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-gray-500"
                      >
                        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-blue-500" />
                        Loading mappings...
                      </td>
                    </tr>
                  ) : dedupedMappings.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-gray-500"
                      >
                        No mappings found. Add one above or upload a CSV.
                      </td>
                    </tr>
                  ) : filteredMappings.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-gray-500"
                      >
                        No mappings match the current filters.
                        <button
                          onClick={clearFilters}
                          className="ml-2 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Clear filters
                        </button>
                      </td>
                    </tr>
                  ) : (
                    filteredMappings.map((m) => {
                      const isEditing = editingKey === m.key;
                      const inputClass =
                        "w-full p-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none";
                      return (
                        <tr
                          key={m.key}
                          className="hover:bg-gray-50 dark:hover:bg-gray-800/50 text-gray-800 dark:text-gray-200 transition-colors"
                        >
                          {isEditing ? (
                            <>
                              <td className="px-4 py-2.5">
                                <input
                                  className={inputClass}
                                  value={editForm.category}
                                  onChange={(e) =>
                                    setEditForm((f) => ({ ...f, category: e.target.value }))
                                  }
                                  placeholder="Category"
                                />
                              </td>
                              <td className="px-4 py-2.5">
                                <input
                                  className={inputClass}
                                  value={editForm.team}
                                  onChange={(e) =>
                                    setEditForm((f) => ({ ...f, team: e.target.value }))
                                  }
                                  list="edit-team-options"
                                  placeholder="Unassigned"
                                />
                              </td>
                              <td className="px-4 py-2.5">
                                <select
                                  className={inputClass}
                                  value={editForm.platform}
                                  onChange={(e) =>
                                    setEditForm((f) => ({ ...f, platform: e.target.value }))
                                  }
                                >
                                  {PLATFORM_LABEL_OPTIONS.map((label) => (
                                    <option key={label} value={label}>{label}</option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-4 py-2.5">
                                <input
                                  className={inputClass}
                                  value={editForm.pageName}
                                  onChange={(e) =>
                                    setEditForm((f) => ({ ...f, pageName: e.target.value }))
                                  }
                                  placeholder="Page Name"
                                />
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex flex-wrap gap-1.5 max-w-md">
                                  {m.utmMediums.map((med) => (
                                    <span
                                      key={med}
                                      title={med}
                                      className="bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded-md text-[11px] font-medium border border-gray-200 dark:border-gray-700 max-w-[220px] truncate inline-block align-middle opacity-60"
                                    >
                                      {med}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <input
                                  className={`${inputClass} min-w-[110px]`}
                                  value={editForm.utmTerm}
                                  onChange={(e) =>
                                    setEditForm((f) => ({ ...f, utmTerm: e.target.value }))
                                  }
                                  placeholder="None"
                                />
                              </td>
                              <td className="px-4 py-2.5 text-right space-x-2">
                                <button
                                  onClick={() => handleSaveEdit(m.ids)}
                                  className="text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20 p-2 rounded-lg transition-colors"
                                  title="Save"
                                >
                                  <Check className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={cancelEdit}
                                  className="text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 p-2 rounded-lg transition-colors"
                                  title="Cancel"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-4 py-2.5 font-bold">{m.category}</td>
                              <td className="px-4 py-2.5">
                                {m.team ? (
                                  <span className="font-semibold text-violet-600 dark:text-violet-400">
                                    {m.team}
                                  </span>
                                ) : (
                                  <span className="text-gray-400 italic">
                                    Unassigned
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-2.5">{m.platform}</td>
                              <td className="px-4 py-2.5 font-bold text-blue-600 dark:text-blue-400">
                                {m.pageName}
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex flex-wrap gap-1.5 max-w-md">
                                  {m.utmMediums.map((med) => (
                                    <span
                                      key={med}
                                      title={med}
                                      className="bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded-md text-[11px] font-medium border border-gray-200 dark:border-gray-700 max-w-[220px] truncate inline-block align-middle"
                                    >
                                      {med}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                {m.utmTerm ? (
                                  <span
                                    title={m.utmTerm}
                                    className="bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-2 py-1 rounded-md text-[11px] font-medium border border-amber-200 dark:border-amber-800 max-w-[160px] truncate inline-block align-middle"
                                  >
                                    {m.utmTerm}
                                  </span>
                                ) : (
                                  <span className="text-gray-400">—</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-right space-x-2">
                                <button
                                  onClick={() => startEdit(m)}
                                  className="text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 p-2 rounded-lg transition-colors"
                                  title="Edit Mapping"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleDeletePage(m.ids)}
                                  className="text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 p-2 rounded-lg transition-colors"
                                  title="Delete Mapping"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-indigo-500" /> Active Teams
              </h2>
              {activeTeams.length === 0 && !loading && (
                <div className="p-8 text-center text-gray-500 border border-gray-200 dark:border-gray-800 border-dashed rounded-xl">
                  No teams created yet. Assign an unassigned page to a team to create one.
                </div>
              )}
              {activeTeams.map((teamName) => (
                <div
                  key={teamName}
                  className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 overflow-hidden"
                >
                  <div className="bg-gray-50 dark:bg-gray-800/50 px-4 py-2.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between">
                    <h3 className="font-bold text-gray-900 dark:text-white text-sm">
                      {teamName}
                    </h3>
                    <span className="bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400 text-[10px] px-2 py-0.5 rounded-full font-bold">
                      {groupedByTeam[teamName].length} Pages
                    </span>
                  </div>
                  <div className="p-4 flex flex-wrap gap-2">
                    {groupedByTeam[teamName].map((page) => (
                      <div
                        key={page.pageName}
                        className="flex items-center gap-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 px-2.5 py-1 rounded-lg text-xs font-medium shadow-sm"
                      >
                        <span className="text-gray-800 dark:text-gray-200">
                          {page.pageName}
                        </span>
                        <button
                          onClick={() => handleRemoveFromTeam(page.ids)}
                          className="text-gray-400 hover:text-red-500 transition-colors p-0.5 rounded-md hover:bg-red-50 dark:hover:bg-red-900/20"
                          title="Remove from Team"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}

                    <div className="relative group">
                      <select
                        onChange={(e) => {
                          if (e.target.value) {
                            const ids = e.target.value.split(",").map(Number).filter((n) => !isNaN(n));
                            if (ids.length) handleAssignTeam(ids, teamName);
                            e.target.value = "";
                          }
                        }}
                        className="appearance-none max-w-[220px] truncate bg-gray-50 dark:bg-gray-800 border border-dashed border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 text-xs font-medium rounded-lg pl-3 pr-8 py-1 outline-none hover:border-indigo-400 dark:hover:border-indigo-500 cursor-pointer transition-colors"
                        defaultValue=""
                      >
                        <option value="" disabled>+ Add Page</option>
                        {groupedByTeam["Unassigned"]?.map((uPage) => (
                          <option key={uPage.pageName} value={uPage.ids.join(",")}>
                            {uPage.pageName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-4">
              <h2 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-gray-400" /> Unassigned Pages
              </h2>
              <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-4">
                {(!groupedByTeam["Unassigned"] || groupedByTeam["Unassigned"].length === 0) ? (
                  <p className="text-xs text-gray-500 text-center py-4">
                    All pages are currently assigned to teams!
                  </p>
                ) : (
                  <div className="space-y-3">
                    {groupedByTeam["Unassigned"].map((page) => (
                      <div
                        key={page.pageName}
                        className="flex flex-col gap-2 p-3 bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-700 rounded-lg"
                      >
                        <span className="font-bold text-xs text-gray-800 dark:text-gray-200">
                          {page.pageName}
                        </span>
                        <div className="flex gap-2">
                          <select
                            onChange={(e) => {
                              if (e.target.value === "NEW_TEAM") {
                                // Prompt once, then apply to every mapping row for this pageName
                                const updatedTeam = prompt("Enter new team name:", "");
                                if (updatedTeam !== null) {
                                  const trimmed = updatedTeam.trim();
                                  if (trimmed) handleAssignTeam(page.ids, trimmed);
                                }
                              } else if (e.target.value) {
                                handleAssignTeam(page.ids, e.target.value);
                              }
                              e.target.value = "";
                            }}
                            className="flex-1 min-w-0 truncate bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 text-xs font-medium rounded-md p-1.5 outline-none"
                            defaultValue=""
                          >
                            <option value="" disabled>Assign to...</option>
                            {activeTeams.map((t) => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                            <option value="NEW_TEAM" className="font-bold text-indigo-600">
                              + Create New Team
                            </option>
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}

export default function WebTrafficPage() {
  const { canAccess } = useRole();
  const [mounted, setMounted] = useState(false);
  const [showMappings, setShowMappings] = useState(false);
  // Compare lives in its own tab so the default overview is untouched by it.
  const [tab, setTab] = useState<"overview" | "compare">("overview");

  const trafficData = useTrafficData();

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div className="flex h-[50vh] flex-col gap-3 items-center justify-center bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm">
        <RefreshCcw className="w-6 h-6 text-indigo-600 animate-spin" />
        <div className="text-gray-500 dark:text-gray-400 font-medium">
          Loading Web Traffic Analytics...
        </div>
      </div>
    );
  }

  if (showMappings) {
    return <MappingsView onBack={() => setShowMappings(false)} onMappingsChanged={() => trafficData.refreshMappings()} />;
  }

  const {
    data,
    rawData,
    countryStats,
    headlines,
    topPages,
    loadingPages,
    // redditDirect,
    // loadingRedditDirect,
    facebookAds,
    loadingFacebookAds,
    loading,
    filters,
    options,
    stats,
    refresh,
    sync,
  } = trafficData;

  return (
    <div className="space-y-4 pb-4 animate-in fade-in duration-300">

      <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-full bg-gray-100 dark:bg-gray-800 p-1 shrink-0">
            {TRAFFIC_PLATFORMS.map((p) => {
              const Icon = p.icon;
              const isActive = filters.platform === p.key;
              return (
                <button
                  key={p.key}
                  onClick={() => filters.setPlatform(p.key)}
                  className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${isActive
                    ? p.activeClass
                    : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                    }`}
                >
                  <Icon size={16} /> <span className="hidden sm:inline">{p.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center rounded-full bg-gray-100 dark:bg-gray-800 p-1 shrink-0">
            {([["overview", "Overview"], ["compare", "Compare"]] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${tab === key
                  ? "bg-white dark:bg-gray-700 shadow-sm text-indigo-600 dark:text-indigo-400"
                  : "text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                  }`}
              >
                {key === "compare" ? <GitCompareArrows size={16} /> : <Activity size={16} />}
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowMappings(true)}
            className="flex items-center gap-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 px-3.5 py-1.5 rounded-full text-xs font-bold text-gray-700 dark:text-gray-200 transition-colors shadow-sm"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden sm:inline">Mappings</span>
          </button>
        </div>

      {tab === "compare" ? (
        <CompareView platform={filters.platform} />
      ) : (
      <>
      <div className="bg-white dark:bg-gray-900 p-3 sm:p-4 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm flex flex-col xl:flex-row gap-4 justify-between items-start xl:items-center">
        <div className="flex flex-row flex-wrap items-center gap-3 w-full xl:w-auto">

          <div className="flex flex-col sm:flex-row items-center bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-1 shadow-sm w-full sm:w-auto">
            <div className="relative w-full sm:w-auto">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              <input
                type="date"
                value={filters.startDate}
                onChange={(e) => filters.setStartDate(e.target.value)}
                className="bg-transparent w-full sm:w-[122px] text-xs pl-8 pr-2 py-1 outline-none text-gray-700 dark:text-gray-200 font-medium cursor-pointer"
              />
            </div>
            <ChevronRight className="hidden sm:block w-4 h-4 text-gray-400 mx-0.5" />
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => filters.setEndDate(e.target.value)}
              className="bg-transparent w-full sm:w-[122px] text-xs px-3 sm:px-2 py-1 outline-none text-gray-700 dark:text-gray-200 font-medium cursor-pointer border-t sm:border-t-0 border-gray-200 dark:border-gray-700 mt-1 sm:mt-0"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto hide-scrollbar">
            {[
              { label: "7 Days", key: "last7Days" },
              { label: "This Month", key: "thisMonth" },
              { label: "2 Weeks", key: "prevWeek" },
              { label: "30 Days", key: "30days" },
            ].map((preset) => (
              <button
                key={preset.key}
                onClick={() => filters.applyPreset(preset.key as any)}
                className="whitespace-nowrap px-3 py-1.5 text-xs font-bold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto min-w-0 mt-2 sm:mt-0">
            {/* Fixed width: a native select otherwise grows to its longest option. */}
            <select
              value={filters.selectedCampaign}
              onChange={(e) => filters.setSelectedCampaign(e.target.value)}
              title={filters.selectedCampaign || "All Campaigns"}
              className="flex-1 min-w-0 sm:flex-none sm:w-[220px] truncate bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-200 text-xs font-medium rounded-lg focus:ring-blue-500 focus:border-blue-500 block p-1.5 px-3"
            >
              <option value="">All Campaigns</option>
              {options.availableCampaigns.map((c: string) => (
                <option key={c} value={c} title={c}>{campaignLabel(c)}</option>
              ))}
            </select>

            {(filters.selectedCampaign || filters.startDate) && (
              <button
                onClick={filters.resetFilters}
                className="flex items-center justify-center p-2 text-red-500 hover:text-red-700 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 rounded-lg transition-colors shrink-0"
                title="Reset Filters"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 w-full xl:w-auto pt-4 xl:pt-0 border-t xl:border-t-0 border-gray-100 dark:border-gray-800">
          {canAccess("admin") && (
            <button
              onClick={sync.handleSync}
              disabled={sync.isSyncing}
              className="flex-1 xl:flex-none justify-center flex items-center gap-2 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-400 hover:bg-indigo-100 font-bold rounded-lg text-xs px-3.5 py-2 transition-all shadow-sm disabled:opacity-50"
            >
              <Database className={cn("w-4 h-4", sync.isSyncing && "animate-pulse")} />
              <span className="whitespace-nowrap">{sync.isSyncing ? "Syncing..." : "Sync BQ"}</span>
            </button>
          )}
          <button
            onClick={() => refresh()}
            className="flex-1 xl:flex-none justify-center flex items-center gap-2 bg-gray-900 dark:bg-white text-white dark:text-gray-900 hover:bg-black font-bold rounded-lg text-xs px-4 py-2 transition-all shadow-sm active:scale-95"
          >
            <RefreshCcw className={cn("w-4 h-4", loading && "animate-spin")} />
            <span className="whitespace-nowrap">Refresh</span>
          </button>
        </div>
      </div>

      <div className="relative space-y-4">
        {loading && (
          <div className="absolute inset-0 z-50 bg-gray-50/50 dark:bg-gray-950/50 backdrop-blur-[2px] flex items-center justify-center rounded-2xl">
            <div className="bg-white dark:bg-gray-900 p-4 rounded-xl shadow-lg flex items-center gap-3 border border-gray-100 dark:border-gray-800">
              <RefreshCcw className="w-5 h-5 text-indigo-600 animate-spin" />
              <span className="text-xs font-bold text-gray-900 dark:text-white">Refreshing Data...</span>
            </div>
          </div>
        )}

        <Headlines data={headlines} loading={loading} rawData={rawData} mappedSessions={stats.sessions} />

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          <StatCard title="Sessions" value={stats.sessions.toLocaleString()} icon={MousePointer2} colorClass="bg-blue-500" loading={loading} />
          <StatCard title="Users" value={stats.users.toLocaleString()} icon={Users} colorClass="bg-indigo-500" loading={loading} />
          <StatCard title="Pageviews" value={stats.pageviews.toLocaleString()} icon={Eye} colorClass="bg-emerald-500" loading={loading} />
          <StatCard title="Engagement" value={((stats.engagement / (data.length || 1)) * 100).toFixed(2) + "%"} icon={Activity} colorClass="bg-amber-500" loading={loading} />
          <StatCard title="Recurring" value={stats.recurring_users?.toLocaleString() || "0"} icon={UserCheck} colorClass="bg-purple-500" loading={loading} />
        </div>

        {/* Reddit direct estimate paused — see the import note.
        {filters.platform === "reddit" && (
          <RedditTotalStrip ga4Sessions={stats.sessions} data={redditDirect} loading={loadingRedditDirect} />
        )}
        */}

        {filters.platform === "fb" && (
          <FacebookTotalStrip organicSessions={stats.sessions} ads={facebookAds} loading={loadingFacebookAds} />
        )}

        <div className="flex flex-col lg:flex-row xl:grid xl:grid-cols-3 gap-4 items-stretch">
          <div className="w-full lg:w-2/3 xl:w-auto xl:col-span-2 min-h-[260px]">
            <TrafficChart data={data} dateHeaders={options.dateHeaders} stats={stats} />
          </div>
          <div className="w-full lg:w-1/3 xl:w-auto xl:col-span-1 min-h-[260px]">
            <CountryStats countryStats={countryStats || []} />
          </div>
        </div>

        <div className="w-full">
          <TrafficTable
            data={data}
            dateHeaders={options.dateHeaders}
            platform={filters.platform}
            onOpenMappings={() => setShowMappings(true)}
          />
        </div>

        <div className="w-full">
          <TopPagesTable
            rows={topPages}
            platform={filters.platform}
            loading={loadingPages}
          />
        </div>

        {filters.platform === "fb" && (
          <div className="w-full">
            <FacebookAdsSection
              ads={facebookAds}
              loading={loadingFacebookAds}
              startDate={filters.startDate}
              endDate={filters.endDate}
            />
          </div>
        )}

        {/* Reddit direct estimate paused — see the import note.
        {filters.platform === "reddit" && (
          <div className="w-full">
            <RedditDirectSection
              data={redditDirect}
              loading={loadingRedditDirect}
              startDate={filters.startDate}
              endDate={filters.endDate}
            />
          </div>
        )}
        */}

        <div className="w-full pb-4">
          <TrafficSummaryTable
            platform={filters.platform}
            startDate={filters.startDate}
            endDate={filters.endDate}
            campaign={filters.selectedCampaign}
            data={data}
            loading={loading}
          />
        </div>
      </div>
      </>
      )}
    </div>
  );
}