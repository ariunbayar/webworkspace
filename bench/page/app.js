const COLORS = { "Google Chrome":"#4285f4", "Claude Code":"#c96442", "Vim":"#019833",
  "Neovim":"#019833", "Viber":"#7360f2", "Firefox":"#ff7139", "memmon":"#7a5cd6",
  "Terminal":"#5a5852", "VS Code":"#0078d4", "Files":"#77767b", "Slack":"#4a154b" };
const PALETTE = ["#2f7d8c","#a8642b","#7a5cd6","#3f7d3f","#94566f","#736b5e"];
// an app not named above gets a colour from its name, so it keeps it across reloads
const colorOf = a => COLORS[a] || (COLORS[a] = PALETTE[[...String(a)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length]);
const SHELL_NAMES = new Set(['bash', 'sh', 'zsh', 'fish', 'dash', 'tmux', 'screen']);
const baseName = p => String(p).split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() || String(p);
const shortPath = p => String(p || '').replace(/^\/home\/[^/]+/, '~').replace(/^(~\/|\/)(?:[^/]+\/){2,}([^/]+\/[^/]+)$/, '$1…/$2');
const $ = s => document.querySelector(s);
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const utf8 = new TextEncoder();
// INSERT is wherever the keyboard is: a terminal or a document has it
const inInsert = () => document.body.classList.contains('insert');
// ids for things made here; two made in the same millisecond still differ
let idCount = 0;
const newId = () => Date.now().toString(36) + (idCount++ % 36).toString(36);

// The arrangement lives here: where each tile sits, kept per tile id, so a
// terminal we have not placed yet falls back to where the server laid it.
const store = {
  get(k, fb) { try { return JSON.parse(localStorage.getItem('bench.' + k)) ?? fb; }
               catch { return fb; } },
  set(k, v) { try { localStorage.setItem('bench.' + k, JSON.stringify(v)); } catch {} },
};
// renamed from winlist on 2026-11-20: carry this browser's old keys over, once
try {
  Object.keys(localStorage).filter(k => k.startsWith('winlist.')).forEach(k => {
    const n = 'bench.' + k.slice(8);
    if (localStorage.getItem(n) === null) localStorage.setItem(n, localStorage.getItem(k));
    localStorage.removeItem(k);
  });
} catch {}

let data = null, failures = 0, sel = null;
// Shift+click gathers tiles: with two or more here the ⋯ menu (Ctrl+,) closes them
// together. `sel` stays the last one touched; fewer than two is just a pick.
const multi = new Set();
let started = null;                        // which run of the server we are talking to
let bare = store.get('bare', true);        // top bar folded away, the surface takes the page
let layout = store.get('layout', {});      // window id -> [x, y] on the virtual screen
let zoom = store.get('zoom', 0);           // 0 until we have measured a fit
// a zoom kept from before snapping near 1:1 existed is snapped now: see zoomAbout
if (zoom && zoom !== 1 && Math.abs(zoom - 1) <= 0.1) zoom = 1;
let origin = store.get('origin', [0, 0]);  // where the surface sits in the frame
// The cards on the board live on the server, so every browser shows the same
// board: where one sits and how big it is go back to it.
let links = [];
const pend = new Map();      // card id -> {card, seq, doneAt}: told the server, not yet seen back
const knownAt = new Map();   // card id -> 'x,y' the server last had
let editSeq = 0;
function sendCard(l, fields) {             // fields that changed; null takes it off the board
  const seq = ++editSeq;
  pend.set(l.id, { card: fields && l, seq, doneAt: 0 });
  fetch('/api/links/' + encodeURIComponent(l.id),
        fields ? { method: 'PATCH', body: JSON.stringify(fields) } : { method: 'DELETE' })
    .catch(() => {})
    .finally(() => { const p = pend.get(l.id); if (p && p.seq === seq) p.doneAt = Date.now(); });
}
// Groups, where the windows' tiles sit and how much their photos are scaled
// live on the server too. A save waits a moment, since a drag saves often, and
// a poll never undoes what this page has sent and not yet seen back.
let arrangeKnown = false;    // the first poll has said whether the server has one
let arrangeAt = '';          // what the server last had
let arrangeTimer = 0, arrangeBusy = 0, arrangeDone = 0;
const arrangeNow = () => JSON.stringify({ groups,   // the server's key order, so an echo compares equal
  layout: Object.fromEntries(Object.entries(layout).filter(([k]) => !k.startsWith('link:') && !parkedIds().has(k))), scales });
const arrangeOf = a => JSON.stringify({ groups: a.groups, layout: a.layout, scales: a.scales });
// the browser's own copy goes to one backup key, not away, in case the server's is wrong
function backupLocal() {
  const had = Object.fromEntries(['groups', 'layout', 'scales'].map(k => [k, store.get(k, null)]).filter(([, v]) => v));
  if (!Object.keys(had).length) return;
  if (!store.get('arrangement.backup', null)) store.set('arrangement.backup', { ...had, at: new Date().toISOString() });
  Object.keys(had).forEach(k => { try { localStorage.removeItem('bench.' + k); } catch {} });
}
function saveArrange() {
  if (!arrangeKnown) return;           // not yet known whether the server's wins
  clearTimeout(arrangeTimer);
  arrangeTimer = setTimeout(sendArrange, 400);
}
async function sendArrange() {
  arrangeTimer = 0;
  const body = arrangeNow();
  arrangeBusy++;
  try {
    const r = await fetch('/api/arrangement', { method: 'PUT', body });
    if (r.ok) {
      arrangeAt = body;
      backupLocal();
    }
  } catch {}
  arrangeBusy--;
  arrangeDone = Date.now();
}
// what the server holds, unless this page has a change of its own on the way,
// is under the pointer, or is being typed into
function takeArrange(a, asked) {
  if (!arrangeKnown) {
    arrangeKnown = true;
    if (!a) {                          // none yet: this browser's is the first, if it has one
      if (groups.length || Object.keys(scales).length || Object.keys(layout).some(k => !k.startsWith('link:'))) return sendArrange();
      return;
    }
  } else if (!a || arrangeTimer || arrangeBusy || arrangeDone >= asked
             || document.querySelector('.dragging') || document.activeElement?.isContentEditable) return;
  if (arrangeOf(a) === arrangeAt) return;
  arrangeAt = arrangeOf(a);
  groups = a.groups;
  scales = a.scales;
  const cards = Object.entries(layout).filter(([k]) => k.startsWith('link:'));
  layout = { ...a.layout, ...Object.fromEntries(cards) };
  backupLocal();
}
const saveLayout = () => {
  saveArrange();
  for (const l of links) {
    const at = layout['link:' + l.id];
    if (!at || (at[0] === l.x && at[1] === l.y)) continue;
    // an attached card's spot is worked out by each page from its terminal's
    // own size, never shared (the pages measure terminals differently); only
    // a card the server has no spot for yet sends one (its arrival)
    if (l.stick && l.x != null && data && data.windows.some(v => v.term && v.term.session === l.stick.t)) continue;
    [l.x, l.y] = at;
    knownAt.set(l.id, at + '');
    sendCard(l, { x: l.x, y: l.y });
  }
};
let toastTimer = 0;
function toast(html, ms = 2600, click = null) {
  const t = $('#toast');
  t.innerHTML = html;
  t.onclick = click;                       // a toast with something to do takes clicks
  t.classList.toggle('link', !!click);
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

// A drag's three listeners, put on together; what comes back takes them off.
function follow(target, move, end) {
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', end);
  target.addEventListener('pointercancel', end);
  return () => {
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', end);
    target.removeEventListener('pointercancel', end);
  };
}
const CAP_H = 28;                          // screen px: a tile's caption, as .cap sets it
const GRID = 40;                           // virtual px: what moving and resizing snap to
// zoomed out to a quarter or less a cell is a few screen px, too fine to step
// across with the keyboard, so the grid doubles there
const gridStep = () => zoom <= 0.25 ? GRID * 2 : GRID;


// always the whole browser window, F11 not involved
document.body.classList.add('full', 'app');
function setBare(v) {
  bare = v;
  store.set('bare', v);
  document.body.classList.toggle('bare', v);
  $('#tray').textContent = v ? '▾' : '▴';
  render();
}
$('#tray').onclick = () => setBare(!bare);

// none of the plumbing shows on the page, so it gets a picture of its own
const archbox = $('#archbox');
const showArch = () => { if (!archbox.open) archbox.showModal(); };
$('#archclose').onclick = () => archbox.close();
// the bar only has room for the common keys; ? lists them all
// u asks for a URL; the server finds the page's title, as for one sent by curl
const linkbox = $('#linkbox');
function askLink() {
  if (linkbox.open) return;
  $('#linkurl').value = '';
  linkbox.returnValue = '';          // else Esc would reuse the last Add
  linkbox.showModal();
  $('#linkurl').focus();
}
linkbox.addEventListener('close', async () => {
  let url = $('#linkurl').value.trim();
  if (linkbox.returnValue !== 'add' || !url) return;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  try {
    const r = await fetch('/api/links', { method: 'POST', body: JSON.stringify({ from: 'page', url }) });
    const l = await r.json();
    if (r.ok) addCard(l);
  } catch {}
});

// p asks for a picture: a file on this machine or an image on the web
const imgbox = $('#imgbox');
function askImage(msg) {
  if (imgbox.open) return;
  $('#imgsrc').value = '';
  $('#imgsrc').placeholder = msg || 'Path to an image, or an image URL';
  if (msg) toast(esc(msg), 4000);     // a placeholder is faint, and gone at the first key
  imgbox.returnValue = '';
  imgbox.showModal();
  $('#imgsrc').focus();
}
imgbox.addEventListener('close', async () => {
  const image = $('#imgsrc').value.trim();
  if (imgbox.returnValue !== 'add' || !image) return;
  try {
    const r = await fetch('/api/links', { method: 'POST', body: JSON.stringify({ from: 'page', image }) });
    const l = await r.json();
    if (!r.ok) return askImage('Could not open it: ' + (l.error || 'unknown error'));
    addCard(l);
  } catch {}
});
// o asks for a text file; the server checks it is one before it is shown
const docbox = $('#docbox'), docHint = $('#docpath').placeholder;
function askDoc() {
  if (docbox.open) return;
  $('#docpath').value = '';
  $('#docpath').placeholder = docHint;
  docbox.returnValue = '';
  docbox.showModal();
  $('#docpath').focus();
}
docbox.addEventListener('close', async () => {
  const path = $('#docpath').value.trim();
  if (docbox.returnValue !== 'add' || !path) return;
  try {
    const r = await fetch('/api/links', { method: 'POST', body: JSON.stringify({ from: 'page', path }) });
    const l = await r.json();
    if (!r.ok) return alertDoc(l.error);
    addCard(l);
  } catch {}
});
// a file dropped on the box fills in its path: a file manager hands it over as
// a file:// URI, a terminal or an editor as plain text. A browser keeps the
// path of a bare File to itself (Chrome does so even from a file manager), so
// the server looks for one of that name, size and time under home
function droppedPath(dt) {
  const s = (dt.getData('text/uri-list') || dt.getData('text/plain') || '')
    .split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('#'));
  if (!s) return null;
  if (!s.startsWith('file://')) return s;
  try { return decodeURIComponent(new URL(s).pathname); } catch { return null; }
}
docbox.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; });
async function foundPath(f) {
  if (!f) return null;
  try {
    const q = new URLSearchParams({ name: f.name, size: f.size, mtime: f.lastModified });
    const r = await fetch('/api/find?' + q);
    return r.ok ? ((await r.json()).paths || [])[0] || null : null;
  } catch { return null; }
}
docbox.addEventListener('drop', async e => {
  e.preventDefault();
  e.stopPropagation();
  const file = e.dataTransfer.files[0];
  let path = droppedPath(e.dataTransfer);
  if (!path && file) {
    $('#docpath').value = '';
    $('#docpath').placeholder = 'Looking for ' + file.name + '…';
    path = await foundPath(file);
  }
  if (!path) return toast('Could not find ' + esc(file ? file.name : 'that file') + ' under home: paste its path instead', 4000);
  $('#docpath').value = path;
  docbox.close('add');
});
// A file dragged over the page shows where it can go, and dropped anywhere it
// opens as a card right there, if the text viewer can read it; else it says so
const carriesFile = dt => [...dt.types].some(t => t === 'Files' || t === 'text/uri-list');
let dragDepth = 0;
const dropzone = on => { if (!on) dragDepth = 0; $('#dropzone').hidden = !on; };
window.addEventListener('dragenter', e => {
  if (!carriesFile(e.dataTransfer) || docbox.open) return;
  dragDepth++;
  dropzone(true);
});
window.addEventListener('dragleave', () => { if (dragDepth && --dragDepth === 0) dropzone(false); });
window.addEventListener('dragover', e => {
  if (!carriesFile(e.dataTransfer)) return;
  e.preventDefault();                // else the browser leaves the board to show the file
  e.dataTransfer.dropEffect = 'copy';
});
window.addEventListener('drop', async e => {
  if (!carriesFile(e.dataTransfer)) return;
  e.preventDefault();
  dropzone(false);
  const file = e.dataTransfer.files[0], name = file ? file.name : 'that file';
  const box = $('#pan').getBoundingClientRect();
  const at = [(e.clientX - box.left - origin[0]) / zoom, (e.clientY - box.top - origin[1]) / zoom];
  const path = droppedPath(e.dataTransfer) || await foundPath(file);
  if (!path) return toast('Could not find ' + esc(name) + ' under home, so it cannot be opened', 4000);
  try {
    const r = await fetch('/api/links', { method: 'POST', body: JSON.stringify({ from: 'page', path }) });
    const l = await r.json();
    if (!r.ok) return toast('The text viewer cannot open ' + esc(name) + ': ' + esc(l.error || 'unknown error'), 4000);
    const w = linkWin(l);
    addCard(l, [at[0] - w.w / 2, at[1] - w.h / 2]);
  } catch {}
});
function alertDoc(msg) {            // said where you were typing, not in a modal
  askDoc();
  $('#docpath').value = '';
  $('#docpath').placeholder = 'Could not open it: ' + (msg || 'unknown error');
  toast('Could not open it: ' + esc(msg || 'unknown error'), 4000);
}
const helpbox = $('#helpbox');
const showHelp = () => {
  if (helpbox.open) return;
  $('#helpq').value = '';
  filterHelp();
  helpbox.showModal();
  $('#helpq').focus();
};
// every word must turn up in the row, key or words; a section with none left goes
function filterHelp() {
  const words = $('#helpq').value.toLowerCase().split(/\s+/).filter(Boolean);
  helpbox.querySelectorAll('.helpbody section').forEach(s => {
    let any = false;
    s.querySelectorAll('tr').forEach(tr => {
      const hit = words.every(w => tr.textContent.toLowerCase().includes(w));
      tr.hidden = !hit;
      if (hit) markWords(tr, words);
      any = any || hit;
    });
    s.hidden = !any;
  });
}

// the row starts again from its own markup each time, then each text node has
// the words wrapped where they fall; kbd and the rest stay as they were
function markWords(tr, words) {
  if (tr.plain === undefined) tr.plain = tr.innerHTML;
  tr.innerHTML = tr.plain;
  if (!words.length) return;
  const re = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
  const walk = document.createTreeWalker(tr, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walk.nextNode()) texts.push(walk.currentNode);
  texts.forEach(t => {
    if (!re.test(t.data)) return;
    re.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const m of t.data.matchAll(re)) {
      frag.append(t.data.slice(at, m.index));
      const mk = document.createElement('mark');
      mk.textContent = m[0];
      frag.append(mk);
      at = m.index + m[0].length;
    }
    frag.append(t.data.slice(at));
    t.replaceWith(frag);
  });
}
$('#helpq').oninput = filterHelp;
$('#helpclose').onclick = () => helpbox.close();

// ---- palette: one box to find an action, a tile or a group (:) -------------
const palbox = $('#palbox');
const ACTIONS = [
  ['New terminal', 't', () => newTerm()],
  ['Claude Code', 'c', () => newTerm({ claude: true })],
  ['Link card', 'u', () => askLink()],
  ['Picture', 'p', () => askImage()],
  ['Markdown file', 'o', () => askDoc()],
  ['Copy ref for Claude', 'y', () => copyRef()],
  ['Group', 'g', () => newGroup()],
  ['Overview / whole tile', 'Ctrl Ctrl', () => flipZoom()],
  ['Loupe', 'z', () => setLens(!lensOn)],
  ['Map of the surface', 'm', () => setMap(!mapPinned)],
  ['Top bar', 'b', () => setBare(!bare)],
  ['Filter', '/', () => { openQ(); }],
  ['Architecture', 'a', () => showArch()],
  ['Keys help', '?', () => showHelp()],
  ['Move/size picked tile', 'Super+Enter', () => {
    const w = selected();
    if (w) startTile(w);
    else toast('Click a tile first, then <kbd>Super+Enter</kbd>');
  }],
  // the whole arrangement goes, so it is marked and asks once more (see runPal)
].map(([name, key, run, danger]) => ({ kind: 'action', name, key, extra: '', run, danger }));
// the name is read each time the list is built (palItems spreads it), so the one row starts and stops
ACTIONS.push({ kind: 'action', get name() { return dbg ? 'Stop debugging' : 'Debug an area'; }, key: 'd', extra: '',
  run: () => debugArea() });
let palRows = [], palAt = 0, palArmed = null;

// the groups and tiles as they are right now, so the list is never stale
function palItems() {
  const gs = groups.map(g => ({ id: 'group:' + g.id, kind: 'group', name: g.name, key: '', extra: g.dir || '',
    run: () => fitGroup(g) }));
  const ws = (data ? data.windows : []).map(w => {
    const t = w.term && terms.get(w.term.session);
    return { id: w.id, kind: kindOf(w.id) === 'term' ? 'terminal' : kindOf(w.id), key: '',
      name: w.title || (t && t.title) || w.app || '', extra: haystack(w),
      run: () => { sel = w.id; render(); reveal(); } };
  });
  const bms = Object.keys(marks).sort().map(n => ({ kind: 'bookmark', key: n, name: markName(marks[n]), extra: '',
    run: () => jumpMark(+n) })).filter(r => r.name);
  return [...bms, ...ACTIONS, ...gs, ...ws];
}

// bring the group to fill the frame, as fitAll does for everything
function fitGroup(g) {
  const pan = $('#pan'), pad = 24;
  zoom = clamp(Math.min((pan.clientWidth - pad * 2) / g.w, (pan.clientHeight - pad * 2) / g.h));
  origin = [(pan.clientWidth - g.w * zoom) / 2 - g.x * zoom,
            (pan.clientHeight - g.h * zoom) / 2 - g.y * zoom];
  store.set('zoom', zoom);
  store.set('origin', origin);
  render();
}

// every word must be somewhere; a name that starts with it beats one that has
// it at a word start, which beats one that has it inside a word
function palScore(it, words) {
  const name = it.name.toLowerCase(), all = name + ' ' + it.extra.toLowerCase();
  let s = 0;
  for (const w of words) {
    if (name.startsWith(w)) s += 4;
    else if (name.includes(' ' + w)) s += 3;
    else if (name.includes(w)) s += 2;
    else if (all.includes(' ' + w)) s += 1;
    else if (!all.includes(w)) return -1;
  }
  return s;
}

