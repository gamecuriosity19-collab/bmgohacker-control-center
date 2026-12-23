const express = require('express');
const path = require('path');
const Parser = require('rss-parser');

const app = express();
const parser = new Parser();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// In-memory state (keeps your settings and history while the server runs)
let state = {
  webhookUrl: process.env.DISCORD_WEBHOOK_URL || '',
  channelId: process.env.YOUTUBE_CHANNEL_ID || '', // Add your UC... channel ID here or in Render env vars
  lastVideoId: null,
  totalVideos: 0,
  totalSent: 0,
  latestTitle: 'Waiting for new upload from @BMGOHacker123...',
  lastTimestamp: 'Never',
  settings: {
    botName: 'BMGOHACKER Bot',
    embedTitle: '🚨 NEW VIDEO JUST DROPPED!',
    embedDesc: '🔥 BMGOHACKER HAS UPLOADED!\n\n👀 Don\'t miss the new upload.\n\n❤️ LIKE | 🔔 SUBSCRIBE | ↗️ SHARE',
    hashtags: '#BMGOHACKER #Gaming',
    footerText: 'BMGOHACKER Auto-Notifier v1.0.0',
    embedColor: '#00ffcc',
    showThumb: true,
    showWatchLink: true
  },
  logs: []
};

function addLog(msg) {
  const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const entry = `[${time}] ${msg}`;
  state.logs.push(entry);
  if (state.logs.length > 50) state.logs.shift();
  console.log(entry);
}

function hexToInt(hex) {
  return parseInt(hex.replace('#', ''), 16) || 65484;
}

async function sendDiscordEmbed(video) {
  if (!state.webhookUrl) {
    addLog('Error: No Discord webhook connected.');
    return false;
  }

  const descLines = [
    `**🎬 ${video.title}**`,
    '',
    state.settings.embedDesc
  ];

  if (state.settings.showWatchLink) {
    descLines.push('', `🔗 **[▶️ WATCH NOW](${video.link})**`);
  }

  if (state.settings.hashtags) {
    descLines.push('', state.settings.hashtags);
  }

  const embed = {
    title: state.settings.embedTitle,
    description: descLines.join('\n'),
    color: hexToInt(state.settings.embedColor),
    footer: { text: state.settings.footerText },
    timestamp: new Date().toISOString()
  };

  if (state.settings.showThumb && video.id) {
    embed.image = { url: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg` };
  }

  try {
    const res = await fetch(state.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: state.settings.botName,
        embeds: [embed]
      })
    });

    if (!res.ok) {
      addLog(`Error: Discord returned status ${res.status}`);
      return false;
    }

    state.totalSent++;
    state.lastTimestamp = new Date().toLocaleString();
    addLog(`Announcement sent: ${video.title}`);
    return true;
  } catch (err) {
    addLog(`Error sending to Discord: ${err.message}`);
    return false;
  }
}

async function checkYouTube() {
  if (!state.channelId) {
    addLog('Waiting for YOUTUBE_CHANNEL_ID (starts with UC...)');
    return { ok: false, message: 'Missing channel ID' };
  }

  addLog('Checking new uploads...');
  try {
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${state.channelId}`;
    const feed = await parser.parseURL(feedUrl);
    if (!feed.items || feed.items.length === 0) {
      addLog('No videos found in RSS feed.');
      return { ok: true, newVideo: false };
    }

    const latest = feed.items[0];
    const videoId = latest.id ? latest.id.replace('yt:video:', '') : latest.link.split('v=')[1];

    if (state.lastVideoId === null) {
      // First run: save current video so we don't spam an old upload
      state.lastVideoId = videoId;
      state.latestTitle = latest.title;
      state.totalVideos = feed.items.length;
      addLog(`YouTube connected. Latest video: ${latest.title}`);
      return { ok: true, newVideo: false };
    }

    if (videoId !== state.lastVideoId) {
      state.lastVideoId = videoId;
      state.latestTitle = latest.title;
      state.totalVideos++;
      addLog(`New upload detected: ${latest.title}`);
      await sendDiscordEmbed({ id: videoId, title: latest.title, link: latest.link });
      return { ok: true, newVideo: true };
    }

    addLog('No new videos found.');
    return { ok: true, newVideo: false };
  } catch (err) {
    addLog(`YouTube check error: ${err.message}`);
    return { ok: false, message: err.message };
  }
}

// API routes for your dashboard
app.get('/api/status', (req, res) => {
  res.json({
    ytConnected: Boolean(state.channelId),
    dcConnected: Boolean(state.webhookUrl),
    totalVideos: state.totalVideos,
    totalSent: state.totalSent,
    latestTitle: state.latestTitle,
    lastTimestamp: state.lastTimestamp,
    settings: state.settings,
    logs: state.logs
  });
});

app.post('/api/webhook', (req, res) => {
  state.webhookUrl = (req.body.webhookUrl || '').trim();
  addLog(state.webhookUrl ? 'Discord webhook connected.' : 'Discord webhook disconnected.');
  res.json({ ok: true });
});

app.post('/api/test', async (req, res) => {
  const ok = await sendDiscordEmbed({
    id: 'dQw4w9WgXcQ',
    title: 'Test Announcement - BMGOHACKER Control Center',
    link: 'https://www.youtube.com/@BMGOHacker123'
  });
  res.json({ ok });
});

app.post('/api/settings', (req, res) => {
  state.settings = { ...state.settings, ...req.body };
  addLog('Customization settings saved.');
  res.json({ ok: true });
});

app.post('/api/check', async (req, res) => {
  const result = await checkYouTube();
  res.json(result);
});

app.listen(PORT, () => {
  addLog(`System started on port ${PORT}.`);
  checkYouTube();
  setInterval(checkYouTube, 5 * 60 * 1000); // Check every 5 minutes
});
