import os
import requests
import streamlit as st
import pandas as pd

# =========================
# Page setup
# =========================
st.set_page_config(page_title="YouTube KOL Match Engine", page_icon="🎯", layout="wide")

YOUTUBE_API_KEY = os.getenv("YOUTUBE_API_KEY", "")
YOUTUBE_BASE = "https://www.googleapis.com/youtube/v3"

# =========================
# Helpers: HTTP
# =========================
def yt_get(path: str, params: dict):
    params = {**params, "key": YOUTUBE_API_KEY}
    url = f"{YOUTUBE_BASE}/{path}"
    r = requests.get(url, params=params, timeout=30)
    r.raise_for_status()
    return r.json()

# =========================
# Helpers: YouTube API
# =========================
def search_videos(query: str, max_results: int = 15):
    return yt_get(
        "search",
        {
            "part": "snippet",
            "q": query,
            "type": "video",
            "maxResults": max_results,
            "order": "relevance"
        }
    )


def get_videos(video_ids: list[str]):
    if not video_ids:
        return {"items": []}
    return yt_get(
        "videos",
        {
            "part": "snippet,statistics,contentDetails",
            "id": ",".join(video_ids[:50])
        }
    )


def get_channels(channel_ids: list[str]):
    if not channel_ids:
        return {"items": []}
    return yt_get(
        "channels",
        {
            "part": "snippet,statistics,brandingSettings",
            "id": ",".join(channel_ids[:50])
        }
    )

# =========================
# Helpers: parsing + scoring
# =========================
def to_int(value, default=0):
    try:
        return int(value)
    except Exception:
        return default


def keyword_match_score(target_keywords: list[str], texts: list[str]) -> float:
    if not target_keywords:
        return 0.0
    combined = " ".join([t for t in texts if t]).lower()
    hits = sum(1 for kw in target_keywords if kw.lower() in combined)
    return round((hits / len(target_keywords)) * 100, 2)


def engagement_rate_pct(videos: list[dict]) -> float:
    total_views = 0
    total_engagement = 0
    for v in videos:
        stats = v.get("statistics", {})
        views = to_int(stats.get("viewCount", 0))
        likes = to_int(stats.get("likeCount", 0))
        comments = to_int(stats.get("commentCount", 0))
        total_views += views
        total_engagement += likes + comments
    if total_views <= 0:
        return 0.0
    return round((total_engagement / total_views) * 100, 2)


def conversion_proxy_score(videos: list[dict]) -> str:
    cta_keywords = [
        "how to", "best", "review", "tutorial", "setup", "guide",
        "tool", "tools", "workflow", "demo"
    ]
    hits = 0
    for v in videos:
        snippet = v.get("snippet", {})
        title = snippet.get("title", "")
        desc = snippet.get("description", "")
        text = f"{title} {desc}".lower()
        if any(k in text for k in cta_keywords):
            hits += 1
    if hits >= 4:
        return "High"
    if hits >= 2:
        return "Medium"
    return "Low"


def overall_score(match_pct: float, engagement_pct: float, conversion_signal: str) -> float:
    conversion_map = {"Low": 40, "Medium": 70, "High": 90}
    conversion_num = conversion_map.get(conversion_signal, 40)

    # Weights:
    # Audience Match: 50%
    # Engagement Rate: 25%
    # Conversion Proxy: 25%
    weighted = (0.5 * match_pct) + (0.25 * min(engagement_pct * 10, 100)) + (0.25 * conversion_num)
    return round(weighted, 2)


def build_channel_records(search_json: dict, videos_json: dict, channels_json: dict):
    search_items = search_json.get("items", [])
    video_items = videos_json.get("items", [])
    channel_items = channels_json.get("items", [])

    video_map = {v.get("id"): v for v in video_items}
    channel_map = {c.get("id"): c for c in channel_items}

    grouped = {}
    for item in search_items:
        video_id = item.get("id", {}).get("videoId")
        snippet = item.get("snippet", {})
        channel_id = snippet.get("channelId")
        if not video_id or not channel_id:
            continue

        if channel_id not in grouped:
            grouped[channel_id] = {
                "channel_id": channel_id,
                "channel_title": snippet.get("channelTitle", "Unknown"),
                "videos": []
            }

        if video_id in video_map:
            grouped[channel_id]["videos"].append(video_map[video_id])

    records = []
    for channel_id, group in grouped.items():
        channel_info = channel_map.get(channel_id, {})
        records.append({
            "channel_id": channel_id,
            "channel_title": group["channel_title"],
            "channel_info": channel_info,
            "videos": group["videos"]
        })
    return records

