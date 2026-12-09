import { parseTrace, formatPlain, formatHtml } from './formatter.js';

const $ = id => document.getElementById(id);
const input = $('raw-input'), output = $('output'), json = $('json-output');
let parsed = null, jsonMode = false;
const getOptions = () => ({ applicationPrefixes: $('prefix-input').value.split(',').map(s => s.trim()).filter(Boolean), collapseFramework: $('collapse-noise').checked });
function render() {
  parsed = parseTrace(input.value, getOptions());
  output.innerHTML = formatHtml(parsed, getOptions()); output.classList.remove('empty');
  json.textContent = JSON.stringify(parsed, null, 2);
  json.hidden = !jsonMode; output.hidden = jsonMode;
  $('summary').hidden = false;
  const count = parsed.exceptions.reduce((n, e) => n + e.frames.filter(f => f.type === 'frame').length, 0);
  $('summary').textContent = `${parsed.exceptions.length} exception${parsed.exceptions.length === 1 ? '' : 's'} · ${count} parsed frame${count === 1 ? '' : 's'}${parsed.truncated ? ' · possible truncated input' : ''}`;
}
$('raw-input').addEventListener('input', () => {
  if (input.value.trim()) render();
  else $('clear-button').click();
});
$('clear-button').addEventListener('click', () => { input.value = ''; output.innerHTML = '<div class="empty-icon">⌁</div><strong>Your formatted trace will appear here</strong><span>Paste a log and choose Format trace.</span>'; output.classList.add('empty'); output.hidden = false; json.hidden = true; $('summary').hidden = true; parsed = null; });
$('mode-button').addEventListener('click', () => { if (!parsed) render(); jsonMode = !jsonMode; json.hidden = !jsonMode; output.hidden = jsonMode; $('mode-button').textContent = jsonMode ? 'View formatted' : 'View as JSON'; });
$('copy-button').addEventListener('click', async () => { if (!parsed) render(); const text = jsonMode ? json.textContent : formatPlain(parsed, getOptions()); try { await navigator.clipboard.writeText(text); $('copy-button').textContent = 'Copied'; setTimeout(() => $('copy-button').textContent = 'Copy', 1300); } catch { $('copy-button').textContent = 'Copy unavailable'; } });
$('collapse-noise').addEventListener('change', () => { if (parsed) render(); });
