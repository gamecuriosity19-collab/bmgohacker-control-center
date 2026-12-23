function showTab(tabId) {
  document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
  document.getElementById(tabId).classList.add('active');
  event.target.classList.add('active');
}

function renderLogs(logs) {
  const box = document.getElementById('logBox');
  box.innerHTML = '';
  logs.forEach(entry => {
    const line = document.createElement('div');
    line.textContent = entry;
    box.appendChild(line);
  });
  box.scrollTop = box.scrollHeight;
}

function clearLogs() {
  document.getElementById('logBox').innerHTML = '';
}

function updatePreview() {
  document.getElementById('prevBotName').textContent = document.getElementById('botName').value;
  document.getElementById('prevTitle').textContent = document.getElementById('embedTitle').value;
  document.getElementById('prevDesc').textContent = document.getElementById('embedDesc').value;
  document.getElementById('prevHashtags').textContent = document.getElementById('hashtags').value;
  document.getElementById('prevFooter').textContent = document.getElementById('footerText').value;
  document.getElementById('prevEmbed').style.borderLeftColor = document.getElementById('embedColor').value;
  document.getElementById('prevThumb').style.display = document.getElementById('showThumb').checked ? 'block' : 'none';
  document.getElementById('prevWatchLink').style.display = document.getElementById('showWatchLink').checked ? 'block' : 'none';
}

async function refreshStatus() {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) return;
    const data = await res.json();

    document.getElementById('ytStatus').textContent = data.ytConnected ? 'Connected' : 'Waiting for ID';
    document.getElementById('dcStatus').textContent = data.dcConnected ? 'Connected' : 'Disconnected';
    document.getElementById('totalVideos').textContent = data.totalVideos;
    document.getElementById('totalSent').textContent = data.totalSent;
    document.getElementById('latestTitle').textContent = data.latestTitle;
    document.getElementById('lastTimestamp').textContent = `Last notification: ${data.lastTimestamp}`;

    if (data.settings) {
      const s = data.settings;
      if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        document.getElementById('botName').value = s.botName ?? 'BMGOHACKER Bot';
        document.getElementById('embedTitle').value = s.embedTitle ?? '';
        document.getElementById('embedDesc').value = s.embedDesc ?? '';
        document.getElementById('hashtags').value = s.hashtags ?? '';
        document.getElementById('footerText').value = s.footerText ?? '';
        document.getElementById('embedColor').value = s.embedColor ?? '#00ffcc';
        document.getElementById('showThumb').checked = Boolean(s.showThumb);
        document.getElementById('showWatchLink').checked = Boolean(s.showWatchLink);
        updatePreview();
      }
    }

    if (Array.isArray(data.logs)) {
      renderLogs(data.logs);
    }
  } catch (err) {
    // Offline preview mode when opened directly as a local file
  }
}

async function saveWebhook() {
  const webhookUrl = document.getElementById('webhookUrl').value.trim();
  if (!webhookUrl) return alert('Paste a Discord Webhook URL first.');
  await fetch('/api/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ webhookUrl })
  });
  refreshStatus();
}

async function testWebhook() {
  await fetch('/api/test', { method: 'POST' });
  refreshStatus();
}

async function disconnectWebhook() {
  document.getElementById('webhookUrl').value = '';
  await fetch('/api/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ webhookUrl: '' })
  });
  refreshStatus();
}

async function saveSettings() {
  const payload = {
    botName: document.getElementById('botName').value,
    embedTitle: document.getElementById('embedTitle').value,
    embedDesc: document.getElementById('embedDesc').value,
    hashtags: document.getElementById('hashtags').value,
    footerText: document.getElementById('footerText').value,
    embedColor: document.getElementById('embedColor').value,
    showThumb: document.getElementById('showThumb').checked,
    showWatchLink: document.getElementById('showWatchLink').checked
  };
  await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  refreshStatus();
}

async function checkNow() {
  await fetch('/api/check', { method: 'POST' });
  refreshStatus();
}

updatePreview();
refreshStatus();
setInterval(refreshStatus, 10000);
