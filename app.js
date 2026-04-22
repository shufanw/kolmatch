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
  topCreator: document.getElementById("topCreator"),
  topScore: document.getElementById("topScore"),
  topThumb: document.getElementById("topThumb"),
  topLink: document.getElementById("topLink"),
  chart: document.getElementById("chart"),
  tableBody: document.querySelector("#resultsTable tbody"),
  accountCards: document.getElementById("accountCards")
};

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
  els.status.className = `status ${kind}`.trim();
  els.status.textContent = message;
}

function formatNumber(value) {
  return new Intl.NumberFormat().format(value);
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

function extractContactInfo(description, customUrl, channelUrl) {
  const desc = description || "";
  const emailMatch = desc.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const urlMatch = desc.match(/https?:\/\/[^\s)]+/i);

  if (emailMatch) {
    const email = emailMatch[0];
    return `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>`;
  }

  if (urlMatch) {
    const url = urlMatch[0];
    return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
  }

  if (customUrl) {
    const customLink = `https://www.youtube.com/${customUrl.replace(/^\/+/, "")}`;
    return `<a href="${escapeHtml(customLink)}" target="_blank" rel="noopener noreferrer">@${escapeHtml(customUrl.replace(/^@/, ""))}</a>`;
  }

  if (channelUrl) {
    return `<a href="${escapeHtml(channelUrl)}" target="_blank" rel="noopener noreferrer">YouTube channel</a>`;
  }

  return "Not included";
}

function renderResults(results) {
  const top = results[0];
  els.topCreator.textContent = top.Creator;
  els.topScore.textContent = `${top["Overall Score"]} / 100`;
  els.topThumb.src = top.Thumbnail || "";
  els.topThumb.style.display = top.Thumbnail ? "block" : "none";
  els.topLink.href = top["Channel URL"];

  els.chart.innerHTML = "";
  results.slice(0, 10).forEach((row) => {
    const barRow = document.createElement("div");
    barRow.className = "bar-row";

    const name = document.createElement("div");
    name.textContent = row.Creator;

    const track = document.createElement("div");
    track.className = "bar-track";

    const fill = document.createElement("div");
    fill.className = "bar-fill";
    fill.style.width = `${Math.max(0, Math.min(row["Overall Score"], 100))}%`;
    track.appendChild(fill);

    const score = document.createElement("div");
    score.textContent = row["Overall Score"];

    barRow.append(name, track, score);
    els.chart.appendChild(barRow);
  });

  els.tableBody.innerHTML = "";
  results.forEach((row) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><a href="${row["Channel URL"]}" target="_blank" rel="noopener noreferrer">${row.Creator}</a></td>
      <td>${row["Overall Score"]}</td>
      <td>${row["Audience Match %"]}</td>
      <td>${row["Engagement Rate %"]}</td>
      <td>${row["Conversion Signal"]}</td>
      <td>${formatNumber(row.Subscribers)}</td>
    `;
    els.tableBody.appendChild(tr);
  });

  if (els.accountCards) {
    els.accountCards.innerHTML = "";
    results.forEach((row) => {
      const card = document.createElement("article");
      card.className = "account-card";
      card.innerHTML = `
        <div class="account-card-head">
          <img src="${row.Thumbnail || ""}" alt="${escapeHtml(row.Creator)} portfolio image" />
          <div>
            <h3>${escapeHtml(row.Creator)}</h3>
            <p class="account-meta">Subscribers: ${formatNumber(row.Subscribers)}</p>
            <p class="account-meta">Location: ${escapeHtml(row.Location || "Not included")}</p>
          </div>
        </div>
        <p class="account-contact">Contact: ${row.ContactInfo || "Not included"}</p>
      `;
      els.accountCards.appendChild(card);
    });
  }

  els.results.classList.remove("hidden");
}

async function runAnalysis() {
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
      const thumbnail = snippet.thumbnails?.default?.url || "";
      const channelUrl = `https://www.youtube.com/channel/${record.channel_id}`;
      const location = snippet.country || branding.channel?.country || "Not included";
      const contactInfo = extractContactInfo(channelDesc, snippet.customUrl || "", channelUrl);

      results.push({
        Creator: record.channel_title || "Unknown",
        "Overall Score": score,
        "Audience Match %": matchPct,
        "Engagement Rate %": engagementPct,
        "Conversion Signal": conversionSignal,
        Subscribers: subscriberCount,
        "Channel URL": channelUrl,
        Thumbnail: thumbnail,
        Location: location,
        ContactInfo: contactInfo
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

els.searchLimit.addEventListener("input", () => {
  els.limitValue.textContent = els.searchLimit.value;
});

els.runBtn.addEventListener("click", runAnalysis);
