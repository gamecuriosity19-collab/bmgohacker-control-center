const express = require('express');
const path = require('path');
const Parser = require('rss-parser');

const app = express();
const parser = new Parser();

const PORT = process.env.PORT || 3000;

app.use(express.json());

const publicDir = path.join(__dirname, '../public');
const fallbackPublicDir = path.join(__dirname, '../Public');
app.use(express.static(publicDir));
app.use(express.static(fallbackPublicDir));

const state = {
  channelId: process.env.YOUTUBE_CHANNEL_ID || 'UCea1df5rwNclWW_1MRIkomQ',
  webhookUrl: process.env.DISCORD_WEBHOOK_URL || '',
  lastVideoId: null,
  latestTitle: 'None yet',
  totalVideos: 0,
  lastChecked: null,
  logs: [],
  settings: {
    botName: 'BMGOHACKER Notifier',
    colorHex: '#00f5a0',
    hashtags: '#BMGOHACKER #NewVideo',
    footerText: 'BMGOHACKER Auto-Notifier'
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
  return 'New BMGOHACKER Video';
}

async function sendDiscordEmbed(video) {
  if (!state.webhookUrl) {
    addLog('Discord webhook URL is not set.');
    return { ok: false, error: 'Missing DISCORD_WEBHOOK_URL' };
  }

  const payload = {
    username: state.settings.botName || 'BMGOHACKER Notifier',
    content: `${state.settings.hashtags || ''} ${video.link}`.trim(),
    embeds: [
      {
        title: video.title,
        url: video.link,
        description: 'Watch the latest upload from **BMGOHACKER**!',
        color: hexToInt(state.settings.colorHex),
        image: { url: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg` },
        footer: { text: state.settings.footerText || 'BMGOHACKER Auto-Notifier' },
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

  addLog(`Posted to Discord: ${video.title}`);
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
  return {
    id,
    title: titleMatch ? titleMatch[1] : 'New Video!',
    link: `https://www.youtube.com/watch?v=${id}`
  };
}

async function checkYouTube() {
  state.lastChecked = new Date().toISOString();

  if (!state.channelId) {
    addLog('Waiting for YOUTUBE_CHANNEL_ID (starts with UC...)');
    return { ok: false, message: 'Missing channel ID' };
  }

  addLog('Checking new uploads...');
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
    }
  } catch (rssErr) {
    addLog(`RSS unavailable (${rssErr.message}), trying backup...`);
    try {
      latest = await fetchLatestFromPage(state.channelId);
    } catch (pageErr) {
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
    addLog(`YouTube connected. Latest video: ${latest.title}`);
    return { ok: true, newVideo: false };
  }

  if (latest.id !== state.lastVideoId) {
    state.lastVideoId = latest.id;
    state.latestTitle = latest.title;
    state.totalVideos++;
    addLog(`New upload detected: ${latest.title}`);
    await sendDiscordEmbed(latest);
    return { ok: true, newVideo: true };
  }

  addLog('No new videos found.');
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
    lastChecked: state.lastChecked,
    settings: state.settings,
    logs: state.logs
  });
});

app.post('/api/check', async (req, res) => {
  const result = await checkYouTube();
  res.json(result);
});

app.post('/api/webhook', (req, res) => {
  const { webhookUrl, channelId } = req.body || {};
  if (webhookUrl && webhookUrl.trim()) {
    state.webhookUrl = webhookUrl.trim();
    addLog('Discord webhook updated from dashboard.');
  }
  if (channelId && channelId.trim()) {
    state.channelId = channelId.trim();
    state.lastVideoId = null;
    addLog(`YouTube channel ID updated to ${state.channelId}.`);
  }
  res.json({ ok: true, webhookConfigured: Boolean(state.webhookUrl) });
});

app.post('/api/test-webhook', async (req, res) => {
  const result = await sendDiscordEmbed({
    id: state.lastVideoId || 'dQw4w9WgXcQ',
    title: 'Test Notification — BMGOHACKER Control Center',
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
  const { botName, colorHex, hashtags, footerText } = req.body || {};
  state.settings = {
    botName: botName || state.settings.botName,
    colorHex: colorHex || state.settings.colorHex,
    hashtags: hashtags !== undefined ? hashtags : state.settings.hashtags,
    footerText: footerText || state.settings.footerText
  };
  addLog('Customization settings saved.');
  res.json({ ok: true, settings: state.settings });
});

app.post('/api/logs/clear', (req, res) => {
  state.logs = [];
  res.json({ ok: true });
});

setInterval(checkYouTube, 5 * 60 * 1000);

app.listen(PORT, () => {
  addLog(`Server running on port ${PORT}`);
  checkYouTube();
});
