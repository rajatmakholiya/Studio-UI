import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  fetchAggregatedData,
  fetchAvailableCampaigns,
  fetchHeadlines,
  fetchCountryStats,
  processAggregatedData,
  fetchPageMappings,
  fetchTopPages,
  // fetchRedditDirect,
  fetchFacebookAds,
  triggerManualSync,
} from "@/lib/api";
import {
  format, subDays, eachDayOfInterval, parseISO, startOfWeek,
  startOfMonth, subWeeks, startOfToday,
} from "date-fns";
import { DEFAULT_PLATFORM_KEY, type TrafficPlatformKey } from "@/lib/traffic-platforms";

export function useTrafficData() {
  const queryClient = useQueryClient();

  const [platform, setPlatform] = useState<TrafficPlatformKey>(DEFAULT_PLATFORM_KEY);
  const [startDate, setStartDate] = useState(format(subDays(subDays(new Date(), 1), 6), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(subDays(new Date(), 1), "yyyy-MM-dd"));
  const [selectedCampaign, setSelectedCampaign] = useState<string>("");

  // The platform key IS the utmSource param — the backend expands it to every
  // source spelling that platform reports under (common/traffic-platforms.ts).
  const utmSource = platform;

  const { data: mappings = [], isLoading: loadingMappings } = useQuery({
    queryKey: ["mappings"],
    queryFn: fetchPageMappings,
    staleTime: 1000 * 60 * 60, // mappings rarely change
  });

  const { data: headlines = null, isLoading: loadingHeadlines, isFetching: fetchingHeadlines } = useQuery({
    queryKey: ["headlines", utmSource],
    queryFn: () => fetchHeadlines(utmSource),
  });

  const {
    data: rawData = [],
    isLoading: loadingData,
    isFetching: fetchingData,
  } = useQuery({
    queryKey: ["analytics-aggregated", utmSource, startDate, endDate, selectedCampaign],
    queryFn: () => fetchAggregatedData(startDate, endDate, utmSource, selectedCampaign || undefined),
    enabled: !!startDate && !!endDate,
  });

  const { data: countryStats = [], isFetching: fetchingCountry } = useQuery({
    queryKey: ["countryStats", utmSource, startDate, endDate],
    queryFn: () => fetchCountryStats(startDate, endDate, utmSource),
    enabled: !!startDate && !!endDate,
  });

  const { data: topPages = [], isFetching: fetchingPages } = useQuery({
    queryKey: ["topPages", utmSource, startDate, endDate],
    queryFn: () => fetchTopPages(startDate, endDate, utmSource, 200),
    enabled: !!startDate && !!endDate,
  });

  // Reddit direct-traffic estimate (direct sessions ÷ 200) is paused — the method didn't hold up. Re-enable here, in useTrafficData and in the 7 PM sync.
  // const { data: redditDirect = null, isFetching: fetchingRedditDirect } = useQuery({
  //   queryKey: ["redditDirect", startDate, endDate],
  //   queryFn: () => fetchRedditDirect(startDate, endDate, 5000),
  //   enabled: platform === "reddit" && !!startDate && !!endDate,
  // });

  const { data: facebookAds = null, isFetching: fetchingFacebookAds } = useQuery({
    queryKey: ["facebookAds", startDate, endDate],
    queryFn: () => fetchFacebookAds(startDate, endDate),
    enabled: platform === "fb" && !!startDate && !!endDate,
  });

  const { data: availableCampaigns = [], isFetching: fetchingCampaigns } = useQuery({
    queryKey: ["campaigns", utmSource, startDate, endDate],
    queryFn: () => fetchAvailableCampaigns(startDate, endDate, utmSource),
    enabled: !!startDate && !!endDate,
    staleTime: 1000 * 60 * 5,
  });

  const syncMutation = useMutation({
    mutationFn: triggerManualSync,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["analytics-aggregated"] });
      queryClient.invalidateQueries({ queryKey: ["countryStats"] });
      queryClient.invalidateQueries({ queryKey: ["headlines"] });
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["topPages"] });
      // queryClient.invalidateQueries({ queryKey: ["redditDirect"] });
      queryClient.invalidateQueries({ queryKey: ["facebookAds"] });
    },
    onError: () => {
      alert("Failed to sync BigQuery data. Check console for details.");
    }
  });

  const data = useMemo(() => {
    if (!rawData.length) return [];
    const processed = processAggregatedData(rawData, platform, mappings);
    return processed.sort((a, b) => b.totals.sessions - a.totals.sessions);
  }, [rawData, platform, mappings]);

  const applyPreset = (preset: "30days" | "prevWeek" | "thisMonth" | "last7Days") => {
    const yesterday = subDays(startOfToday(), 1);
    let newStart;
    let newEnd = yesterday;

    switch (preset) {
      case "last7Days": newStart = subDays(yesterday, 6); break;
      case "30days": newStart = subDays(yesterday, 29); break;
      case "prevWeek": newStart = subWeeks(startOfWeek(yesterday, { weekStartsOn: 1 }), 1); break;
      case "thisMonth": newStart = startOfMonth(yesterday); break;
    }

    if (newStart && newStart > newEnd) newStart = newEnd;
    setStartDate(format(newStart!, "yyyy-MM-dd"));
    setEndDate(format(newEnd, "yyyy-MM-dd"));
  };

  const resetFilters = () => {
    const yesterday = subDays(new Date(), 1);
    setStartDate(format(subDays(yesterday, 6), "yyyy-MM-dd"));
    setEndDate(format(yesterday, "yyyy-MM-dd"));
    setSelectedCampaign("");
  };

  const dateHeaders = useMemo(() => {
    try {
      const days = eachDayOfInterval({ start: parseISO(startDate), end: parseISO(endDate) });
      return days.reverse().map((d) => format(d, "yyyy-MM-dd"));
    } catch {
      return [];
    }
  }, [startDate, endDate]);

  const stats = useMemo(() => {
    return data.reduce((acc, curr) => ({
      sessions: acc.sessions + curr.totals.sessions,
      users: acc.users + curr.totals.users,
      pageviews: acc.pageviews + curr.totals.pageviews,
      engagement: acc.engagement + curr.totals.engagement_rate_avg,
      recurring_users: acc.recurring_users + curr.totals.recurring_users,
      identified_users: acc.identified_users + curr.totals.identified_users,
    }), { sessions: 0, users: 0, pageviews: 0, engagement: 0, recurring_users: 0, identified_users: 0 });
  }, [data]);

  const loading = loadingData || loadingHeadlines || loadingMappings || fetchingData || fetchingHeadlines || fetchingCountry || fetchingCampaigns;

  return {
    data,
    rawData,
    countryStats,
    headlines,
    topPages,
    // Kept out of the shared `loading` flag on purpose — that flag drives a
    // full-page blocking overlay, and the landing-page table can load on its own.
    loadingPages: fetchingPages,
    // redditDirect: platform === "reddit" ? redditDirect : null,
    // loadingRedditDirect: fetchingRedditDirect,
    facebookAds: platform === "fb" ? facebookAds : null,
    loadingFacebookAds: fetchingFacebookAds,
    loading,
    filters: {
      platform, setPlatform, startDate, setStartDate, endDate, setEndDate,
      selectedCampaign, setSelectedCampaign, applyPreset, resetFilters,
    },
    options: { dateHeaders, availableCampaigns },
    stats,
    refresh: () => {
      queryClient.invalidateQueries({ queryKey: ["mappings"] });
      queryClient.invalidateQueries({ queryKey: ["page-directory"] });
      queryClient.invalidateQueries({ queryKey: ["analytics-aggregated"] });
      queryClient.invalidateQueries({ queryKey: ["headlines"] });
      queryClient.invalidateQueries({ queryKey: ["countryStats"] });
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      queryClient.invalidateQueries({ queryKey: ["topPages"] });
      // queryClient.invalidateQueries({ queryKey: ["redditDirect"] });
      queryClient.invalidateQueries({ queryKey: ["facebookAds"] });
    },
    refreshMappings: () => {
      queryClient.invalidateQueries({ queryKey: ["mappings"] });
      // Editing a mapping can change where a page name links, so the shared
      // link directory has to be refetched with it.
      queryClient.invalidateQueries({ queryKey: ["page-directory"] });
    },
    sync: {
      isSyncing: syncMutation.isPending,
      handleSync: () => syncMutation.mutate(),
    },
  };
}