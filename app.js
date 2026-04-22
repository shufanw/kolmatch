const YOUTUBE_BASE = "https://www.googleapis.com/youtube/v3";

const els = {
  apiKey: document.getElementById("apiKey"),
  targetAudience: document.getElementById("targetAudience"),
  keywords: document.getElementById("keywords"),
  searchLimit: document.getElementById("searchLimit"),
  limitValue: document.getElementById("limitValue"),
  runBtn: document.getElementById("runBtn"),
  status: document.getElementById("status"),
  results: document.getElementById("results"),
  creatorList: document.getElementById("creatorList"),
  featuredRank: document.getElementById("featuredRank"),
  featuredThumb: document.getElementById("featuredThumb"),
  featuredName: document.getElementById("featuredName"),
  featuredSummary: document.getElementById("featuredSummary"),
  featuredLink: document.getElementById("featuredLink"),
  featuredScoreRing: document.getElementById("featuredScoreRing"),
  featuredScore: document.getElementById("featuredScore"),
  featuredMatch: document.getElementById("featuredMatch"),
  featuredEngagement: document.getElementById("featuredEngagement"),
  featuredSubs: document.getElementById("featuredSubs"),
  featuredConversion: document.getElementById("featuredConversion"),
  barMatch: document.getElementById("barMatch"),
  barEngagement: document.getElementById("barEngagement"),
  barConversion: document.getElementById("barConversion"),
  barMatchValue: document.getElementById("barMatchValue"),
  barEngagementValue: document.getElementById("barEngagementValue"),
  barConversionValue: document.getElementById("barConversionValue")
};

function hasDashboardDom() {
  return Boolean(
    els.results &&
    els.creatorList &&
    els.featuredRank &&
    els.featuredThumb &&
    els.featuredName &&
    els.featuredSummary &&
    els.featuredLink &&
    els.featuredScoreRing &&
    els.featuredScore &&
    els.featuredMatch &&
    els.featuredEngagement &&
    els.featuredSubs &&
    els.featuredConversion &&
    els.barMatch &&
    els.barEngagement &&
    els.barConversion &&
    els.barMatchValue &&
    els.barEngagementValue &&
    els.barConversionValue
  );
}

function toInt(value, fallback = 0) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function keywordMatchScore(targetKeywords, texts) {
  if (!targetKeywords.length) return 0;
  const combined = texts.filter(Boolean).join(" ").toLowerCase();
  const hits = targetKeywords.reduce((sum, kw) => sum + (combined.includes(kw.toLowerCase()) ? 1 : 0), 0);
  return Number(((hits / targetKeywords.length) * 100).toFixed(2));
}

function engagementRatePct(videos) {
  let totalViews = 0;
  let totalEngagement = 0;

  videos.forEach((video) => {
    const stats = video.statistics || {};
    const views = toInt(stats.viewCount);
    const likes = toInt(stats.likeCount);
    const comments = toInt(stats.commentCount);
    totalViews += views;
    totalEngagement += likes + comments;
  });

  if (totalViews <= 0) return 0;
  return Number(((totalEngagement / totalViews) * 100).toFixed(2));
}

function conversionProxyScore(videos) {
  const ctaKeywords = [
    "how to", "best", "review", "tutorial", "setup", "guide",
    "tool", "tools", "workflow", "demo"
  ];

  let hits = 0;
  videos.forEach((video) => {
    const s = video.snippet || {};
    const text = `${s.title || ""} ${s.description || ""}`.toLowerCase();
    if (ctaKeywords.some((kw) => text.includes(kw))) hits += 1;
  });

  if (hits >= 4) return "High";
  if (hits >= 2) return "Medium";
  return "Low";
}

function overallScore(matchPct, engagementPct, conversionSignal) {
  const conversionMap = { Low: 40, Medium: 70, High: 90 };
  const conversionNum = conversionMap[conversionSignal] || 40;
  const weighted = (0.5 * matchPct) + (0.25 * Math.min(engagementPct * 10, 100)) + (0.25 * conversionNum);
  return Number(weighted.toFixed(2));
}

async function ytGet(path, params, apiKey) {
  const usp = new URLSearchParams({ ...params, key: apiKey });
  const res = await fetch(`${YOUTUBE_BASE}/${path}?${usp.toString()}`);
  if (!res.ok) {
    let detail = "";
    try {
      const data = await res.json();
      detail = data?.error?.message ? `: ${data.error.message}` : "";
    } catch (_) {
      detail = "";
    }
    throw new Error(`YouTube API error ${res.status}${detail}`);
  }
  return res.json();
}

async function searchVideos(query, maxResults, apiKey) {
  return ytGet("search", {
    part: "snippet",
    q: query,
    type: "video",
    maxResults: String(maxResults),
    order: "relevance"
  }, apiKey);
}