const KIND_ORDER = { bookmark: -1, action: 0, group: 1 };
function palFind() {
  const words = $('#palq').value.toLowerCase().split(/\s+/).filter(Boolean);
  let rows = palItems();
  if (!words.length) rows = rows.filter(r => r.kind === 'bookmark' || r.kind === 'action' || r.kind === 'group');
  else {
    rows.forEach(r => { r.score = palScore(r, words); });
    rows = rows.filter(r => r.score >= 0)
      .sort((a, b) => b.score - a.score || (KIND_ORDER[a.kind] ?? 2) - (KIND_ORDER[b.kind] ?? 2));
  }
  palRows = rows;
  palAt = 0;
  palArmed = null;
  const list = $('#pallist');
  list.textContent = '';
  rows.forEach((r, i) => {
    const el = document.createElement('div');
    el.className = 'palrow';
    el.setAttribute('role', 'option');
    if (r.danger) el.classList.add('danger');
    el.innerHTML = `<span class="palkind">${r.kind}</span>`
      + (r.danger ? `<span class="palwarn" title="Can't be undone">⚠</span>` : '')
      + `<span class="palname">${esc(r.name)}</span>`
      + (r.key ? `<kbd>${esc(r.key)}</kbd>` : '');
    if (words.length) markWords(el.querySelector('.palname'), words);
    el.onmousemove = () => palPick(i, false);
    el.onclick = () => runPal(r);
    list.append(el);
  });
  if (!rows.length) list.innerHTML = '<div class="palnone">Nothing matches</div>';
  palPick(0);
}
function palPick(i, scroll = true) {
  palAt = i;
  [...$('#pallist').children].forEach((el, j) => el.classList.toggle('on', j === i));
  const el = $('#pallist').children[i];
  if (scroll && el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
}
// closed first, so a dialog the action opens does not land under this one
function runPal(r) {
  // one that can't be undone runs on a second Enter or click; the box stays open
  if (r.danger && palArmed !== r) {
    palArmed = r;
    const el = $('#pallist').children[palRows.indexOf(r)];
    if (el) el.querySelector('.palname').textContent = r.name + ': can\'t be undone. Enter again to confirm';
    return;
  }
  palbox.close();
  r.run();
}
const showPalette = () => {
  if (palbox.open) return;
  $('#palq').value = '';
  palFind();
  palbox.showModal();
  $('#palq').focus();
};
$('#palq').oninput = palFind;
palbox.addEventListener('keydown', e => {
  e.stopPropagation();               // none of these are the page's keys
  const n = palRows.length;
  const step = e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n') ? 1
    : e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p') ? -1 : 0;
  if (step) { e.preventDefault(); if (n) palPick((palAt + step + n) % n); }
  else if (e.key === 'Enter') { e.preventDefault(); if (palRows[palAt]) runPal(palRows[palAt]); }
});
// Ctrl tapped twice, on its own: between the overview and the picked tile
// shown whole in the middle. A small tile stops at 100%, the one zoom where a
// terminal is not scaled at all, so its text lands on whole pixels; a big one
// goes below it. With none picked it is the overview and 100%, about the middle.
// Ctrl alone sends nothing to a terminal, so it works in every mode, typing
// included.
const OVERVIEW = 0.3;
function flipZoom() {
  const w = selected(), el = w && elOf(w);
  // a terminal folded away in its card is out of sight: nothing to fit
  const whole = w && el && !el.classList.contains('folded');
  let fit = 1;
  if (whole) {
    // part of a tile stays at screen size whatever the zoom: a terminal's
    // caption, and everything around the terminal in an expanded tool card
    const pan = $('#pan');
    let fw = 0, fh = w.term || w.husk ? el.querySelector('.cap').offsetHeight : 0, sw = w.w, sh = w.h - fh;
    if (w.fitted) {                  // w.w and w.h carry those parts at this zoom (fitToolCard)
      const t = terms.get(w.link.run);
      fw = 2 * TPAD + 2;
      fh = toolTop(w) + TPAD + 1 + (t && t.capH || CAP_H);
      sw = w.w - fw / zoom;
      sh = w.h - fh / zoom;
    }
    fit = clamp(Math.min(1, (pan.clientWidth - 48 - fw) / sw, (pan.clientHeight - 48 - fh) / sh));
  }
  // from the overview it is always in, or a fit near 30% would never be left
  const near = z => Math.abs(zoom - z) < 0.05;
  const out = !near(OVERVIEW) && (near(1) || near(fit));
  const to = out ? OVERVIEW : fit;
  if (whole && !out) {
    // not zoomAbout: it would snap a fit just under 100% up, and cut the tile off
    clearTimeout(snapRest);
    zoom = to;
    store.set('zoom', zoom);
    render();                        // placed at the new zoom, then measured
    const p = $('#pan').getBoundingClientRect(), r = el.getBoundingClientRect();
    shift(p.left + p.width / 2 - r.left - r.width / 2, p.top + p.height / 2 - r.top - r.height / 2);
  } else if (el) {
    const r = el.getBoundingClientRect();
    zoomAbout(to, r.left + r.width / 2, r.top + r.height / 2);
  } else setZoom(to);
  if (to === 1) wholePixels();
  toast((out ? 'overview ' : '') + Math.round(to * 100) + '%', 900);
}
// a tap is Ctrl down and up with no other key, click or wheel in between;
// two within 350 ms is the double
let ctrlClean = false, ctrlLast = 0;
addEventListener('keydown', e => {
  if (e.key === 'Control') { if (!e.repeat) ctrlClean = true; }
  else ctrlClean = false, ctrlLast = 0;
}, true);
addEventListener('keyup', e => {
  if (e.key !== 'Control' || !ctrlClean) return;
  ctrlClean = false;
  if (e.timeStamp - ctrlLast < 350) { ctrlLast = 0; flipZoom(); }
  else ctrlLast = e.timeStamp;
}, true);
for (const t of ['pointerdown', 'wheel']) addEventListener(t, () => { ctrlClean = false; ctrlLast = 0; }, true);
addEventListener('blur', () => { ctrlClean = false; ctrlLast = 0; });
// a touch carries no modifier state on some systems, so Shift is tracked from the
// keyboard itself: Shift held + a finger on a tile still gathers it
let shiftHeld = false;
addEventListener('keydown', e => { if (e.key === 'Shift') shiftHeld = true; }, true);
addEventListener('keyup', e => { if (e.key === 'Shift') shiftHeld = false; }, true);
addEventListener('blur', () => { shiftHeld = false; });
const shifted = e => e.shiftKey || shiftHeld;
// and on whole screen pixels too: half a pixel off and the text smears
function wholePixels() {
  const box = $('#pan').getBoundingClientRect();
  shift(Math.round(box.left + origin[0]) - box.left - origin[0],
        Math.round(box.top + origin[1]) - box.top - origin[1]);
}
addEventListener('resize', render);
// the frame can change size without a window resize (bar folded, layout settled): the edge marks are measured against it
new ResizeObserver(markEdges).observe($('#pan'));
// overflow:hidden still lets the browser scroll the frame to bring a focused
// terminal into view, and everything inside it, edge marks too, slides off
// its place. The surface is placed by origin, never scrolled: put it back
$('#pan').addEventListener('scroll', e => {
  e.target.scrollTop = 0;
  e.target.scrollLeft = 0;
  markEdges();
});
$('#q').addEventListener('input', () => { sel = null; render(); });
// hidden until asked for (/ or the palette); stays while it holds text, folds when it empties and loses focus
const openQ = () => { if (bare) setBare(false); $('#q').classList.add('on'); $('#q').focus(); };
const foldQ = () => { if (!$('#q').value) $('#q').classList.remove('on'); };
$('#q').addEventListener('blur', foldQ);

// ---- / finds a tile: a list under the box, the view following the one lit --
// ↑↓ or a hover lights a row and the view goes there, picked; Enter keeps it
// (Shift+Enter goes into it), and Esc or a press away puts back the view and
// pick you started from. Keeping one clears the filter: you went somewhere.
let qStart = null, qRows = [], qAt = -1;
const qlist = $('#qlist');
function qFind() {
  const match = visible();
  qRows = $('#q').value.trim() && data ? data.windows.filter(match).slice(0, 12) : [];
  qAt = -1;
  qlist.textContent = '';
  qRows.forEach((w, i) => {
    const el = document.createElement('div'), t = w.term && terms.get(w.term.session);
    el.className = 'palrow';
    el.innerHTML = `<span class="palkind">${{ term: 'terminal', card: 'card', husk: 'ended', window: 'window' }[kindOf(w.id)]}</span>`
      + `<span class="palname">${esc(w.link ? shownTitle(w) : w.title || (t && t.title) || w.app || '')}</span>`
      + (markOf(w.id) ? `<kbd>${markOf(w.id)}</kbd>` : '');
    el.onmousemove = () => { if (qAt !== i) qLight(i); };
    qlist.append(el);
  });
  const r = $('#q').getBoundingClientRect();
  qlist.style.left = r.left + 'px';
  qlist.style.top = r.bottom + 4 + 'px';
  qlist.hidden = !qRows.length;
}
function qLight(i) {
  if (!qStart) qStart = { zoom, origin: [...origin], sel };
  qAt = i;
  [...qlist.children].forEach((el, j) => el.classList.toggle('on', j === i));
  qlist.children[i].scrollIntoView({ block: 'nearest' });
  goToPing(qRows[i].id);
}
function qDone(keep, enter) {
  const w = keep && qRows[qAt];
  qlist.hidden = true;
  qRows = []; qAt = -1;
  if (w) {
    qStart = null;
    $('#q').value = '';
    $('#q').blur();
    sel = w.id;
    render();
    if (enter) activate(w.id);
    return;
  }
  if (qStart) {
    ({ zoom, origin, sel } = qStart);
    qStart = null;
    store.set('zoom', zoom); store.set('origin', origin);
    render();
  }
}
$('#q').addEventListener('input', qFind);
$('#q').addEventListener('keydown', e => {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (step && qRows.length) {
    e.preventDefault();
    return qLight(qAt < 0 ? (step > 0 ? 0 : qRows.length - 1) : (qAt + step + qRows.length) % qRows.length);
  }
  if (e.key === 'Enter' && qAt >= 0) { e.preventDefault(); e.stopPropagation(); return qDone(true, e.shiftKey); }
  if (e.key === 'Escape') {                         // the box clears, and the view goes back
    e.preventDefault(); e.stopPropagation();
    const back = !!qStart;
    qDone(false);
    $('#q').value = '';
    $('#q').blur();
    if (!back) sel = null;
    render();
  }
});
// a press on the list must not take the focus from the box first
qlist.addEventListener('pointerdown', e => {
  e.preventDefault();
  const row = e.target.closest('.palrow');
  if (row) { qAt = [...qlist.children].indexOf(row); qDone(true); }
});
$('#q').addEventListener('blur', () => { if (!qlist.hidden) qDone(false); });

// A window that has closed leaves its place behind in the layout. It is let go
// once it has been missing for a minute of polls — not on the first, since a
// window can blink out while it is being remapped — and a terminal's place is
// kept while the terminal server is not answering, when they all look gone.
const missing = new Map();        // window id -> polls it has been absent for
function forgetGone() {
  const here = new Set(data.windows.map(w => w.id));
  const ptyDown = !data.pty || !data.pty.on || data.pty.error;
  let changed = false;
  Object.keys(layout).forEach(id => {
    if (here.has(id) || (id.startsWith('husk:') && husks.has(id.slice(5))) || (ptyDown && id.startsWith('web:'))) return missing.delete(id);
    const n = (missing.get(id) || 0) + 1;
    missing.set(id, n);
    if (n >= 30) { delete layout[id]; delete scales[id]; missing.delete(id); changed = true; }
  });
  if (changed) saveLayout();
}

async function poll() {
  const asked = Date.now();
  if (dbg) dbgEv('poll.start');
  try {
    const r = await fetch('/api/windows');
    const got = await r.json();
    // an error answer is no board: keep the last good one
    if (!r.ok || !Array.isArray(got.windows)) throw new Error(got.error || r.status);
    data = got;
    if (dbg) dbgPoll(got);
    takeArrange(got.arrange, asked);
    data.windows.forEach(w => { if (scales[w.id]) { w.w *= scales[w.id]; w.h *= scales[w.id]; } });
    takePings(data.pings || [], asked);
    cstate = data.claude || {};
    claudeOn = new Set(data.claude_on || []);
    takeLinks(data.links || [], asked);
    if (links.some(l => l.diff && !diffs.has(l.diff))) readDiffs();   // a diff card from before a reload
    data.windows.push(...links.map(linkWin));
    // one sent from outside — a shell, an agent — is placed by the first page to see it, in the Inbox
    links.filter(l => l.x == null && !pend.has(l.id)).forEach(l => l.origin === 'api' ? arrivedCard(l) : addCard(l, null, true));
    forgetGone();
    tellTerms();
    failures = 0;
    // restarted from its terminal: the page it served is the old one
    if (started !== null && data.started !== started) return location.reload();
    started = data.started;
  } catch { failures++; }
  render();
  if (dbg) dbgEv('poll.end', { ok: !failures });
}

// every word has to be somewhere in what the tile is: its title, app, the
// program and folder of a terminal, a card's address
function haystack(w) {
  const t = w.term && terms.get(w.term.session);
  return [w.title, w.app, w.cls, t && t.title, w.term && w.term.running, w.term && w.term.cwd,
          w.link && (w.link.url || w.link.path || w.link.image || w.link.tool || w.link.diff || w.link.text)
         ].filter(Boolean).join(' ').toLowerCase();
}
function visible() {
  const words = $('#q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return w => !words.length || words.every(q => haystack(w).includes(q));
}

// ---- groups: a frame you put windows in, and move together ----------------
let groups = store.get('groups', []);   // [{id, name, x, y, w, h, dir?}] in surface px; dir is where its new terminals start
const groupEls = new Map();

function newGroup() {
  const w = 1600, h = 1000, [cx, cy] = viewCenter();
  const [x, y] = clearSpot([cx - w / 2, cy - h / 2]);
  // numbered, and named straight away: a group called Group says nothing
  const used = new Set(groups.map(g => g.name));
  let n = 1;
  while (used.has(n === 1 ? 'Group' : 'Group ' + n)) n++;
  const g = { id: newId(), name: n === 1 ? 'Group' : 'Group ' + n, x, y, w, h };
  groups.push(g);
  saveGroups();
  render();
  const el = groupEls.get(g.id);
  if (el) rename(g, el.querySelector('.gname'));
}

const saveGroups = saveArrange;

function placeGroup(el, g) {
  el.style.left = g.x * zoom + 'px';
  el.style.top = g.y * zoom + 'px';
  el.style.width = g.w * zoom + 'px';
  el.style.height = g.h * zoom + 'px';
}

// only a window wholly inside is the group's: one hanging over the edge stays put
function members(g) {
  return data.windows.filter(w => {
    const [x, y] = seatOf(w);
    return x >= g.x && y >= g.y && x + w.w <= g.x + g.w && y + w.h <= g.y + g.h;
  });
}

function carryGroup(e, g, el) {
  if (e.button || pointers.size > 1) return;   // a second finger means pinch
  e.preventDefault();
  e.stopPropagation();                  // the caption is not the surface: no pan
  const sx = e.clientX, sy = e.clientY, gx = g.x, gy = g.y;
  const riders = members(g).map(w => [w, seatOf(w), layout[w.id]]);
  el.classList.add('dragging');
  el.setPointerCapture(e.pointerId);
  showGrid(true);
  const move = ev => {
    const dx = snap((ev.clientX - sx) / zoom), dy = snap((ev.clientY - sy) / zoom);
    g.x = gx + dx; g.y = gy + dy;
    placeGroup(el, g);
    riders.forEach(([w, [x, y]]) => {
      layout[w.id] = [x + dx, y + dy];
      const t = tileEls.get(w.id);
      if (t) place(t, w);
    });
    followSticks();                    // cards attached to a terminal in it, wherever they sit
  };
  const done = undo => {
    off();
    el.classList.remove('dragging');
    showGrid(false);
    letGo = null;
    if (undo === true) {             // a pinch began: the group and its windows go back
      g.x = gx; g.y = gy;
      riders.forEach(([w, , had]) => { if (had) layout[w.id] = had; else delete layout[w.id]; });
    }
    saveGroups();
    saveLayout();
    render();
  };
  letGo = () => done(true);
  const off = follow(el, move, done);
}

function sizeGroup(e, g, el) {
  if (e.button || pointers.size > 1) return;   // a second finger means pinch
  e.preventDefault();
  e.stopPropagation();
  const sx = e.clientX, sy = e.clientY, w0 = g.w, h0 = g.h;
  el.setPointerCapture(e.pointerId);
  showGrid(true);
  const move = ev => {
    g.w = Math.max(GRID * 4, snap(w0 + (ev.clientX - sx) / zoom));
    g.h = Math.max(GRID * 3, snap(h0 + (ev.clientY - sy) / zoom));
    placeGroup(el, g);
  };
  const off = follow(el, move, () => {
    off();
    showGrid(false);
    saveGroups();
  });
}

// a double click on the name renames it; Enter or leaving keeps the new one
function rename(g, name) {
  name.contentEditable = 'true';
  name.focus();
  getSelection().selectAllChildren(name);
  const end = () => {
    name.contentEditable = 'false';
    g.name = name.textContent.trim() || 'Group';
    name.textContent = g.name;
    saveGroups();
  };
  name.addEventListener('blur', end, { once: true });
  name.onkeydown = ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); name.blur(); }
  };
}

// the tools chip: what the group's folder can run, from its tmp/.bench-tools.yml
// file, read afresh each time it is opened
async function showTools(g, chip) {
  closeTools();
  const res = await fetch('/api/tools?dir=' + encodeURIComponent(g.dir))
    .then(r => r.json()).catch(() => null);
  if (!res || !res.tools) return void toast('Could not read the tools: ' + esc((res && res.error) || 'no answer from the server'), 4000);
  if (!res.tools.length) return void toast(`No tools in ${esc(shortPath(g.dir))}: list them in <code>tmp/.bench-tools.yml</code> (<code>- name: … run: …</code>)`, 6000);
  const menu = document.createElement('div');
  menu.id = 'tools';
  menu.setAttribute('role', 'menu');
  res.tools.forEach((t, i) => {
    const b = document.createElement('button');
    b.setAttribute('role', 'menuitem');
    b.title = t.cmd;
    b.innerHTML = `<kbd>${i + 1}</kbd><span><b>${esc(t.name)}</b>${t.about ? `<small>${esc(t.about)}</small>` : ''}</span>`;
    b.onclick = () => { closeTools(); toolButton(g, t); };
    menu.append(b);
  });
  const r = chip.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(r.left, innerWidth - 340)) + 'px';
  menu.style.top = r.bottom + 4 + 'px';
  document.body.append(menu);
  const items = [...menu.children];
  items[0].focus();
  menu.addEventListener('keydown', e => {
    e.stopPropagation();
    const at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); return closeTools(); }
    if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); items[(at + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
    const n = +e.key;
    if (n >= 1 && n <= items.length) { e.preventDefault(); items[n - 1].click(); }
  });
  setTimeout(() => addEventListener('pointerdown', outside), 0);
}
function outside(e) { if (!e.target.closest('#tools')) closeTools(); }

// picking a tool puts its button on the surface, in the group; pressing that
// is what runs it, so a server you start every morning is one click away
async function toolButton(g, t) {
  const r = await fetch('/api/links', { method: 'POST', body: JSON.stringify({ tool: t.name, dir: g.dir, from: 'page' }) })
    .catch(() => null);
  const l = r && await r.json().catch(() => null);
  if (!r || !r.ok || !l) return void toast('Could not add the button: ' + esc((l && l.error) || 'no answer from the server'), 4000);
  const w = linkWin(l);
  let at = dropAt(w.w, w.h);
  if (!inGroup(g, [at[0] + w.w / 2, at[1] + w.h / 2])) at = [g.x + GRID, g.y + 2 * GRID];
  addCard(l, at);
}

// a tool is run afresh each press, in a new terminal beside its button, with
// whatever the script or tmp/.bench-tools.yml says now. One marked
// `confirm: true` (a deploy) runs on a second press within ARM_MS; the first
// only arms the button, so a slip starts nothing. The armed state is read and
// cleared before the fetch, and a press while that button's fetch is still out
// is dropped, so a double-click on the confirming press runs the tool once
const ARM_MS = 3000;
let armed = null;                     // { id, timer } of the button waiting for its second press
function disarm() {
  if (!armed) return;
  clearTimeout(armed.timer);
  const { id, w } = armed;
  armed = null;
  const pic = w && tileEls.get(id) && tileEls.get(id).querySelector('.pic.tool');
  if (pic) toolCard(pic, w);
}
// A button knows the terminal it last started (`run` on its card, kept by the
// server so a reload or another page knows it too). "Running" means the tool's
// COMMAND is still going, not that its terminal is open: the wrapper in
// bench_server.py prints an OSC 777 marker when the command ends, just before
// the leftover shell starts, and mount() notes it in toolDone. A session that
// is gone from the list (closed, ended, a reboot's husk) is not running either.
const toolDone = new Set();           // session ids whose command has finished
// What a tool's output said about its run, found by the page in the terminal's
// stream (a reload replays it): the exit code and seconds from the done marker,
// the latest line, the steps and the links the script printed (OSC 777
// `bench-tool-step;<name>`, `bench-tool-link;<url>;<label>`)
const toolInfo = new Map();           // session id -> {code, secs, line, steps, links}
const infoOf = id => { let i = toolInfo.get(id); if (!i) toolInfo.set(id, i = { code: null, secs: null, line: '', steps: [], links: [] }); return i; };
const MAX_LINKS = 4, MAX_STEPS = 6;
function lastLine(term) {
  const b = term.buffer.active, end = b.baseY + term.rows - 1;
  for (let i = end; i >= Math.max(0, end - 200); i--) {
    const ln = b.getLine(i), s = ln && ln.translateToString(true).trim();
    if (s) return s.slice(0, 300);
  }
  return '';
}
function toolMarker(id, term, d) {
  const [kind, ...rest] = d.split(';');
  if (!kind.startsWith('bench-tool-')) return false;
  const i = infoOf(id);
  if (kind === 'bench-tool-done') {
    if (toolDone.has(id)) return true;
    i.line = lastLine(term) || i.line;               // before the shell that is left behind draws its prompt
    i.code = rest[0] !== undefined && /^\d+$/.test(rest[0]) ? +rest[0] : null;
    i.secs = rest[1] !== undefined && /^\d+$/.test(rest[1]) ? +rest[1] : null;
    toolDone.add(id);
  } else if (kind === 'bench-tool-step') {
    const name = rest.join(';').trim();
    if (!name || (i.steps.length && i.steps[i.steps.length - 1] === name)) return true;
    i.steps.push(name);
  } else if (kind === 'bench-tool-link') {
    const url = (rest[0] || '').trim(), label = rest.slice(1).join(';').trim();
    if (!/^https?:\/\//i.test(url)) return true;
    i.links = i.links.filter(v => v.url !== url);
    i.links.push({ url, label });
    if (i.links.length > MAX_LINKS) i.links.shift();
  } else return true;
  redrawTools();
  return true;
}
// the latest line is read while the run goes, at most a few times a second,
// and written straight into the card: no redraw of the board for it
const lineTimers = new Map();
function toolLineSoon(id, term) {
  if (lineTimers.has(id) || toolDone.has(id) || !links.some(l => l.tool && l.run === id)) return;
  lineTimers.set(id, setTimeout(() => {
    lineTimers.delete(id);
    if (toolDone.has(id)) return;
    const i = infoOf(id), s = lastLine(term);
    if (s && s !== i.line) { i.line = s; paintLine(id); }
  }, 250));
}
function paintLine(id) {
  const l = links.find(v => v.tool && v.run === id), el = l && tileEls.get('link:' + l.id);
  const e = el && el.querySelector('.tline');
  if (e) e.textContent = infoOf(id).line;
}
function toolRunning(l) {
  return !!(l.run && !toolDone.has(l.run) && data && data.windows.some(v => v.term && v.term.session === l.run && v.term.alive));
}
// a card is only redrawn when its key changes, so running goes into the key
let redrawQueued = false;
const redrawTools = () => {
  if (redrawQueued) return;
  redrawQueued = true;
  requestAnimationFrame(() => { redrawQueued = false; if (data) render(); });
};
// the terminals that live inside a tool card, and the card of one
const toolOf = session => links.find(l => l.tool && l.run === session);
const parkedIds = () => new Set(links.filter(l => l.tool && l.run).map(l => 'web:' + l.run));
const toolHostWin = session => { const l = toolOf(session); return l && data && data.windows.find(w => w.id === 'link:' + l.id); };
// the terminal's own window when the card is expanded and its terminal is alive
const toolTerm = l => l.tool && l.open && l.run && data
  ? data.windows.find(v => v.term && v.term.alive && v.term.session === l.run) : null;
// idle, run, ok or fail: what the card says about its last run
function toolState(l) {
  if (!l.run || !data || !data.windows.some(v => v.term && v.term.session === l.run && v.term.alive)) return 'idle';
  if (!toolDone.has(l.run)) return 'run';
  const c = infoOf(l.run).code;
  return c === null || c === 0 ? 'ok' : 'fail';
}
const fmtSecs = s => s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's';
const toolBusy = new Set();           // ids of buttons with a press still resolving
async function runTool(l, w, restart) {
  if (toolBusy.has(w.id)) return;
  const live = toolRunning(l);
  // the confirming second press of a restart is a restart, however it is made
  if (armed && armed.id === w.id && armed.restart) restart = true;
  // pressing a running tool opens its card up to show the terminal; only Shift or ↻ starts it over
  if (live && !restart) {
    disarm();
    setOpen(w, true);
    sel = 'web:' + l.run;
    return render();
  }
  const wasArmed = !!(armed && armed.id === w.id);
  if (wasArmed) disarm();
  toolBusy.add(w.id);                 // held to the end: a press in any gap below must not start a second run
  try { await runToolNow(l, w, restart, live, wasArmed); } finally { toolBusy.delete(w.id); }
}
async function runToolNow(l, w, restart, live, wasArmed) {
  const res = await fetch('/api/tools?dir=' + encodeURIComponent(l.dir)).then(r => r.json()).catch(() => null);
  const t = res && res.tools && res.tools.find(t => t.name === l.tool);
  if (!t) return void toast(`No tool ${esc(l.tool)} in ${esc(shortPath(l.dir))} any more`, 4000);
  if (t.confirm && !wasArmed) {
    disarm();
    armed = { id: w.id, w, restart: live, timer: setTimeout(disarm, ARM_MS) };
    const pic = tileEls.get(w.id) && tileEls.get(w.id).querySelector('.pic.tool');
    if (pic) toolCard(pic, w);
    return;
  }
  disarm();
  if (live) {
    // Ctrl-C first, as the user would, then close the tile the way its own
    // close button does; the DELETE kills whatever is left
    await stopTool(l);
    await new Promise(r => setTimeout(r, 150));
    await closeTerm(l.run);
  }
  const [x, y] = seatOf(w);
  const id = await newTerm({ argv: t.argv, cwd: l.dir, corner: [x + w.w + GRID, y], card: l.id });
  if (id) { l.run = id; sendCard(l, { run: id }); render(); }
}
// Ctrl-C to the tool's terminal, as the user would type it; with no open socket
// (after a reload, folded, reconnecting) the server sends the same SIGINT to its group
async function stopTool(l) {
  if (!l.run) return;
  const t = terms.get(l.run);
  if (t && t.ws && t.ws.readyState === 1) { t.ws.send(utf8.encode('\x03')); return true; }
  const ok = await fetch('/api/terminals/' + encodeURIComponent(l.run) + '/signal',
                         { method: 'POST', body: JSON.stringify({ sig: 'INT' }) })
    .then(r => r.ok).catch(() => false);
  if (!ok) toast('Couldn\'t stop ' + esc(l.tool || 'the tool'), 4000);
  return ok;
}
// the card shows its terminal inside it (open) or only the run's state
function setOpen(w, on) {
  const l = w.link;
  if (!!l.open === on) return;
  if (on) l.open = true; else delete l.open;
  sendCard(l, { open: on });
}
function closeTools() {
  removeEventListener('pointerdown', outside);
  const m = $('#tools');
  if (m) m.remove();
}

// the folder chip: click, type a path, Enter; empty clears it. A group still
// called Group takes the folder's name, as it would have been named after it
function setDir(g, chip) {
  chip.contentEditable = 'true';
  chip.textContent = g.dir || '';
  chip.focus();
  getSelection().selectAllChildren(chip);
  chip.addEventListener('blur', async () => {
    chip.contentEditable = 'false';
    const dir = chip.textContent.trim().replace(/(.)\/+$/, '$1') || undefined;
    if (dir) {                       // a folder that is not there would start nothing
      const ok = await fetch('/api/dir?path=' + encodeURIComponent(dir))
        .then(r => r.ok).catch(() => false);
      if (!ok) { toast('No such folder: ' + esc(dir), 4000); return render(); }
    }
    g.dir = dir;
    const base = g.dir && g.dir.split('/').pop();
    if (base && base !== '~' && /^Group( \d+)?$/.test(g.name)) g.name = base;
    saveGroups();
    render();
  }, { once: true });
  chip.onkeydown = ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); chip.blur(); }
  };
}

function renderGroups() {
  const live = new Set();
  groups.forEach(g => {
    live.add(g.id);
    let el = groupEls.get(g.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'group';
      el.innerHTML = `<div class="gcap"><span class="gname" title="Double-click to rename"></span><span class="gcount"></span>`
        + `<span class="gdir" title="Folder new terminals start in (click to set)"></span>`
        + `<span class="gtools" title="Put a button for one of this project's tools in the group">▸ tools</span>`
        + `<span class="more" title="Options">⋯</span></div>`
        + `<div class="grip" title="Drag to resize this group"></div>`;
      const cap = el.querySelector('.gcap'), name = el.querySelector('.gname');
      const dir = el.querySelector('.gdir'), tools = el.querySelector('.gtools');
      cap.addEventListener('pointerdown', e => {
        if (name.isContentEditable || dir.isContentEditable || e.target === dir || e.target === tools) return e.stopPropagation();
        if (e.target.closest('.more')) {
          e.stopPropagation();
          return pressMore(e, () => tileMenu(e.target.closest('.more'), [markItem('group:' + el.group.id), { label: 'Remove group (its windows stay)', key: 'x', close: () => {
            if (markOf('group:' + el.group.id)) setMark('group:' + el.group.id, false);
            groups = groups.filter(v => v !== el.group);
            saveGroups();
            render();
          } }]));
        }
        carryGroup(e, el.group, el);
      });
      cap.addEventListener('dblclick', e => {
        if (e.target === name) rename(el.group, name);
      });
      dir.addEventListener('click', () => { if (!dir.isContentEditable) setDir(el.group, dir); });
      tools.addEventListener('click', () => showTools(el.group, tools));
      el.querySelector('.grip').addEventListener('pointerdown', e => sizeGroup(e, el.group, el));
      groupEls.set(g.id, el);
      $('#groups').append(el);
    }
    el.group = g;
    if (!el.querySelector('.gname').isContentEditable) el.querySelector('.gname').textContent = g.name;
    const dir = el.querySelector('.gdir');
    if (!dir.isContentEditable) {
      dir.textContent = g.dir ? shortPath(g.dir) : '+ folder';
      dir.classList.toggle('unset', !g.dir);
    }
    el.querySelector('.gtools').hidden = !g.dir;
    const n = data ? members(g).length : 0;
    el.querySelector('.gcount').textContent = n ? '· ' + n : '';
    placeGroup(el, g);
  });
  groupEls.forEach((el, id) => { if (!live.has(id)) { el.remove(); groupEls.delete(id); } });
}

// said over the surface, where it is seen, not only in the bar that is folded
// away — and before the first answer too, when there is nothing else to show
function showTrouble() {
  const lost = restoring ? [] : ((data && data.lost) || []).filter(r => !r.ended);   // not the ones Claude quit in
  const trouble = failures >= 2 ? `Lost the server — retrying. Is it running? <code>python3 bench/bench_server.py</code>`
    : data && data.error ? esc(data.error)
    : lost.length ? `${lost.length} terminal${lost.length > 1 ? 's' : ''} did not survive the restart. `
      + `<button data-act="restore">Restore ${lost.length > 1 ? 'all' : ''}</button> <button data-act="dismiss">Dismiss ${lost.length > 1 ? 'all' : ''}</button>`
    : restoreNote;
  if ($('#banner').innerHTML !== trouble) $('#banner').innerHTML = trouble;   // not under a click
  $('#banner').classList.toggle('on', !!trouble);
}

// Terminals a reboot took are remembered on the server (data.lost) and come
// back as husks (see renderHusks): each can be restored or closed, or all at
// once from the bar. A restored one starts in the same folder, where its tile was.
let restoring = false, restoreNote = '';
const going = new Set();            // husks being restored or closed right now
const pendingOut = new Map();       // new session id -> the old one's output, for mount()
const savedOuts = new Map();        // old session id -> promise of its saved output
const savedOut = id => savedOuts.get(id) || savedOuts.set(id, fetch('/api/terminals/' + id + '/scrollback')
  .then(r => r.ok ? r.arrayBuffer() : new ArrayBuffer(0)).then(b => new Uint8Array(b))
  .catch(() => new Uint8Array(0))).get(id);
// whatever the old screen left switched on (full screen, hidden cursor), off again
const OUT_END = '\x1b[?1049l\x1b[?25h\x1b[0m\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l';   // and mouse reporting
// the terminal that replaces a husk (Resume, Restore) is picked and typed into
// once it is listed, as a new one is, unless you have moved on since; and the
// husk that replaces a terminal Claude quit in is picked if that one was
let pendingPick = null, pendingHusk = null;   // {id, asked} / the session id
async function restoreTerm(r, keep, pick) {
  // the husk's size now, which may have been pulled since the server was told;
  // going.add takes the husk off the board, so it is read first
  const hk = husks.get(r.id), size = hk && !hk.dead ? { cols: hk.term.cols, rows: hk.term.rows } : r;
  const asked = doneSince;          // read now: a key or click during the awaits below means you went elsewhere
  going.add(r.id);
  renderHusks();
  let moved = 0;
  const out = keep ? await savedOut(r.id) : null;
  if (keep) {
    const body = { cols: size.cols, rows: size.rows };
    if (r.cwd_ok) body.cwd = r.cwd;
    if (r.claude) body.argv = r.session ? ['claude', '--resume', r.session] : ['claude'];
    const made = await fetch('/api/terminals', { method: 'POST', body: JSON.stringify(body) })
      .then(x => x.json()).catch(() => null);
    if (!made || !made.id) {
      toast('Could not restore one: ' + esc((made && made.error) || 'no answer from the server'), 4000);
      going.delete(r.id);
      return 0;                     // stays a husk, to try again
    }
    const at = layout['husk:' + r.id] || r.at || layout['web:' + r.id];     // where the husk was dragged to, or sat
    if (at) layout['web:' + made.id] = at;
    if (r.face) faces[made.id] = r.face;
    const n = markOf('web:' + r.id);   // its bookmark goes with it to the new session
    if (n) { marks[n] = 'web:' + made.id; store.set('marks', marks); }
    if (out.length) pendingOut.set(made.id, out);
    if (pick) {
      const p = pendingPick = { id: made.id, asked };
      setTimeout(() => { if (pendingPick === p) pendingPick = null; }, 10000);   // never listed: give up
    }
    if (!r.cwd_ok) moved++;
  }
  if (!keep && markOf('web:' + r.id)) setMark('web:' + r.id, false);   // closed: its bookmark too
  await fetch('/api/terminals/' + r.id, { method: 'DELETE' }).catch(() => {});   // forgets it
  savedOuts.delete(r.id);
  delete layout['husk:' + r.id];
  going.delete(r.id);
  store.set('faces', faces);
  saveLayout();
  poll();
  return moved;
}
async function restoreTerms(keep) {
  restoring = true;
  showTrouble();
  let moved = 0;
  for (const r of (data.lost || []).filter(r => !r.ended)) moved += await restoreTerm(r, keep);
  restoreNote = moved ? `${moved} folder${moved > 1 ? 's are' : ' is'} gone: started in ~ instead.` : '';
  if (restoreNote) setTimeout(() => { restoreNote = ''; showTrouble(); }, 8000);
  restoring = false;
  poll();
}
$('#banner').addEventListener('click', e => {
  const act = e.target.dataset.act;
  if (act) restoreTerms(act === 'restore');
});

