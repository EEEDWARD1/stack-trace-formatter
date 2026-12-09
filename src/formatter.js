const FRAMEWORK_PREFIXES = ['System.', 'Microsoft.', 'Newtonsoft.', 'NUnit.', 'xunit.', 'Castle.', 'Autofac.', 'Serilog.', 'NLog.', 'log4net.'];

/** Decode common escaped line and tab sequences found in database text columns. */
export function unescapeLog(input) {
  if (input == null) return '';
  let text = String(input);
  // Decode repeated JSON/string escaping without interpreting arbitrary escapes.
  for (let i = 0; i < 3; i++) {
    const next = text.replace(/\\\\([rn t])/g, (_, c) => c === 'r' ? '\r' : c === 'n' ? '\n' : c === 't' ? '\t' : ' ')
      .replace(/\\r\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    if (next === text) break;
    text = next;
  }
  return text.replace(/\r\n?/g, '\n');
}

function cleanAsync(method) {
  return method.replace(/<([^>]+)>d__\d+\.MoveNext\(\)/g, (_, original) => `${original}() [async]`)
    .replace(/<([^>]+)>b__\d+_\d+\(/g, (_, original) => `${original} [lambda](`);
}

function parseFrame(line, prefixes) {
  const trimmed = line.trim();
  const match = trimmed.match(/^at\s+(.+?)(?:\s+in\s+(.+?):line\s+(\d+))?\s*$/);
  if (!match) return null;
  const method = cleanAsync(match[1]);
  const location = match[2] ? { file: match[2], line: Number(match[3]) } : null;
  const isFramework = FRAMEWORK_PREFIXES.some(p => method.startsWith(p));
  const isApp = prefixes.some(p => method.startsWith(p.endsWith('.') ? p : `${p}.`) || method === p);
  return { type: 'frame', method, rawMethod: match[1], location, category: isApp ? 'application' : isFramework ? 'framework' : 'other', raw: trimmed };
}

/** Parse ordinary, partial, or concatenated .NET exception text into a display tree. */
export function parseTrace(input, options = {}) {
  const text = unescapeLog(input);
  const prefixes = (options.applicationPrefixes || []).map(s => String(s).trim()).filter(Boolean);
  const lines = text.split('\n');
  const roots = [];
  let current = null;
  let aggregateChildNext = false;
  let aggregateRoot = null;
  const ensureRoot = () => {
    if (!current) { current = { type: 'exception', header: 'Stack trace', message: '', frames: [], children: [], markers: [], rawLines: [] }; roots.push(current); }
    return current;
  };
  for (const line of lines) {
    // Some copied snippets end with an arrow delimiter immediately after the last frame.
    let t = line.trim().replace(/<---$/, '').trim();
    if (!t) continue;
    if (/^--- End of stack trace from previous location ---/.test(t)) { ensureRoot().frames.push({ type: 'marker', text: t }); continue; }
    if (/^--- (?:> )?Inner Exception/.test(t) || /^--- (?:> )?End of inner exception stack trace/.test(t)) {
      ensureRoot().frames.push({ type: 'marker', text: t });
      if (/Inner Exception/.test(t)) aggregateChildNext = true;
      continue;
    }
    let aggregateIndex = null;
    if (t.startsWith('--->')) {
      aggregateChildNext = true;
      t = t.slice(4).trim();
      const aggregateLabel = t.match(/^\(Inner Exception #(\d+)\)\s*/);
      if (aggregateLabel) {
        aggregateIndex = Number(aggregateLabel[1]);
        t = t.slice(aggregateLabel[0].length);
      }
    }
    const colonAt = t.indexOf(':');
    const headerMatch = colonAt > 0 ? [t, t.slice(0, colonAt), t.slice(colonAt + 1).trim()] : null;
    const typeName = headerMatch ? headerMatch[1].trim() : '';
    const exceptionType = /(?:Exception|Error|Fault|Failure|Canceled|Cancellation)/.test(typeName);
    if (headerMatch && exceptionType && !/^at\s/.test(t)) {
      const node = { type: 'exception', header: headerMatch[1].trim(), message: headerMatch[2], frames: [], children: [], markers: [], rawLines: [t] };
      if (aggregateIndex !== null && aggregateRoot) aggregateRoot.children.push(node);
      else if (aggregateChildNext && current) current.children.push(node);
      else roots.push(node);
      if (roots.includes(node) && node.header.endsWith('AggregateException')) aggregateRoot = node;
      current = node; aggregateChildNext = false; continue;
    }
    const frame = parseFrame(t, prefixes);
    if (frame) { ensureRoot().frames.push(frame); continue; }
    // A non-frame continuation belongs to the preceding exception message; keep raw text when ambiguous.
    const node = ensureRoot();
    if (!node.frames.length && node.message) node.message += `\n${t}`;
    else if (!node.message && !/^at\s/.test(t)) node.message = t;
    else node.frames.push({ type: 'text', text: t });
    node.rawLines.push(t);
  }
  return { type: 'trace', exceptions: roots, raw: text, truncated: /(?:Exception|Error|AggregateException)\s*:\s*$/.test(text.trim()) };
}

/** Render normalized trace as readable plain text. */
export function formatPlain(parsed, options = {}) {
  const collapse = options.collapseFramework !== false;
  const out = [];
  const visit = (node, depth = 0) => {
    const indent = '  '.repeat(depth);
    out.push(`${indent}${node.header}${node.message ? `: ${node.message.split('\n')[0]}` : ''}`);
    for (const line of node.message.split('\n').slice(1)) out.push(`${indent}  ${line}`);
    let hidden = [];
    const flush = () => { if (hidden.length) { out.push(`${indent}  … ${hidden.length} framework/third-party frame${hidden.length === 1 ? '' : 's'} collapsed`); hidden = []; } };
    for (const item of node.frames) {
      if (item.type === 'frame' && collapse && item.category === 'framework') { hidden.push(item); continue; }
      flush();
      if (item.type === 'frame') out.push(`${indent}  at ${item.method}${item.location ? ` in ${item.location.file}:line ${item.location.line}` : ''}`);
      else out.push(`${indent}  ${item.text || item.raw || ''}`);
    }
    flush();
    for (const child of node.children) visit(child, depth + 1);
  };
  for (const ex of parsed.exceptions) { if (out.length) out.push(''); visit(ex); }
  if (!out.length && parsed.raw) out.push(parsed.raw.trim());
  return out.join('\n');
}

/** Escape untrusted trace content and render structured HTML for log viewers. */
export function formatHtml(parsed, options = {}) {
  const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const visit = node => {
    let frames = '', hidden = [];
    const flush = () => { if (hidden.length) { frames += `<details class="noise"><summary>${hidden.length} framework/third-party frame${hidden.length === 1 ? '' : 's'}</summary><div class="noise-frames">${hidden.map(f => `<div class="frame external">${escape(f.method)}</div>`).join('')}</div></details>`; hidden = []; } };
    for (const item of node.frames) {
      if (item.type === 'frame' && options.collapseFramework !== false && item.category === 'framework') { hidden.push(item); continue; }
      flush();
      if (item.type === 'frame') frames += `<div class="frame ${item.category === 'application' ? 'app' : 'external'}"><span class="method">${escape(item.method)}</span>${item.location ? `<span class="location"> — ${escape(item.location.file)}:${item.location.line}</span>` : ''}</div>`;
      else frames += `<div class="${item.type === 'marker' ? 'marker' : 'frame external'}">${escape(item.text || item.raw || '')}</div>`;
    }
    flush();
    return `<section class="exception"><div class="exception-title">${escape(node.header)}</div>${node.message ? `<div class="exception-message">${escape(node.message)}</div>` : ''}${frames ? `<div class="trace-label">STACK TRACE</div>${frames}` : ''}${node.children.map(visit).join('')}</section>`;
  };
  return parsed.exceptions.map(visit).join('') || `<section class="exception"><div class="exception-message">${escape(parsed.raw || 'No trace text.')}</div></section>`;
}