async function getVideos(videoIds, apiKey) {
  if (!videoIds.length) return { items: [] };
  return ytGet("videos", {
    part: "snippet,statistics,contentDetails",
    id: videoIds.slice(0, 50).join(",")
  }, apiKey);
}

async function getChannels(channelIds, apiKey) {
  if (!channelIds.length) return { items: [] };
  return ytGet("channels", {
    part: "snippet,statistics,brandingSettings",
    id: channelIds.slice(0, 50).join(",")
  }, apiKey);
}

function buildChannelRecords(searchJson, videosJson, channelsJson) {
  const searchItems = searchJson.items || [];
  const videoItems = videosJson.items || [];
  const channelItems = channelsJson.items || [];

  const videoMap = new Map(videoItems.map((v) => [v.id, v]));
  const channelMap = new Map(channelItems.map((c) => [c.id, c]));

  const grouped = new Map();

  searchItems.forEach((item) => {
    const videoId = item.id?.videoId;
    const snippet = item.snippet || {};
    const channelId = snippet.channelId;
    if (!videoId || !channelId) return;

    if (!grouped.has(channelId)) {
      grouped.set(channelId, {
        channel_id: channelId,
        channel_title: snippet.channelTitle || "Unknown",
        videos: []
      });
    }

    const mapped = videoMap.get(videoId);
    if (mapped) grouped.get(channelId).videos.push(mapped);
  });

  return Array.from(grouped.values()).map((group) => ({
    channel_id: group.channel_id,
    channel_title: group.channel_title,
    channel_info: channelMap.get(group.channel_id) || {},
    videos: group.videos
  }));
}

function setStatus(message, kind = "") {
  if (!els.status) return;
  els.status.className = `status ${kind}`.trim();
  els.status.textContent = message;
}

function formatNumber(value) {
  return new Intl.NumberFormat().format(value);
}

function truncate(text, maxLen = 180) {
  if (!text) return "No channel summary available.";
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen).trim()}...`;
}

function conversionNum(signal) {
  if (signal === "High") return 90;
  if (signal === "Medium") return 70;
  return 40;
}

function conversionClass(signal) {
  if (signal === "High") return "conversion-high";
  if (signal === "Medium") return "conversion-medium";
  return "conversion-low";
}

function updateFeatured(results, index) {
  if (!hasDashboardDom()) return;
  const row = results[index];
  if (!row) return;

  const score = Math.max(0, Math.min(row["Overall Score"], 100));
  const match = Math.max(0, Math.min(row["Audience Match %"], 100));
  const engagementPct = Math.max(0, Math.min(row["Engagement Rate %"], 100));
  const conversionPct = conversionNum(row["Conversion Signal"]);

  els.featuredRank.textContent = `#${index + 1}`;
  els.featuredThumb.src = row.Thumbnail || "";
  els.featuredThumb.style.display = row.Thumbnail ? "block" : "none";
  els.featuredName.textContent = row.Creator;
  els.featuredSummary.textContent = row.Description;
  els.featuredLink.href = row["Channel URL"];

  els.featuredScore.textContent = score;
  els.featuredScoreRing.style.setProperty("--score", score);
  els.featuredMatch.textContent = `${match}%`;
  els.featuredEngagement.textContent = `${engagementPct}%`;
  els.featuredSubs.textContent = formatNumber(row.Subscribers);
  els.featuredConversion.textContent = row["Conversion Signal"];

  els.barMatch.style.width = `${match}%`;
  els.barEngagement.style.width = `${Math.min(engagementPct * 10, 100)}%`;
  els.barConversion.style.width = `${conversionPct}%`;
  els.barMatchValue.textContent = `${match}%`;
  els.barEngagementValue.textContent = `${engagementPct}%`;
  els.barConversionValue.textContent = row["Conversion Signal"];
}

function renderResults(results) {
  if (!hasDashboardDom()) {
    setStatus("UI mismatch detected. Refresh the page or redeploy all files (index.html, styles.css, app.js).", "error");
    return;
  }
  let featuredIndex = 0;

  const setActiveCard = (index) => {
    const cards = els.creatorList.querySelectorAll(".creator-card");
    cards.forEach((card, i) => {
      card.classList.toggle("active", i === index);
    });
  };

  const showFeatured = (index) => {
    featuredIndex = index;
    updateFeatured(results, index);
    setActiveCard(index);
  };

  els.creatorList.innerHTML = "";

  results.forEach((row, index) => {
    const card = document.createElement("article");
    card.className = "creator-card";
    card.innerHTML = `
      <img src="${row.Thumbnail || ""}" alt="${row.Creator} avatar" />
      <div>
        <h3>${row.Creator}</h3>
        <p class="card-sub">${row["Audience Match %"]}% audience fit • ${row["Engagement Rate %"]}% engagement</p>
        <span class="conversion-badge ${conversionClass(row["Conversion Signal"])}">${row["Conversion Signal"]} conversion</span>
      </div>
      <div class="card-score">
        <strong>${row["Overall Score"]}</strong>
        <span>overall</span>
      </div>
    `;

    card.addEventListener("mouseenter", () => {
      showFeatured(index);
    });

    card.addEventListener("focus", () => {
      showFeatured(index);
    });

    els.creatorList.appendChild(card);
  });

  showFeatured(featuredIndex);
  els.results.classList.remove("hidden");
}