// A terminal the restart took stays on the surface as a husk: its old spot and
// size (both can be changed, as a terminal's are), its last title, its last commands and its last output, dimmed and
// read-only. Restore starts a shell in its folder; Close forgets it. A Claude
// Code terminal Claude quit in (/exit) is one too, ended: Resume runs
// claude --resume with its session, there and in its folder.
const husks = new Map();            // old session id -> {el, t, term, key}
function renderHusks() {
  const lost = ((data && data.lost) || []).filter(r => !going.has(r.id));
  const live = new Set(lost.map(r => r.id));
  lost.forEach(r => {
    let h = husks.get(r.id);
    if (!h) {
      const el = document.createElement('div');
      el.className = 'tile husk';
      el.innerHTML = `<div class="cap"><span class="dot"></span><span class="t2"></span><span class="note"></span></div>`
        + `<div class="termbody"><div class="termwrap"><div class="termhost"></div></div>`
        + `<div class="hover"><div class="hcmds"></div>`
        + `<div class="hbtn"><button data-act="restore">${r.ended ? 'Resume' : 'Restore'}</button><button data-act="close">Close</button></div></div></div>`;
      // buttons are answered in pointerdown, before a drag takes the pointer
      // captive; the caption is the handle, as on a terminal
      el.addEventListener('pointerdown', e => {
        const act = e.target.dataset.act, cur = (data.lost || []).find(x => x.id === r.id) || r;
        if (act) { e.preventDefault(); return restoreTerm(cur, act === 'restore', true); }
        if (shifted(e) && !e.button && !e.target.closest('.grip')) { e.preventDefault(); e.stopPropagation(); return toggleMulti('husk:' + r.id); }
        if (e.target.closest('.grip')) return grab(e, husks.get(r.id).w, el);
        if (e.target.closest('.cap')) return drag(e, husks.get(r.id).w, el);
        if (sel !== 'husk:' + r.id || multi.size) { multi.clear(); sel = 'husk:' + r.id; render(); }     // a click on the screen picks it
      });
      const ps = profiles(), face = ps.find(p => p.name === (faces[r.id] || r.face)) || ps[0] || { font: look().font, size: look().size };
      const term = newTerminal({
        cols: r.cols, rows: r.rows, theme: termTheme(), fontFamily: termFont(face.font),
        fontSize: face.size || 13, lineHeight: 1.125, disableStdin: true, cursorBlink: false,
        scrollback: 65536, convertEol: false,       // the whole of the 64 KB saved
      });
      const grip = document.createElement('div');
      grip.className = 'grip';
      grip.title = 'Drag to resize this placeholder';
      el.append(grip);                  // outside the scaled wrap, as a terminal's is
      $('#tiles').append(el);
      term.open(el.querySelector('.termhost'));
      h = { el, term, w: { id: 'husk:' + r.id, husk: r.id, w: 0, h: 0 }, t: { term, wrap: el.querySelector('.termwrap'), cap: el.querySelector('.cap') } };
      husks.set(r.id, h);
      // the output can come back after the husk has gone (restored, or closed):
      // a disposed xterm.js throws on a write or a scroll, so it is left alone
      savedOut(r.id).then(out => {
        if (h.dead) return;
        if (out.length) term.write(out);
        term.write(OUT_END + '\x1b[?25l', () => h.dead || term.scrollToBottom());
      });
    }
    const { el, t } = h, key = JSON.stringify([r.title, r.cwd, r.cmds]);
    el.classList.toggle('sel', h.w.id === sel || multi.has(h.w.id));     // picked like a terminal, though it is no window of data
    el.win = h.w;                                   // as a terminal's tile has, for Super+Enter inside it
    if (h.key !== key) {                  // as text: titles and commands are whatever a program printed
      h.key = key;
      el.querySelector('.t2').textContent = r.title || (r.claude ? 'claude' : 'shell');
      el.querySelector('.note').textContent = shortPath(r.cwd) + (r.ended ? ' · Claude quit' : ' · gone');
      el.querySelector('.dot').style.background = colorOf('Terminal');
      el.title = r.cwd || '';
      el.querySelector('.hcmds').replaceChildren(...(r.cmds || []).map(c => {
        const d = document.createElement('div');
        d.textContent = '$ ' + c;
        return d;
      }));
    }
    if (!el.querySelector('.termsize')) measure(t);   // not mid-resize, as for a terminal
    Object.assign(h.w, { at: r.at || layout['web:' + r.id] || [0, 0],   // an ended one: where its tile was
                       w: t.natural[0], h: t.natural[1] });
    place(el, h.w);
    if (pendingHusk === r.id && h.w.w) {      // Claude quit in the picked tile: its husk is picked now
      pendingHusk = null;
      multi.clear();
      sel = h.w.id;
      el.classList.add('sel');
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }
  });
  husks.forEach((h, id) => {
    if (live.has(id)) return;
    h.el.remove();
    h.dead = true;
    h.term.dispose();
    husks.delete(id);
  });
}

// The page knows where a terminal's tile sits and which face it has; the
// server keeps them with the terminal, for after a reboot. Told when they change.
const toldTerm = new Map();       // session id -> what the server was last told
function tellTerms() {
  husks.forEach((h, id) => {      // a husk dragged somewhere new
    const at = layout[h.w.id];
    if (!at) return;
    const was = JSON.stringify({ at: at.map(Math.round), cols: h.term.cols, rows: h.term.rows }), k = 'husk:' + id;
    if (toldTerm.get(k) === was) return;
    toldTerm.set(k, was);
    fetch('/api/terminals/' + id, { method: 'PATCH', body: was }).then(r => { if (!r.ok) toldTerm.delete(k); }).catch(() => toldTerm.delete(k));
  });
  data.windows.forEach(w => {
    if (!w.term || !w.term.alive) return;
    const id = w.term.session, at = seatOf(w).map(Math.round), face = (profiles()[0] || {}).name;
    const body = { at, face: faces[id] || face };
    if (!body.face) delete body.face;
    const was = JSON.stringify(body);
    if (toldTerm.get(id) === was) return;
    toldTerm.set(id, was);
    fetch('/api/terminals/' + id, { method: 'PATCH', body: was }).then(r => { if (!r.ok) toldTerm.delete(id); }).catch(() => toldTerm.delete(id));
  });
}

function render() {
  if (!data) return showTrouble();
  const match = visible(), q = $('#q').value.trim();
  if (multi.size) {                     // one that went away leaves the set
    const live = new Set(pickable().map(w => w.id));
    [...multi].forEach(id => live.has(id) || multi.delete(id));
    if (multi.size < 2) { if (multi.size) sel = [...multi][0]; multi.clear(); }
  }
  $('#nsel').textContent = multi.size >= 2 ? multi.size + ' selected' : '';
  renderGroups();
  if (followSticks()) saveLayout();     // a terminal moved here or on another page
  renderCanvas(match);
  drawSticks();
  renderHusks();
  drawMark();
  drawMarks();
  status(match, q);
  syncLens();
  if (pendingPick && tileEls.has('web:' + pendingPick.id)) {     // the resumed terminal has arrived
    const p = pendingPick;
    pendingPick = null;
    if (doneSince === p.asked) { via = 'new'; activate('web:' + p.id); }
  }
}

function status(match, q) {
  const shown = data.windows.filter(match).length;
  $('#nomatch').classList.toggle('on', !!q && !shown);
  if (q && !shown) $('#nomatch').innerHTML = `Nothing matches “${esc(q)}” — <kbd>Esc</kbd> clears`;
  showTrouble();                       // a lost server shows in the banner
  $('#foot').innerHTML = `Terminals, cards and groups on one surface, yours to arrange: `
      + `drag a tile by its caption, and the arrangement is remembered. Scroll or pinch to zoom, `
      + `drag the background or slide two fingers to pan, and double-click a tile (or press `
      + `<kbd>Enter</kbd>) to go into it.`
    + (!data.pty || !data.pty.on ? ''
       : data.pty.error
       ? ` No terminals: ${esc(data.pty.error)}. Start it with <code>python3 bench/pty_server.py</code>.`
       : ` A terminal lives in <code>pty_server.py</code>, not in this tab, so a reload picks it back up.`);
}


// ---- the virtual screen ----------------------------------------------------
// One surface holding every window there is, and it goes on forever: the
// surface is drawn at an offset and a scale of our choosing rather than scrolled
// inside a box, so a drag can carry everything anywhere and the zoom has no
// stops. A tile starts life where it is made, and from then on you put it
// wherever you like.

const tileEls = new Map();   // window id -> element, kept so a drag survives a poll
const MIN_ZOOM = 0.02, MAX_ZOOM = 4;

// Where a terminal starts out: where the server laid it, left to right and
// wrapped, until it is dragged or placed by the page
const seat = w => [Math.max(0, w.x), Math.max(0, w.y)];
const seatOf = w => layout[w.id] || (w.husk ? w.at : seat(w));

// what the windows actually cover, which is the thing worth fitting
function bounds() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  data.windows.forEach(w => {
    const [x, y] = seatOf(w);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + Math.max(240, w.w)); y1 = Math.max(y1, y + Math.max(160, w.h));
  });
  return isFinite(x0) ? [x0, y0, x1, y1] : [0, 0, 1, 1];
}

const clamp = z => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

// the point on the surface at the middle of the frame
function viewCenter() {
  const pan = $('#pan');
  return [(pan.clientWidth / 2 - origin[0]) / zoom, (pan.clientHeight / 2 - origin[1]) / zoom];
}

// The surface moves by whole screen pixels, wherever the frame itself sits:
// half a pixel off and every glyph is drawn across two, which blurs the text
function placeCanvas() {
  const b = $('#pan').getBoundingClientRect();
  $('#canvas').style.transform = `translate(${Math.round(b.left + origin[0]) - b.left}px,` +
    `${Math.round(b.top + origin[1]) - b.top}px)`;
}
function shift(dx, dy) {          // slide the whole surface, no edges to run into
  origin = [origin[0] + dx, origin[1] + dy];
  store.set('origin', origin);
  placeCanvas();
  markEdges();
  stirMap();
}

// The whole surface small, in the corner, with the view as a frame on it:
// shown while you pan or zoom and gone a moment after, or kept with m. A press
// or a drag on it carries the view there.
let mapPinned = store.get('map', false), mapHide = 0, mapFit = null;
if (mapPinned) $('#map').classList.add('on');
function stirMap() {
  $('#map').classList.add('on');
  clearTimeout(mapHide);
  if (!mapPinned) mapHide = setTimeout(() => $('#map').classList.remove('on'), 1200);
}
function setMap(v) {
  mapPinned = v;
  store.set('map', v);
  track('map', { on: v });
  clearTimeout(mapHide);
  $('#map').classList.toggle('on', v);
  markEdges();
}
function drawMap(W, H) {
  const cv = $('#map'), on = cv.classList.contains('on');
  if (!on || !data || !W || !H) return;
  const dpr = devicePixelRatio || 1, MW = 220, MH = 150;
  if (cv.width !== MW * dpr) { cv.width = MW * dpr; cv.height = MH * dpr; }
  // what there is and what you see, whichever is bigger; held while you drag
  // the map, or the ground would move under the pointer
  if (!mapFit || !mapFit.held) {
    const [b0, b1, b2, b3] = bounds(), v = [-origin[0] / zoom, -origin[1] / zoom];
    // the groups too, an empty one included
    const gx0 = Math.min(...groups.map(g => g.x)), gy0 = Math.min(...groups.map(g => g.y));
    const gx1 = Math.max(...groups.map(g => g.x + g.w)), gy1 = Math.max(...groups.map(g => g.y + g.h));
    const x0 = Math.min(b0, v[0], gx0), y0 = Math.min(b1, v[1], gy0);
    const x1 = Math.max(b2, v[0] + W / zoom, gx1), y1 = Math.max(b3, v[1] + H / zoom, gy1);
    const pad = 0.04 * Math.max(x1 - x0, y1 - y0);
    const k = Math.min(MW / (x1 - x0 + 2 * pad), MH / (y1 - y0 + 2 * pad));
    mapFit = { k, x: x0 - pad - (MW / k - (x1 - x0 + 2 * pad)) / 2, y: y0 - pad - (MH / k - (y1 - y0 + 2 * pad)) / 2 };
  }
  const { k, x, y } = mapFit, c = cv.getContext('2d'), css = getComputedStyle(cv);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, MW, MH);
  // groups under the tiles: a faint area, a dashed edge and the name, if it fits
  const ink = css.color;
  c.font = '9px system-ui, sans-serif';
  c.textBaseline = 'top';
  groups.forEach(g => {
    const gx = (g.x - x) * k, gy = (g.y - y) * k, gw = g.w * k, gh = g.h * k;
    c.globalAlpha = 0.07;
    c.fillStyle = ink;
    c.fillRect(gx, gy, gw, gh);
    c.globalAlpha = 0.45;
    c.strokeStyle = ink;
    c.lineWidth = 1;
    c.setLineDash([3, 2]);
    c.strokeRect(gx + 0.5, gy + 0.5, gw - 1, gh - 1);
    c.setLineDash([]);
    if (gw > 24 && gh > 12) {
      c.globalAlpha = 0.8;
      c.fillStyle = ink;
      c.save();
      c.beginPath();
      c.rect(gx, gy, gw - 2, gh);
      c.clip();
      c.fillText(g.name || 'Group', gx + 3, gy + 2);
      c.restore();
    }
  });
  const match = visible();
  data.windows.forEach(w => {
    const [wx, wy] = seatOf(w);
    c.globalAlpha = match(w) ? 0.85 : 0.2;
    c.fillStyle = pings.has(w.id) ? '#f2a516' : colorOf(w.app);
    c.fillRect((wx - x) * k, (wy - y) * k, Math.max(2, w.w * k), Math.max(2, w.h * k));
    if (w.id === sel) {
      c.globalAlpha = 1;
      c.strokeStyle = css.color;
      c.lineWidth = 1.5;
      c.strokeRect((wx - x) * k, (wy - y) * k, Math.max(2, w.w * k), Math.max(2, w.h * k));
    }
  });
  c.globalAlpha = 1;
  c.strokeStyle = css.getPropertyValue('--accent').trim() || '#e0875c';
  c.lineWidth = 1.5;
  c.strokeRect((-origin[0] / zoom - x) * k, (-origin[1] / zoom - y) * k, W / zoom * k, H / zoom * k);
}
$('#map').addEventListener('pointerdown', e => {
  if (e.button) return;
  e.preventDefault();
  e.stopPropagation();                 // the map, not the surface under it
  const cv = $('#map');
  cv.setPointerCapture(e.pointerId);
  if (mapFit) mapFit.held = true;
  const go = ev => {
    if (!mapFit) return;
    const r = cv.getBoundingClientRect(), pan = $('#pan');
    const wx = mapFit.x + (ev.clientX - r.left) / mapFit.k, wy = mapFit.y + (ev.clientY - r.top) / mapFit.k;
    shift(pan.clientWidth / 2 - wx * zoom - origin[0], pan.clientHeight / 2 - wy * zoom - origin[1]);
  };
  go(e);
  const off = follow(cv, go, () => { off(); if (mapFit) mapFit.held = false; markEdges(); });
});

// A triangle on the frame's edge for windows wholly out of view, on the line from
// the frame's middle to the window's. Nearby ones share a triangle, and a window
// the search has ruled out gets none.
// A window that wants you — Claude finished in it — pings: its triangle bobs
// toward it, or the tile itself pulses if it is in view, until it has been in
// view for two seconds, half of it at least, big enough to read.
let claudeOn = new Set();    // window ids with a Claude process under them (the hooks may not have spoken yet)
let cstate = {};             // window id -> {state, at}: what Claude is doing there
const pings = new Set(), inViewSince = new Map();
const unpinged = new Map();   // window id -> when the server was told it is seen; 0 while in flight
function seenPing(id) {
  pings.delete(id);
  unpinged.set(id, 0);
  fetch('/api/ping/' + encodeURIComponent(id), { method: 'DELETE' })
    .catch(() => {})
    .finally(() => unpinged.set(id, Date.now()));
}
// what the server holds, less what this page cleared since the poll set out
function takePings(list, asked) {
  for (const [id, at] of unpinged) if (at && at < asked) unpinged.delete(id);
  pings.clear();
  list.forEach(id => { if (!unpinged.has(id)) pings.add(id); });
}
function lookedAt(w, px, py, pw, ph, W, H) {
  const ox = Math.min(px + pw, W) - Math.max(px, 0), oy = Math.min(py + ph, H) - Math.max(py, 0);
  return ox > 0 && oy > 0 && ox * oy >= pw * ph / 2 && pw >= 300;
}

let edgeQueued = false;
function markEdges() {
  if (edgeQueued) return;
  edgeQueued = true;
  requestAnimationFrame(() => { edgeQueued = false; drawEdges(); });
}
function drawEdges() {
  const pan = $('#pan'), box = $('#edges'), W = pan.clientWidth, H = pan.clientHeight;
  const spots = new Map();
  if (data && W && H) {
    const match = visible(), cx = W / 2, cy = H / 2, inset = 8, now = Date.now();
    let seen = false;
    data.windows.forEach(w => {
      if (!match(w)) return;
      const [x, y] = seatOf(w);
      const px = origin[0] + x * zoom, py = origin[1] + y * zoom;
      const pw = w.term || isCard(w) ? w.w * zoom : Math.max(90, w.w * zoom);
      const ph = w.term || isCard(w) ? w.h * zoom : Math.max(60, w.h * zoom);
      const arrived = arrivals.has(w.id), ping = pings.has(w.id) || arrived;
      // a new card is small: wholly in view is enough, whatever the zoom
      const looked = arrived ? px >= 0 && py >= 0 && px + pw <= W && py + ph <= H : lookedAt(w, px, py, pw, ph, W, H);
      if (ping && looked) {
        if (!inViewSince.has(w.id)) inViewSince.set(w.id, now);
        else if (now - inViewSince.get(w.id) >= 2000) {
          if (arrived) { arrivals.delete(w.id); saveArrivals(); } else seenPing(w.id);
          seen = true;
        }
      } else inViewSince.delete(w.id);
      if (px < W && px + pw > 0 && py < H && py + ph > 0) return;   // some of it shows
      const dx = px + pw / 2 - cx, dy = py + ph / 2 - cy;
      const k = Math.min((cx - inset) / Math.abs(dx || 1e-9), (cy - inset) / Math.abs(dy || 1e-9));
      const ex = cx + dx * k, ey = cy + dy * k, key = Math.round(ex / 40) + ',' + Math.round(ey / 40);
      spots.set(key, [ex, ey, Math.atan2(dy, dx), ping ? w.id : (spots.get(key) || [])[3]]);
    });
    if (seen) render();
    // the tile pulses while you look; the look counts once the poll comes round
    if (inViewSince.size) setTimeout(markEdges, 2100);
  }
  const list = [...spots.values()];
  while (box.children.length < list.length) {
    const d = document.createElement('div');
    d.className = 'edge';
    // a pinging one is a way there: a click brings its window to the middle
    d.addEventListener('pointerdown', e => e.stopPropagation());
    d.addEventListener('click', () => d.ping && goToPing(d.ping));
    box.append(d);
  }
  while (box.children.length > list.length) box.lastChild.remove();
  list.forEach(([ex, ey, a, ping], i) => {
    const d = box.children[i], s = d.style;
    d.ping = ping;
    d.classList.toggle('ping', !!ping);
    s.left = ex + 'px';
    s.top = ey + 'px';
    s.setProperty('--a', a + 'rad');
  });
  drawMap(W, H);
}

// to the window, picked, and near enough to read: the look that clears the ping
function goToPing(id) {
  const w = data && data.windows.find(v => v.id === id), pan = $('#pan');
  if (!w) return;
  sel = id;
  render();
  reveal();
  if (w.w * zoom < 300) setZoom(Math.min(0.8 * pan.clientWidth / w.w, 0.8 * pan.clientHeight / w.h));
}

// zoom about a point: whatever is under the mouse, or between the fingers, is
// the one thing that must not move
function zoomAbout(next, cx, cy) {
  next = clamp(next);
  if (next === zoom) return;
  const box = $('#pan').getBoundingClientRect();
  const fx = cx - box.left, fy = cy - box.top;
  origin = [fx - (fx - origin[0]) / zoom * next, fy - (fy - origin[1]) / zoom * next];
  zoom = next;
  store.set('zoom', zoom);
  store.set('origin', origin);
  render();
  stirMap();
  // a rest within a tenth of 1:1 is taken to mean 1:1: anywhere else every
  // glyph is resampled and the text goes soft. Not while fingers still pinch
  clearTimeout(snapRest);
  if (zoom !== 1 && Math.abs(zoom - 1) <= 0.1) snapRest = setTimeout(function snap() {
    if (pointers.size) return (snapRest = setTimeout(snap, 300));
    zoomAbout(1, cx, cy);
    wholePixels();
  }, 300);
}
let snapRest = 0;

function setZoom(z) {
  const box = $('#pan').getBoundingClientRect();
  zoomAbout(z, box.left + box.width / 2, box.top + box.height / 2);   // about the middle
}

function fitAll() {
  const pan = $('#pan'), [x0, y0, x1, y1] = bounds();
  const pad = 24;
  zoom = clamp(Math.min((pan.clientWidth - pad * 2) / (x1 - x0),
                        (pan.clientHeight - pad * 2) / (y1 - y0)));
  origin = [(pan.clientWidth - (x1 - x0) * zoom) / 2 - x0 * zoom,
            (pan.clientHeight - (y1 - y0) * zoom) / 2 - y0 * zoom];
  store.set('zoom', zoom);
  store.set('origin', origin);
}

// ---- drop point: where a new card or terminal is centred ------------------
// A click on the background picks it; until then, or once you have panned or
// zoomed it out of view, it is the middle of what you are looking at.
let anchor = null;                 // [x, y] on the surface
let markTimer = null;

function dropAt(w, h) {
  const pan = $('#pan'), W = pan.clientWidth, H = pan.clientHeight;
  let c = viewCenter();
  if (anchor) {
    const px = origin[0] + anchor[0] * zoom, py = origin[1] + anchor[1] * zoom;
    if (px >= 0 && px <= W && py >= 0 && py <= H) c = anchor;
  }
  return [c[0] - w / 2, c[1] - h / 2];
}

function drawMark() {
  if (!anchor) return;
  const s = $('#mark').style;
  s.left = anchor[0] * zoom + 'px';
  s.top = anchor[1] * zoom + 'px';
}

function setAnchor(cx, cy) {
  const box = $('#pan').getBoundingClientRect();
  anchor = [(cx - box.left - origin[0]) / zoom, (cy - box.top - origin[1]) / zoom];
  drawMark();
  const m = $('#mark');
  m.classList.add('on');
  clearTimeout(markTimer);
  markTimer = setTimeout(() => m.classList.remove('on'), 1200);
}

// ---- links: a page you mean to come back to, kept as a card ---------------
// what the server holds, with what this page told it since the poll set out
function takeLinks(list, asked) {
  for (const [id, p] of pend) if (p.doneAt && p.doneAt < asked) pend.delete(id);
  const byId = new Map(list.map(l => [l.id, l]));
  for (const [id, p] of pend) if (p.card) byId.set(id, p.card); else byId.delete(id);
  links = [...byId.values()];
  // moved on another page: follow it, but never undo a drag under way here
  for (const l of links) {
    if (l.x == null || knownAt.get(l.id) === l.x + ',' + l.y) continue;
    const w = l.stick && data && data.windows.find(v => v.id === 'link:' + l.id);
    layout['link:' + l.id] = (w && stuckSpot(w, l.stick)) || [l.x, l.y];   // attached: from our own terminal
    knownAt.set(l.id, l.x + ',' + l.y);
  }
  // sent again from outside: the card stays put and flashes. The first sight
  // after a load only remembers, so a reload does not flash every card.
  for (const l of links) {
    const was = againSeen.get(l.id);
    againSeen.set(l.id, l.again || '');
    if (was === undefined || was === (l.again || '')) continue;
    announce('link:' + l.id);
    toast('Already open: ' + esc(cardTitle(l)), 4000, () => jumpCard('link:' + l.id));
  }
}
const againSeen = new Map();        // card id -> its last `again` seen here

// Cards were once kept by each browser. Hand this one's to the server, where
// it sat and how big, and drop what the server still had waiting from then:
// this browser carded those already.
async function moveCardsOut() {
  const old = store.get('links', null);
  if (!old) return;
  let ok = true;
  for (const l of old) {
    const at = layout['link:' + l.id] || [];
    try {
      const r = await fetch('/api/links', { method: 'POST', body: JSON.stringify(
        { title: l.title, keep: { ...l, x: at[0], y: at[1] } }) });
      const got = await r.json();
      if (!r.ok) { ok = false; continue; }
      delete layout['link:' + l.id];
      if (at.length) layout['link:' + got.id] = at;
    } catch { ok = false; }
  }
  for (const id of store.get('taken', [])) {
    try { await fetch('/api/links/' + encodeURIComponent(id), { method: 'DELETE' }); } catch {}
  }
  store.set('layout', layout);
  if (ok) ['links', 'taken'].forEach(k => localStorage.removeItem('bench.' + k));
}

