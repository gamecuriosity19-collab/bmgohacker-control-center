const express = require('express');
const path = require('path');
const Parser = require('rss-parser');

const app = express();
const parser = new Parser();

const PORT = process.env.PORT || 3000;
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

app.use(express.json());

const publicDir = path.join(__dirname, '../public');
const fallbackPublicDir = path.join(__dirname, '../Public');
app.use(express.static(publicDir));
app.use(express.static(fallbackPublicDir));

const state = {
  channelId: process.env.YOUTUBE_CHANNEL_ID || 'UCea1df5rwNclWW_1MRIkomQ',
  webhookUrl: process.env.DISCORD_WEBHOOK_URL || '',
  lastVideoId: null,
  latestTitle: 'Scanning channel...',
  totalVideos: 0,
  lastChecked: null,
  nextCheckAt: Date.now() + CHECK_INTERVAL_MS,
  detectorStatus: 'ACTIVE',
  logs: [],
  settings: {
    botName: 'BMGOHACKER ⚡',
    headline: '🔥 BMGOHACKER has just dropped a new video! Go watch it now!',
    colorHex: '#00f5a0',
    hashtags: '#BMGOHACKER #BlockmanGO #NewVideo',
    footerText: 'BMGOHACKER God-Level Auto-Notifier'
  }
};

function addLog(message) {
  const now = new Date();
  const time = now.toTimeString().slice(0, 5);
  const entry = `[${time}] ${message}`;
  state.logs.unshift(entry);
  if (state.logs.length > 100) state.logs.pop();
  console.log(entry);
}

function hexToInt(hex) {
  const clean = String(hex || '#00f5a0').replace('#', '');
  const parsed = parseInt(clean, 16);
  return Number.isNaN(parsed) ? 0x00f5a0 : parsed;
}

function extractVideoId(input) {
  if (!input) return null;
  const trimmed = String(input).trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/
  ];
  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (match && match[1]) return match[1];
  }
  return null;
}

async function fetchVideoTitle(videoId, fallbackTitle) {
  if (fallbackTitle && fallbackTitle.trim()) return fallbackTitle.trim();
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl);
    if (res.ok) {
      const data = await res.json();
      if (data.title) return data.title;
    }
  } catch (_) {}
  return 'New Video Drop!';
}