# =========================
# UI
# =========================
st.title("🎯 YouTube KOL Match Engine")
st.caption("Find the right YouTube creators for your GTM based on keyword match, engagement, and conversion signals.")

with st.sidebar:
    st.header("Setup")
    st.markdown("**Environment variable needed**")
    st.code("YOUTUBE_API_KEY=your_youtube_api_key")

    if YOUTUBE_API_KEY:
        st.success("YouTube API key detected")
    else:
        st.error("Missing YOUTUBE_API_KEY")

col1, col2 = st.columns([2, 1])

with col1:
    target_audience = st.text_input("Target audience", value="AI developers")
    keywords_input = st.text_input("Keywords (comma-separated)", value="LLM, AI agents, open-source AI")

with col2:
    search_limit = st.slider("Videos to search", min_value=5, max_value=25, value=12, step=1)

run = st.button("Find matched creators", type="primary")

if run:
    if not YOUTUBE_API_KEY:
        st.stop()

    target_keywords = [k.strip() for k in keywords_input.split(",") if k.strip()]
    if not target_keywords:
        st.error("Please enter at least one keyword.")
        st.stop()

    query = " OR ".join(target_keywords)

    with st.spinner("Searching YouTube for relevant creators..."):
        try:
            search_json = search_videos(query, max_results=search_limit)
            search_items = search_json.get("items", [])
            if not search_items:
                st.warning("No videos found. Try broader keywords.")
                st.stop()

            video_ids = [item.get("id", {}).get("videoId") for item in search_items if item.get("id", {}).get("videoId")]
            channel_ids = list({item.get("snippet", {}).get("channelId") for item in search_items if item.get("snippet", {}).get("channelId")})

            videos_json = get_videos(video_ids)
            channels_json = get_channels(channel_ids)
            creator_records = build_channel_records(search_json, videos_json, channels_json)
        except Exception as e:
            st.error(f"YouTube API request failed: {e}")
            st.stop()

    if not creator_records:
        st.warning("No creators could be analyzed.")
        st.stop()

    results = []
    progress = st.progress(0)

    for idx, record in enumerate(creator_records):
        try:
            channel_info = record.get("channel_info", {})
            videos = record.get("videos", [])
            if not videos:
                continue

            snippet = channel_info.get("snippet", {})
            branding = channel_info.get("brandingSettings", {})
            channel_desc = snippet.get("description", "") or branding.get("channel", {}).get("description", "")

            texts_for_match = [target_audience, channel_desc]
            for v in videos:
                vs = v.get("snippet", {})
                texts_for_match.append(vs.get("title", ""))
                texts_for_match.append(vs.get("description", ""))

            match_pct = keyword_match_score(target_keywords, texts_for_match)
            engagement_pct = engagement_rate_pct(videos)
            conversion_signal = conversion_proxy_score(videos)
            score = overall_score(match_pct, engagement_pct, conversion_signal)

            channel_stats = channel_info.get("statistics", {})
            subscriber_count = to_int(channel_stats.get("subscriberCount", 0))
            thumbnail = snippet.get("thumbnails", {}).get("default", {}).get("url", "")
            channel_url = f"https://www.youtube.com/channel/{record['channel_id']}"

            results.append({
                "Creator": record.get("channel_title", "Unknown"),
                "Overall Score": score,
                "Audience Match %": match_pct,
                "Engagement Rate %": engagement_pct,
                "Conversion Signal": conversion_signal,
                "Subscribers": subscriber_count,
                "Channel URL": channel_url,
                "Thumbnail": thumbnail
            })
        except Exception:
            continue
        finally:
            progress.progress((idx + 1) / max(len(creator_records), 1))

    if not results:
        st.warning("Could not rank any creators. Try another query.")
        st.stop()

    df = pd.DataFrame(results)
    df = df.sort_values("Overall Score", ascending=False).reset_index(drop=True)

    st.success(f"Found {len(df)} matched creators")

    top_creator = df.iloc[0]
    st.markdown("## ⭐ Top Match")
    st.metric("Top Creator", top_creator["Creator"])
    st.metric("Top Score", f"{top_creator['Overall Score']}")

    st.markdown("## 📊 Overall Score Bar Chart")
    chart_df = df.set_index("Creator")[["Overall Score"]]
    st.bar_chart(chart_df)

    st.markdown("## 📋 Ranked Results")
    st.dataframe(
        df[[
            "Creator",
            "Overall Score",
            "Audience Match %",
            "Engagement Rate %",
            "Conversion Signal",
            "Subscribers"
        ]],
        use_container_width=True,
        hide_index=True
    )