// a card with no name of its own is called what it points at: the file's name,
// or the site and the last part of the address
function cardTitle(l) {
  if (l.note && (!l.title || l.title === 'Note' || l.title === 'Markdown card')) {
    // a markdown card on the board is called by its first heading, or first line
    const first = (l.text || '').split('\n').map(t => t.replace(/^\s*(#{1,6}\s+|[-*+>]\s+)?/, '').trim()).find(Boolean);
    return first ? first.slice(0, 80) : 'Markdown card';
  }
  if (l.title) return l.title;
  if (l.path || l.image) return baseName(l.path || l.image);
  try {
    const u = new URL(l.url), last = baseName(u.pathname);
    if (isFileUrl(l.url)) return decodeURIComponent(last);
    return u.host.replace(/^www\./, '') + (u.pathname.length > 1 ? '/' + last : '');
  } catch { return l.url || ''; }
}
const isFileUrl = u => /^file:/i.test(u || '');
// a local file is opened by the server (open-here): Chrome will not let a web page open file:// links
function openCard(w) {
  if (isFileUrl(w.link.url)) fetch('/api/open', { method: 'POST', body: JSON.stringify({ id: w.link.id }) }).catch(() => {});
  else window.open(w.link.url, '_blank', 'noopener');
}
function cardHost(url) {
  if (isFileUrl(url)) return 'File';
  try { return new URL(url).host.replace(/^www\./, ''); } catch { return 'Link'; }
}
const isCard = w => w.link && !w.link.image && !w.link.path && !w.link.note && !w.link.diff;   // link or tool card
function linkWin(l) {
  return { id: 'link:' + l.id, link: l, title: cardTitle(l),
           app: l.tool ? 'Tool' : l.diff ? 'Diff' : l.image ? 'Image' : l.path ? (isMdPath(l.path) ? 'Markdown' : 'Text') : l.note ? 'Markdown' : cardHost(l.url),
           w: l.w || (l.image ? 640 : l.path || l.diff ? 720 : l.tool ? 260 : l.note ? 360 : 320),
           h: l.h || (l.image ? 480 : l.path || l.diff ? 900 : l.tool ? 150 : l.note ? 300 : 76),
           x: 0, y: 0, z: 1e9, desktop: null };
}

// ---- docs: a text file kept on the surface, read again when it changes -------
const isMdPath = p => /\.(md|markdown)$/i.test(p);
const docs = new Map();             // path -> {mtime, html, md, at} or {error}
const md = new marked.Marked({ gfm: true });
md.use({ renderer: {
  // a file can carry HTML, and this page can type into terminals: none of it runs
  html: () => '',
  link: (href, title, text) => /^(https?:|mailto:)/i.test(href || '')
    ? `<a href="${esc(href)}" target="_blank" rel="noopener">${text}</a>` : text,
  image: (href, title, text) => /^https?:/i.test(href || '')
    ? `<img src="${esc(href)}" alt="${esc(text || '')}">` : esc(text || ''),
} });

function docSet(path, d, isMd) {
  docs.set(path, { mtime: d.mtime, md: isMd, at: Date.now(),
                   html: isMd ? md.parse(d.text) : `<pre class="txt">${esc(d.text)}</pre>` });
}

async function readDocs() {
  let changed = false;
  for (const l of links) {
    if (!l.path) continue;
    const had = docs.get(l.path);
    if (docEdit && docEdit.path === l.path) continue;             // the editor has this file
    if (had && had.at && Date.now() - had.at < 1000) continue;   // a busy file is redrawn once a second at most
    const q = 'path=' + encodeURIComponent(l.path) + (had && had.mtime ? '&since=' + had.mtime : '');
    try {
      const r = await fetch('/api/file?' + q), d = await r.json();
      if (!r.ok) {
        if (!had || !had.error) { docs.set(l.path, { error: d.error }); changed = true; }
      } else if ('text' in d) {
        const isMd = d.kind ? d.kind === 'md' : isMdPath(l.path);
        docSet(l.path, d, isMd);
        changed = true;
      }
    } catch {}
  }
  if (changed) render();
}

function docKey(w) {
  const d = docs.get(w.link.path);
  return w.link.path + ' ' + (d ? d.mtime || d.error : '');
}

// ---- editing a document card: its file's raw text, saved on leaving --------
let docEdit = null;                 // {id, path, board, rev, orig, text, saving} while a markdown card is typed into: path for a file's, board for one held on the board
async function editDoc(id) {
  if (docEdit && docEdit.id === id) return focusDoc();
  const l = links.find(v => 'link:' + v.id === id);
  if (!l || !(l.path || l.note)) return;
  if (docEdit) await leaveDoc();
  if (docEdit) return;                // that one could not be saved: it stays
  if (l.note) {                       // text held on the board: nothing to read first
    docEdit = { id, board: true, orig: l.text || '', text: l.text || '', saving: false };
    render();
    return focusDoc();
  }
  let d;
  try {
    const r = await fetch('/api/file?path=' + encodeURIComponent(l.path));
    d = await r.json();
    if (!r.ok) return toast('Cannot edit: ' + esc(d.error || 'unreadable'), 4000);
  } catch { return toast('Cannot edit: no answer from the server', 4000); }
  if (!/\.(md|markdown|txt)$/i.test(l.path)) return toast('Only .md, .markdown and .txt files can be edited', 4000);
  docEdit = { id, path: l.path, rev: d.rev, orig: d.text, text: d.text, saving: false };
  render();
  focusDoc();
}
function focusDoc() {
  const ta = docEdit && tileEls.get(docEdit.id) && tileEls.get(docEdit.id).querySelector('.doctxt');
  if (ta) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
}
async function leaveDoc() {
  const e = docEdit;
  if (!e || e.saving) return;       // a redraw drops the textarea and blurs it too
  const done = () => { if (docEdit === e) docEdit = null; render(); };
  clearTimeout(e.timer);
  if (e.text === e.orig) return done();
  if (e.board) {                    // the board keeps it, as it keeps the card
    const l = links.find(v => 'link:' + v.id === e.id);
    if (l) { l.text = e.text; sendCard(l, { text: e.text }); }
    return done();
  }
  e.saving = true;
  try {
    const r = await fetch('/api/doc/' + encodeURIComponent(e.id.replace(/^link:/, '')), {
      method: 'PUT', body: JSON.stringify({ text: e.text, since: e.rev }) });
    const d = await r.json().catch(() => ({}));
    e.saving = false;
    if (r.ok) {
      docSet(e.path, { mtime: d.mtime, text: e.text }, isMdPath(e.path));
      return done();
    }
    // the editor stays open with the typed text
    toast(r.status === 409 ? 'This file changed outside the bench, so your text was not saved. It is still here to copy.'
      : 'Not saved: ' + esc(d.error || r.status), 6000);
  } catch {
    e.saving = false;
    toast('Not saved: no answer from the server', 4000);
  }
}

const homeDir = p => String(p || '').replace(/^\/home\/[^/]+(?=\/|$)/, '~');
function whereLine(w) {             // where the card's text lives: its file, or the board
  const d = w.link.path && docs.get(w.link.path), p = homeDir((d && d.path) || w.link.path);
  return w.link.note ? '<div class="where" title="Held on the bench, not in a file">on the board (no file)</div>'
    : `<div class="where" title="${esc(p)}">${esc(p)}</div>`;
}

function docCard(pic, w) {
  if (docEdit && docEdit.id === w.id) {
    pic.className = 'pic card doc';
    pic.style.cssText = '';
    pic.innerHTML = `<div class="docwrap" tabindex="-1">${whereLine(w)}<textarea class="doctxt" spellcheck="false"></textarea></div>`;
    const ta = pic.querySelector('.doctxt'), e = docEdit;
    ta.value = e.text;
    const fit = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    requestAnimationFrame(fit);
    ta.addEventListener('input', () => {
      fit(); e.text = ta.value;
      if (!e.board) return;
      clearTimeout(e.timer);          // the board keeps it as you type, so a closed tab loses nothing
      e.timer = setTimeout(() => {
        const l = links.find(v => 'link:' + v.id === e.id);
        if (l) { l.text = e.text; sendCard(l, { text: e.text }); e.orig = e.text; }
      }, 600);
    });
    ta.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' || (ev.code === 'Space' && ev.ctrlKey)) { ev.preventDefault(); ta.blur(); }
      else if (ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey) {
        ev.preventDefault();                 // stays in the field: two spaces in markdown, a tab elsewhere
        ta.setRangeText(e.board || isMdPath(e.path) ? '  ' : '\t', ta.selectionStart, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input'));
      }
    });
    ta.addEventListener('blur', () => leaveDoc());
    return;
  }
  const old = pic.querySelector('.docwrap'), top = old ? old.scrollTop : 0, left = old ? old.scrollLeft : 0;
  const inside = old && old.contains(document.activeElement);
  const d = w.link.note ? { md: true, html: w.link.text ? md.parse(w.link.text) : '<p class="gone">Empty markdown card — Enter to write</p>' }
    : docs.get(w.link.path);
  pic.className = 'pic card doc';
  pic.style.cssText = '';
  pic.innerHTML = `<div class="docwrap" tabindex="-1">${whereLine(w)}<div class="md"></div></div>`;
  const body = pic.querySelector('.md');
  if (d && !d.error && !d.md) body.className = 'txtwrap';
  body.innerHTML = !d ? '<p>Reading…</p>'
    : d.error ? `<p class="gone">${esc(w.link.path)}: ${esc(d.error)}</p>` : d.html;
  Object.assign(pic.querySelector('.docwrap'), { scrollTop: top, scrollLeft: left });   // a save keeps your place
  if (inside) pic.querySelector('.docwrap').focus({ preventScroll: true });
}

// ---- diffs: what a PR changes, drawn on a card of its own beside the PR's ---
const diffs = new Map();            // PR url -> {sha, files, text, cut} or {error}
let diffBusy = false;
async function readDiffs(only) {    // only: the one just asked for; else every diff card, as the PR polls do
  if (diffBusy) return;
  diffBusy = true;
  let changed = false;
  for (const l of links) {
    if (!l.diff || (only && l.diff !== only)) continue;
    const had = diffs.get(l.diff);
    try {
      const d = await (await fetch('/api/diff?url=' + encodeURIComponent(l.diff)
        + (had && had.sha ? '&since=' + had.sha : ''))).json();
      if (d.same) continue;
      if (!had || had.sha !== d.sha || had.error !== d.error) { diffs.set(l.diff, d); changed = true; }
    } catch {}
  }
  diffBusy = false;
  if (changed) render();
}
const diffKey = w => 'diff ' + (diffs.has(w.link.diff) ? diffs.get(w.link.diff).sha || diffs.get(w.link.diff).error : '');

function diffCard(pic, w) {
  const old = pic.querySelector('.docwrap'), top = old ? old.scrollTop : 0, left = old ? old.scrollLeft : 0;
  const inside = old && old.contains(document.activeElement);
  const d = diffs.get(w.link.diff);
  pic.className = 'pic card doc';
  pic.style.cssText = '';
  pic.innerHTML = `<div class="docwrap" tabindex="-1"><div class="diff"></div></div>`;
  const body = pic.querySelector('.diff');
  if (!d || d.error) body.innerHTML = `<p class="gone">${d ? esc(d.error) : 'Reading…'}</p>`;
  else {
    const add = d.files.reduce((n, f) => n + f.additions, 0), del = d.files.reduce((n, f) => n + f.deletions, 0);
    body.innerHTML = `<div class="dfiles"><b>${d.files.length} file${d.files.length === 1 ? '' : 's'} changed</b> `
      + `<span class="dadd">+${add}</span> <span class="ddel">−${del}</span>`
      + d.files.map(f => `<div><span class="dadd">+${f.additions}</span> <span class="ddel">−${f.deletions}</span> ${esc(f.path)}</div>`).join('')
      + `</div>` + d.text.split('\n').map(ln => {
        const c = /^(\+\+\+|---) /.test(ln) || /^(diff |index |new file|deleted file|similarity|rename |old mode|new mode)/.test(ln) ? 'dmeta'
          : ln[0] === '+' ? 'dadd' : ln[0] === '-' ? 'ddel' : ln[0] === '@' ? 'dhunk' : '';
        return `<div class="dl ${c}">${esc(ln) || ' '}</div>`;
      }).join('')
      + (d.cut ? `<p class="gone">Cut at 1 MB: the rest of the diff is on GitHub.</p>` : '');
  }
  Object.assign(pic.querySelector('.docwrap'), { scrollTop: top, scrollLeft: left });   // a new commit keeps your place
  if (inside) pic.querySelector('.docwrap').focus({ preventScroll: true });
}

// the Diff button on a PR card: a diff card beside it, or the one already there
function openDiff(w) {
  const had = links.find(l => l.diff === w.link.url);
  if (had) { sel = 'link:' + had.id; render(); return void toast('Its diff is already on the board'); }
  fetch('/api/links', { method: 'POST', body: JSON.stringify({ diff: w.link.url, from: 'page' }) })
    .then(r => r.json().then(l => ({ ok: r.ok, l })))
    .then(({ ok, l }) => {
      if (!ok) return toast('Could not add the diff: ' + esc(l.error || 'unknown error'), 4000);
      const [x, y] = seatOf(w);
      addCard(l, [x + w.w + GRID, y]);
      readDiffs(l.diff);
    })
    .catch(() => toast('Could not add the diff: no answer from the server', 4000));
}

// y hands the picked tile to Claude: a link it can ask bench about, which
// says what the tile is and how to get at it (a markdown card's text and how to change
// it, a file's path, a terminal's folder and output, a window's process)
function refOf(id) {
  if (id.startsWith('link:')) {
    const l = links.find(v => 'link:' + v.id === id);
    if (!l) return null;
    const kind = l.note ? 'note' : l.path ? 'doc' : l.image ? 'img' : l.tool ? 'tool' : l.diff ? 'diff' : 'url';
    return `wl:${kind}:${l.id}`;
  }
  if (id.startsWith('web:')) return 'wl:term:' + id.slice(4);
  return /^0x[0-9a-f]+$/i.test(id) ? 'wl:win:' + id : null;
}
async function copyRef() {
  const ref = sel && refOf(sel);
  if (!ref) return toast('Pick a tile first, then <kbd>y</kbd> copies its ref for Claude');
  const text = `${location.origin}/api/what?ref=${ref}`;
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied for Claude: ' + esc(text), 3000);
  } catch {
    toast('Copy this for Claude: ' + esc(text), 8000);
  }
  track('ref.copy', { kind: ref.split(':')[1] });
}
async function newMdCard() {
  try {
    const r = await fetch('/api/links', { method: 'POST', body: JSON.stringify({ note: true, from: 'page' }) });
    const l = await r.json();
    if (!r.ok) return;
    addCard(l);
    editDoc('link:' + l.id);
  } catch {}
}


// a closed issue was finished, so it is purple; a closed PR was given up, so red
const ghColor = gh => ({ open: '#1f883d', merged: '#8250df', 'not planned': '#59636e',
                         closed: gh.pr ? '#cf222e' : '#8250df' })[gh.state] || '#59636e';
const ghStates = new Map();        // card url -> {state, pr}, asked of the server
const ghOf = w => w.link.url && ghStates.get(w.link.url);

const GH_URL = /^https:\/\/github\.com\/[^/]+\/[^/]+\/(pull|issues)\/(\d+)/;

// an issue and a PR are told apart by name and number, ahead of GitHub's own
// title — which stands in for a bare host, or for the page's "… · GitHub" one
function shownTitle(w) {
  const m = w.link && GH_URL.exec(w.link.url || '');
  if (w.link && w.link.named) return w.title;      // set by hand: kept as typed
  if (!m) return w.title;
  const gh = ghOf(w), n = '#' + m[2], kind = m[1] === 'pull' ? 'PR' : 'Issue';
  const t = w.link.title || '';
  const base = gh && gh.title && (!t || t === cardHost(w.link.url) || / · GitHub$/.test(t))
    ? gh.title : w.title;
  return new RegExp(n + '(?!\\d)').test(base) ? base : `${kind} ${n} · ${base}`;
}

async function askGitHub() {
  for (const l of links) {
    if (!GH_URL.test(l.url || '')) continue;
    try {
      const r = await fetch('/api/ghstate?url=' + encodeURIComponent(l.url));
      const st = await r.json();
      if (st) ghStates.set(l.url, st);
    } catch {}
  }
  readDiffs();                     // a PR with a new commit gets its diff again
  render();
}

// what a card shows; it is drawn again only when this changes
function cardKey(w) {
  const gh = ghOf(w);
  return w.link.tool ? ['tool', w.link.tool, w.link.dir, w.link.cmd, w.link.about, toolSig(w.link), armed && armed.id === w.id].join('\n')
    : w.link.image ? w.link.image
    : w.link.note ? 'md ' + (docEdit && docEdit.id === w.id ? 'edit' : cardTitle(w.link) + '\n' + (w.link.text || ''))
    : w.link.diff ? diffKey(w)
    : w.link.path ? (docEdit && docEdit.id === w.id ? 'doc edit' : docKey(w)) : w.link.url + (gh ? ' ' + gh.state + ' ' + (gh.assignees || []).join(',') : '') + ' ' + shownTitle(w);
}

const imgSrc = l => /^https?:/i.test(l.image) ? l.image : '/api/image?path=' + encodeURIComponent(l.image);

function imgCard(pic, w) {
  pic.className = 'pic card img';
  pic.style.cssText = '';
  pic.innerHTML = '<img alt="">';
  const img = pic.querySelector('img');
  img.onerror = () => { pic.innerHTML = `<div class="gone">${esc(w.link.image)}: cannot be shown</div>`; };
  // first sight of a picture sizes its tile to it, at most a screen across
  img.onload = () => {
    const l = w.link;
    if (l.w || !img.naturalWidth) return;
    const k = Math.min(1, 960 / img.naturalWidth, 720 / img.naturalHeight);
    l.w = Math.max(GRID * 3, snap(img.naturalWidth * k));
    l.h = Math.max(GRID * 2, snap(img.naturalHeight * k + CAP_H));
    sendCard(l, { w: l.w, h: l.h });
    w.w = l.w; w.h = l.h;
    render();
  };
  img.src = imgSrc(w.link);
}


// what a tool card shows of its run, apart from the command; it is drawn again when this changes
function toolSig(l) {
  const st = toolState(l), i = l.run && toolInfo.get(l.run);
  return [st, !!l.open, i && st !== 'idle' ? JSON.stringify([i.code, i.secs, i.steps, i.links]) : ''].join(' ');
}
// a tool's card is its button, what its run is doing, and its terminal when expanded
function toolCard(pic, w) {
  const l = w.link, st = toolState(l), live = st === 'run', i = st === 'idle' ? null : infoOf(l.run);
  pic.className = 'pic card tool' + (l.open && l.run ? ' open' : '');
  pic.style.cssText = '';
  const btn = `<button class="runbtn${live ? ' live' : ''}" title="${live ? 'Running: expand to see its terminal (Shift to restart)'
    : 'Run ' + esc(l.tool) + ' in its terminal (or Enter)'}"><span></span></button>`;
  const steps = i ? i.steps.slice(-MAX_STEPS).map((n, k, all) => {
    const last = k === all.length - 1;
    const mark = !last || st === 'ok' ? '<b class="ok">✓</b>' : st === 'fail' ? '<b class="bad">✗</b>' : '<i class="spin"></i>';
    return `<li>${mark}<span></span></li>`;
  }).join('') : '';
  pic.innerHTML = `<div class="thead"><div class="trow">${btn}`
    + (live ? '<button class="rerun" title="Restart: stop it and run it again">↻</button><button class="tstop" title="Stop: send Ctrl-C to it">■ Stop</button>' : '')
    + (st !== 'idle' ? `<button class="texp" title="${l.open ? 'Fold the terminal away' : 'Show its terminal here'}">${l.open ? '▾' : '▸'}</button>` : '')
    + `</div>`
    + (st === 'idle' ? '' : `<div class="tstat ${st}">${live ? '<i class="spin"></i>Running'
        : st === 'ok' ? '✅ Done' : '❌ Failed' + (i.code ? ' (exit ' + i.code + ')' : '')}${!live && i.secs !== null ? ' · ' + fmtSecs(i.secs) : ''}</div>`
      + `<div class="tline"></div>` + (steps ? `<ul class="tsteps">${steps}</ul>` : '')
      + (i.links.length ? `<div class="tlinks">${i.links.map(() => '<a class="tlink" href="#"></a>').join('')}</div>` : ''))
    + `<code class="cli"></code><div class="url"></div></div>`;
  pic.querySelector('.runbtn span').textContent = (live ? '' : '▶ ') + l.tool;
  if (i) {
    pic.querySelector('.tline').textContent = i.line;
    pic.querySelectorAll('.tsteps li span').forEach((e, k, all) => { e.textContent = i.steps.slice(-MAX_STEPS)[k]; });
    pic.querySelectorAll('.tlink').forEach((a, k) => {
      const v = i.links[k];
      a.dataset.url = v.url;
      a.title = v.url;
      a.textContent = v.label || v.url.replace(/^https?:\/\//, '');
    });
  }
  pic.querySelector('.cli').textContent = l.cmd || '';   // what it runs, as the file says now
  if (armed && armed.id === w.id) {   // waiting for the second press: say so on the button
    pic.querySelector('.runbtn').classList.add('armed');
    pic.querySelector('.runbtn span').textContent = 'Press again to ' + (live ? 'restart ' : 'run ') + l.tool;
  }
  pic.querySelector('.url').textContent = [shortPath(l.dir), l.about].filter(Boolean).join(' · ');
  // the terminal goes under this, so its height is what the card must know
  toolHdr.set(w.id, pic.querySelector('.thead').offsetHeight);
}

function card(pic, w) {
  if (w.link.tool) return toolCard(pic, w);
  if (w.link.image) return imgCard(pic, w);
  if (w.link.path || w.link.note) return docCard(pic, w);
  if (w.link.diff) return diffCard(pic, w);
  pic.className = 'pic card';
  pic.style.cssText = '';
  // a kind this page does not know (from a newer branch) is just its title:
  // throwing here would stop every render, and with it the way into a terminal
  let u;
  try { u = new URL(w.link.url); } catch {
    pic.innerHTML = `<div class="ttl"><span></span></div>`;
    pic.querySelector('.ttl span').textContent = w.link.title || 'Card';
    return;
  }
  // the title is on the caption; the body is the icon and the address
  pic.innerHTML = `<div class="url"></div>`;
  const img = document.createElement('img');
  img.alt = '';
  img.onerror = () => img.remove();
  if (isFileUrl(w.link.url)) img.remove(); else img.src = u.origin + '/favicon.ico';
  pic.querySelector('.url').textContent = isFileUrl(w.link.url) ? decodeURIComponent(u.pathname) : u.host + u.pathname;
  const gh = ghOf(w);
  if (gh) {
    const b = document.createElement('span');
    b.className = 'gh';
    b.textContent = gh.state;
    b.style.background = ghColor(gh);
    pic.querySelector('.url').prepend(b);
    if (gh.assignees && gh.assignees.length) {
      const who = document.createElement('span');
      who.className = 'who';
      who.textContent = gh.assignees.map(a => '@' + a).join(', ');
      b.after(who);
    }
  }
  pic.querySelector('.url').prepend(img);
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(w.link.url)) {
    const b = document.createElement('button');
    b.className = 'diffbtn';
    b.title = 'Show what this PR changes, on a card beside it';
    b.textContent = 'Diff';
    pic.append(b);
  }
}

// a card the server just made, dropped at the drop point, in view, so you see
// it arrive
function addCard(l, at, placed) {      // placed: found on the server, not added here
  const w = linkWin(l);
  if (!links.includes(l)) links.push(l);
  layout[w.id] = clearSpot(at || dropAt(w.w, w.h), w.id);
  saveLayout();
  // picked if the keyboard is the page's; a terminal you are typing in keeps it
  if (!inInsert()) sel = w.id;
  if (data && !data.windows.some(v => v.id === w.id)) data.windows.push(w);
  if (l.path) readDocs();
  render();
}

// Cards that just arrived from outside pulse, and so does their mark on the
// edge, until you have had them in view for a moment, as a ping does. Kept in
// the browser, so a reload does not stop them before you have seen them.
const arrivals = new Set(store.get('arrivals', []));
const saveArrivals = () => store.set('arrivals', [...arrivals]);
function announce(id) {
  arrivals.add(id);
  saveArrivals();
}

// A card sent from outside names where it came from, or is left in the Inbox:
// beside the terminal it says (BENCH_TERM), else in the group whose folder
// holds its cwd, the deepest folder first. Either way the view is not moved.
function arrivedCard(l) {
  const w = linkWin(l);
  const t = l.term && data.windows.find(v => v.term && v.term.session === l.term);
  const dir = p => String(p || '').replace(/\/+$/, '');
  const cwd = dir(l.cwd);
  const g = !t && cwd && groups.filter(v => v.dir && (cwd === dir(v.dir) || cwd.startsWith(dir(v.dir) + '/')))
    .sort((a, b) => dir(b.dir).length - dir(a.dir).length)[0];
  if (!t && !g) return inboxCard(l);
  if (!data.windows.some(v => v.id === w.id)) data.windows.push(w);
  let to = g, at;
  if (t) {
    const [x, y] = seatOf(t);
    to = groups.findLast(v => inGroup(v, [x, y]));
    layout[w.id] = spotBeside(t, w);
    const s = stickFor(w, layout[w.id], t, 3 * GRID);   // beside it: attached to it
    if (s) { setStick(l, s); layout[w.id] = stuckSpot(w, s); }
  } else layout[w.id] = clearSpot([g.x + GRID, g.y + GRID * 2], w.id);   // the caption takes the top row
  saveLayout();
  announce(w.id);
  toast(`New card ${t ? 'beside its terminal' : 'in'}${to ? ' in ' + esc(to.name) : ''}: ${esc(cardTitle(l))}`);
  if (l.path) readDocs();
  render();
}

// A card sent from outside lands in the Inbox group, newest at the top left, so
// it never covers your work. Only cards still inside it are arranged: one you
// dragged out stays where you put it. The view is not moved; a toast says so.
function inboxCard(l) {
  const w = linkWin(l);
  let g = groups.find(v => v.name === 'Inbox');
  if (!g) {
    const [, y0, x1] = bounds();
    g = { id: newId(), name: 'Inbox', x: snap(x1 + GRID * 2), y: snap(y0), w: GRID * 36, h: GRID * 12 };
    groups.push(g);
  }
  if (!data.windows.some(v => v.id === w.id)) data.windows.push(w);
  const age = v => links.findIndex(k => 'link:' + k.id === v.id);
  const mine = [w, ...members(g).filter(v => v.id !== w.id && v.link && v.link.origin === 'api')]
    .sort((a, b) => age(b) - age(a));
  let x = g.x + GRID, y = g.y + GRID * 2, row = 0;   // the caption takes the top row
  for (const v of mine) {
    if (x > g.x + GRID && x + v.w > g.x + g.w - GRID) { x = g.x + GRID; y += row + GRID; row = 0; }
    layout[v.id] = [x, y];
    x = snap(x + v.w + GRID - 1);
    row = Math.max(row, snap(v.h + GRID - 1) - GRID);
  }
  g.h = Math.max(g.h, snap(y + row + GRID * 2 - g.y));
  saveGroups();
  saveLayout();
  announce(w.id);
  toast('New card in Inbox: ' + esc(cardTitle(l)));
  if (l.path) readDocs();
  render();
}

function closeLink(id) {
  if (markOf(id)) setMark(id, false);
  const l = links.find(v => 'link:' + v.id === id);
  if (l && l.tool && l.run) closeTerm(l.run);      // its terminal lives in the card
  if (l) sendCard(l, null);
  links = links.filter(v => v !== l);
  delete layout[id];
  saveLayout();
  if (data) data.windows = data.windows.filter(w => w.id !== id);
  if (sel === id) sel = null;
  render();
}

// An expanded tool card holds its terminal's real tile: the card is sized to
// header + terminal, and the terminal is put under the header, wherever the
// card goes (the reverse of an attached card following its terminal). The card's
// text is at screen size and the terminal scales with the zoom, so both are
// worked out from the zoom each time and never shared between pages.
const toolHdr = new Map();           // card id -> screen px its header takes
const TPAD = 8;                      // screen px around the terminal inside the card
const toolTop = w => CAP_H + 2 + (toolHdr.get(w.id) || 100) + 8;   // caption, border, padding, header, gap
function fitToolCard(w) {
  const v = toolTerm(w.link);
  if (!v) return null;
  const t = terms.get(v.term.session), cap = t && t.capH ? t.capH : CAP_H, [tw, th] = termSize(v);
  w.w = tw + (2 * TPAD + 2) / zoom;
  w.h = (toolTop(w) + TPAD + 1) / zoom + (th - cap) + cap / zoom;
  return v;
}
function parkTerm(w, v) {
  const [x, y] = seatOf(w);
  layout[v.id] = [x + (TPAD + 1) / zoom, y + toolTop(w) / zoom];
  const tel = tileEls.get(v.id);
  if (tel) place(tel, v);
  return tel;
}

function place(el, w) {
  queueSticks();                     // a tile moved: the backdrops follow it
  if (w.link && w.link.tool) {
    const v = fitToolCard(w), tel = v && parkTerm(w, v);
    if (tel) { w.fitted = true; tel.style.zIndex = el.classList.contains('dragging') ? 61 : ''; }   // above the card in hand
    else {                           // folded: its own size again, the terminal waits hidden behind it
      if (w.fitted) { w.fitted = false; w.w = w.link.w || 260; w.h = w.link.h || 150; }   // only coming back from expanded: a drag resize sticks
      const hv = w.link.run && data && data.windows.find(x => x.term && x.term.session === w.link.run);
      if (hv) { layout[hv.id] = seatOf(w).slice(); const hel = tileEls.get(hv.id); if (hel) place(hel, hv); }
    }
  }
  let [x, y] = seatOf(w);
  const s = w.link && w.link.stick, st = s && s.side === 'b' && terms.get(s.t);
  // a terminal's caption stays at screen size, so its bottom edge moves with
  // the zoom: a card under it moves with that edge
  if (st && st.capH) y += st.capH / zoom - st.capH;
  el.style.left = Math.round(x * zoom) + 'px';      // on whole pixels, as the surface is
  el.style.top = Math.round(y * zoom) + 'px';
  const scaled = zoom === 1 ? '' : `scale(${zoom})`;  // at 1:1 nothing is resampled at all
  if (w.husk) {                      // drawn at its saved size, scaled like a terminal
    const h = husks.get(w.husk), cap = h.t.capH;
    el.style.width = w.w * zoom + 'px';
    el.style.height = (w.h - cap) * zoom + cap + 'px';
    h.t.wrap.style.transform = scaled;
    return;
  }
  if (w.term) {
    // a terminal is drawn at its own size and scaled to match the surface, so
    // it cannot be given a floor the way a photograph can: the tile is exactly
    // as big as what is inside it
    const t = terms.get(w.term.session);
    // the caption is the one part left at screen size
    const cap = t && t.cap ? t.capH : 0;
    el.style.width = w.w * zoom + 'px';
    el.style.height = (w.h - cap) * zoom + cap + 'px';
    if (t && t.wrap) t.wrap.style.transform = scaled;
    return;
  }
  // a link card is exactly its saved size at any zoom: no screen-px floor
  const fl = isCard(w) ? 0 : 1;
  el.style.width = Math.max(90 * fl, w.w * zoom) + 'px';
  el.style.height = Math.max(60 * fl, w.h * zoom) + 'px';
  const dw = w.link && (w.link.path || w.link.note || w.link.diff) && el.querySelector('.docwrap');
  if (dw) {                          // the caption stays at screen size
    dw.style.width = w.w + 'px';
    dw.style.height = Math.max(0, Math.max(60, w.h * zoom) - CAP_H) / zoom + 'px';
    dw.style.transform = scaled;
  }
}

// The grid is only there while a window is being moved or resized. It is a
// repeating background laid over the frame, lined up with the surface's origin.
function showGrid(on) {
  const g = $('#grid');
  g.classList.toggle('on', on);
  if (!on) return;
  const step = gridStep() * zoom;
  g.style.backgroundSize = `${step}px ${step}px`;
  // a dot sits in the middle of its cell, so shift half a cell to put it on the line
  g.style.backgroundPosition = `${origin[0] - step / 2}px ${origin[1] - step / 2}px`;
}
const snap = v => Math.round(v / gridStep()) * gridStep();
// one grid line on in a direction; from a spot between lines, the next one that way
const stepTo = (v, dir) => dir > 0 ? (Math.floor(v / gridStep()) + 1) * gridStep()
                                   : (Math.ceil(v / gridStep()) - 1) * gridStep();

function drag(e, w, el) {
  if (e.button || pointers.size > 1) return;   // a second finger means pinch
  e.preventDefault();
  const from = seatOf(w), had = layout[w.id], sx = e.clientX, sy = e.clientY;
  let moved = false;
  el.setPointerCapture(e.pointerId);
  const move = ev => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (w.term && toolOf(w.term.session)) return;   // a terminal in a card goes where the card goes
    if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;   // still a click
    if (!moved) {
      moved = true;
      el.classList.add('dragging');
      showGrid(true);
      toFront(el);                     // the one you just touched belongs on top
      // moving an element in the document drops its pointer capture, and the
      // drag then only lasts while the pointer happens to stay over the tile —
      // which for a terminal, grabbed by a thin title bar, is no time at all
      try { el.setPointerCapture(ev.pointerId); } catch {}
    }
    layout[w.id] = [snap(from[0] + dx / zoom), snap(from[1] + dy / zoom)];
    place(el, w);
    if (w.link) { stickDrag = w.id; lightStick(stickFor(w, layout[w.id])); }
    else if (w.term) followSticks();
  };
  const done = settle => {
    off();
    stickDrag = null;
    lightStick(null);
    el.classList.remove('dragging');
    showGrid(false);
    letGo = null;
    // a tile the pinch interrupted goes back where it was: the first finger
    // landing on it was the start of a zoom, not a move
    if (moved && !settle) {
      if (had) layout[w.id] = had; else delete layout[w.id];
      place(el, w);
    }
    if (moved && settle) {           // let go: its size settles on the grid too
      track('drag', { kind: kindOf(w.id) });
      fitGrid(w, el);
      place(el, w);
      dropStick(w, el);
      followSticks();
    }
    if (moved) { saveLayout(); if (w.husk) tellTerms(); }
    if (!settle) return;
    if (!moved) multi.clear();       // a click is a single pick again; a drag moves only this tile
    if (w.husk) { sel = w.id; render(); return; }     // picked, never typed into
    // a click on a terminal in NORMAL only picks it: Enter is what types into it
    const typing = inInsert();
    // a card only picks on a click: opening a page is a double click's worth
    if (moved || w.link || (w.term && !typing)) { sel = w.id; render(); } else activate(w.id);
  };
  const up = ev => {
    try { el.releasePointerCapture(ev.pointerId); } catch {}
    done(true);
  };
  letGo = () => done(false);       // put back if a pinch begins
  const off = follow(el, move, up);
}