async function sendDiscordEmbed(video) {
  if (!state.webhookUrl) {
    addLog('Discord webhook URL is not set.');
    return { ok: false, error: 'Missing DISCORD_WEBHOOK_URL' };
  }

  const headline =
    state.settings.headline ||
    '🔥 BMGOHACKER has just dropped a new video! Go watch it now!';

  const payload = {
    username: state.settings.botName || 'BMGOHACKER ⚡',
    content: `${headline}\n${video.link}\n${state.settings.hashtags || ''}`.trim(),
    embeds: [
      {
        title: `🎬 ${video.title}`,
        url: video.link,
        description:
          '⚡ **A brand-new upload is live!** Tap the title above to watch, like, and subscribe.',
        color: hexToInt(state.settings.colorHex),
        image: { url: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg` },
        footer: {
          text: state.settings.footerText || 'BMGOHACKER God-Level Auto-Notifier'
        },
        timestamp: new Date().toISOString()
      }
    ]
  };

  const res = await fetch(state.webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const errMsg = `Discord error ${res.status}: ${text || 'Request failed'}`;
    addLog(errMsg);
    return { ok: false, error: errMsg };
  }

  addLog(`🚀 Posted to Discord: ${video.title}`);
  return { ok: true };
}

async function fetchLatestFromPage(channelId) {
  const res = await fetch(`https://www.youtube.com/channel/${channelId}/videos`, {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });
  if (!res.ok) throw new Error(`Page returned ${res.status}`);

  const html = await res.text();
  const idMatch = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
  const titleMatch = html.match(/"title":\{"runs":\[\{"text":"([^"]+)"\}/);

  if (!idMatch) throw new Error('Could not find latest video on channel page');

  const id = idMatch[1];
  const title = titleMatch ? titleMatch[1] : await fetchVideoTitle(id);
  return {
    id,
    title,
    link: `https://www.youtube.com/watch?v=${id}`
  };
}

async function checkYouTube() {
  state.lastChecked = new Date().toISOString();
  state.nextCheckAt = Date.now() + CHECK_INTERVAL_MS;

  if (!state.channelId) {
    state.detectorStatus = 'NO CHANNEL ID';
    addLog('Waiting for YOUTUBE_CHANNEL_ID (starts with UC...)');
    return { ok: false, message: 'Missing channel ID' };
  }

  addLog('Auto-Detector scanning YouTube...');
  let latest = null;

  try {
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${state.channelId}`;
    const feed = await parser.parseURL(feedUrl);
    if (feed.items && feed.items.length > 0) {
      const item = feed.items[0];
      const videoId = item.id ? item.id.replace('yt:video:', '') : extractVideoId(item.link);
      latest = {
        id: videoId,
        title: item.title,
        link: item.link || `https://www.youtube.com/watch?v=${videoId}`
      };
      if (state.totalVideos === 0) state.totalVideos = feed.items.length;
      state.detectorStatus = 'RSS LIVE';
    }
  } catch (rssErr) {
    addLog(`RSS busy (${rssErr.message}), switching to Backup Scanner...`);
    try {
      latest = await fetchLatestFromPage(state.channelId);
      state.detectorStatus = 'BACKUP LIVE';
    } catch (pageErr) {
      state.detectorStatus = 'RETRYING';
      addLog(`YouTube check error: ${pageErr.message}`);
      return { ok: false, message: pageErr.message };
    }
  }

  if (!latest || !latest.id) {
    addLog('No videos found.');
    return { ok: true, newVideo: false };
  }

  if (state.lastVideoId === null) {
    state.lastVideoId = latest.id;
    state.latestTitle = latest.title;
    addLog(`Locked onto latest video: ${latest.title}`);
    return { ok: true, newVideo: false };
  }

  if (latest.id !== state.lastVideoId) {
    state.lastVideoId = latest.id;
    state.latestTitle = latest.title;
    state.totalVideos++;
    addLog(`🔥 NEW DROP DETECTED: ${latest.title}`);
    await sendDiscordEmbed(latest);
    return { ok: true, newVideo: true };
  }

  addLog('No new uploads yet.');
  return { ok: true, newVideo: false };
}

app.get('/api/status', (req, res) => {
  res.json({
    online: true,
    channelId: state.channelId,
    webhookConfigured: Boolean(state.webhookUrl),
    lastVideoId: state.lastVideoId,
    latestTitle: state.latestTitle,
    totalVideos: state.totalVideos,
    detectorStatus: state.detectorStatus,
    nextCheckAt: state.nextCheckAt,
    settings: state.settings,
    logs: state.logs
  });
});

app.post('/api/check', async (req, res) => {
  res.json(await checkYouTube());
});

app.post('/api/webhook', (req, res) => {
  const { webhookUrl, channelId } = req.body || {};
  if (webhookUrl && webhookUrl.trim()) {
    state.webhookUrl = webhookUrl.trim();
    addLog('Discord webhook connected.');
  }
  if (channelId && channelId.trim()) {
    state.channelId = channelId.trim();
    state.lastVideoId = null;
    addLog(`Channel ID set to ${state.channelId}.`);
  }
  res.json({ ok: true, webhookConfigured: Boolean(state.webhookUrl) });
});

app.post('/api/test-webhook', async (req, res) => {
  const result = await sendDiscordEmbed({
    id: state.lastVideoId || 'dQw4w9WgXcQ',
    title: 'God-Level Test Drop — BMGOHACKER Control Center',
    link: `https://www.youtube.com/channel/${state.channelId}`
  });
  res.json(result);
});

app.post('/api/upload-video', async (req, res) => {
  const { url, title } = req.body || {};
  const videoId = extractVideoId(url);
  if (!videoId) {
    return res.status(400).json({
      ok: false,
      error: 'Enter a valid YouTube video URL, Shorts link, or 11-char ID.'
    });
  }

  const videoTitle = await fetchVideoTitle(videoId, title);
  const video = {
    id: videoId,
    title: videoTitle,
    link: `https://www.youtube.com/watch?v=${videoId}`
  };

  state.lastVideoId = video.id;
  state.latestTitle = video.title;
  state.totalVideos++;

  const result = await sendDiscordEmbed(video);
  if (!result.ok) return res.status(500).json(result);
  return res.json({ ok: true, video });
});

app.post('/api/settings', (req, res) => {
  const { botName, headline, colorHex, hashtags, footerText } = req.body || {};
  state.settings = {
    botName: botName || state.settings.botName,
    headline: headline || state.settings.headline,
    colorHex: colorHex || state.settings.colorHex,
    hashtags: hashtags !== undefined ? hashtags : state.settings.hashtags,
    footerText: footerText || state.settings.footerText
  };
  addLog('God-level settings saved.');
  res.json({ ok: true, settings: state.settings });
});

app.post('/api/logs/clear', (req, res) => {
  state.logs = [];
  res.json({ ok: true });
});

setInterval(checkYouTube, CHECK_INTERVAL_MS);

app.listen(PORT, () => {
  addLog(`⚡ BMGOHACKER God UI online on port ${PORT}`);
  checkYouTube();
});
