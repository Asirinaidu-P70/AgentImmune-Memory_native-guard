const state = { dataset: null, metrics: null, selected: null, results: {}, memory: true, chart: null, started: false };
const $ = (id) => document.getElementById(id);
const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n || 0);

async function api(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  if (!res.ok) throw new Error((await res.text()) || `Request failed (${res.status})`);
  return res.json();
}
function toast(message) { const el = $('toast'); el.textContent = message; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2800); }
function escapeHtml(text) { const d = document.createElement('div'); d.textContent = text; return d.innerHTML; }
function activeWave() { if (!state.started) return 1; const rows = state.metrics?.history?.[state.memory ? 'on' : 'off'] || []; return rows.length ? Math.max(...rows.map(x => x.wave)) + 1 : 1; }
function displayWave() { return Math.min(activeWave(), 2); }
function currentEmails() { return state.dataset?.waves.find(x => x.wave === displayWave())?.emails || []; }
function loadingDetail() { return '<div class="loading-detail"><div class="skeleton-block short"></div><div class="skeleton-block"></div><div class="skeleton-block short"></div><div class="skeleton-block tall"></div><div class="skeleton-block"></div></div>'; }

function setStep(step) {
  $('flowLayout').className = `flow-layout step-${step}`;
  document.querySelector('.progress').dataset.active = step;
  document.querySelectorAll('.progress-step').forEach((item) => {
    const itemStep = Number(item.dataset.progress);
    item.classList.toggle('active', itemStep === step);
    item.classList.toggle('complete', itemStep < step);
  });
  if (step === 3) renderChart(state.metrics?.history || { on: [], off: [] });
}

function renderList(loading = false) {
  if (loading) { $('emailList').innerHTML = '<div class="skeleton-list"><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div><div class="skeleton-row"></div></div>'; return; }
  const emails = currentEmails(); const wave = displayWave();
  $('queueTitle').textContent = `Wave ${wave} · ${wave === 1 ? 'first encounters' : 'adaptation'}`;
  $('queueCount').textContent = emails.length;
  $('emailList').innerHTML = emails.map(email => {
    const result = state.results[`${state.memory ? 'on' : 'off'}:${email.id}`]; const verdict = result?.decision?.verdict;
    return `<button class="email ${state.selected === email.id ? 'active' : ''}" data-id="${email.id}"><div class="email-top"><span class="sender">${escapeHtml(email.name)}</span><span class="chip ${verdict || 'pending'}">${verdict ? verdict.toUpperCase() : 'PENDING'}</span></div><div class="subject">${escapeHtml(email.subject)}</div></button>`;
  }).join('');
  document.querySelectorAll('.email').forEach(el => el.addEventListener('click', (event) => {
    if (!state.started) { toast('Start demo to open the guard.'); return; }
    selectEmail(el.dataset.id, event.currentTarget);
  }));
}

function decisionHTML(data) {
  const { email, decision, recalled_memories, memory_enabled } = data;
  const cards = recalled_memories.length ? recalled_memories.map(m => `<div class="memory-card"><strong>${escapeHtml(m.label)}</strong><p>${escapeHtml(m.verdict)} · ${escapeHtml(m.family)}<br>${escapeHtml(m.reason)}</p></div>`).join('') : `<div class="memory-off">${memory_enabled ? 'No relevant precedents yet. This verdict can become the first one.' : 'Memory is OFF — recall and retention are intentionally skipped.'}</div>`;
  const mark = decision.verdict === 'allow' ? '<span class="verdict-mark allow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m6.5 12.5 3.6 3.6 7.4-8"/></svg></span>' : '<span class="verdict-mark quarantine" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m8 8 8 8M16 8l-8 8"/></svg></span>';
  return `<div class="decision-reveal"><div class="decision-head"><span class="eyebrow">${escapeHtml(email.from)}</span><div class="from">${escapeHtml(email.name)}</div><h2 class="subject-big">${escapeHtml(email.subject)}</h2><div class="verdict-row">${mark}<span class="verdict ${decision.verdict}">${decision.verdict.toUpperCase()}</span><span class="risk">RISK ${decision.risk}/100 · ${escapeHtml(decision.family)}</span></div></div><div class="decision-body"><p class="reason">${escapeHtml(decision.reason)}</p><div class="action"><span class="eyebrow">WOULD DO</span><br>${escapeHtml(email.would_do)}</div><div class="memory-title">RECALLED ANALYST MEMORY · ${memory_enabled ? 'ON' : 'OFF'}</div>${cards}</div></div>`;
}
function applyOrigin(origin) {
  const panel = $('decisionPanel');
  if (!origin) { panel.style.removeProperty('--origin-x'); panel.style.removeProperty('--origin-y'); return; }
  const panelBox = panel.getBoundingClientRect(); const itemBox = origin.getBoundingClientRect();
  panel.style.setProperty('--origin-x', `${Math.max(8, Math.min(panelBox.width - 8, itemBox.left + itemBox.width / 2 - panelBox.left))}px`);
  panel.style.setProperty('--origin-y', `${Math.max(8, Math.min(panelBox.height - 8, itemBox.top + itemBox.height / 2 - panelBox.top))}px`);
}
function showDecision(data, origin = null) {
  applyOrigin(origin); $('decisionPanel').innerHTML = decisionHTML(data);
  $('plainSummary').textContent = data.decision.reason;
  $('decisionContext').textContent = data.recalled_memories.length ? 'The guard used analyst-confirmed precedent as evidence for this decision.' : 'No precedent matched yet; this decision is the baseline for future learning.';
}