// ---- terminals -----------------------------------------------------------
// A session lives in pty_server.py; what lives here is the emulator drawing it
// and the socket carrying bytes each way. Both are kept per session and reused
// across renders, so a poll never disturbs what you are typing into.

const terms = new Map();          // session id -> { term, ws, wrap, cap, natural }
// What a terminal looks like is yours to say, and you have already said it in
// ~/.Xresources: the server reads the plain XTerm class at startup and these
// are only what is used when it has nothing to go on.
const FALLBACK_COLS = 100, FALLBACK_ROWS = 30;
const look = () => (data && data.look) || {};
const termCols = () => look().cols || FALLBACK_COLS;
const termRows = () => look().rows || FALLBACK_ROWS;
// A prompt is whatever the shell says it is, and plenty of them are drawn out
// of a Nerd Font's private use area — a Powerline arrow in a font that has
// never heard of one is a blank. The browser falls back per glyph, so naming a
// symbol font after the workhorse fills those in without disturbing the
// metrics, which come from the first font only.
const FALLBACK_FONT = '"DejaVu Sans Mono","Liberation Mono"';
// whatever the font is, the symbol fonts come after it, never instead of it
const SYMBOLS = ',"PowerlineSymbols","Symbols Nerd Font",ui-monospace,monospace';
const termFont = (face = look().font) => (face ? `"${face}",` : '') + FALLBACK_FONT + SYMBOLS;
// the faces in ~/.Xresources a terminal can switch between, default first
const profiles = () => look().profiles || [];
// the face each terminal was switched to, by name, so a reload of the page or
// a restart of this server puts it back: the session outlives both, in pty_server
const faces = store.get('faces', {});   // session id -> profile name
const FALLBACK_THEME = { background: '#12110d', foreground: '#e9e7df', cursor: '#e0875c',
  black: '#2a2820', red: '#d76b5a', green: '#7fa84f', yellow: '#d0a33c',
  blue: '#6f9bc4', magenta: '#b07ec0', cyan: '#5fa8a0', white: '#d9d5c8' };
// a palette read from X is taken whole, not mixed with this one: half of one
// scheme and half of another is nobody's idea of a colour scheme
// Terminal with Unicode 11 widths, so emoji take 2 cells as Claude Code assumes.
// Fails soft: without the addon the terminal still works, just with v6 widths.
function newTerminal(opts) {
  const term = new Terminal({ ...opts, allowProposedApi: true });
  try {
    term.loadAddon(new Unicode11Addon.Unicode11Addon());
    term.unicode.activeVersion = '11';
  } catch (e) { console.warn('unicode11 addon unavailable', e); }
  return term;
}
const termTheme = () => look().theme || FALLBACK_THEME;

function connect(t, id) {
  if (t.ws || !data.pty || !data.pty.on) return;
  const ws = new WebSocket(`ws://${location.hostname}:${data.pty.port}/attach/${id}`);
  ws.binaryType = 'arraybuffer';
  t.ws = ws;
  ws.onmessage = e => {
    // bytes are the terminal; text is the server talking about it, which the
    // window list already covers
    if (typeof e.data !== 'string' && !t.dead) t.term.write(new Uint8Array(e.data));
  };
  ws.onopen = () => {
    if (t.early) t.early.forEach(d => ws.send(utf8.encode(d)));
    t.early = null;
  };
  ws.onclose = () => { if (t.ws === ws) t.ws = null; };
  ws.onerror = () => { if (t.ws === ws) t.ws = null; };
}

function mount(w) {
  const id = w.term.session;
  let t = terms.get(id);
  if (t) return t;
  const l = look();
  // a profile since taken out of ~/.Xresources falls back to the default
  const prof = Math.max(0, profiles().findIndex(p => p.name === faces[id]));
  const face = profiles()[prof] || { font: l.font, size: l.size };
  const term = newTerminal({
    cols: w.term.cols, rows: w.term.rows, theme: termTheme(),
    fontFamily: termFont(face.font),
    fontSize: face.size || 13,
    // xterm.js clips each row to its cell, and a tight face like Pragmata
    // draws capitals above its own line box: at 1.0 the bar of a T is cut off
    lineHeight: 1.125,
    cursorBlink: l.blink === undefined ? true : l.blink,
    scrollback: l.scrollback || 4000,
    drawBoldTextInBrightColors: l.bold_bright === undefined ? true : l.bold_bright,
    convertEol: false, macOptionIsMeta: true,
  });
  t = { term, ws: null, wrap: null, cap: null, capH: 0, natural: null, cell: null, pad: [0, 0], read: false, title: '', prof };
  terms.set(id, t);
  // a restored terminal opens on what the old one said, then a line, then the new prompt
  const old = pendingOut.get(id);
  if (old) {
    pendingOut.delete(id);
    term.write(old);
    term.write(OUT_END + '\r\n\x1b[2m' + '─'.repeat(Math.min(w.term.cols, 40)) + ' restored\x1b[0m\r\n');
  }
  // the title the shell sets (OSC 0/2) is what a desktop terminal shows, and
  // xterm.js hears it as it streams by, well before the next poll would
  term.onRender(() => termDrew(id));
  // a project tool's command has finished (see toolRunning); a reload replays
  // the scrollback through here too, so the marker is found again
  term.parser.registerOscHandler(777, d => toolMarker(id, term, d));
  term.onRender(() => toolLineSoon(id, term));
  term.onTitleChange(s => {
    t.title = s;
    if (t.cap && s) t.cap.querySelector('.t2').textContent = s;
  });
  // what you type goes straight down the socket; nothing is echoed locally,
  // because the far end is what decides what a keystroke looks like
  // keys typed before the socket is open wait for it (see connect)
  t.send = d => {
    if (t.ws && t.ws.readyState === 1) t.ws.send(utf8.encode(d));
    else (t.early || (t.early = [])).push(d);
  };
  term.onData(t.send);
  // copy on select: xterm.js reports a selection once the mouse lets go. It is
  // said nothing about, and a refusal (the page not focused) is left quiet
  let picking = 0;
  term.onSelectionChange(() => {
    clearTimeout(picking);
    picking = setTimeout(() => {
      const s = !t.dead && term.getSelection();
      if (s && navigator.clipboard) navigator.clipboard.writeText(s).catch(() => {});
    }, 150);
  });
  // xterm.js sends a bare CR for Shift+Enter, same as Enter. Send ESC CR
  // instead, which is what Claude Code and readline take as "newline, don't
  // submit". keypress has to be swallowed too, or the CR goes out as well.
  term.attachCustomKeyEventHandler(e => {
    // a ⋯ menu open over this terminal has every key; none reaches the pty
    if (!tmenu.hidden) { e.preventDefault(); return false; }
    // Ctrl+Space hands the keyboard back to the page, like Esc out of vi's
    // insert mode — Esc itself belongs to whatever runs in the terminal
    if (e.code === 'Space' && e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.type === 'keydown') { track('leave', { why: 'key' }); term.blur(); sel = 'web:' + id; render(); }
      e.preventDefault();
      return false;
    }
    // Ctrl+, opens this terminal's ⋯ menu without leaving INSERT; focus comes back after
    if (e.code === 'Comma' && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
      if (e.type === 'keydown') {
        const w = pickable().find(v => v.term && v.term.session === id), el = w && elOf(w);
        if (w && el) termMenu(w, el.querySelector('.more') || el.querySelector('.cap') || el, true);
      }
      e.preventDefault();
      return false;
    }
    // Ctrl+Alt+F, the same keys as xterm-font on the desktop: the next face
    if (e.code === 'KeyF' && e.ctrlKey && e.altKey && !e.metaKey) {
      if (e.type === 'keydown') swapFace(id);
      e.preventDefault();
      return false;
    }
    // Ctrl+Shift+C and V copy and paste, as in a desktop terminal; nothing of
    // either goes to the pty, and Chrome's own uses of them are stopped
    if ((e.code === 'KeyC' || e.code === 'KeyV') && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey) {
      if (e.type === 'keydown') e.code === 'KeyC' ? copySelection(term) : pasteClipboard(t);
      e.preventDefault();
      return false;
    }
    // Super+Enter is the page's: it tiles this terminal, see tileKey
    if (tileKey(e)) return false;
    if (e.key !== 'Enter' || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return true;
    if (e.type === 'keydown' && t.ws && t.ws.readyState === 1) t.ws.send(utf8.encode('\x1b\r'));
    e.preventDefault();
    return false;
  });
  return t;
}

// The whole selection, rows scrolled out of view included.
async function copySelection(term) {
  const s = term.getSelection();
  if (!s) return toast('Nothing selected', 1200);
  const lines = s.replace(/\r?\n$/, '').split('\n').length, n = lines > 1 ? lines : [...s].length;
  try {
    await navigator.clipboard.writeText(s);
    toast(`Copied ${n} ${lines > 1 ? 'line' : 'char'}${n === 1 ? '' : 's'}`);
  } catch { toast('Could not copy: the browser refused the clipboard', 4000); }
}
// Through term.paste, so a program that asked for bracketed paste gets it.
async function pasteClipboard(t) {
  let s;
  try { s = await navigator.clipboard.readText(); }
  catch { return toast('Could not paste: allow clipboard access for this page', 4000); }
  if (s && !t.dead) t.term.paste(s);
}

// A new face keeps the count of characters and the tile grows or shrinks
// around it, the way an xterm window does when its font is changed under it.
function swapFace(id) {
  const t = terms.get(id), ps = profiles();
  if (!t || ps.length < 2) return;
  t.prof = (t.prof + 1) % ps.length;
  faces[id] = ps[t.prof].name;
  store.set('faces', faces);
  t.term.options.fontFamily = termFont(ps[t.prof].font);
  t.term.options.fontSize = ps[t.prof].size || 13;
  if (t.wrap) measure(t);
  render();
}

// xterm.js turns a mouse position into a cell with its own unscaled cell size,
// so on a terminal drawn at any zoom but 1:1 a click lands on the wrong row and
// column — further off the further from the corner. Each real mouse event meant
// for a terminal is caught first and sent on again with its position brought
// back to the terminal's own scale. A press keeps its terminal until let go, so
// a selection dragged out past the edge is still measured against it.
let mouseScreen = null;
['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel']
  .forEach(type => addEventListener(type, e => {
    if (!e.isTrusted) return;                  // ours, already put right
    const host = e.target.closest && e.target.closest('.termhost');
    const screen = (host && host.querySelector('.xterm-screen')) || mouseScreen;
    if (type === 'mousedown') mouseScreen = host ? screen : null;
    if (!screen || zoom === 1) {
      if (type === 'mouseup') mouseScreen = null;
      return;
    }
    const r = screen.getBoundingClientRect();
    const init = {
      bubbles: true, cancelable: true, composed: true, view: window, detail: e.detail,
      clientX: r.left + (e.clientX - r.left) / zoom, clientY: r.top + (e.clientY - r.top) / zoom,
      screenX: e.screenX, screenY: e.screenY, button: e.button, buttons: e.buttons,
      ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
      relatedTarget: e.relatedTarget,
    };
    const again = type === 'wheel'
      ? new WheelEvent(type, { ...init, deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode })
      : new MouseEvent(type, init);
    e.stopImmediatePropagation();
    if (!e.target.dispatchEvent(again)) e.preventDefault();
    if (type === 'mouseup') mouseScreen = null;
  }, { capture: true, passive: false }));

// the state chip sits in the caption after the title, added once and then kept
function chip(el, c) {
  const cap = el.querySelector('.cap');
  let b = cap && cap.querySelector('.csb');
  if (!c) return b && b.remove();
  if (cap && !b) {
    b = document.createElement('span');
    b.className = 'csb';
    cap.querySelector('.t2').after(b);
  }
  if (b) b.textContent = c.state;
}

function projectOf(w) {
  const s = seatOf(w), c = [s[0] + w.w / 2, s[1] + w.h / 2];
  const g = groups.findLast(g => inGroup(g, c));
  if (g) return g.name;
  const last = shortPath(w.term.cwd).split('/').pop();
  return last === '~' ? '' : last;           // home says nothing about a project
}
function dressTerm(el, w) {
  const t = mount(w), id = w.term.session;
  if (!t.wrap) {
    el.innerHTML = `<div class="cap"><span class="dot"></span><span class="pre"></span><span class="app"></span><span class="t2"></span>` +
                   `<span class="note"></span>` +
                   `<span class="more" title="Options">⋯</span></div>` +
                   `<div class="termbody"><div class="termwrap"></div></div>`;
    const wrap = el.querySelector('.termwrap');
    const host = document.createElement('div');
    host.className = 'termhost';
    wrap.append(host);
    t.cap = el.querySelector('.cap');
    // the keyboard arriving here by any route (a click, a script) makes this
    // the picked window, so the outline never stays behind on the last one
    host.addEventListener('focusin', () => {
      if (sel !== 'web:' + id && inInsert()) activate('web:' + id);
    });
    // xterm measures a character by laying one out, so it has to do that at
    // its own size: the surface scale goes on afterwards, never before
    wrap.style.transform = 'none';
    t.term.open(host);
    t.wrap = wrap;
    // a finger has no wheel, so one dragged up or down the terminal is turned
    // into one: xterm.js then scrolls, or tells the program, exactly as it
    // would for the mouse. A second finger makes it a pinch again.
    host.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' || zoom <= 0.5 || pointers.size > 1) return;
      let py = e.clientY;
      const move = ev => {
        if (ev.pointerId !== e.pointerId) return;
        const dy = (py - ev.clientY) / zoom;
        py = ev.clientY;
        if (dy) t.term.element.dispatchEvent(new WheelEvent('wheel',
          { deltaY: dy, deltaMode: 0, bubbles: true, cancelable: true }));
      };
      const done = ev => {
        if (ev && ev.pointerId !== e.pointerId) return;
        off();
        if (letGo === done) letGo = null;
      };
      if (letGo) letGo();
      letGo = done;
      const off = follow(window, move, done);
    });
    measure(t);
    const grip = document.createElement('div');
    grip.className = 'grip';
    grip.title = 'Drag to resize this terminal';
    el.append(grip);                  // outside the scaled wrap: a handle you
  }                                   // can still grab when zoomed out
  // measured again each time, not just at mount: the face can settle after
  // xterm.js first lays out, and a stale size cuts off the bottom row. Not
  // mid-resize, though, where the corner is what decides the size
  if (!el.querySelector('.termsize')) measure(t);
  if (t.natural) { w.w = t.natural[0]; w.h = t.natural[1]; }
  const cap = t.cap;
  cap.querySelector('.dot').style.background = colorOf(w.app);
  const title = t.title || w.term.title || w.term.running || w.title;
  cap.querySelector('.t2').textContent = title;
  // which project it is, said for you: its group's name, else its folder's
  // last part. Worked out each render, so a tile carried into a group follows
  const pre = projectOf(w);
  cap.querySelector('.pre').textContent = pre && !title.toLowerCase().startsWith(pre.toLowerCase()) ? pre : '';
  // what is running, unless the title already says so: a shell says nothing
  const run = w.term.running || '';
  cap.querySelector('.app').textContent = run && !SHELL_NAMES.has(run)
    && !title.toLowerCase().includes(run.toLowerCase()) ? run : '';
  const note = cap.querySelector('.note');
  note.title = w.term.cwd || '';
  note.textContent = w.term.alive
    ? shortPath(w.term.cwd)
    : 'exited ' + (w.term.exit === null ? '?' : w.term.exit);
  el.classList.toggle('gone', !w.term.alive);
  // a running session is reconnected whenever its socket has dropped; one that
  // has ended is closed, the way a terminal window goes when its shell exits
  if (w.term.alive) connect(t, id);
  else if (!t.closing) {
    t.closing = true; via = 'exit';
    // picked or typed into when Claude quit: the husk that replaces it is picked
    if (sel === w.id || t.wrap.contains(document.activeElement)) {
      pendingHusk = id;
      setTimeout(() => { if (pendingHusk === id) pendingHusk = null; }, 10000);   // no husk came (a shell that exited)
    }
    closeTerm(id);
  }
}

// What one character costs, worked out from what xterm.js actually laid out
// rather than from anything we told it: the font decides, and it is the only
// one that knows. Everything about a terminal's size follows from this.
function measure(t) {
  const host = t.wrap.querySelector('.termhost');
  const screen = host.querySelector('.xterm-screen') || host;
  // taken unscaled, and to the fraction: offsetHeight rounds the title bar's
  // part-pixel down, and the tile then shaves that much off the bottom row
  const was = t.wrap.style.transform;
  t.wrap.style.transform = 'none';
  const wide = host.offsetWidth || screen.offsetWidth;
  // the caption is outside the scaled part, but still counted in the tile
  t.capH = t.cap.getBoundingClientRect().height;
  const high = t.wrap.getBoundingClientRect().height + t.capH;
  t.wrap.style.transform = was;
  // the title bar and xterm's own padding are there whatever the size, so they
  // are held apart from the grid of characters rather than averaged into it
  t.pad = [Math.max(0, wide - screen.offsetWidth),
           Math.max(0, high - screen.offsetHeight)];
  t.cell = [screen.offsetWidth / t.term.cols, screen.offsetHeight / t.term.rows];
  t.natural = [Math.ceil(wide), Math.ceil(high)];
}

// how big a tile has to be to hold this many characters
function span(t, cols, rows) {
  return [Math.round(cols * t.cell[0] + t.pad[0]),
          Math.round(rows * t.cell[1] + t.pad[1])];
}

// Pulling the corner is the same gesture as dragging the tile, so it is the
// same shape of code: the terminal is resized as you go, and the far end is
// told each time the count actually changes — which is what a real terminal
// does, and why a full-screen program redraws while you are still pulling.
function resizeTo(w, el, t, edge) {
  const [x, y] = seatOf(w);
  // an unmoved terminal sits wherever the others' sizes leave room, so resizing
  // one would carry its neighbours off (and a reload would not put them back):
  // pin it where it is the first time it changes size
  if (!layout[w.id]) { layout[w.id] = [x, y]; saveLayout(); }
  const cols = Math.max(20, Math.round((edge[0] - x - t.pad[0]) / t.cell[0]));
  const rows = Math.max(5, Math.round((edge[1] - y - t.pad[1]) / t.cell[1]));
  if (cols === t.term.cols && rows === t.term.rows) return false;
  t.term.resize(cols, rows);
  t.natural = span(t, cols, rows);
  w.w = t.natural[0];
  w.h = t.natural[1];
  place(el, w);
  followSticks();
  if (t.ws && t.ws.readyState === 1) {
    t.ws.send(JSON.stringify({ resize: { cols, rows } }));
  }
  return true;
}

function grab(e, w, el) {
  if (e.button || pointers.size > 1) return;   // a second finger means pinch
  e.preventDefault();
  e.stopPropagation();
  const t = w.husk ? husks.get(w.husk).t : terms.get(w.term.session);
  if (!t || !t.cell) return;
  const sx = e.clientX, sy = e.clientY;
  // the size it had when grabbed: resizeTo changes w.w and w.h as you pull
  const w0 = w.w, h0 = w.h;
  const tag = document.createElement('div');
  tag.className = 'termsize';
  el.append(tag);
  const show = () => { tag.textContent = `${t.term.cols}×${t.term.rows}`; };
  show();
  showGrid(true);
  el.setPointerCapture(e.pointerId);
  const move = ev => {
    // the far corner lands on the nearest grid line, give or take half a character
    const [x, y] = seatOf(w);
    const edge = [snap(x + w0 + (ev.clientX - sx) / zoom), snap(y + h0 + (ev.clientY - sy) / zoom)];
    if (resizeTo(w, el, t, edge)) show();
  };
  const off = follow(el, move, ev => {
    try { el.releasePointerCapture(ev.pointerId); } catch {}
    off();
    tag.remove();
    showGrid(false);
    measure(t);                      // what it settled at, measured not assumed
    if (w.husk) tellTerms();         // the server keeps its size for Restore
    poll();
  });
}

