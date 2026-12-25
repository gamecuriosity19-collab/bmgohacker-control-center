const tabs = document.querySelectorAll('.tab');
const panels = document.querySelectorAll('.panel');

tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    tabs.forEach((t) => t.classList.remove('active'));
    panels.forEach((p) => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
  });
});

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  return res.json();
}

async function refreshStatus() {
  try {
    const data = await api('/api/status');
    document.getElementById('latestTitle').textContent = data.latestTitle || 'None yet';
    document.getElementById('webhookStatus').textContent = data.webhookConfigured ? 'Connected' : 'Not set';
    document.getElementById('channelIdDisplay').textContent = data.channelId || '';
    document.getElementById('channelInput').value = data.channelId || '';

    if (data.settings) {
      document.getElementById('botNameInput').value = data.settings.botName || '';
      document.getElementById('colorInput').value = data.settings.colorHex || '#00f5a0';
      document.getElementById('hashtagsInput').value = data.settings.hashtags || '';
      document.getElementById('footerInput').value = data.settings.footerText || '';
    }

    document.getElementById('logsBox').textContent = (data.logs && data.logs.length)
      ? data.logs.join('\n')
      : 'No logs yet.';
  } catch (err) {
    document.getElementById('logsBox').textContent = 'Error loading status.';
  }
}

document.getElementById('checkNowBtn').addEventListener('click', async () => {
  await api('/api/check', 'POST');
  refreshStatus();
});

document.getElementById('uploadVideoBtn').addEventListener('click', async () => {
  const url = document.getElementById('videoUrlInput').value.trim();
  const title = document.getElementById('videoTitleInput').value.trim();
  const msg = document.getElementById('uploadMsg');
  msg.textContent = 'Posting to Discord...';
  const res = await api('/api/upload-video', 'POST', { url, title });
  msg.textContent = res.ok ? `Uploaded: ${res.video.title}` : (res.error || 'Failed');
  if (res.ok) document.getElementById('videoUrlInput').value = '';
  refreshStatus();
});

document.getElementById('saveWebhookBtn').addEventListener('click', async () => {
  const webhookUrl = document.getElementById('webhookInput').value.trim();
  const channelId = document.getElementById('channelInput').value.trim();
  const res = await api('/api/webhook', 'POST', { webhookUrl, channelId });
  document.getElementById('discordMsg').textContent = res.ok ? 'Saved!' : 'Error saving';
  refreshStatus();
});

document.getElementById('testWebhookBtn').addEventListener('click', async () => {
  const res = await api('/api/test-webhook', 'POST');
  document.getElementById('discordMsg').textContent = res.ok ? 'Test embed sent!' : (res.error || 'Failed');
  refreshStatus();
});

document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
  const res = await api('/api/settings', 'POST', {
    botName: document.getElementById('botNameInput').value.trim(),
    colorHex: document.getElementById('colorInput').value,
    hashtags: document.getElementById('hashtagsInput').value.trim(),
    footerText: document.getElementById('footerInput').value.trim()
  });
  document.getElementById('settingsMsg').textContent = res.ok ? 'Settings saved!' : 'Error';
  refreshStatus();
});

document.getElementById('clearLogsBtn').addEventListener('click', async () => {
  await api('/api/logs/clear', 'POST');
  refreshStatus();
});

refreshStatus();
setInterval(refreshStatus, 10000);