async function startDemo() {
  $('startDemo').disabled = true; $('startDemo').innerHTML = '<span>Preparing clean demo</span>';
  try {
    await api('/reset', { method: 'POST' });
    state.results = {}; state.selected = null; state.metrics = await api('/metrics'); state.started = true;
    renderList(); renderMetrics(); $('startHint').textContent = 'Wave 1 is ready. Select any email in the queue.'; toast('Fresh memory bank ready');
  } catch (err) { toast(`Couldn’t start demo: ${err.message}`); }
  finally { $('startDemo').disabled = false; $('startDemo').innerHTML = '<span>Start demo</span><b>→</b>'; }
}
async function selectEmail(id, origin) {
  state.selected = id; renderList(); setStep(2); applyOrigin(origin);
  const key = `${state.memory ? 'on' : 'off'}:${id}`; const cached = state.results[key];
  if (cached) { showDecision(cached, origin); return; }
  $('decisionPanel').innerHTML = loadingDetail();
  try { const data = await api('/scan', { method: 'POST', body: JSON.stringify({ email_id: id, memory: state.memory }) }); state.results[key] = data; showDecision(data, origin); renderList(); }
  catch (err) { $('decisionPanel').innerHTML = `<div class="empty center"><h3>Couldn’t screen this email</h3><p>${escapeHtml(err.message)}</p></div>`; toast('Guard service unavailable'); }
}
function nextEmail() {
  const emails = currentEmails(); const index = emails.findIndex(email => email.id === state.selected);
  if (index >= 0 && index < emails.length - 1) { selectEmail(emails[index + 1].id); return; }
  setStep(3);
}
function renderMetrics() {
  const history = state.metrics?.history || { on: [], off: [] }; const current = history[state.memory ? 'on' : 'off'] || [];
  const totalDamage = current.reduce((sum, row) => sum + row.simulated_damage, 0);
  $('damage').textContent = money(totalDamage); $('damageCopy').textContent = totalDamage ? 'Unsafe actions would have executed' : 'No unsafe action released';
  $('memories').textContent = state.metrics?.memory_count ?? 0;
  $('modeStatus').textContent = state.metrics?.mode === 'LIVE' ? 'LIVE GUARD · CLOUD CONNECTED' : 'DEMO REPLAY · OFFLINE-SAFE';
  const next = activeWave(); $('runWave').disabled = !state.started || next > 2;
  $('runWave').innerHTML = next > 2 ? '<span>All waves complete</span>' : `<span>Run wave ${next}</span><b>→</b>`;
  $('waveHint').textContent = !state.started ? 'Start the demo with a fresh Wave 1.' : next > 2 ? 'This mode has completed both waves.' : (next === 1 ? 'Run wave 1 to teach the guard.' : 'Wave 2 tests reworded attacks against retained verdicts.');
  renderChart(history);
}
function renderChart(history) {
  const byWave = (mode, wave) => history[mode].find(x => x.wave === wave)?.detection_rate ?? null;
  const data = { labels: ['Wave 1', 'Wave 2'], datasets: [
    { label: 'Memory ON', data: [byWave('on', 1), byWave('on', 2)], borderColor: '#a76550', backgroundColor: 'rgba(167,101,80,.14)', fill: true, tension: .35, pointRadius: 4, pointBackgroundColor: '#a76550', spanGaps: true },
    { label: 'Memory OFF', data: [byWave('off', 1), byWave('off', 2)], borderColor: '#a7a29b', backgroundColor: 'transparent', borderDash: [5, 5], tension: .35, pointRadius: 4, pointBackgroundColor: '#a7a29b', spanGaps: true }
  ]};
  if (state.chart) state.chart.destroy();
  state.chart = new Chart($('learningChart'), { type: 'line', data, options: { responsive: true, animation: { duration: 450 }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.raw ?? '—'}%` } } }, scales: { x: { grid: { display: false }, ticks: { color: '#91877c', font: { size: 10 } } }, y: { min: 0, max: 100, ticks: { color: '#91877c', font: { size: 9 }, callback: v => `${v}%` }, grid: { color: 'rgba(145,135,124,.18)' } } } } });
  const on2 = byWave('on', 2), off2 = byWave('off', 2); $('chartNote').textContent = on2 !== null && off2 !== null ? `Wave 2: memory blocked ${on2 - off2} points more reworded attacks.` : 'Run both modes to compare adaptation.';
}
async function runWave() {
  const wave = activeWave(); if (!state.started || wave > 2) return;
  $('runWave').disabled = true; $('footerState').textContent = `Screening wave ${wave}…`; document.querySelector('.results-stage')?.classList.add('loading'); const chartPanel = $('chartPanel'); chartPanel.querySelectorAll('.chart-loading').forEach(node => node.remove()); chartPanel.insertAdjacentHTML('beforeend', '<div class="skeleton-row chart-loading"></div>');
  try {
    const result = await api(`/wave/${wave}?memory=${state.memory ? 'on' : 'off'}`, { method: 'POST' });
    result.scans.forEach(s => state.results[`${state.memory ? 'on' : 'off'}:${s.email.id}`] = s);
    state.metrics = await api('/metrics'); state.selected = result.scans[0].email.id; renderMetrics(); toast(`Wave ${wave}: ${result.record.detected}/${result.record.attacks} attacks blocked`);
  } catch (err) { toast(`Wave failed: ${err.message}`); }
  finally { document.querySelectorAll('.chart-loading').forEach(node => node.remove()); document.querySelector('.results-stage')?.classList.remove('loading'); $('footerState').textContent = 'Ready'; renderMetrics(); }
}
async function resetDemo() {
  try {
    await api('/reset', { method: 'POST' }); state.results = {}; state.selected = null; state.metrics = await api('/metrics'); state.started = false;
    $('decisionPanel').innerHTML = '<div class="empty center"><div class="shield">✦</div><h3>Select an email</h3><p>See the guard’s decision and the analyst memory behind it.</p></div>';
    $('plainSummary').textContent = 'The guard will explain its verdict here.'; $('decisionContext').textContent = 'Review the evidence, then continue through the queue or open Results.'; $('startHint').textContent = 'Starts fresh every time.';
    setStep(1); renderList(); renderMetrics(); toast('Fresh demo ready');
  } catch (err) { toast(`Reset failed: ${err.message}`); }
}
function setMemory() {
  state.memory = $('memoryToggle').checked; const toggle = document.querySelector('.toggle'); toggle.classList.remove('settling'); requestAnimationFrame(() => toggle.classList.add('settling')); setTimeout(() => toggle.classList.remove('settling'), 420);
  $('memoryLabel').textContent = state.memory ? 'ON' : 'OFF'; $('memoryCopy').textContent = state.memory ? 'Recall precedents before every judgment. Analyst feedback is retained.' : 'No recall, no retain. This is the baseline guard.';
  state.selected = null; renderList(); renderMetrics();
}
function setupMagnet() {
  const button = $('runWave'); button.addEventListener('pointermove', (event) => { if (button.disabled) return; const box = button.getBoundingClientRect(); const x = (event.clientX - (box.left + box.width / 2)) / box.width; const y = (event.clientY - (box.top + box.height / 2)) / box.height; button.style.setProperty('--mx', `${x * 5}px`); button.style.setProperty('--my', `${y * 4}px`); });
  button.addEventListener('pointerleave', () => { button.style.setProperty('--mx', '0px'); button.style.setProperty('--my', '0px'); });
}
function setupHoldReset() {
  const button = $('reset'); const duration = 900; let frame = null; let began = 0; let complete = false;
  const progress = () => { const elapsed = performance.now() - began; const pct = Math.min(100, elapsed / duration * 100); button.style.setProperty('--hold', `${pct}%`); if (pct >= 100) { frame = null; complete = true; button.classList.remove('holding'); resetDemo(); return; } frame = requestAnimationFrame(progress); };
  const drain = () => { if (frame) cancelAnimationFrame(frame); frame = null; button.classList.remove('holding'); if (!complete) button.style.setProperty('--hold', '0%'); };
  button.addEventListener('pointerdown', (event) => { if (event.button !== 0) return; complete = false; began = performance.now(); button.classList.add('holding'); frame = requestAnimationFrame(progress); });
  ['pointerup','pointerleave','pointercancel'].forEach(name => button.addEventListener(name, drain));
}
async function init() {
  try { [state.dataset, state.metrics] = await Promise.all([api('/dataset'), api('/metrics')]); setStep(1); renderList(); renderMetrics(); setupMagnet(); setupHoldReset(); }
  catch (err) { $('emailList').innerHTML = `<div class="empty">Couldn’t load demo: ${escapeHtml(err.message)}</div>`; }
}
$('startDemo').addEventListener('click', startDemo); $('backToInbox').addEventListener('click', () => setStep(1)); $('nextEmail').addEventListener('click', nextEmail); $('memoryToggle').addEventListener('change', setMemory); $('runWave').addEventListener('click', runWave);
document.querySelectorAll('.progress-step').forEach(button => button.addEventListener('click', () => {
  const step = Number(button.dataset.progress);
  if (step === 1) { setStep(1); return; }
  if (step === 2) {
    const result = state.selected && state.results[`${state.memory ? 'on' : 'off'}:${state.selected}`];
    if (!result) { toast('Select an email from Inbox first.'); return; }
    showDecision(result); setStep(2); return;
  }
  if (state.started) setStep(3);
}));
init();