// A card is resized the same way, with no characters to count: the far corner
// lands on the nearest grid line, and the size is kept with the link.
function grabLink(e, w, el) {
  if (e.button || pointers.size > 1) return;   // a second finger means pinch
  e.preventDefault();
  e.stopPropagation();
  const sx = e.clientX, sy = e.clientY, w0 = w.w, h0 = w.h;
  const [x, y] = seatOf(w);
  if (!layout[w.id]) { layout[w.id] = [x, y]; saveLayout(); }
  showGrid(true);
  el.setPointerCapture(e.pointerId);
  const move = ev => {
    w.w = Math.max(90, snap(w0 + (ev.clientX - sx) / zoom));
    w.h = Math.max(60, snap(h0 + (ev.clientY - sy) / zoom));
    place(el, w);
  };
  const off = follow(el, move, ev => {
    try { el.releasePointerCapture(ev.pointerId); } catch {}
    off();
    showGrid(false);
    const l = links.find(v => 'link:' + v.id === w.id);
    if (l) { l.w = w.w; l.h = w.h; sendCard(l, { w: l.w, h: l.h }); }
  });
}

// A new tile that lands on another's corner hides it, and you cannot tell
// anything opened: step it down and right, as a desktop does, until its corner
// is clear. Only new tiles go through this, never ones that are already placed.
function clearSpot([x, y], exceptId) {
  const taken = () => data.windows.some(v => {
    if (v.id === exceptId) return false;
    const [a, b] = seatOf(v);
    return Math.abs(a - x) < GRID && Math.abs(b - y) < GRID;
  });
  x = snap(x); y = snap(y);
  for (let n = 0; n < 100 && taken(); n++) { x += 2 * GRID; y += 2 * GRID; }
  return [x, y];
}

// A card from a terminal goes in a column on its right, each under the last,
// on no other tile: the first gap down the right side, then under the
// terminal, then down its left side. Only when all of those are full does it
// fall back to clearSpot's step down and right.
function spotBeside(t, w) {
  const [tx, ty] = seatOf(t), pad = GRID / 2, reach = Math.max(t.h, 8 * (w.h + GRID));
  const free = (x, y) => !data.windows.some(v => {
    if (v.id === w.id) return false;
    const [a, b] = seatOf(v);
    return x - pad < a + v.w && a < x + w.w + pad && y - pad < b + v.h && b < y + w.h + pad;
  });
  // on the grid, rounded away from the terminal: snap() can round back onto it
  const up = v => Math.ceil(v / GRID) * GRID, dn = v => Math.floor(v / GRID) * GRID;
  const down = x => { for (let y = dn(ty); y <= ty + reach; y += GRID) if (free(x, y)) return [x, y]; };
  const right = up(tx + t.w + GRID), below = up(ty + t.h + GRID);
  let at = down(right);
  for (let x = dn(tx); !at && x <= tx + t.w; x += GRID) if (free(x, below)) at = [x, below];
  return at || down(dn(tx - w.w - GRID)) || clearSpot([right, ty], w.id);
}

// ---- cards attached to a terminal ----------------------------------------
// A card dropped against a terminal's edge (within STICK_RANGE of it, and
// alongside it) is attached there: it snaps STICK_GAP off that edge and from
// then on follows the terminal wherever it goes, dragged, carried with its
// group or resized. Dragged off the edge, it is free again; so is every card
// of a terminal that is closed. The attachment lives on the card, on the
// server: {t: session id, side: r|l|t|b, off: how far along that edge}.
const STICK_RANGE = GRID, STICK_GAP = GRID / 4;
let stickDrag = null;                 // the card being dragged: followSticks leaves it be
// A terminal's size as this page measures it (renderCanvas sets it later than
// the poll replaces data, and followSticks runs in between), else the server's.
function termSize(v) {
  const t = v.term && terms.get(v.term.session);
  return t && t.natural ? t.natural : [v.w, v.h];
}
function stickFor(w, [x, y], only, range = STICK_RANGE) {
  let best = null;
  for (const v of data.windows) {
    if (!v.term || !v.term.alive || (only && v !== only)) continue;
    const [tx, ty] = seatOf(v), [tw, th] = termSize(v), cw = w.w, ch = w.h;
    const alongV = y < ty + th && y + ch > ty, alongH = x < tx + tw && x + cw > tx;
    for (const [side, d, ok, off] of [
      ['r', Math.abs(x - (tx + tw)), alongV, y - ty], ['l', Math.abs(x + cw - tx), alongV, y - ty],
      ['b', Math.abs(y - (ty + th)), alongH, x - tx], ['t', Math.abs(y + ch - ty), alongH, x - tx]]) {
      if (ok && d <= range + STICK_GAP && (!best || d < best.d)) best = { t: v.term.session, side, off: Math.round(off), d };
    }
  }
  if (best) delete best.d;
  return best;
}
function stuckSpot(w, s = w.link && w.link.stick) {
  const v = s && data.windows.find(v => v.term && v.term.session === s.t);
  if (!v) return null;
  const [tx, ty] = seatOf(v), [tw, th] = termSize(v);
  return s.side === 'r' ? [tx + tw + STICK_GAP, ty + s.off]
    : s.side === 'l' ? [tx - w.w - STICK_GAP, ty + s.off]
    : s.side === 'b' ? [tx + s.off, ty + th + STICK_GAP]
    : [tx + s.off, ty - w.h - STICK_GAP];
}
// every attached card to where its terminal now is; true when one moved
function followSticks() {
  let moved = false;
  for (const w of data.windows) {
    if (!w.link) continue;
    const el = tileEls.get(w.id);
    if (el) {
      el.classList.toggle('stuck', !!w.link.stick);
      if (w.link.stick) el.dataset.stuck = w.link.stick.side; else delete el.dataset.stuck;
    }
    if (!w.link.stick || w.id === stickDrag) continue;
    const at = stuckSpot(w), had = layout[w.id];
    if (!at || (had && had[0] === at[0] && had[1] === at[1])) continue;
    layout[w.id] = at;
    if (el) place(el, w);
    moved = true;
  }
  // a terminal parked in an expanded card goes where its card is
  for (const w of data.windows) {
    const v = w.link && toolTerm(w.link), el = v && tileEls.get(w.id);
    if (!el) continue;
    const had = JSON.stringify(layout[v.id]);
    place(el, w);
    if (JSON.stringify(layout[v.id]) !== had) moved = true;
  }
  return moved;
}
// The backdrop of a terminal that has attached cards: one padded rounded box
// per tile (the terminal and each card), all the same opaque colour, so they
// merge into one outline hugging the tiles with nothing tinted in between.
// Read from the styles place() gave the tiles (caption offset, zoom and drags
// are already in them). place() queues a redraw, so every path that moves a tile
// without a render is covered, one per frame.
const stickEls = new Map();             // tile id -> its box
let sticksQueued = false;
function queueSticks() {
  if (sticksQueued) return;
  sticksQueued = true;
  requestAnimationFrame(() => { sticksQueued = false; if (data) drawSticks(); });
}
function drawSticks() {
  sticksQueued = false;
  const boxes = new Map();
  const add = (id, el) => {
    if (!el || el.classList.contains('off')) return;
    const x = parseFloat(el.style.left), y = parseFloat(el.style.top);
    const w = parseFloat(el.style.width), h = parseFloat(el.style.height);
    if ([x, y, w, h].some(isNaN)) return;
    boxes.set(id, [x, y, w, h]);
  };
  const host = new Map();                 // terminal session -> its window
  for (const w of data.windows) if (w.term) host.set(w.term.session, w);
  for (const w of data.windows) {
    const s = w.link && w.link.stick, t = s && host.get(s.t);
    const tel = t && tileEls.get(t.id);
    if (!tel || tel.classList.contains('off')) continue;
    const cel = tileEls.get(w.id);
    if (!cel || cel.classList.contains('off')) continue;
    add(t.id, tel);
    add(w.id, cel);
  }
  const pad = STICK_GAP * zoom;
  boxes.forEach((r, k) => {
    let el = stickEls.get(k);
    if (!el) {
      el = document.createElement('div');
      el.className = 'stickbox';
      stickEls.set(k, el);
      $('#sticks').append(el);
    }
    el.style.left = r[0] - pad + 'px';
    el.style.top = r[1] - pad + 'px';
    el.style.width = r[2] + 2 * pad + 'px';
    el.style.height = r[3] + 2 * pad + 'px';
  });
  stickEls.forEach((el, k) => { if (!boxes.has(k)) { el.remove(); stickEls.delete(k); } });
}
// A card let go (by the mouse, or by leaving Super+Enter): against a
// terminal's edge it is attached there, snapped just off it; anywhere else it is free
function dropStick(w, el) {
  if (!w.link) return;
  const s = stickFor(w, seatOf(w));
  setStick(w.link, s);
  if (s) { layout[w.id] = stuckSpot(w, s); place(el, w); }
}
function setStick(l, s) {
  if (JSON.stringify(l.stick || null) === JSON.stringify(s || null)) return;
  if (s) l.stick = s; else delete l.stick;
  sendCard(l, { stick: s || null });
  track(s ? 'stick' : 'unstick', { side: s ? s.side : undefined });
}
// while a card is dragged, the edge it would attach to is lit
let stickLit = null;
function lightStick(s) {
  const el = s && tileEls.get('web:' + s.t);
  if (stickLit && stickLit !== el) { stickLit.classList.remove('stickto'); delete stickLit.dataset.side; }
  stickLit = el || null;
  if (el) { el.classList.add('stickto'); el.dataset.side = s.side; }
}

// A new terminal opens at the drop point, and the view stays where it is: you
// zoomed in there to work there.
// Inside a group that has a folder, it starts there. With claude, the tile
// goes when Claude exits, as any ended terminal does (see the 'gone' branch above).
// A project tool brings its own command and group: it opens in the middle of
// that group unless the drop point is already inside it.
const inGroup = (g, [x, y]) => x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + g.h;
// A tool's button says exactly where: cwd and the new tile's top-left corner.
// Anything you do while one is starting counts: a key or a press after t means
// you have moved on, and the new terminal must not take the keyboard from it.
let doneSince = 0;
addEventListener('keydown', () => doneSince++, true);
addEventListener('pointerdown', () => doneSince++, true);
async function newTerm({ claude, argv, group, cwd, corner, card } = {}) {
  const asked = doneSince;
  let at = corner || dropAt(0, 0);
  if (group && !inGroup(group, at)) at = [group.x + group.w / 2, group.y + group.h / 2];
  const g = group || groups.findLast(g => inGroup(g, at));
  const body = { cols: termCols(), rows: termRows() };
  if (g && g.dir) body.cwd = g.dir;
  if (cwd) body.cwd = cwd;
  if (claude) body.argv = ['claude'];
  if (argv) body.argv = argv;
  if (card) body.card = card;       // a tool button: the server allows one live run per card
  const made = await fetch('/api/terminals', { method: 'POST', body: JSON.stringify(body) })
    .then(r => r.json()).catch(() => null);
  if (!made || !made.id) return void toast('Could not start the terminal: ' + esc((made && made.error) || 'no answer from the server'), 4000);
  if (made.reused) return made.id;    // the card's run was still going: nothing new to place
  // the new one is picked, brought to the front and typed into at once, as a
  // new terminal window is; one a tool started is only picked: it runs its own
  // command, to be watched rather than typed into
  const pickIt = () => {
    sel = 'web:' + made.id;
    const el = tileEls.get(sel);
    if (el) $('#tiles').append(el);
    render();
    if (!argv && doneSince === asked) { via = 'new'; activate(sel); }
  };
  if (!zoom) {
    await poll();
    const v = data.windows.find(v => v.id === 'web:' + made.id);
    if (v) { layout[v.id] = clearSpot(seatOf(v), v.id); saveLayout(); }
    pickIt();
    return made.id;
  }
  await poll();                  // its size is only known once it is listed
  const w = data.windows.find(v => v.id === 'web:' + made.id);
  if (!w) return;
  layout[w.id] = clearSpot(corner || [at[0] - w.w / 2, at[1] - w.h / 2], w.id);
  saveLayout();
  pickIt();
  return made.id;                // a tool's button keeps it, to know its run
}

// The ⋯ answers a click, not a press: a press that moves is a pan or a drag
// that happened to start on it, and a second finger makes it a pinch. Either
// way no menu opens.
function pressMore(e, then) {
  e.preventDefault();
  if (e.button || pointers.size > 1) return;
  const sx = e.clientX, sy = e.clientY;
  const done = ev => {
    off();
    if (letGo === done) letGo = null;
    if (ev && ev.type === 'pointerup' && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 5
        && pointers.size < 2 && ev.target.closest && ev.target.closest('.more')) then();
  };
  const move = ev => { if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) >= 5) done(); };
  const off = follow(window, move, done);
  letGo = done;                      // a pinch beginning calls it off
}

// A tile's ⋯ opens its options under it. Nothing in it closes on one click:
// Close turns into Confirm close in place, and only that closes, so a stray
// press on a caption never costs a terminal. Esc or a press elsewhere puts the
// menu away. An option with `keep` (the font) leaves it open to press again.
const tmenu = document.createElement('div');
tmenu.id = 'tilemenu';
tmenu.hidden = true;
document.body.append(tmenu);
let tmenuOff = null;
function tileMenu(anchor, items, back, up) {
  if (tmenuOff) tmenuOff();
  tmenu.textContent = '';
  const hot = new Map();       // a shortcut key -> its item
  items.forEach(it => {
    if (it.title) {
      const h = document.createElement('div');
      h.className = 'tmtitle';
      h.textContent = it.title;
      return void tmenu.append(h);
    }
    if (it.nums) {
      const row = document.createElement('div'), mine = markOf(it.nums);
      row.className = 'tmnums';
      row.innerHTML = '<span>Bookmark</span>' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n =>
        `<b data-n="${n}" class="${mine == n ? 'mine' : marks[n] ? 'taken' : ''}" title="${
          mine == n ? 'Remove this bookmark' : marks[n] ? esc('Move from: ' + markName(marks[n])) : 'Bookmark as ' + n}">${n}</b>`).join('');
      row.onclick = e => {
        const b = e.target.closest('b');
        if (!b) return;
        put();
        setMark(it.nums, mine == b.dataset.n ? 0 : +b.dataset.n);
      };
      return void tmenu.append(row);
    }
    const b = document.createElement('div');
    b.className = 'tmitem' + (it.close ? ' danger' : '');
    const label = () => typeof it.label === 'function' ? it.label() : it.label;
    const say = t => { b.firstChild.textContent = t; };
    b.innerHTML = '<span></span>' + (it.key ? `<span class="tmk">${esc(it.key)}</span>` : '');
    say(label());
    b.onclick = () => {
      if (it.close && !b.classList.contains('confirm')) {     // the first press only arms it
        b.classList.add('confirm');
        say(it.armed || 'Confirm: ' + label().replace(/^./, c => c.toLowerCase()) + ' ✕');
        return;
      }
      if (!it.keep) put();
      (it.close || it.run)();
      if (it.keep) say(label());
    };
    if (it.key) hot.set(it.key, b);
    tmenu.append(b);
  });
  const r = anchor.getBoundingClientRect();
  tmenu.hidden = false;
  tmenu.style.left = Math.max(4, Math.min(r.right - tmenu.offsetWidth, innerWidth - tmenu.offsetWidth - 4)) + 'px';
  tmenu.style.top = Math.min(r.bottom + 2, innerHeight - tmenu.offsetHeight - 4) + 'px';
  // ↑↓ (and j/k, unless an item owns that key) move a highlight, Enter presses it
  const stops = [...tmenu.querySelectorAll('.tmitem')];
  let at = -1;
  const light = i => {
    stops.forEach(s => s.classList.remove('hl'));
    at = i;
    if (stops[i]) stops[i].classList.add('hl');
  };
  stops.forEach((s, i) => s.addEventListener('pointermove', () => { if (at !== i) light(i); }));
  tmenu.onpointerleave = () => light(-1);
  const key = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return put(); }
    // Ctrl may still be down from the opening key: it only spoils letters (Ctrl+C is not a menu key)
    if ((e.ctrlKey || e.altKey || e.metaKey) && e.key.length === 1) return;
    if (up && (e.key === 'Backspace' || e.key === 'ArrowLeft')) { e.preventDefault(); e.stopPropagation(); return up(); }
    const k = e.key.toLowerCase();
    const dir = e.key === 'ArrowDown' || (k === 'j' && !hot.has('j')) ? 1
      : e.key === 'ArrowUp' || (k === 'k' && !hot.has('k')) ? -1 : 0;
    // nothing but the menu hears a letter, arrow or Enter while it is open
    if (!(e.key === 'Enter' || e.key.startsWith('Arrow') || e.key.length === 1)) return;
    e.preventDefault(); e.stopPropagation();
    if (dir) { if (stops.length) light(at < 0 ? (dir > 0 ? 0 : stops.length - 1) : (at + dir + stops.length) % stops.length); return; }
    if (e.key === 'Enter') { if (stops[at]) stops[at].onclick(); return; }
    const b = hot.get(k);
    if (b) b.onclick();
  };
  const away = e => { if (!tmenu.contains(e.target)) put(); };
  const put = () => {
    tmenu.hidden = true;
    if (back) setTimeout(() => back.focus());     // opened while typing: keep typing there
    removeEventListener('keydown', key, true);
    removeEventListener('pointerdown', away, true);
    tmenuOff = null;
  };
  addEventListener('keydown', key, true);
  addEventListener('pointerdown', away, true);
  tmenuOff = put;
}
const faceName = id => { const t = terms.get(id); return t && (profiles()[t.prof] || {}).name || ''; };
// a link card's title by hand, for a page that gives none (behind a login):
// Enter or leaving keeps it, Escape cancels, empty brings the automatic one back
function renameCard(w) {
  const el = tileEls.get(w.id), span = el && el.querySelector('.cap .t2');
  if (!span || !w.link.url) return;
  const was = w.link.named ? w.link.title : '';
  let cancel = false;
  span.contentEditable = 'true';
  span.focus();
  getSelection().selectAllChildren(span);
  span.addEventListener('blur', () => {
    span.contentEditable = 'false';
    const t = span.textContent.trim().slice(0, 200);
    if (!cancel && t !== was) {
      if (t) { w.link.title = t; w.link.named = true; }
      else { delete w.link.named; w.link.title = isFileUrl(w.link.url) ? cardTitle({ url: w.link.url }) : cardHost(w.link.url); }
      sendCard(w.link, { title: t });
    }
    render();
  }, { once: true });
  span.onkeydown = ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); cancel = ev.key === 'Escape'; span.blur(); }
  };
}
const copyText = async t => {
  try { await navigator.clipboard.writeText(t); toast('Copied ' + esc(t)); }
  catch { toast('Could not copy; select it by hand: ' + esc(t), 8000); }
};
const cardMenu = (w, anchor) => tileMenu(anchor, [markItem(w.id),
  ...(w.link.path && !w.link.note && !w.link.image ? (() => {
    const d = docs.get(w.link.path), full = (d && d.path) || w.link.path;
    return [{ label: 'Copy path', key: 'p', run: () => copyText(full) },
            { label: 'Copy name', key: 'n', run: () => copyText(baseName(full)) }];
  })() : []),
  ...(w.link.url ? [{ label: 'Rename', key: 'r', run: () => setTimeout(() => renameCard(w)) }] : []),
  { label: 'Remove card', key: 'x', close: () => closeLink(w.id) }]);
const closeHusk = id => { const r = ((data && data.lost) || []).find(x => x.id === id); return r && restoreTerm(r, false); };
// Ctrl+, opens the ⋯ menu of the picked tile; with several gathered, one menu
// holds the one thing they share: Close them all, armed by its first press.
function openTileMenu() {
  const ids = multi.size >= 2 ? [...multi] : sel ? [sel] : [];
  const w = pickable().find(v => v.id === (multi.has(sel) ? sel : ids[ids.length - 1])), el = w && elOf(w);
  if (!w || !el) return void toast('Click a tile first, then <kbd>Ctrl+,</kbd> for its options');
  const anchor = el.querySelector('.more') || el.querySelector('.cap') || el;
  if (ids.length > 1) {
    const ws = ids.map(id => pickable().find(v => v.id === id)).filter(Boolean);
    const nT = ws.filter(v => v.term).length, nH = ws.filter(v => v.husk).length, n = ws.length;
    const note = [nT && nT + (nT > 1 ? ' terminals' : ' terminal'), nH && nH + (nH > 1 ? ' placeholders' : ' placeholder')].filter(Boolean).join(', ');
    return tileMenu(anchor, [{ title: n + ' selected' }, { label: 'Close ' + n, key: 'x', close: () => closeMany(ws),
      armed: 'Close ' + n + (note ? ' (' + note + ')' : '') + '? x again' }]);
  }
  if (w.term) return termMenu(w, anchor);
  if (w.link) return cardMenu(w, anchor);
  if (w.husk) {
    const r = ((data && data.lost) || []).find(x => x.id === w.husk);
    // Resume for one Claude quit in, Restore for one a restart took; Close arms first, as a terminal's does
    return tileMenu(anchor, [...(r ? [{ label: r.ended ? 'Resume' : 'Restore', key: 'r', run: () => restoreTerm(r, true, true) }] : []),
      { label: 'Close placeholder', key: 'x', close: () => closeHusk(w.husk) }]);
  }
  toast('That tile has no options');
}
// each kind goes the way its own ⋯ closes it; nothing is left picked, and the view stays
async function closeMany(ws) {
  let n = 0;
  for (const w of ws) {
    if (w.term) { await closeTerm(w.term.session); n++; }
    else if (w.link) { closeLink(w.id); n++; }
    else if (w.husk) { await closeHusk(w.husk); n++; }
  }
  multi.clear();
  sel = null;
  render();
  toast('Closed ' + n);
}
function termMenu(w, anchor, typing) {
  const id = w.term.session, items = [];
  // a terminal running Claude (a hook has reported its state): "Shortcuts" lists the
  // user's text shortcuts (a markdown table the server reads fresh); picking one types
  // its text, and presses Enter when its Send is yes. The digit keys are the menu's;
  // the bookmark row is click-only
  const back = typing && terms.get(id) && terms.get(id).term;
  const main = () => termMenu(w, anchor, typing);
  if (cstate[w.id] || claudeOn.has(w.id)) items.push({ label: 'Shortcuts  ▸', key: 's', keep: true, run: async () => {
    let got;
    try { got = await (await fetch('/api/shortcuts')).json(); } catch { got = { error: 'the server did not answer', items: [] }; }
    const rows = (got.items || []).map(v => ({ label: v.name, key: v.key || undefined,
      run: () => {
        const t = terms.get(id); if (!t) return;
        t.send(' ' + v.text);
        // Enter goes separately: Claude Code reads a multi-char chunk containing \r as a paste (newline, no submit)
        if (v.send) setTimeout(() => t.send('\r'), 80);
      } }));
    const edit = { label: 'Edit shortcuts', key: 'e', run: () => {
      fetch('/api/links', { method: 'POST', body: JSON.stringify({ path: got.path || '~/.config/bench/shortcuts.md', term: id }) })
        .then(r => r.ok || toast('Could not open the shortcuts file', 3000)).catch(() => {});
    } };
    tileMenu(anchor, [{ title: 'Shortcuts' }, ...(got.error ? [{ title: 'Cannot read them: ' + got.error }] : []), ...rows, edit], back, main);
  } });
  if (profiles().length > 1) items.push({ label: () => 'Font: ' + faceName(id) + '  ↻', run: () => swapFace(id), keep: true, key: 'f' });
  items.push(markItem(w.id), { label: 'Close terminal', key: 'x', close: () => closeTerm(id) });
  tileMenu(anchor, items, back);
}

// ---- bookmarks: tiles you go back to, on 1-9 ------------------------------
// Set from a tile's ⋯ menu (terminals, cards, groups), each taking the lowest
// free number; the number shows on its caption. In NORMAL that number goes to
// it: picked, in the middle, at 100% (a group is fitted). The same number again
// goes back to the view you came from, unless you have moved since.
let marks = store.get('marks', {});
$('#bms').addEventListener('click', e => { const c = e.target.closest('.bmchip'); if (c) jumpMark(+c.dataset.n); });            // { '1': 'web:…' | 'link:…' | 'group:…' }
let markBack = null;
const markOf = id => Object.keys(marks).find(n => marks[n] === id);
// n: the number to put it on (whatever had it loses it), or none to take it off
function setMark(id, n) {
  const had = markOf(id);
  if (had) delete marks[had];
  if (n) {
    marks[n] = id;
    toast('Bookmarked as ' + n, 1200);
  }
  store.set('marks', marks);
  render();
}
// a row of 1-9 in the ⋯ menu: its own number lit, numbers in use dimmed
// (pressing one moves it here), its own again takes it off
const markItem = id => ({ nums: id });
// bring a tile to the middle at full size, picked
function centreOn(w) {
  const pan = $('#pan'), [x, y] = seatOf(w);
  sel = w.id;
  zoom = 1;
  // tall tiles show their top: the caption and the start of what's in them
  origin = [Math.round(pan.clientWidth / 2 - x - w.w / 2),
            Math.round(w.h > pan.clientHeight - 48 ? 24 - y : pan.clientHeight / 2 - y - w.h / 2)];
  store.set('zoom', zoom); store.set('origin', origin);
  render();
  wholePixels();
}
function jumpCard(id) {
  const w = markTile(id);
  if (w) centreOn(w);
}
function jumpMark(n) {
  const id = marks[n];
  if (!id) return toast('No bookmark ' + n + ': set one from a tile\'s ⋯ menu', 1600);
  if (markBack && markBack.n === n && markBack.zoom === zoom && markBack.at === origin.join()) {
    zoom = markBack.zoom0; origin = markBack.origin0; markBack = null;
    store.set('zoom', zoom); store.set('origin', origin);
    return render();
  }
  const back = { n, zoom0: zoom, origin0: [...origin] };
  if (id.startsWith('group:')) {
    const g = groups.find(v => 'group:' + v.id === id);
    if (!g) return;
    fitGroup(g);
  } else {
    const w = markTile(id);
    if (!w) return toast('Bookmark ' + n + ' is not on the board right now', 1600);
    centreOn(w);
  }
  markBack = { ...back, zoom, at: origin.join() };
}
// a bookmarked terminal that Claude quit in (or a restart took) is its
// placeholder until it is resumed, and keeps its bookmark the while
function markTile(id) {
  const w = data && data.windows.find(v => v.id === id);
  if (w || !id.startsWith('web:')) return w;
  const h = husks.get(id.slice(4));
  return h && h.w.w ? h.w : null;
}
function markName(id) {
  if (id.startsWith('group:')) { const g = groups.find(v => 'group:' + v.id === id); return g ? g.name || 'group' : ''; }
  const w = markTile(id);
  if (w && w.husk) {
    const r = ((data && data.lost) || []).find(v => v.id === w.husk);
    return (r && r.title) || (r && r.claude ? 'claude' : 'shell');
  }
  const t = w && w.term && terms.get(w.term.session);
  return w ? w.title || (t && t.title) || w.app || '' : '';
}
let bmsHtml = '';
function drawMarks() {
  // the list in the top bar: a chip per bookmark, pressed to go there
  const html = Object.keys(marks).sort().map(n => [n, markName(marks[n])]).filter(([, name]) => name)
    .map(([n, name]) => `<span class="bmchip" data-n="${n}" title="Bookmark ${n}: press ${n} or click"><b>${n}</b><span>${esc(name)}</span></span>`).join('');
  if (html !== bmsHtml) $('#bms').innerHTML = bmsHtml = html;
  const put = (cap, n) => {
    if (!cap) return;
    let b = cap.querySelector('.bm');
    if (!n) return b && b.remove();
    if (!b) {
      b = document.createElement('span');
      b.className = 'bm';
      b.title = 'Bookmark: press this number to come here';
      cap.insertBefore(b, cap.querySelector('.more'));
    }
    b.textContent = n;
  };
  tileEls.forEach((el, id) => put(el.querySelector('.cap'), markOf(id)));
  husks.forEach((h, id) => put(h.el.querySelector('.cap'), markOf('web:' + id)));
  groupEls.forEach((el, id) => put(el.querySelector('.gcap'), markOf('group:' + id)));
}