async function runAnalysis() {
  if (!hasDashboardDom()) {
    setStatus("Page assets are out of sync. Hard refresh and try again.", "error");
    return;
  }
  const apiKey = els.apiKey.value.trim();
  const targetAudience = els.targetAudience.value.trim();
  const keywordInput = els.keywords.value.trim();
  const searchLimit = toInt(els.searchLimit.value, 12);

  if (!apiKey) {
    setStatus("Please enter a YouTube API key.", "error");
    return;
  }

  const targetKeywords = keywordInput
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (!targetKeywords.length) {
    setStatus("Please enter at least one keyword.", "error");
    return;
  }

  els.runBtn.disabled = true;
  els.results.classList.add("hidden");
  setStatus("Searching YouTube for relevant creators...");

  try {
    const query = targetKeywords.join(" OR ");
    const searchJson = await searchVideos(query, searchLimit, apiKey);
    const searchItems = searchJson.items || [];

    if (!searchItems.length) {
      setStatus("No videos found. Try broader keywords.", "error");
      return;
    }

    const videoIds = searchItems.map((i) => i.id?.videoId).filter(Boolean);
    const channelIds = [...new Set(searchItems.map((i) => i.snippet?.channelId).filter(Boolean))];

    const [videosJson, channelsJson] = await Promise.all([
      getVideos(videoIds, apiKey),
      getChannels(channelIds, apiKey)
    ]);

    const creatorRecords = buildChannelRecords(searchJson, videosJson, channelsJson);
    if (!creatorRecords.length) {
      setStatus("No creators could be analyzed.", "error");
      return;
    }

    const results = [];

    creatorRecords.forEach((record, idx) => {
      const channelInfo = record.channel_info || {};
      const videos = record.videos || [];
      if (!videos.length) return;

      const snippet = channelInfo.snippet || {};
      const branding = channelInfo.brandingSettings || {};
      const channelDesc = snippet.description || branding.channel?.description || "";

      const textsForMatch = [targetAudience, channelDesc];
      videos.forEach((v) => {
        const vs = v.snippet || {};
        textsForMatch.push(vs.title || "");
        textsForMatch.push(vs.description || "");
      });

      const matchPct = keywordMatchScore(targetKeywords, textsForMatch);
      const engagementPct = engagementRatePct(videos);
      const conversionSignal = conversionProxyScore(videos);
      const score = overallScore(matchPct, engagementPct, conversionSignal);

      const channelStats = channelInfo.statistics || {};
      const subscriberCount = toInt(channelStats.subscriberCount);
      const thumbnail =
        snippet.thumbnails?.high?.url ||
        snippet.thumbnails?.medium?.url ||
        snippet.thumbnails?.default?.url ||
        "";
      const channelUrl = `https://www.youtube.com/channel/${record.channel_id}`;

      results.push({
        Creator: record.channel_title || "Unknown",
        "Overall Score": score,
        "Audience Match %": matchPct,
        "Engagement Rate %": engagementPct,
        "Conversion Signal": conversionSignal,
        Subscribers: subscriberCount,
        "Channel URL": channelUrl,
        Thumbnail: thumbnail,
        Description: truncate(channelDesc)
      });

      const progress = Math.round(((idx + 1) / creatorRecords.length) * 100);
      setStatus(`Scoring creators... ${progress}%`);
    });

    if (!results.length) {
      setStatus("Could not rank any creators. Try another query.", "error");
      return;
    }

    results.sort((a, b) => b["Overall Score"] - a["Overall Score"]);
    renderResults(results);
    setStatus(`Found ${results.length} matched creators.`, "success");
  } catch (err) {
    setStatus(`Request failed: ${err.message}`, "error");
  } finally {
    els.runBtn.disabled = false;
  }
}

if (els.searchLimit && els.limitValue) {
  els.searchLimit.addEventListener("input", () => {
    els.limitValue.textContent = els.searchLimit.value;
  });
}

if (els.runBtn) {
  els.runBtn.addEventListener("click", runAnalysis);
}