async function closeTerm(id) {
  if (markOf('web:' + id)) setMark('web:' + id, false);
  for (const l of links) if (l.stick && l.stick.t === id) setStick(l, null);   // its cards are free
  await fetch('/api/terminals/' + id, { method: 'DELETE' }).catch(() => {});
  delete faces[id];                          // gone for good: nothing to put back
  store.set('faces', faces);
  const t = terms.get(id);
  if (t && t.ws) t.ws.close();
  poll();
}

function renderCanvas(match) {
  if (!zoom) fitAll();                 // the first time only: after that the view is yours
  $('#zpct').textContent = Math.round(zoom * 100) + '%';
  placeCanvas();
  markEdges();

  const live = new Set();
  // windows that would read the same are numbered, in id order so a number
  // stays with its window from one poll to the next
  const same = new Map(), twins = new Map();
  data.windows.forEach(w => {
    if (w.term) return;
    const k = w.app + '\n' + w.title;
    same.set(k, [...(same.get(k) || []), w.id]);
  });
  same.forEach(ids => {
    if (ids.length > 1) ids.sort().forEach((id, i) => twins.set(id, '#' + (i + 1)));
  });
  data.windows.slice().sort((a, b) => a.z - b.z).forEach(w => {
    live.add(w.id);
    let el = tileEls.get(w.id);
    if (!el) {
      el = document.createElement('div');
      if (!w.term) {
        el.innerHTML = `<div class="cap"><span class="dot"></span><span class="app"></span><span class="t2"></span><span class="ord"></span>`
          + (w.link ? `<span class="more" title="Options">⋯</span>` : '') + `</div>`;
        el.append(document.createElement('div'));
        if (w.link) {
          const grip = document.createElement('div');
          grip.className = 'grip';
          grip.title = 'Drag to resize this card';
          el.append(grip);
        }
      }
      el.addEventListener('pointerdown', e => {
        const win = tileEls.get(w.id).win;
        if (e.target.isContentEditable) return;      // a title being renamed is for the caret
        if (e.target.closest('.md a')) return;    // a link in a document is for following
        if (e.target.closest('.where')) return;   // the path line is for selecting with the mouse
        // answered here for the same reason as a terminal's close button below
        if (e.target.closest('.runbtn, .rerun')) {
          e.preventDefault(); e.stopPropagation();
          return runTool(win.link, win, e.shiftKey || !!e.target.closest('.rerun'));
        }
        if (e.target.closest('.tstop')) { e.preventDefault(); e.stopPropagation(); return stopTool(win.link); }
        if (e.target.closest('.texp')) {
          e.preventDefault(); e.stopPropagation();
          setOpen(win, !win.link.open);
          if (win.link.open) sel = 'web:' + win.link.run;
          return render();
        }
        const tl = e.target.closest('.tlink');
        if (tl) { e.preventDefault(); e.stopPropagation(); return void window.open(tl.dataset.url, '_blank', 'noopener'); }
        if (e.target.closest('.diffbtn')) { e.preventDefault(); e.stopPropagation(); return openDiff(win); }
        if (shifted(e) && !e.button && !e.target.closest('.more, .grip')) {    // gathers, never drags or types
          e.preventDefault(); e.stopPropagation();
          return toggleMulti(win.id);
        }
        if (win.term) {
          // the drag takes the pointer captive, and a captured pointer's click
          // is delivered to the tile rather than to what was under it — so the
          // close button has to be answered here, before any of that
          if (e.target.closest('.more')) return pressMore(e, () => termMenu(tileEls.get(w.id).win, e.target.closest('.more')));
          if (e.target.closest('.grip')) return grab(e, win, el);
          // a terminal is for typing into, so only its caption is a handle;
          // a photograph has nothing to click, so all of it is
          // — except in NORMAL, where the mouse moves windows and never types
          if (inInsert() && !e.target.closest('.cap')) return;
        } else if (win.link && e.target.closest('.grip')) {
          return grabLink(e, win, el);
        } else if (win.link && e.target.closest('.more')) {
          return pressMore(e, () => cardMenu(win, e.target.closest('.more')));
        } else if (inInsert()) {
          return;                // in INSERT a photograph is just more surface: it pans
        }
        drag(e, win, el);
      });
      if (w.link) el.addEventListener('dblclick', e => {
        // the drag captured the pointer, so e.target is the tile: ask what is really under it
        const hit = document.elementFromPoint(e.clientX, e.clientY) || e.target;
        if (w.link.url && !w.link.diff && hit.closest('.cap .t2')) return void renameCard(w);
        if (hit.closest('.md a, textarea, .where')) return;      // a link is followed; a field's double click picks a word
        if (!shifted(e) && !hit.closest('.more, .grip')) { via = 'dbl'; activate(w.id); }
      });
      // a terminal is typed into on a double click, as Enter does: the one
      // click only picks it. Once it has the keyboard, a double click in it
      // is xterm's again, to select a word
      if (w.term) el.addEventListener('dblclick', e => {
        if (!shifted(e) && !inInsert() && !(document.elementFromPoint(e.clientX, e.clientY) || e.target).closest('.more, .grip')) { via = 'dbl'; activate(w.id); }
      });
      tileEls.set(w.id, el);
      $('#tiles').append(el);
    }
    el.win = w;                       // the drag handler always wants the fresh one
    el.className = 'tile' + (w.term ? ' term' : '') + (w.link ? ' link' : '')
      + (match(w) ? '' : ' off') + (w.id === sel || multi.has(w.id) ? ' sel' : '') + (pings.has(w.id) ? ' ping' : '') + (arrivals.has(w.id) ? ' arrive' : '')
      + (cstate[w.id] ? ' cs-' + cstate[w.id].state : '') + (w.link && w.link.stick ? ' stuck' : '')
      + (w.term && toolOf(w.term.session) ? ' parked' + (toolOf(w.term.session).open ? '' : ' folded') : '');
    if (w.link && w.link.stick) el.dataset.stuck = w.link.stick.side; else delete el.dataset.stuck;
    if (w.term) {
      el.title = [w.term.running, w.term.cwd, w.title].filter(Boolean).join(' — ') + ` · pid ${w.pid}`;
      dressTerm(el, w);
    } else {
      el.title = `${w.app} — ${w.title}`;
      el.querySelector('.dot').style.background = colorOf(w.app);
      const t2 = el.querySelector('.t2');
      if (!t2.isContentEditable) t2.textContent = shownTitle(w);   // not under a rename in progress
      // the app is named in words, not only by the dot's colour — unless the
      // title says it already, or it is a card, whose title is what it is
      el.querySelector('.app').textContent = !w.link && w.app
        && !w.title.toLowerCase().startsWith(w.app.toLowerCase()) ? w.app : '';
      el.querySelector('.ord').textContent = twins.get(w.id) || '';
      if (w.link) {
        el.title = w.link.url || w.link.path || w.link.image || w.link.diff || 'Tool: ' + w.link.tool;
        const gh = ghOf(w), key = cardKey(w);
        if (gh) el.querySelector('.dot').style.background = ghColor(gh);
        const pic = el.children[1];          // the grip comes after it
        if (pic.dataset.key !== key) {
          card(pic, w);
          pic.dataset.key = key;
        }
      }
    }
    chip(el, cstate[w.id]);          // after dressing: a new terminal has no caption before
    place(el, w);
  });
  tileEls.forEach((el, id) => {
    if (live.has(id)) return;
    tileEls.delete(id);               // first: removing it can blur a markdown card, which renders again
    // Claude quit here (the server lists no such window, only a husk in data.lost,
    // so dressTerm never sees it dead): if this tile was picked or typed into,
    // the husk that replaces it is picked, by renderHusks just after this
    if (id.startsWith('web:') && ((data.lost || []).some(r => r.ended && r.id === id.slice(4)))
        && (sel === id || el.contains(document.activeElement))) {
      pendingHusk = id.slice(4);
      setTimeout(() => { if (pendingHusk === id.slice(4)) pendingHusk = null; }, 10000);
    }
    el.remove();
    const t = terms.get(id.slice(4));         // a session that has gone for good
    if (id.startsWith('web:') && t) {
      // bytes already on their way still arrive after close(), and a write
      // to a disposed xterm.js throws once it tries to scroll
      t.dead = true;
      if (t.ws) t.ws.close();
      t.term.dispose();
      terms.delete(id.slice(4));
    }
  });
}

// ---- the loupe: the surface under the pointer at 1:1 ----------------------
// A second copy of the surface at its own size: a photograph cut the same way,
// a terminal as a copy of its rows. It is laid out when the surface is, and
// following the pointer only slides it, so a move costs no layout at all.

let lensOn = store.get('lens', true), lensAt = null, lensFrame = 0;
const lensEls = new Map();        // window id -> its copy in the loupe
const lensDirty = new Set();      // terminals whose rows changed since copied

function setLens(v) {
  lensOn = v;
  store.set('lens', v);
  syncLens();
  aimLens();
}

// called from render(): tiles come, go and move, and the copy follows
function syncLens() {
  if (!lensOn || !data) return;
  const lens = $('#loupe .lens'), match = visible(), live = new Set();
  data.windows.slice().sort((a, b) => a.z - b.z).forEach(w => {
    live.add(w.id);
    let el = lensEls.get(w.id);
    if (!el) {
      el = document.createElement('div');
      el.append(document.createElement('div'));
      lensEls.set(w.id, el);
      if (w.term) lensDirty.add(w.term.session);
    }
    lens.append(el);                  // in stacking order, cheap when already there
    const [x, y] = seatOf(w);
    el.style.cssText = `left:${x}px;top:${y}px;width:${w.w}px;height:${w.h}px`
      + (w.term ? ';background:#12110d' : '') + (match(w) ? '' : ';opacity:.3');
    el.win = w;
    if (w.term) return;
    if (w.link) {
      const key = cardKey(w);
      if (el.key !== key) { el.key = key; card(el.firstChild, w); }
    }
  });
  lensEls.forEach((el, id) => { if (!live.has(id)) { el.remove(); lensEls.delete(id); } });
}

// a terminal that has redrawn: copy its rows over, if the loupe can see it
function termDrew(id) {
  lensDirty.add(id);
  if (lensOn && lensAt && !lensFrame) lensFrame = requestAnimationFrame(drawLens);
}

function drawLens() {
  lensFrame = 0;
  const loupe = $('#loupe'), lens = loupe.querySelector('.lens');
  loupe.classList.toggle('on', !!(lensOn && lensAt && data));
  if (!loupe.classList.contains('on')) return;
  const box = $('#pan').getBoundingClientRect();
  // out of its own way: under the pointer, it moves to the other corner
  const r = loupe.getBoundingClientRect();
  if (lensAt[0] >= r.left && lensAt[0] <= r.right && lensAt[1] >= r.top && lensAt[1] <= r.bottom)
    loupe.classList.toggle('right');
  const W = loupe.clientWidth, H = loupe.clientHeight;
  const x0 = (lensAt[0] - box.left - origin[0]) / zoom - W / 2;
  const y0 = (lensAt[1] - box.top - origin[1]) / zoom - H / 2;
  lens.style.transform = `translate(${Math.round(-x0)}px,${Math.round(-y0)}px)`;
  // only the terminals in view are copied, and only once per redraw
  lensDirty.forEach(id => {
    const el = lensEls.get('web:' + id), w = el && el.win;
    if (!w) return lensDirty.delete(id);
    const [x, y] = seatOf(w);
    if (x > x0 + W || y > y0 + H || x + w.w < x0 || y + w.h < y0) return;
    const t = terms.get(id), xt = t && t.wrap && t.wrap.querySelector('.xterm');
    if (!xt) return;
    lensDirty.delete(id);
    // the caption stays at screen size on the surface too, so it is the same
    // height here; below it, the rows at their own size. The shell keeps the
    // .xterm classes, which is what xterm.js hangs its colours on
    const shell = document.createElement('div');
    shell.className = xt.className;
    shell.style.marginTop = t.capH + 'px';
    shell.append(xt.querySelector('.xterm-screen').cloneNode(true));
    el.replaceChildren(shell);
  });
}

function aimLens(e) {
  if (e) lensAt = [e.clientX, e.clientY];
  if (lensOn && !lensFrame) lensFrame = requestAnimationFrame(drawLens);
  else if (!lensOn) drawLens();
}
$('#pan').addEventListener('pointermove', aimLens);
$('#pan').addEventListener('wheel', aimLens);
$('#pan').addEventListener('pointerleave', () => { lensAt = null; drawLens(); });

// ---- getting about: wheel, drag, and two fingers -------------------------

let letGo = null;   // how to call off whatever single-pointer gesture is running

$('#pan').addEventListener('wheel', e => {
  // A terminal has a scrollback of its own, and once it is big enough to read
  // it is a terminal rather than a tile: the wheel belongs to it. Zoomed out
  // far enough that nobody could read it, it is a tile again and the wheel
  // goes back to meaning zoom.
  if (zoom > 0.5 && e.target.closest('.termhost') && inInsert()) return;
  if (zoom > 0.3 && e.target.closest('.docwrap, .husk .termhost')) return;   // a document, or a husk's output, scrolls
  e.preventDefault();
  zoomAbout(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
}, { passive: false });

// One pointer anywhere on the background carries the whole surface with it.
// This listens on the frame rather than on the canvas: the canvas is a 0x0
// element that its tiles simply overflow, so it has no background of its own
// to press — the empty space you are reaching for belongs to the frame.
// In INSERT the pointer outside the window you are typing into still carries
// the surface — the wheel already zooms there — while the active window and
// the other terminals keep their clicks, and a photograph is only surface.
function carries(e) {
  const tile = e.target.closest('.tile');
  if (!tile || !inInsert()) return !tile;
  return !tile.classList.contains('term') && tile !== document.activeElement.closest('.tile');
}

// A press anywhere but the window you are typing into lets go of the keyboard,
// back to NORMAL, and then counts as a NORMAL press: the background pans, a
// window is picked or dragged. Its mousedown is held back, so a terminal you
// pressed on cannot take the keyboard straight back.
// The background is the exception: a press there may turn into a pan, which
// keeps you typing, so it is held back too but the leaving waits for the pan
// handler below, which lets go only if the press stayed a still click.
let bgFrom = null;   // the element that had the keyboard when the background was pressed
$('#pan').addEventListener('pointerdown', e => {
  bgFrom = null;
  if (!inInsert() || e.target.closest('#map')) return;   // the map keeps your place
  const tile = e.target.closest('.tile');
  const here = document.activeElement || document.body;
  if (tile && tile === here.closest('.tile')) return;
  e.preventDefault();
  if (!tile) { bgFrom = here; return; }
  track('leave', { why: kindOf(tile.win && tile.win.id) === 'card' ? 'card' : 'tile' });
  here.blur();
  showMode();                        // now, not after focusout's tick: the tile's
}, true);                            // own handler below has to see NORMAL

$('#pan').addEventListener('pointerdown', e => {
  if (!carries(e) || pointers.size > 1) return;   // one finger drags, two pinch
  const pan = $('#pan'), sx = e.clientX, sy = e.clientY;
  const typingIn = bgFrom;   // still typing there if this turns out to be a pan
  bgFrom = null;
  let px = sx, py = sy, far = false;
  pan.classList.add('grabbing');
  const move = ev => {
    if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) >= 5) far = true;
    shift(ev.clientX - px, ev.clientY - py); px = ev.clientX; py = ev.clientY;
  };
  // a press that did not carry the surface anywhere picks the drop point
  const done = ev => {
    if (ev && ev.type === 'pointerup' && !far && pointers.size < 2) { setAnchor(ev.clientX, ev.clientY); clearMulti(); }
    if (far) track('pan', { d: Math.round(Math.hypot(px - sx, py - sy) / 100) * 100 });
    else if (typingIn && ev && ev.type === 'pointerup' && inInsert()) {   // a still click: leave typing, as before
      track('leave', { why: 'bg' });
      typingIn.blur();
      showMode();
    }
    pan.classList.remove('grabbing');
    off();
    letGo = null;
  };
  letGo = done;
  const off = follow(window, move, done);
});

// two fingers pinch to zoom and slide to pan, the pair working as one gesture
const pointers = new Map();
let pinch = null;

function pair() {
  const [a, b] = [...pointers.values()];
  return { gap: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

$('#pan').addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse') return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    if (letGo) letGo();            // a second finger means pinch, not drag
    const p = pair();
    pinch = { gap: p.gap, from: zoom, x: p.x, y: p.y };
  }
}, true);

$('#pan').addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size !== 2 || !pinch) return;
  e.preventDefault();
  const now = pair();
  shift(now.x - pinch.x, now.y - pinch.y);
  pinch.x = now.x;
  pinch.y = now.y;
  // measured against where the fingers started, so the zoom cannot drift
  if (pinch.gap > 24) zoomAbout(pinch.from * (now.gap / pinch.gap), now.x, now.y);
}, true);

function liftFinger(e) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
}
addEventListener('pointerup', liftFinger, true);
addEventListener('pointercancel', liftFinger, true);

// to the front: moving a node in the document sets what scrolls inside it back
// to the top, so a document card keeps its place across the move (and is not
// moved at all when it is in front already)
function toFront(el) {
  const box = $('#tiles');
  if (!el) return;
  // a terminal parked in a card goes up with it, and stays above it
  const w = el.win, host = w && w.term && toolHostWin(w.term.session), hel = host && tileEls.get(host.id);
  const kid = w && w.link && w.link.tool && w.link.run && tileEls.get('web:' + w.link.run);
  const chain = hel ? [hel, el] : kid ? [el, kid] : [el];
  const last = chain[chain.length - 1];
  if (box.lastElementChild === last && (chain.length === 1 || chain[0].nextElementSibling === last)) return;
  for (const e of chain) {
    const dw = e.querySelector('.docwrap'), at = dw && [dw.scrollTop, dw.scrollLeft];
    box.append(e);
    if (at) [dw.scrollTop, dw.scrollLeft] = at;
  }
}

let via = null;                        // see how(), in the usage log
async function activate(id) {
  multi.clear();
  sel = id;
  toFront(tileEls.get(id));            // focusing it brings it to the front, as a drag does
  render();
  if (id.startsWith('link:')) {
    const w = data.windows.find(x => x.id === id);
    if (w && (w.link.note || w.link.path)) return editDoc(id);
    const dw = w && (w.link.path || w.link.diff) && tileEls.get(id) && tileEls.get(id).querySelector('.docwrap');
    if (dw) dw.focus({ preventScroll: true });        // into the document: INSERT
    else if (w && w.link.tool) runTool(w.link, w);
    else if (w && w.link.url) openCard(w);
    else if (w && w.link.image) window.open(imgSrc(w.link), '_blank', 'noopener');
    return;
  }
  if (id.startsWith('web:')) {
    // this one is already in front of you; focusing it means the keyboard
    const t = terms.get(id.slice(4));
    if (t) t.term.focus();
  }
}

// ---- keyboard picking -----------------------------------------------------
// PgUp/PgDn read the picked tile without going into it: a terminal's
// scrollback, or a document, markdown card or diff a page at a time
function scrollPicked(dir) {
  const w = selected();
  if (!w) return;
  const h = w.husk && husks.get(w.husk), t = w.term ? terms.get(w.term.session) : h && !h.dead ? h.t : null;
  if (t && t.term) {
    // A program that reads the mouse (Claude) draws its own view and scrolls it
    // on the wheel, ignoring PgUp, and the terminal holds no scrollback for it:
    // send it a page of wheel turns, as SGR mouse reports at the middle of the
    // screen. Another full-screen program (vim, less) gets the key itself.
    const send = d => t.ws && t.ws.readyState === 1 && t.ws.send(utf8.encode(d));
    if (t.term.modes.mouseTrackingMode !== 'none') {
      const { cols, rows } = t.term;
      const turn = `\x1b[<${dir < 0 ? 64 : 65};${cols >> 1 || 1};${rows >> 1 || 1}M`;
      return void send(turn.repeat(Math.max(1, Math.round((rows - 2) / 3))));   // about 3 lines a turn
    }
    if (t.term.buffer.active.type === 'alternate') return void send(dir < 0 ? '\x1b[5~' : '\x1b[6~');
    return t.term.scrollPages(dir);
  }
  const dw = tileEls.get(w.id) && tileEls.get(w.id).querySelector('.docwrap');
  if (dw) dw.scrollBy(0, dir * dw.clientHeight * 0.9);
}
// A placeholder is no window of data.windows (the server knows no window for
// it), so everything that walks windows leaves it alone. What the keyboard
// picks among is the windows plus the placeholders that have a size yet.
const pickable = () => [...data.windows, ...[...husks.values()].filter(h => h.w.w).map(h => h.w)];
const elOf = w => w.husk ? (husks.get(w.husk) || {}).el : tileEls.get(w.id);
function selected() {
  if (!data) return null;
  return pickable().find(w => w.id === sel) || null;
}

// Shift+click: in or out of the multi-selection. The first one starts it from
// the tile already picked. Under two it is no selection: the lone tile is the pick.
function toggleMulti(id) {
  if (!multi.size && sel === id) { sel = null; return render(); }
  if (!multi.size && sel) multi.add(sel);
  if (multi.has(id)) multi.delete(id); else multi.add(id);
  sel = multi.has(id) ? id : [...multi].pop() || null;
  if (multi.size < 2) { sel = [...multi][0] || null; multi.clear(); }
  render();
}
function clearMulti() { if (multi.size) { multi.clear(); render(); } }

function reveal() {
  if (!sel) return;
  const w = selected();
  const pan = $('#pan');
  if (!w || !pan.clientWidth) return;
  const [x, y] = seatOf(w);
  // already in view: leave the view alone, it is where you put it
  const l = origin[0] + x * zoom, t = origin[1] + y * zoom;
  if (l >= 0 && t >= 0 && l + w.w * zoom <= pan.clientWidth && t + w.h * zoom <= pan.clientHeight) return;
  // otherwise bring the pick to the middle
  origin = [pan.clientWidth / 2 - (x + w.w / 2) * zoom,
            pan.clientHeight / 2 - (y + w.h / 2) * zoom];
  store.set('origin', origin);
  placeCanvas();
  markEdges();
}

// Two modes, as in vi: NORMAL, where the keys move about the surface, and
// INSERT, where a terminal has them all. Which one you are in is just where
// the keyboard is, so it is read from the focus rather than kept alongside it.
function showMode() {
  const typing = !!(document.activeElement && document.activeElement.closest('.termhost, .docwrap'));
  $('#mode').textContent = editing ? editing.toUpperCase() : typing ? 'INSERT' : 'NORMAL';
  $('#mode').classList.toggle('insert', typing && !editing);
  document.body.classList.toggle('insert', typing);
  $('#mode').classList.toggle('grid', !!editing);
  document.body.classList.toggle('tiling', editing === 'tile');
  // the keys of the mode you are in, on screen while you are in it
  const legend = editing ? '<kbd>←↑↓→</kbd> move a cell · <kbd>Shift</kbd>+arrows size · <kbd>Enter</kbd> / <kbd>Esc</kbd> done'
    : typing ? '<kbd>Ctrl+Space</kbd> back to the surface · <kbd>Super+Enter</kbd> move/size this one' : '';
  $('#legend').innerHTML = legend;
  $('#legend').classList.toggle('on', !!legend);
}

// Moving and sizing from the keyboard is a mode of its own inside NORMAL,
// entered with Super+Enter: hjkl step the picked window one grid cell, Shift
// with them sizes it, Enter or Esc leaves.
let editing = null;       // 'tile' | null
function edit(how) {
  if (!selected()) return;
  editing = how;
  tileMoved();
  showGrid(true);
  showMode();
}
// As in a mouse drag: the card in hand lights the edge it would attach to and
// is not pulled back to its terminal meanwhile; a terminal carries its cards.
function tileMoved() {
  const w = selected();
  if (!w) return;
  if (w.link) { stickDrag = w.id; lightStick(stickFor(w, seatOf(w))); }
  else if (w.term) followSticks();
}
function endEdit() {
  const w = selected(), el = w && elOf(w);
  editing = null;
  stickDrag = null;
  lightStick(null);
  if (el) { dropStick(w, el); followSticks(); }
  showGrid(false);
  saveLayout();
  if (w && w.husk) tellTerms();      // the server keeps its spot and size for Restore
  showMode();
  poll();
  if (editBack) { via = 'back'; activate(editBack); }
  editBack = null;
}
// Moved on the grid, by key or by drag, a tile takes the nearest size on it too, so its far
// edges line up with the next tile's as well as its corner: a card exactly, a
// terminal to the character, a photograph by its width, keeping its shape.
function fitGrid(w, el) {
  const g = gridStep(), [x, y] = seatOf(w);
  const ww = Math.max(g, snap(w.w)), hh = Math.max(g, snap(w.h));
  if (w.link) {
    w.w = Math.max(90, ww);
    w.h = Math.max(60, hh);
    const l = links.find(v => 'link:' + v.id === w.id);
    if (l) { l.w = w.w; l.h = w.h; sendCard(l, { w: l.w, h: l.h }); }
  } else if (w.term || w.husk) {
    const t = w.husk ? husks.get(w.husk).t : terms.get(w.term.session);
    if (t && t.cell && (w.husk || w.term.alive)) resizeTo(w, el, t, [x + ww, y + hh]);
  } else {
    const s0 = scales[w.id] || 1, s = ww / (w.w / s0);
    w.w = w.w / s0 * s;
    w.h = w.h / s0 * s;
    if (Math.abs(s - 1) < 0.001) delete scales[w.id]; else scales[w.id] = s;
    saveArrange();
  }
}
function nudge(dx, dy, grow) {
  const w = selected(), el = w && elOf(w);
  if (!el) return endEdit();
  const [x, y] = seatOf(w);
  if (!grow) {
    layout[w.id] = [dx ? stepTo(x, dx) : snap(x), dy ? stepTo(y, dy) : snap(y)];
    fitGrid(w, el);
    place(el, w);
    return;
  }
  if (!layout[w.id]) layout[w.id] = [x, y];   // sized where it stands, not re-seated
  if (w.link) {
    w.w = Math.max(90, dx ? stepTo(x + w.w, dx) - x : w.w);
    w.h = Math.max(60, dy ? stepTo(y + w.h, dy) - y : w.h);
    place(el, w);
    const l = links.find(v => 'link:' + v.id === w.id);
    if (l) { l.w = w.w; l.h = w.h; sendCard(l, { w: l.w, h: l.h }); }
    return;
  }
  if (!w.term && !w.husk) {          // a photograph: the edge you step, the other follows
    const s0 = scales[w.id] || 1;
    const s = dx ? Math.max(90, stepTo(x + w.w, dx) - x) / (w.w / s0)
                 : Math.max(60, stepTo(y + w.h, dy) - y) / (w.h / s0);
    w.w = w.w / s0 * s;
    w.h = w.h / s0 * s;
    if (Math.abs(s - 1) < 0.001) delete scales[w.id]; else scales[w.id] = s;
    saveArrange();
    place(el, w);
    return;
  }
  const t = w.husk ? husks.get(w.husk).t : terms.get(w.term.session);   // a placeholder sizes as its grip does
  if (!t || !t.cell || (w.term && !w.term.alive)) return;
  // the edge sits half a character either side of a grid line, so the next
  // line can be too close to change the count: keep going until it does
  let edge = [x + w.w, y + w.h];
  for (let i = 0; i < 8; i++) {
    edge = [dx ? stepTo(edge[0], dx) : edge[0], dy ? stepTo(edge[1], dy) : edge[1]];
    if (resizeTo(w, el, t, edge)) break;
  }
}
// pan, never zoom, just far enough that the tile in hand is back in the frame
function keepInView() {
  const w = selected(), pan = $('#pan');
  if (!w) return;
  const [x, y] = seatOf(w), m = GRID * zoom;
  const fit = (o, at, len, view) => {  // how far to slide along one axis
    const lo = o + at * zoom, hi = lo + len * zoom;
    return lo < m || hi + m > view && len * zoom + 2 * m > view ? m - lo
      : hi + m > view ? view - m - hi : 0;
  };
  const dx = fit(origin[0], x, w.w, pan.clientWidth), dy = fit(origin[1], y, w.h, pan.clientHeight);
  if (dx || dy) shift(dx, dy);
}
// Super+Enter moves and sizes, the way gTile's keys do: the arrows move the
// tile a grid cell, Shift with them sizes it, Enter or Esc leaves. Typing in a
// terminal or a document when you asked, you are handed back to it after.
let scales = store.get('scales', {});      // window id -> how much its photo is scaled
let editBack = null;                       // the tile to type into again once done
const tileKey = e => e.key === 'Enter' && e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
function startTile(w) {
  const typing = document.activeElement && document.activeElement.closest('.termhost, .docwrap');
  if (typing) track('leave', { why: 'key' });
  if (typing) typing.closest('.docwrap') ? document.activeElement.blur() : terms.get(w.id.slice(4))?.term.blur();
  sel = w.id;
  render();
  editBack = typing ? w.id : null;
  edit('tile');
}

document.addEventListener('focusin', showMode);
document.addEventListener('focusout', () => setTimeout(showMode));
showMode();

document.addEventListener('keydown', e => {
  if (tileKey(e)) {                  // the tile you are in, or the one picked
    const w = (e.target.closest && e.target.closest('.tile') || {}).win || selected();
    e.preventDefault();
    if (editing) return endEdit();
    const v = w;
    if (v) return startTile(v);
    return toast('Click a tile first, then <kbd>Super+Enter</kbd>');
  }
  const ctrlComma = e.code === 'Comma' && e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
  // a placeholder's screen may hold the focus, but it takes no typing: the menu key is still ours
  if (e.target.tagName === 'TEXTAREA' && !(ctrlComma && e.target.closest('.husk'))) return;   // a terminal has the keyboard
  // Ctrl+, is the one key for the ⋯ menu (in a terminal it is caught by the terminal's own handler)
  if (ctrlComma && e.target.tagName !== 'INPUT' && (e.target.tagName === 'TEXTAREA' || !e.target.isContentEditable)) {
    e.preventDefault();
    return openTileMenu();
  }
  const doc = e.target.closest && e.target.closest('.docwrap');
  if (doc) {                         // a document has it: it scrolls, Esc leaves
    if (e.key === 'Escape' || (e.code === 'Space' && e.ctrlKey)) { e.preventDefault(); doc.blur(); return; }
    const by = { j: 40, k: -40, d: doc.clientHeight / 2, u: -doc.clientHeight / 2 }[e.key];
    // sideways for a long diff or code line, as in vi: hl a step, 0 $ the ends
    const across = { h: -80, l: 80 }[e.key], end = { 0: 0, $: doc.scrollWidth }[e.key];
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (by) { e.preventDefault(); doc.scrollBy(0, by); }
    else if (across) { e.preventDefault(); doc.scrollBy(across, 0); }
    else if (end !== undefined) { e.preventDefault(); doc.scrollLeft = end; }
    return;                          // arrows, PgUp/PgDn, Space and Shift+wheel scroll on their own
  }
  if (e.target.tagName === 'INPUT') {
    if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); sel = null; render(); }
    if (e.key === 'Enter' && e.target.id === 'q') {     // to the first match, keys on the surface
      const first = data && data.windows.find(visible());
      e.target.blur();
      if (first) { sel = first.id; render(); reveal(); }
    }
    return;
  }
  const k = e.key;
  if (helpbox.open) {
    if (e.key === '?' && e.target.id !== 'helpq') { e.preventDefault(); helpbox.close(); }
    return;
  }
  if (archbox.open) return;
  if (editing) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    if (k === 'Escape' || k === 'Enter') return endEdit();
    const step = { ArrowUp: [0, -1], k: [0, -1], ArrowDown: [0, 1], j: [0, 1],
                   ArrowLeft: [-1, 0], h: [-1, 0], ArrowRight: [1, 0], l: [1, 0] }[k.length === 1 ? k.toLowerCase() : k];
    if (step) { nudge(...step, e.shiftKey); tileMoved(); keepInView(); }
    return;
  }
  // the page's own keys are bare letters: anything held with them is the browser's
  if (e.ctrlKey || e.altKey || e.metaKey) return;              // the dialog handles its own Esc
  if (k === 'a') { e.preventDefault(); return showArch(); }
  if (k === '?') { e.preventDefault(); return showHelp(); }
  if (k === ':') { e.preventDefault(); return showPalette(); }
  if (k === '/') { e.preventDefault(); openQ(); return; }
  if (k === 'Escape') {
    if ($('#q').value || sel || multi.size) { $('#q').value = ''; foldQ(); multi.clear(); sel = null; return render(); }
    return bare ? undefined : setBare(true);
  }
  if (k === 'b') { e.preventDefault(); return setBare(!bare); }
  if (k === 't') { e.preventDefault(); return void newTerm(); }
  if (k === 'c') { e.preventDefault(); return void newTerm({ claude: true }); }
  if (k === 'u') { e.preventDefault(); return askLink(); }
  if (k === 'o') { e.preventDefault(); return askDoc(); }
  if (k === 'p') { e.preventDefault(); return askImage(); }
  if (k === 'n') { e.preventDefault(); return void newMdCard(); }
  if (k === 'y') { e.preventDefault(); return void copyRef(); }
  if (k === 'g') { e.preventDefault(); return newGroup(); }
  if (k === 'd') { e.preventDefault(); return debugArea(); }
  if (k === 'z') { e.preventDefault(); return setLens(!lensOn); }
  if (/^[1-9]$/.test(k) && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); return jumpMark(+k); }
  if (k === 'm') { e.preventDefault(); return setMap(!mapPinned); }
  // a placeholder takes no typing: Enter and Space leave it be
  if (k === 'Enter' || k === ' ') { const w = selected(); if (w && !w.husk) { e.preventDefault(); via = k === ' ' ? 'space' : 'enter'; activate(w.id); } return; }
  if (k === 'PageUp' || k === 'PageDown') { e.preventDefault(); return scrollPicked(k === 'PageUp' ? -1 : 1); }
  // the arrows pan the board: a quarter of the view, Shift three quarters
  const pans = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [1, 0], ArrowRight: [-1, 0] };
  if (pans[k]) {
    e.preventDefault();
    const pan = $('#pan'), f = e.shiftKey ? 0.75 : 0.25;
    shift(pans[k][0] * pan.clientWidth * f, pans[k][1] * pan.clientHeight * f);
  }
});

setBare(bare);
setLens(lensOn);
render();
moveCardsOut().finally(() => { poll(); setInterval(poll, 2000); });
askGitHub();
setInterval(askGitHub, 60000);
readDocs();
setInterval(readDocs, 2000);

// ---- usage: what the page is used for, to tell whether a change helped ------
// Names and counts only: which action, on what kind of tile, in which mode —
// never a title, a URL, or anything typed into a terminal. Batched, and sent
// when the page is let go of, to /api/usage; usage_report.py reads it back.
const usage = [], session = newId();
const nolog = navigator.webdriver || /[?&]nolog\b/.test(location.search);    // a robot or ?nolog is not use
const kindOf = id => !id ? 'none' : id.startsWith('web:') ? 'term' : id.startsWith('husk:') ? 'husk'
  : id.startsWith('link:') ? 'card' : 'window';
function track(ev, props) {
  if (nolog) return;
  usage.push({ ev, t: Date.now(), s: session, ...props });
  if (usage.length >= 200) sendUsage();
}
function sendUsage(leaving) {
  if (!usage.length) return;
  const body = JSON.stringify(usage.splice(0));
  if (leaving && navigator.sendBeacon) navigator.sendBeacon('/api/usage', body);
  else fetch('/api/usage', { method: 'POST', body, keepalive: true }).catch(() => {});
}
setInterval(sendUsage, 30000);
// Ctrl+W deletes a word in a shell, but Chrome takes it first and closes the
// tab, and a page can't stop that, only ask. So while a terminal has the
// keyboard, leaving asks; in NORMAL the tab closes as any other does.
addEventListener('beforeunload', e => {
  if (!(document.activeElement && document.activeElement.closest('.termhost'))) return;
  track('leave.ask');
  e.preventDefault();
  e.returnValue = '';
});
addEventListener('pagehide', () => { track('page.close'); sendUsage(true); });
track('open', { vw: innerWidth, vh: innerHeight, bare, zoom: Math.round(zoom * 100) });

// the page's own keys, as the page has them: in a terminal or a box only the
// few that belong to the page are counted, never what is typed
// A key the page does nothing with is counted as 'other', with no character:
// a row of them would spell out whatever was being typed
const PAGE_KEYS = new Set(['a', '?', ':', '/', 'Escape', 'b', 't', 'c', 'u', 'o', 'p', 'n', 'y', 'g', 'd', 'z', 'm', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  'Enter', ' ', 'x', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown']);
document.addEventListener('keydown', e => {
  // a box is anything that takes text: a group's name and folder are edited in
  // place (contenteditable), and a dialog's keys are its own
  const typing = e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || !!e.target.isContentEditable
    || !!(e.target.closest && e.target.closest('.docwrap, [contenteditable=""], [contenteditable="true"], dialog[open], [role=dialog], [role=menu]'));
  const mods = (e.ctrlKey ? 'C-' : '') + (e.altKey ? 'A-' : '') + (e.metaKey ? 'S-' : '')
    + (e.shiftKey && e.key.length > 1 ? 's-' : '');
  const page = tileKey(e) || (e.code === 'Space' && e.ctrlKey) || (e.code === 'KeyF' && e.ctrlKey && e.altKey);
  if (typing && !page) return;
  if (!typing && (e.ctrlKey || e.altKey) && !page) return;      // the browser's
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
  const k = page || PAGE_KEYS.has(e.key) ? mods + (e.key === ' ' ? 'Space' : e.key) : 'other';
  track('key', { k, mode: editing || (typing ? 'insert' : 'normal') });
}, true);

// each of these is a thing done, counted where it is done, whichever way it came
// (props may answer null: not one of yours, as the first fit is the page's own)
const counted = (ev, f, props) => function (...a) {
  const p = props ? props(...a) : {};
  if (p) track(ev, p);
  return f.apply(this, a);
};
// how a tile was picked or entered: a site that knows says so in via (dbl,
// enter, palette…), otherwise the last key or press, if it was just now. n is
// a tile's number for this page load (1, 2, 3…), so a re-entry shows as the
// same n twice; never a title or an id
const tnos = new Map();
const tno = id => tnos.get(id) || (tnos.set(id, tnos.size + 1), tnos.size);
let lastInput = { by: 'auto', at: 0 }, picked = null;
addEventListener('keydown', () => { lastInput = { by: 'key', at: Date.now() }; }, true);
addEventListener('pointerdown', () => { lastInput = { by: 'click', at: Date.now() }; }, true);
function how() {
  const by = via || (Date.now() - lastInput.at < 1000 ? lastInput.by : 'auto');
  via = null;
  return by;
}
activate = counted('activate', activate, id => {
  picked = id;                          // entering picks too: not a pick of its own
  return { kind: kindOf(id), by: how(), n: tno(id) };
});
render = (f => function (...a) {
  if (sel && sel !== picked) track('pick', { kind: kindOf(sel), by: how(), n: tno(sel) });
  picked = sel;
  return f.apply(this, a);
})(render);
newTerm = counted('term.new', newTerm);
closeTerm = counted('term.close', closeTerm, () => ({ why: via === 'exit' ? (via = null, 'exit') : 'menu' }));
// a card the poll finds unplaced is placed again every poll until the server holds it: not an add
addCard = counted('card.add', addCard, (f, at, placed) => placed ? null : { kind: f.image ? 'image' : f.path ? 'doc' : f.note ? 'note' : 'url' });
closeLink = counted('card.close', closeLink, id => {
  const l = links.find(v => 'link:' + v.id === id) || {};
  return { kind: l.image ? 'image' : l.path ? 'doc' : l.note ? 'note' : 'url', gh: GH_URL.test(l.url || '') };
});
newGroup = counted('group.new', newGroup);
flipZoom = counted('flip', flipZoom);
jumpMark = counted('mark.jump', jumpMark);
setMark = counted('mark', setMark, (id, n) => ({ kind: id.split(':')[0], on: !!n }));
setLens = counted('lens', setLens, v => ({ on: !!v }));
setBare = counted('bare', setBare, v => ({ on: !!v }));
swapFace = counted('face', swapFace);
runPal = counted('palette', runPal, r => (lastInput = { by: 'palette', at: Date.now() }, { kind: r.kind }));
const nudged = { n: 0, grow: 0, at: 0 };
nudge = (f => function (dx, dy, grow) {      // counted into the tile.end it belongs to
  nudged.n++;
  if (grow) nudged.grow++;
  return f.apply(this, arguments);
})(nudge);
startTile = counted('tile.start', startTile, w => {
  Object.assign(nudged, { n: 0, grow: 0, at: Date.now() });
  return { kind: kindOf(w.id), from: inInsert() ? 'insert' : 'normal' };
});
endEdit = counted('tile.end', endEdit, () => ({ steps: nudged.n, grow: nudged.grow,
  ms: nudged.at ? Date.now() - nudged.at : 0 }));
// a zoom is a gesture, not each wheel notch: counted once it comes to rest
let zoomRest = 0;
zoomAbout = (f => function (...a) {
  clearTimeout(zoomRest);
  zoomRest = setTimeout(() => track('zoom', { z: Math.round(zoom * 100) }), 800);
  return f.apply(this, a);
})(zoomAbout);
let filterRest = 0;
$('#q').addEventListener('input', () => {
  clearTimeout(filterRest);
  filterRest = setTimeout(() => track('filter', { len: $('#q').value.length }), 1000);
});
[[helpbox, 'help'], [archbox, 'arch']].forEach(([box, ev]) => new MutationObserver(() => {
  if (box.open) track(ev);
}).observe(box, { attributes: true, attributeFilter: ['open'] }));

// ---- debug an area: record what happens in a part of the board ---------------
// For a tile that misbehaves (a card flickering between two spots, a terminal
// that will not keep its size). Mark a rectangle, keep working in it, stop, and
// the log lands on the board as a card for Claude to read. It records where
// tiles are put and by whom (the call chain), what the server and this page
// say a terminal's size is, where attached cards want to be, when each poll
// ran, and the user's input as names only — the usage log's privacy rule:
// never a key typed into a terminal or document, a title, a URL or a path.
// Everything is in board coordinates, so panning and zooming do not matter.
let dbg = null;           // while recording: { area, t0, n, bytes, frame, last, press, stop }
const DBG_EVENTS = 50000;
const DBG_BYTES = 1800000;  // the text viewer opens a file up to 2 MB, so the log has to fit in that

function debugArea() {
  if (dbg) return stopDebug();
  const pan = $('#pan'), shade = document.createElement('div'), box = document.createElement('div');
  shade.id = 'dbgpick';
  box.id = 'dbgbox';
  shade.append(box);
  pan.append(shade);
  toast('Drag a rectangle to debug · <kbd>Esc</kbd> cancels', 5000);
  const bd = pan.getBoundingClientRect();
  const toBoard = (x, y) => [(x - bd.left - origin[0]) / zoom, (y - bd.top - origin[1]) / zoom];
  let sx = 0, sy = 0, down = false;
  const done = () => { shade.remove(); removeEventListener('keydown', key, true); };
  const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); } };
  addEventListener('keydown', key, true);       // before the page's own Esc, which would pick nothing
  const draw = e => {
    Object.assign(box.style, { left: Math.min(sx, e.clientX) - bd.left + 'px', top: Math.min(sy, e.clientY) - bd.top + 'px',
      width: Math.abs(e.clientX - sx) + 'px', height: Math.abs(e.clientY - sy) + 'px' });
  };
  shade.onpointerdown = e => { e.stopPropagation(); e.preventDefault(); down = true;   // the board must not pan as well
    sx = e.clientX; sy = e.clientY; shade.setPointerCapture(e.pointerId); draw(e); };
  shade.onpointermove = e => { if (down) draw(e); };
  shade.onpointerup = e => {
    done();
    const [x0, y0] = toBoard(Math.min(sx, e.clientX), Math.min(sy, e.clientY));
    const [x1, y1] = toBoard(Math.max(sx, e.clientX), Math.max(sy, e.clientY));
    if ((x1 - x0) * zoom < 30 || (y1 - y0) * zoom < 30) return toast('That is too small to debug');
    startDebug([x0, y0, x1 - x0, y1 - y0].map(Math.round));
  };
}

function startDebug(area) {
  const frame = document.createElement('div');
  frame.id = 'dbgframe';
  frame.innerHTML = '<div class="dbglabel"><span></span><button type="button">Stop</button></div>';
  $('#canvas').append(frame);                    // in the board, so it follows a pan by itself
  const ac = new AbortController(), o = { capture: true, signal: ac.signal };
  dbg = { area, tracked: new Set(), t0: performance.now(), start: Date.now(), n: 0, bytes: 0, cut: false, events: [], frame, ac,
          last: new Map(), seen: new Map(), press: null, zoom: 0, raf: 0 };
  frame.querySelector('button').onclick = stopDebug;
  const mine = e => e.target.closest && e.target.closest('#dbgframe');
  const inside = e => { const b = $('#pan').getBoundingClientRect(), x = (e.clientX - b.left - origin[0]) / zoom,
    y = (e.clientY - b.top - origin[1]) / zoom; return x >= area[0] && x <= area[0] + area[2] && y >= area[1] && y <= area[1] + area[3]; };
  const tileOf = e => { const t = e.target.closest && e.target.closest('.tile'); return t && t.win ? t.win.id : null; };
  for (const type of ['pointerdown', 'pointerup']) addEventListener(type, e => {
    if (mine(e)) return;
    // a pull on a terminal's corner is a resize, a press on a tile may become a drag
    if (type === 'pointerdown') dbg.press = e.target.closest('.grip') ? 'resize' : tileOf(e) ? 'press' : null;
    else dbg.press = null;
    if (inside(e)) dbgEv(type, { tile: tileOf(e), kind: kindOf(tileOf(e)), pt: e.pointerType });
  }, o);
  addEventListener('pointercancel', () => { dbg.press = null; }, o);
  addEventListener('wheel', e => { if (!mine(e) && inside(e)) dbgEv('wheel', { dy: Math.round(e.deltaY), z: Math.round(zoom * 100) / 100 }); }, o);
  addEventListener('keydown', e => {
    // a box, a terminal, a document: what is typed there is none of our business
    const typing = e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || !!e.target.isContentEditable
      || !!(e.target.closest && e.target.closest('.docwrap, [contenteditable=""], [contenteditable="true"], dialog[open], [role=dialog], [role=menu]'));
    if (typing || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    const mods = (e.ctrlKey ? 'C-' : '') + (e.altKey ? 'A-' : '') + (e.metaKey ? 'S-' : '') + (e.shiftKey && e.key.length > 1 ? 's-' : '');
    dbgEv('key', { k: PAGE_KEYS.has(e.key) ? mods + (e.key === ' ' ? 'Space' : e.key) : 'other', sel, mode: editing || 'normal' });
  }, o);
  // zoom changes are logged when they happen; the frame is redrawn with them
  const tick = () => {
    if (!dbg) return;
    const [x, y, w, h] = area;
    if (dbg.zoom !== zoom) { if (dbg.zoom) dbgEv('zoom', { z: Math.round(zoom * 100) / 100 }); dbg.zoom = zoom; }
    Object.assign(frame.style, { left: x * zoom + 'px', top: y * zoom + 'px', width: w * zoom + 'px', height: h * zoom + 'px' });
    frame.querySelector('span').textContent = dbg.n + ' events · ' + Math.round((performance.now() - dbg.t0) / 1000) + ' s';
    dbg.raf = requestAnimationFrame(tick);
  };
  tick();
  dbgSticks();
  toast('Debugging this area: <kbd>d</kbd> or Stop ends it', 3000);
}

// one line per event, a ms stamp since the start; stops growing at the caps and says so once
function dbgEv(ev, props) {
  if (!dbg || dbg.cut) return;
  const line = { t: Math.round(performance.now() - dbg.t0), ev, ...props };
  const text = JSON.stringify(line);
  if (dbg.n >= DBG_EVENTS || dbg.bytes + text.length > DBG_BYTES) {
    dbg.cut = true;
    dbg.events.push({ t: line.t, ev: 'truncated', n: dbg.n });
    return;
  }
  dbg.events.push(line);
  dbg.n++;
  dbg.bytes += text.length + 1;
}
const dbgHits = (a, r) => r[0] < a[0] + a[2] && r[0] + r[2] > a[0] && r[1] < a[1] + a[3] && r[1] + r[3] > a[1];

// function names only from the call chain: no URLs, lines or text, and the
// debug code's own frames left out. Chrome says "at name (url)", Firefox "name@url"
function dbgChain() {
  const skip = new Set(['dbgChain', 'dbgPlace', 'dbgPlaced', 'place']);
  return (new Error().stack || '').split('\n').map(l => {
    const m = /^\s*at\s+(?:async\s+)?([^\s(]+)\s+\(/.exec(l) || /^\s*([^@\s]*)@/.exec(l);
    return m ? m[1].replace(/^Object\./, '') || 'anon' : /^\s*at\s/.test(l) ? 'anon' : null;
  }).filter(n => n && !skip.has(n)).slice(0, 6);
}

// Every place() lands here, after it has run. Only a tile whose seat or size
// differs from the one logged last is a line; old is null the first time seen.
// Seat and size are the model's (seatOf, w.w/w.h), so a zoom alone is no change.
// A tile once seen inside the area stays watched after it leaves, so a card
// pushed out by its terminal (or by a bug) is still followed.
function dbgIn(id, ...rects) {
  if (dbg.tracked.has(id)) return true;
  if (!rects.some(r => r && dbgHits(dbg.area, r))) return false;
  dbg.tracked.add(id);
  return true;
}
function dbgPlace(w) {
  const [x, y] = seatOf(w), now = [x, y, w.w, w.h].map(v => Math.round(v * 10) / 10);
  const was = dbg.last.get(w.id);
  dbg.last.set(w.id, now);
  if (was && was.join() === now.join()) return;
  if (!dbgIn(w.id, now, was)) return;
  dbgEv('place', { id: w.id, kind: kindOf(w.id), old: was || null, new: now, zoom: Math.round(zoom * 100) / 100,
    by: dbgChain(), user: editing ? 'keys' : dbg.press || document.querySelector('.dragging') && 'drag' || null });
  if (w.link && w.link.stick) dbgSticks(w);
}
place = (f => function dbgPlaced(el, w) {
  const r = f.apply(this, arguments);
  if (dbg) dbgPlace(w);
  return r;
})(place);

// attached cards: the stick and where it puts the card, whenever either changes
function dbgSticks(only) {
  for (const w of only ? [only] : data ? data.windows : []) {
    const s = w.link && w.link.stick;
    if (!s || !dbgIn(w.id, [...seatOf(w), w.w, w.h])) continue;
    const spot = (stuckSpot(w) || []).map(Math.round), key = JSON.stringify([s, spot]);
    if (dbg.seen.get(w.id) === key) continue;
    dbg.seen.set(w.id, key);
    dbgEv('stick', { id: w.id, stick: { t: s.t, side: s.side, off: s.off }, spot: spot.length ? spot : null });
  }
}

// on each poll, for a terminal in the area: what the server says its size is
// beside what this page measured (called before the page rescales or measures)
function dbgPoll(got) {
  for (const w of got.windows) {
    if (!w.term) continue;
    const t = terms.get(w.term.session), at = layout[w.id];
    if (!dbgIn(w.id, [...(at || [w.x || 0, w.y || 0]), w.w, w.h], t && t.natural && at && [...at, ...t.natural])) continue;
    dbgEv('term.size', { id: w.id, server: [w.w, w.h], page: t && t.natural || null });
  }
  dbgSticks();
}

async function stopDebug() {
  const d = dbg;
  if (!d) return;
  dbg = null;
  cancelAnimationFrame(d.raf);
  d.ac.abort();
  d.frame.remove();
  const header = { area: d.area, start: new Date(d.start).toISOString(), ms: Math.round(performance.now() - d.t0),
    page: [innerWidth, innerHeight], zoom, events: d.n, truncated: d.cut, page_started: started };
  try {
    const r = await fetch('/api/debug', { method: 'POST', body: JSON.stringify({ header, events: d.events }) });
    const out = await r.json();
    if (!r.ok) return toast('Could not save the log: ' + esc(out.error || r.status), 5000);
    toast('Debug log: ' + esc(shortPath(out.path)), 6000);
    const c = await fetch('/api/links', { method: 'POST', body: JSON.stringify({ from: 'page', path: out.path }) });
    const l = await c.json();
    if (c.ok) addCard(l, [d.area[0] + d.area[2] + GRID, d.area[1]]);   // beside the area it is about
  } catch { toast('Could not save the log', 4000); }
}
