/* ==========================================================
   TASK MANAGER (T&M) - script.js
   Vanilla JavaScript only. Data lives in LocalStorage.
   Sections: 1 Helpers | 2 Data | 3 Auth | 4 Calculations |
             5 Pages | 6 Forms | 7 Events | 8 Start
   ========================================================== */

/* ---------- 1. HELPERS ---------- */
const $ = (sel) => document.querySelector(sel);                 // short for querySelector
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7); // unique id
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); // stops HTML injection
const STATUSES = ['Not Started', 'Pending', 'In Progress', 'Almost Completed', 'Completed'];
const PRIORITIES = ['Low', 'Medium', 'High'];
const WEIGHT = { 'Not Started': 0, 'Pending': 0, 'In Progress': 50, 'Almost Completed': 80, 'Completed': 100 }; // how much of a task counts as done
const LOGO = '<svg width="34" height="34" viewBox="0 0 40 40"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#e879f9"/></linearGradient></defs><rect width="40" height="40" rx="11" fill="#171b38"/><path d="M7 11h14M14 11v18M20 29V13l6 9 6-9v16" fill="none" stroke="url(#g)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'; // T and M drawn as one shape

// Safe LocalStorage read: returns fallback if data is missing or corrupted
function load(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch (e) { return fallback; }
}
const store = (key, value) => localStorage.setItem(key, JSON.stringify(value)); // LocalStorage write

function toast(text) { // small popup message
  const t = $('#toast'); t.textContent = text; t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- 2. DATA ---------- */
let users = load('tm_users', []);   // all registered accounts
let user = null;                    // the logged-in account
let db = null;                      // the logged-in user's own data
let ui = { view: 'dashboard', projectId: null, q: '', chatId: null }; // what is on screen now

const defaultSettings = () => ({ theme: 'dark', accent: '#8b5cf6', layout: 'comfortable', defPriority: 'Medium', defStatus: 'Not Started',
  defSort: 'deadline', notify: true, deadlineReminder: true, completeNotify: true, lang: 'en', dateFormat: 'DD/MM/YYYY', timeFormat: '24h' });
const defaultDb = () => ({ projects: [], plans: [], tasks: [], chats: [], settings: defaultSettings() });

function loadDb() { // each user has a separate key, so users never see each other's data
  const saved = load('tm_data_' + user.id, {});
  db = { ...defaultDb(), ...saved }; db.settings = { ...defaultSettings(), ...(saved.settings || {}) }; if (db.settings.defSort === 'recent') db.settings.defSort = 'deadline';
  ['projects', 'plans', 'tasks', 'chats'].forEach((k) => { if (!Array.isArray(db[k])) db[k] = []; }); // repair corrupted data
}
const saveDb = () => store('tm_data_' + user.id, db);

/* ---------- 3. AUTHENTICATION (demo only - not secure) ---------- */
const hashPw = (p) => btoa(unescape(encodeURIComponent(p)));  // simple encoding, NOT real security
function authMsg(text, ok) { const m = $('#authMsg'); m.textContent = text; m.className = 'msg ' + (ok ? 'ok' : 'err'); }

function register(f) {
  const name = f.name.value.trim(), email = f.email.value.trim().toLowerCase();
  if (name.length < 2) return authMsg('Enter your full name.');
  if (f.password.value.length < 6) return authMsg('Password needs at least 6 characters.');
  if (f.password.value !== f.confirm.value) return authMsg('Passwords do not match.');
  if (users.some((u) => u.email === email)) return authMsg('This email is already registered. Please log in.');
  users.push({ id: uid(), name, email, pw: hashPw(f.password.value), bio: '' });
  store('tm_users', users); f.reset(); showAuthTab('login'); authMsg('Account created. You can log in now.', true);
}
function login(f) {
  const email = f.email.value.trim().toLowerCase();
  const found = users.find((u) => u.email === email && u.pw === hashPw(f.password.value));
  if (!found) return authMsg('Wrong email or password.');
  const session = JSON.stringify({ id: found.id });
  if (f.remember.checked) localStorage.setItem('tm_session', session); else sessionStorage.setItem('tm_session', session);
  startSession(found);
}
function logout() { localStorage.removeItem('tm_session'); sessionStorage.removeItem('tm_session'); user = null; db = null; render(); }
function showAuthTab(which) {
  $('#loginForm').classList.toggle('hidden', which !== 'login'); $('#registerForm').classList.toggle('hidden', which !== 'register');
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.auth === which)); authMsg('');
}
function startSession(u) { user = u; loadDb(); ui = { view: 'dashboard', projectId: null, q: '', chatId: null }; render(); }

/* ---------- 4. CALCULATIONS ---------- */
const getProject = (id) => db.projects.find((p) => p.id === id);
const tasksOf = (pid) => db.tasks.filter((t) => t.projectId === pid);
const plansOf = (pid) => db.plans.filter((p) => p.projectId === pid);
function touch(pid) { const p = getProject(pid); if (p) p.updated = Date.now(); } // marks "last updated"

// Progress rule: average of all tasks (weighted by status) and plans (done = 100, else 0)
function progress(pid) {
  const scores = [...tasksOf(pid).map((t) => WEIGHT[t.status] ?? 0), ...plansOf(pid).map((p) => (p.status === 'Completed' ? 100 : 0))];
  return scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
}
function projStatus(p) { // status follows progress once the project has work items
  if (!tasksOf(p.id).length && !plansOf(p.id).length) return p.status;
  const pr = progress(p.id); return pr === 100 ? 'Completed' : pr >= 75 ? 'Almost Completed' : pr > 0 ? 'In Progress' : 'Not Started';
}
const daysAgo = (ts) => Math.floor((Date.now() - ts) / 864e5);
const overdue = (t) => t.deadline && t.status !== 'Completed' && new Date(t.deadline) < new Date(new Date().toDateString());
function fmtDate(v) { // honours the date format setting
  if (!v) return '-'; const d = new Date(v); if (isNaN(d)) return '-';
  const dd = String(d.getDate()).padStart(2, '0'), mm = String(d.getMonth() + 1).padStart(2, '0'), yy = d.getFullYear();
  return { 'DD/MM/YYYY': `${dd}/${mm}/${yy}`, 'MM/DD/YYYY': `${mm}/${dd}/${yy}`, 'YYYY-MM-DD': `${yy}-${mm}-${dd}` }[db.settings.dateFormat];
}
const fmtTime = () => new Date().toLocaleTimeString([], { hour12: db.settings.timeFormat === '12h', hour: '2-digit', minute: '2-digit' });

/* ---------- 5. PAGES (each returns HTML text) ---------- */
const NAV = [['dashboard', 'Dashboard'], ['projects', 'My Projects'], ['tasks', 'My Tasks'], ['reports', 'Reports & Analytics'], ['chatbot', 'Chatbot'], ['settings', 'Settings']];
const bar = (v) => `<div class="bar"><i style="width:${v}%"></i></div>`;
const empty = (text) => `<div class="empty">${text}</div>`;
const projectOptions = (sel) => '<option value="all">All projects</option>' + db.projects.map((p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');

function pageDashboard() {
  const P = db.projects, T = db.tasks, st = (s) => T.filter((t) => t.status === s).length;
  const pst = (s) => P.filter((p) => projStatus(p) === s).length;
  const avg = P.length ? Math.round(P.reduce((a, p) => a + progress(p.id), 0) / P.length) : 0;
  const cards = [['Total Projects', P.length], ['Total Tasks', T.length], ['Completed Tasks', st('Completed')],
    ['Pending Tasks', st('Pending') + st('Not Started')], ['Almost Completed', st('Almost Completed')], ['Overall Productivity', avg + '%']];
  const sorted = [...P].sort((a, b) => b.updated - a.updated);
  const idle = P.filter((p) => projStatus(p) !== 'Completed' && daysAgo(p.updated) >= 7);
  const insights = [];
  insights.push(`You created ${P.length} project${P.length === 1 ? '' : 's'}.`, `You completed ${pst('Completed')} project(s).`);
  P.forEach((p) => insights.push(`Your project "${esc(p.name)}" is ${progress(p.id)}% complete.`));
  idle.forEach((p) => insights.push(`Your project "${esc(p.name)}" has not been updated for ${daysAgo(p.updated)} days.`));
  insights.push(`You have ${st('Pending') + st('Not Started')} pending task(s) and ${T.filter(overdue).length} overdue.`);
  const list = (arr) => arr.length ? '<ul class="clean">' + arr.slice(0, 5).map((p) => `<li><a href="#" data-act="open" data-id="${p.id}">${esc(p.name)}</a> <small>${fmtDate(p.updated)}</small></li>`).join('') + '</ul>' : '<small>Nothing here yet.</small>';
  return `<h2>Dashboard</h2>
  <div class="grid">${cards.map((c, i) => `<div class="card stat ${i === 5 ? 'glow' : ''}"><span class="muted">${c[0]}</span><b>${c[1]}</b></div>`).join('')}</div>
  <div class="grid">${[['Not Started'], ['In Progress'], ['Almost Completed'], ['Completed']].map((s) => `<div class="card stat"><span class="muted">Projects: ${s[0]}</span><b>${pst(s[0])}</b></div>`).join('')}</div>
  <div class="card" style="margin-bottom:22px"><h3>Overall project report</h3>${!P.length ? empty('No projects yet. Create one in My Projects.') :
    `<div class="scroll"><table><tr><th>Project</th><th>Created</th><th>Updated</th><th>Progress</th><th>Status</th><th>Tasks</th><th>Done</th></tr>${sorted.map((p) =>
      `<tr><td><a href="#" data-act="open" data-id="${p.id}">${esc(p.name)}</a></td><td>${fmtDate(p.created)}</td><td>${fmtDate(p.updated)}</td><td style="min-width:110px">${progress(p.id)}%${bar(progress(p.id))}</td><td>${projStatus(p)}</td><td>${tasksOf(p.id).length}</td><td>${tasksOf(p.id).filter((t) => t.status === 'Completed').length}</td></tr>`).join('')}</table></div>`}</div>
  <div class="grid two"><div class="card"><div class="row between"><h3>Progress graph</h3><select id="dashSel" data-act="dashSel" style="width:auto">${projectOptions(ui.dashSel)}</select></div>${progressGraph(ui.dashSel)}</div>
  <div class="card"><h3>Productivity insights</h3><ul class="clean">${insights.map((i) => `<li>${i}</li>`).join('')}</ul></div></div>
  <div class="grid two" style="margin-top:14px"><div class="card"><h3>Recently created</h3>${list([...P].sort((a, b) => b.created - a.created))}</div>
  <div class="card"><h3>Recently updated</h3>${list(sorted)}</div><div class="card"><h3>No recent activity (7+ days)</h3>${list(idle)}</div>
  <div class="card"><h3>Completed projects</h3>${list(P.filter((p) => projStatus(p) === 'Completed'))}</div></div>`;
}
function progressGraph(sel) { // horizontal bars; one project or all
  const list = sel && sel !== 'all' ? db.projects.filter((p) => p.id === sel) : db.projects;
  return list.length ? list.map((p) => `<div class="hbar"><span>${esc(p.name)}</span>${bar(progress(p.id))}<b>${progress(p.id)}%</b></div>`).join('') : empty('No data to graph yet.');
}

function pageProjects() {
  let list = db.projects.filter((p) => (p.name + p.description + p.category).toLowerCase().includes(ui.q.toLowerCase()) && (!ui.pf || projStatus(p) === ui.pf));
  list.sort((a, b) => b.updated - a.updated);
  return `<div class="row between"><h2>My Projects</h2><button class="btn primary" data-act="addProject">+ Add New Project</button></div>
  <div class="toolbar"><input id="projSearch" placeholder="Search projects" value="${esc(ui.q)}" data-act="projSearch">
  <select data-act="projFilter"><option value="">All statuses</option>${STATUSES.map((s) => `<option ${ui.pf === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
  ${list.length ? `<div class="grid">${list.map(projectCard).join('')}</div>` : empty('No projects found. Click "Add New Project" to start.')}`;
}
function projectCard(p) {
  const pr = progress(p.id);
  return `<div class="card"><div class="row between"><b>${esc(p.name)}</b><span class="badge ${p.priority}">${p.priority}</span></div>
  <p class="muted">${esc((p.description || 'No description').slice(0, 90))}</p>${bar(pr)}
  <div class="row between" style="margin:8px 0"><small>${pr}% complete</small><small>Due ${fmtDate(p.deadline)}</small></div>
  <span class="badge">${projStatus(p)}</span><div class="row" style="margin-top:12px">
  <button class="btn small primary" data-act="open" data-id="${p.id}">Open Project</button><button class="btn small" data-act="editProject" data-id="${p.id}">Edit</button>
  <button class="btn small danger" data-act="delProject" data-id="${p.id}">Delete</button></div></div>`;
}

function pageProject() {
  const p = getProject(ui.projectId); if (!p) { ui.view = 'projects'; return pageProjects(); }
  const tasks = tasksOf(p.id), plans = plansOf(p.id), pr = progress(p.id);
  const done = tasks.filter((t) => t.status === 'Completed').length + plans.filter((x) => x.status === 'Completed').length;
  const total = tasks.length + plans.length, pend = tasks.filter((t) => ['Pending', 'Not Started'].includes(t.status)).length + plans.filter((x) => ['Pending', 'Not Started'].includes(x.status)).length;
  const links = (p.links || []).map((l) => `<li>${esc(l.type)}: <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.url)}</a> <button class="btn small danger" data-act="delLink" data-id="${l.id}">x</button></li>`).join('');
  const ups = (p.updates || []).slice().reverse().map((u) => `<li>${fmtDate(u.date)}: ${esc(u.text)}</li>`).join('');
  return `<div class="row between"><h2>${esc(p.name)}</h2><button class="btn" data-act="nav" data-id="projects">&larr; Back to projects</button></div>
  <div class="card" style="margin-bottom:14px"><p>${esc(p.description)}</p><div class="row"><span class="badge">${projStatus(p)}</span><span class="badge ${p.priority}">${p.priority}</span>
  <small>Category: ${esc(p.category)}</small><small>Start: ${fmtDate(p.start)}</small><small>Deadline: ${fmtDate(p.deadline)}</small></div><div style="margin-top:12px">${bar(pr)}<small>${pr}% complete</small></div></div>
  <div class="grid two"><div class="card"><div class="row between"><h3>Project plans</h3><button class="btn small primary" data-act="addPlan">+ Add Plan</button></div>
  ${plans.length ? plans.map((x) => `<div class="task"><div class="grow"><b class="${x.status === 'Completed' ? 'done' : ''}">${esc(x.title)}</b><br><small>${esc((x.description || '').replace(/\n/g, ' ').slice(0, 80))} | Target ${fmtDate(x.target)}</small></div>
  <span class="badge ${x.priority}">${x.priority}</span><span class="badge">${x.status}</span>${x.status !== 'Completed' ? `<button class="btn small" data-act="donePlan" data-id="${x.id}">Mark done</button>` : ''}
  <button class="btn small" data-act="editPlan" data-id="${x.id}">Edit</button><button class="btn small danger" data-act="delPlan" data-id="${x.id}">Delete</button></div>`).join('') : empty('No plans yet.')}</div>
  <div class="card"><div class="row between"><h3>Tasks</h3><button class="btn small primary" data-act="addTask">+ Add Task</button></div>
  ${tasks.length ? tasks.map((t) => taskRow(t, false)).join('') : empty('No tasks yet.')}</div></div>
  <div class="grid two" style="margin-top:14px"><div class="card"><h3>Progress analysis</h3><div class="row"><div class="donut" style="background:conic-gradient(var(--accent) ${pr * 3.6}deg,var(--panel2) 0)"><span>${pr}%</span></div>
  <div class="legend"><span>Completed work: <b>${done}</b> of ${total}</span><span>Remaining work: <b>${total - done}</b></span><span>Pending work: <b>${pend}</b></span></div></div>
  <p class="muted">Method: tasks count 0/0/50/80/100% by status, plans count 0 or 100%. Progress is the average.</p></div>
  <div class="card"><h3>Rule-based analysis</h3><ul class="clean">${analysis(p, tasks, plans).map((a) => `<li>${a}</li>`).join('')}</ul></div></div>
  <div class="grid two" style="margin-top:14px"><div class="card"><div class="row between"><h3>References</h3><button class="btn small" data-act="addLink">+ Add link</button></div>
  ${links ? `<ul class="clean">${links}</ul>` : '<small>Add GitHub, live, or documentation links. They are stored as references only; the app does not open or inspect them.</small>'}</div>
  <div class="card"><div class="row between"><h3>Progress updates</h3><button class="btn small" data-act="addUpdate">+ Add update</button></div>${ups ? `<ul class="clean">${ups}</ul>` : '<small>Write what you have actually built so far.</small>'}</div></div>`;
}
function analysis(p, tasks, plans) { // honest, rule-based text built only from saved data
  const out = [], pr = progress(p.id), notDone = (x) => x.status !== 'Completed';
  if (!tasks.length && !plans.length) return ['Add plans and tasks first so progress can be measured.'];
  out.push(`Completed: ${tasks.filter((t) => !notDone(t)).length} task(s) and ${plans.filter((x) => !notDone(x)).length} plan(s).`);
  const open = [...tasks.filter(notDone), ...plans.filter(notDone)];
  out.push(open.length ? `Still pending: ${open.slice(0, 4).map((x) => esc(x.title)).join(', ')}${open.length > 4 ? '...' : ''}.` : 'Nothing is pending.');
  const missing = plans.filter(notDone); if (missing.length) out.push(`Compared to your plan, ${missing.length} planned item(s) are not finished: ${missing.map((x) => esc(x.title)).join(', ')}.`);
  const next = [...open].sort((a, b) => (a.deadline || a.target || '9') > (b.deadline || b.target || '9') ? 1 : -1)[0]; if (next) out.push(`Next step: work on "${esc(next.title)}".`);
  if (p.deadline) { const total = new Date(p.deadline) - p.created, used = Date.now() - p.created, left = Math.ceil((new Date(p.deadline) - Date.now()) / 864e5);
    const expected = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 100;
    out.push(pr === 100 ? 'The project is complete.' : left < 0 ? `The deadline passed ${-left} day(s) ago.` : pr >= expected ? `On track: ${pr}% done vs ${expected}% of the time used (${left} days left).` : `Behind schedule: ${pr}% done but ${expected}% of the time is used (${left} days left).`); }
  out.push(p.updates && p.updates.length ? `You logged ${p.updates.length} progress update(s) - reports are based on what you entered.` : 'No manual progress updates yet, so this analysis uses only tasks and plans.');
  return out;
}

function taskRow(t, showProject) { // one task line, used by project page and task lists
  const pj = getProject(t.projectId);
  return `<div class="task"><input type="checkbox" data-act="toggleTask" data-id="${t.id}" ${t.status === 'Completed' ? 'checked' : ''}>
  <div class="grow"><b class="${t.status === 'Completed' ? 'done' : ''}">${esc(t.title)}</b>${overdue(t) ? ' <span class="badge High">Overdue</span>' : ''}<br>
  <small>${esc(t.description)}${showProject && pj ? ` | <a href="#" data-act="open" data-id="${pj.id}">${esc(pj.name)}</a>` : ''} | Due ${fmtDate(t.deadline)}</small></div>
  <span class="badge ${t.priority}">${t.priority}</span><select data-act="taskStatus" data-id="${t.id}">${STATUSES.map((s) => `<option ${t.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
  <button class="btn small" data-act="editTask" data-id="${t.id}">Edit</button><button class="btn small danger" data-act="delTask" data-id="${t.id}">Delete</button></div>`;
}
const TASK_FILTERS = { all: ['Overall', null], pending: ['Pending', ['Not Started', 'Pending']], inprogress: ['In Progress', ['In Progress']],
  almost: ['Almost Completed', ['Almost Completed']], completed: ['Completed', ['Completed']] };
const SORTS = [['deadline', 'Deadline & Priority'], ['recent', 'Newest'], ['priority', 'Priority only'], ['title', 'Title']];
function pageTasks() { // ONE page for every task list; the select at the top chooses what to show
  const f = TASK_FILTERS[ui.tf] ? ui.tf : 'all', sort = ui.sort || db.settings.defSort || 'deadline', rank = { High: 0, Medium: 1, Low: 2 };
  const matchStatus = (t, key) => !TASK_FILTERS[key][1] || TASK_FILTERS[key][1].includes(t.status);
  const smart = (x, y) => { // unfinished first, then nearest deadline, then highest priority
    if ((x.status === 'Completed') !== (y.status === 'Completed')) return x.status === 'Completed' ? 1 : -1;
    const dx = x.deadline || '9999-12-31', dy = y.deadline || '9999-12-31';
    return dx !== dy ? (dx > dy ? 1 : -1) : rank[x.priority] - rank[y.priority]; };
  const list = db.tasks.filter((t) => matchStatus(t, f) && (t.title + t.description).toLowerCase().includes(ui.q.toLowerCase()) && (!ui.tp || t.priority === ui.tp));
  list.sort((x, y) => sort === 'deadline' ? smart(x, y) : sort === 'priority' ? rank[x.priority] - rank[y.priority] : sort === 'title' ? x.title.localeCompare(y.title) : y.created - x.created);
  const opts = Object.keys(TASK_FILTERS).map((k) => `<option value="${k}" ${k === f ? 'selected' : ''}>${TASK_FILTERS[k][0]} (${db.tasks.filter((t) => matchStatus(t, k)).length})</option>`).join('');
  return `<h2>My Tasks</h2><div class="toolbar"><select class="big" data-act="taskFilter">${opts}</select><input placeholder="Search tasks" value="${esc(ui.q)}" data-act="taskSearch">
  <select data-act="taskPriority"><option value="">All priorities</option>${PRIORITIES.map((p) => `<option ${ui.tp === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
  <select data-act="taskSort">${SORTS.map((o) => `<option value="${o[0]}" ${sort === o[0] ? 'selected' : ''}>Sort: ${o[1]}</option>`).join('')}</select></div>
  <div class="card">${list.length ? list.map((t) => taskRow(t, true)).join('') : empty('Is list me abhi koi task nahi hai.')}</div>`;
}

function pageSearch() { // result page for the top search bar
  const q = ui.gq.toLowerCase(), ps = db.projects.filter((p) => (p.name + p.description).toLowerCase().includes(q)), ts = db.tasks.filter((t) => (t.title + t.description).toLowerCase().includes(q));
  return `<h2>Search: "${esc(ui.gq)}"</h2><h3>Projects</h3>${ps.length ? `<div class="grid">${ps.map(projectCard).join('')}</div>` : empty('No matching projects.')}
  <h3>Tasks</h3><div class="card">${ts.length ? ts.map((t) => taskRow(t, true)).join('') : empty('No matching tasks.')}</div>`;
}

function pageReports() {
  const sel = ui.rep || 'all', pids = sel === 'all' ? db.projects.map((p) => p.id) : [sel];
  const T = db.tasks.filter((t) => pids.includes(t.projectId)), count = (s) => T.filter((t) => t.status === s).length, doneN = count('Completed');
  const colors = ['#64748b', '#fbbf24', '#8b5cf6', '#c084fc', '#34d399'];
  const dist = STATUSES.map((s, i) => [s, count(s), colors[i]]), sum = T.length || 1; let acc = 0;
  const conic = dist.map((d) => { const a = acc; acc += (d[1] / sum) * 100; return `${d[2]} ${a}% ${acc}%`; }).join(',');
  const cols = (items) => { const mx = Math.max(1, ...items.map((i) => i[1])); return `<div class="cols">${items.map((i) => `<div><span>${i[1]}</span><i style="height:${(i[1] / mx) * 100}px"></i>${i[0]}</div>`).join('')}</div>`; };
  const week = [...Array(7)].map((_, k) => { const d = new Date(); d.setDate(d.getDate() - (6 - k)); const key = d.toDateString();
    return [d.toLocaleDateString([], { weekday: 'short' }), T.filter((t) => t.completedAt && new Date(t.completedAt).toDateString() === key).length]; });
  const month = [...Array(6)].map((_, k) => { const d = new Date(); d.setMonth(d.getMonth() - (5 - k), 1);
    return [d.toLocaleDateString([], { month: 'short' }), T.filter((t) => { if (!t.completedAt) return false; const c = new Date(t.completedAt); return c.getMonth() === d.getMonth() && c.getFullYear() === d.getFullYear(); }).length]; });
  const projStats = ['Not Started', 'In Progress', 'Almost Completed', 'Completed'].map((s) => [s, db.projects.filter((p) => projStatus(p) === s).length]);
  const overall = pids.length ? Math.round(pids.reduce((a, id) => a + progress(id), 0) / pids.length) : 0;
  return `<div class="row between"><h2>Reports &amp; Analytics</h2><select data-act="repSel" style="width:auto">${projectOptions(sel)}</select></div>
  <div class="grid two"><div class="card"><h3>Overall progress: ${overall}%</h3>${bar(overall)}<h3 style="margin-top:18px">Project-wise progress</h3>${progressGraph(sel)}</div>
  <div class="card"><h3>Task distribution</h3><div class="row"><div class="donut" style="background:${T.length ? `conic-gradient(${conic})` : 'var(--panel2)'}"><span>${T.length}</span></div>
  <div class="legend">${dist.map((d) => `<span><i style="background:${d[2]}"></i>${d[0]}: ${d[1]}</span>`).join('')}</div></div></div>
  <div class="card"><h3>Completed vs pending tasks</h3>${cols([['Completed', doneN], ['Pending', T.length - doneN]])}</div>
  <div class="card"><h3>Project completion statistics</h3>${cols(projStats)}</div>
  <div class="card"><h3>Weekly productivity (tasks completed)</h3>${cols(week)}</div><div class="card"><h3>Monthly productivity (tasks completed)</h3>${cols(month)}</div></div>`;
}

function pageSettings() {
  const s = db.settings, opt = (arr, cur) => arr.map((a) => `<option value="${a[0]}" ${cur === a[0] ? 'selected' : ''}>${a[1]}</option>`).join('');
  const chk = (k, label) => `<label class="check"><input type="checkbox" data-pref="${k}" ${s[k] ? 'checked' : ''}>${label}</label>`;
  const sel = (k, label, arr) => `<label>${label}<select data-pref="${k}">${opt(arr, s[k])}</select></label>`;
  const pri = PRIORITIES.map((x) => [x, x]), sts = STATUSES.map((x) => [x, x]);
  return `<h2>Settings</h2><div class="grid two"><div class="card"><h3>Profile</h3><form id="profileForm"><label>Name<input name="name" value="${esc(user.name)}" required></label>
  <label>Email<input type="email" name="email" value="${esc(user.email)}" required></label><label>About you<textarea name="bio" rows="2">${esc(user.bio)}</textarea></label><button class="btn primary">Save profile</button></form></div>
  <div class="card"><h3>Appearance</h3>${sel('theme', 'Theme', [['dark', 'Dark'], ['light', 'Light']])}<label>Accent colour<input type="color" data-pref="accent" value="${s.accent}"></label>${sel('layout', 'Layout', [['comfortable', 'Comfortable'], ['compact', 'Compact']])}</div>
  <div class="card"><h3>Tasks</h3>${sel('defPriority', 'Default priority', pri)}${sel('defStatus', 'Default status', sts)}${sel('defSort', 'Default sorting', SORTS)}</div>
  <div class="card"><h3>Notifications</h3>${chk('notify', 'Enable notifications')}${chk('deadlineReminder', 'Deadline reminders')}${chk('completeNotify', 'Task completion notifications')}
  <h3 style="margin-top:18px">Application</h3>${sel('lang', 'Language (saved for future translation)', [['en', 'English'], ['hi', 'Hindi']])}${sel('dateFormat', 'Date format', ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'].map((x) => [x, x]))}${sel('timeFormat', 'Time format', [['24h', '24 hour'], ['12h', '12 hour']])}</div>
  <div class="card"><h3>Data management</h3><div class="row"><button class="btn" data-act="export">Export JSON</button><label class="btn" style="margin:0">Import JSON<input type="file" accept=".json" id="importFile" class="hidden"></label>
  <button class="btn danger" data-act="clearData">Clear data</button><button class="btn danger" data-act="resetApp">Reset application</button></div></div></div>`;
}

function pageChat() { // front-end only; swap getBotReply() for a real AI call later
  let chat = db.chats.find((c) => c.id === ui.chatId) || db.chats[0];
  if (!chat) { chat = newChat(); }
  ui.chatId = chat.id;
  return `<h2>Chatbot</h2><div class="chat"><div class="card chat-list"><button class="btn small primary wide" data-act="newChat">+ New chat</button><div style="margin-top:10px">${db.chats.map((c) => `<a data-act="pickChat" data-id="${c.id}" class="${c.id === chat.id ? 'active' : ''}">${esc(c.title)}</a>`).join('')}</div></div>
  <div class="card chat-main"><div class="row between"><small>Assistant (offline demo)</small><button class="btn small danger" data-act="clearChat">Clear chat</button></div>
  <div class="msgs" id="msgs">${chat.messages.map((m) => `<div class="bubble ${m.role}">${esc(m.text)}<br><small>${m.time}</small></div>`).join('')}</div>
  <form id="chatForm"><input name="text" placeholder="Type a message..." autocomplete="off" required><button class="btn primary">Send</button></form></div></div>`;
}
function newChat() {
  const c = { id: uid(), title: 'Chat ' + (db.chats.length + 1), messages: [{ role: 'bot', time: fmtTime(), text: 'Hello! Welcome to Task Manager Assistant. How can I help you manage your projects today?' }] };
  db.chats.unshift(c); ui.chatId = c.id; saveDb(); return c;
}
function getBotReply(text) { // FUTURE: replace this function body with a call to an AI service
  const t = text.toLowerCase();
  if (t.includes('project')) return `You have ${db.projects.length} project(s).`;
  if (t.includes('task')) return `You have ${db.tasks.length} task(s), ${db.tasks.filter((x) => x.status === 'Completed').length} completed.`;
  return 'AI replies are not connected yet. Try asking about your projects or tasks.';
}

/* ---------- RENDER ---------- */
function applySettings() { // theme, accent and layout
  const s = db ? db.settings : defaultSettings();
  document.body.dataset.theme = s.theme; document.body.dataset.layout = s.layout;
  document.documentElement.style.setProperty('--accent', s.accent);
}
function render() {
  applySettings(); $('#authLogo').innerHTML = LOGO;
  $('#authScreen').classList.toggle('hidden', !!user); $('#app').classList.toggle('hidden', !user);
  if (!user) return;
  $('#sideLogo').innerHTML = LOGO; $('#pName').textContent = user.name; $('#pEmail').textContent = user.email; $('#pAvatar').textContent = user.name[0].toUpperCase();
  $('#welcome').textContent = 'Welcome back, ' + user.name.split(' ')[0]; $('#today').textContent = new Date().toLocaleDateString([], { dateStyle: 'full' });
  const active = ui.view === 'project' ? 'projects' : ui.view;
  $('#nav').innerHTML = NAV.map((n) => `<a data-act="nav" data-id="${n[0]}" class="${n[0] === active ? 'active' : ''}">${n[1]}</a>`).join('');
  const pages = { dashboard: pageDashboard, projects: pageProjects, project: pageProject, reports: pageReports, settings: pageSettings, chatbot: pageChat, search: pageSearch };
  $('#view').innerHTML = (pages[ui.view] || pageTasks)();
  const due = notifications().length; $('#bellCount').textContent = due; $('#bellCount').classList.toggle('hidden', !due || !db.settings.notify);
  const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight;
  $('#sidebar').classList.remove('open');
}
function notifications() { // tasks due within 2 days or overdue
  if (!db.settings.deadlineReminder) return [];
  return db.tasks.filter((t) => t.status !== 'Completed' && t.deadline && (new Date(t.deadline) - Date.now()) / 864e5 < 2);
}

/* ---------- 6. FORMS (one reusable pop-up) ---------- */
function field(f) { // builds one form input from a description object
  const v = f.value ?? '', req = f.required ? 'required' : '';
  if (f.type === 'select') return `<label>${f.label}<select name="${f.name}">${f.options.map((o) => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
  if (f.type === 'notepad') return `<label>${f.label}<textarea name="${f.name}" class="notepad" rows="9" placeholder="Yahan likho: steps, ideas, points...">${esc(v)}</textarea></label>`;
  if (f.type === 'textarea') return `<label>${f.label}<textarea name="${f.name}" rows="3" ${req}>${esc(v)}</textarea></label>`;
  return `<label>${f.label}<input type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" ${req}></label>`;
}
let modalSave = null; // function to run when the pop-up form is submitted
function openModal(title, fields, onSave, wide) {
  $('#modalTitle').textContent = title; modalSave = onSave; $('#modalForm').parentElement.classList.toggle('wide', !!wide);
  $('#modalForm').innerHTML = fields.map(field).join('') + '<div class="row"><button class="btn primary">Save</button><button type="button" class="btn" data-act="closeModal">Cancel</button></div>';
  $('#modal').classList.remove('hidden');
}
const closeModal = () => $('#modal').classList.add('hidden');
const done = (msg) => { saveDb(); closeModal(); render(); toast(msg); };

function projectForm(p) {
  p = p || { priority: db.settings.defPriority, status: db.settings.defStatus };
  openModal(p.id ? 'Edit project' : 'New project', [
    { name: 'name', label: 'Project name', value: p.name, required: true }, { name: 'description', label: 'Description', type: 'textarea', value: p.description },
    { name: 'start', label: 'Start date', type: 'date', value: p.start }, { name: 'deadline', label: 'Expected completion date', type: 'date', value: p.deadline },
    { name: 'category', label: 'Category', value: p.category || 'General' }, { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, value: p.priority },
    { name: 'link', label: 'Reference link (optional)', type: 'url', value: p.link }, { name: 'status', label: 'Status', type: 'select', options: STATUSES, value: p.status }],
  (d) => {
    if (d.start && d.deadline && d.deadline < d.start) { toast('Deadline cannot be before the start date.'); return false; }
    if (p.id) Object.assign(getProject(p.id), d, { updated: Date.now() });
    else db.projects.push({ id: uid(), ...d, created: Date.now(), updated: Date.now(), links: d.link ? [{ id: uid(), type: 'Reference', url: d.link }] : [], updates: [] });
    done(p.id ? 'Project updated' : 'Project created');
  });
}
function planForm(x) { // opens like a notepad: big lined writing area
  x = x || { priority: 'Medium', status: 'Not Started' };
  openModal(x.id ? 'Edit plan' : 'New plan', [{ name: 'title', label: 'Plan title', value: x.title, required: true },
    { name: 'description', label: 'Notes', type: 'notepad', value: x.description },
    { name: 'start', label: 'Start date', type: 'date', value: x.start }, { name: 'target', label: 'Target date', type: 'date', value: x.target },
    { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, value: x.priority }, { name: 'status', label: 'Status', type: 'select', options: STATUSES, value: x.status }],
  (d) => {
    const wasDone = x.status === 'Completed';
    if (x.id) Object.assign(db.plans.find((q) => q.id === x.id), d); else db.plans.push({ id: uid(), projectId: ui.projectId, ...d });
    touch(ui.projectId); saveDb(); render();
    if (d.status === 'Completed' && !wasDone) askLink(); else { closeModal(); toast('Plan saved'); }
  }, true);
}
function askLink() { // shown only when a plan is finished; the link is optional
  openModal('Plan completed. Add a reference link? (optional)', [{ name: 'type', label: 'Type', type: 'select', options: ['GitHub Repository', 'Live Project', 'Documentation', 'Other'] },
    { name: 'url', label: 'Link (leave empty to skip)', type: 'url' }],
  (d) => { if (d.url) { getProject(ui.projectId).links.push({ id: uid(), ...d }); touch(ui.projectId); done('Link added'); } else { closeModal(); } });
}
function taskForm(t) {
  t = t || { priority: db.settings.defPriority, status: db.settings.defStatus };
  openModal(t.id ? 'Edit task' : 'New task', [{ name: 'title', label: 'Task title', value: t.title, required: true }, { name: 'description', label: 'Description', type: 'textarea', value: t.description },
    { name: 'priority', label: 'Priority', type: 'select', options: PRIORITIES, value: t.priority }, { name: 'deadline', label: 'Deadline', type: 'date', value: t.deadline },
    { name: 'status', label: 'Status', type: 'select', options: STATUSES, value: t.status }],
  (d) => {
    if (t.id) { const real = db.tasks.find((q) => q.id === t.id); Object.assign(real, d); setStatus(real, d.status); }
    else { const n = { id: uid(), projectId: ui.projectId, ...d, created: Date.now(), completedAt: null }; db.tasks.push(n); setStatus(n, d.status); }
    done('Task saved');
  });
}
function setStatus(t, status) { // one place that changes a task status and keeps progress dates right
  t.status = status; t.completedAt = status === 'Completed' ? t.completedAt || Date.now() : null; touch(t.projectId);
  if (status === 'Completed' && db.settings.completeNotify) toast('Task completed');
}

/* ---------- 7. EVENTS (one listener for the whole page) ---------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act],[data-auth]'); if (!el) return;
  if (el.dataset.auth) return showAuthTab(el.dataset.auth);
  const a = el.dataset.act, id = el.dataset.id;
  if (['toggleTask', 'taskStatus', 'dashSel', 'repSel', 'projFilter', 'taskPriority', 'taskSort', 'taskFilter', 'projSearch', 'taskSearch'].includes(a)) return; // handled by change/input below
  if (e.target.tagName === 'A') e.preventDefault();
  const actions = {
    logout, closeModal, menu: () => $('#sidebar').classList.toggle('open'),
    nav: () => { ui.view = id; ui.q = ''; ui.tp = ''; ui.pf = ''; ui.tf = 'all'; render(); },
    open: () => { ui.view = 'project'; ui.projectId = id; render(); },
    addProject: () => projectForm(), editProject: () => projectForm(getProject(id)),
    delProject: () => { if (confirm('Delete this project with all its tasks and plans?')) { db.projects = db.projects.filter((p) => p.id !== id); db.tasks = db.tasks.filter((t) => t.projectId !== id); db.plans = db.plans.filter((p) => p.projectId !== id); done('Project deleted'); } },
    addPlan: () => planForm(), editPlan: () => planForm(db.plans.find((p) => p.id === id)),
    delPlan: () => { db.plans = db.plans.filter((p) => p.id !== id); touch(ui.projectId); done('Plan deleted'); },
    donePlan: () => { db.plans.find((p) => p.id === id).status = 'Completed'; touch(ui.projectId); saveDb(); render(); askLink(); },
    addTask: () => taskForm(), editTask: () => { const t = db.tasks.find((q) => q.id === id); ui.projectId = t.projectId; taskForm(t); },
    delTask: () => { const t = db.tasks.find((q) => q.id === id); db.tasks = db.tasks.filter((q) => q.id !== id); touch(t.projectId); done('Task deleted'); },
    addLink: () => openModal('Add reference link', [{ name: 'type', label: 'Type', type: 'select', options: ['GitHub Repository', 'Live Project', 'Documentation', 'Other'] }, { name: 'url', label: 'URL', type: 'url', required: true }],
      (d) => { const p = getProject(ui.projectId); p.links.push({ id: uid(), ...d }); touch(p.id); done('Link added'); }),
    delLink: () => { const p = getProject(ui.projectId); p.links = p.links.filter((l) => l.id !== id); done('Link removed'); },
    addUpdate: () => openModal('Add progress update', [{ name: 'text', label: 'What have you implemented?', type: 'textarea', required: true }],
      (d) => { const p = getProject(ui.projectId); p.updates.push({ date: Date.now(), text: d.text }); touch(p.id); done('Update saved'); }),
    bell: () => { const n = notifications(); toast(!db.settings.notify ? 'Notifications are off' : n.length ? `${n.length} task(s) due soon or overdue` : 'No new notifications'); },
    export: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' })); a.download = 'task-manager-data.json'; a.click(); },
    clearData: () => { if (confirm('Delete all projects, tasks and plans?')) { Object.assign(db, { projects: [], plans: [], tasks: [] }); done('Data cleared'); } },
    resetApp: () => { if (confirm('Reset everything, including settings and chats?')) { db = defaultDb(); done('Application reset'); } },
    newChat: () => { newChat(); render(); }, pickChat: () => { ui.chatId = id; render(); },
    clearChat: () => { const c = db.chats.find((x) => x.id === ui.chatId); c.messages = c.messages.slice(0, 1); saveDb(); render(); }
  };
  if (actions[a]) actions[a]();
});

document.addEventListener('change', (e) => { // dropdowns, checkboxes and settings
  const el = e.target, a = el.dataset.act;
  if (el.dataset.pref) { db.settings[el.dataset.pref] = el.type === 'checkbox' ? el.checked : el.value; saveDb(); return render(); }
  if (el.id === 'importFile') { const r = new FileReader(); r.onload = () => { try { const d = JSON.parse(r.result); if (!Array.isArray(d.projects) || !Array.isArray(d.tasks)) throw 0; db = { ...defaultDb(), ...d }; db.settings = { ...defaultSettings(), ...d.settings }; done('Data imported'); } catch (x) { toast('Invalid JSON file'); } }; r.readAsText(el.files[0]); return; }
  if (a === 'toggleTask') { const t = db.tasks.find((q) => q.id === el.dataset.id); setStatus(t, el.checked ? 'Completed' : 'Pending'); saveDb(); render(); }
  if (a === 'taskStatus') { setStatus(db.tasks.find((q) => q.id === el.dataset.id), el.value); saveDb(); render(); }
  if (a === 'dashSel') { ui.dashSel = el.value; render(); } if (a === 'repSel') { ui.rep = el.value; render(); }
  if (a === 'projFilter') { ui.pf = el.value; render(); } if (a === 'taskPriority') { ui.tp = el.value; render(); } if (a === 'taskFilter') { ui.tf = el.value; render(); } if (a === 'taskSort') { ui.sort = el.value; render(); }
});
document.addEventListener('input', (e) => { // live search boxes keep focus after redraw
  const a = e.target.dataset.act; if (a !== 'projSearch' && a !== 'taskSearch') return;
  ui.q = e.target.value; render(); const box = document.querySelector(`[data-act="${a}"]`); box.focus(); box.setSelectionRange(ui.q.length, ui.q.length);
});
document.addEventListener('submit', (e) => { // all forms
  e.preventDefault(); const f = e.target;
  if (f.id === 'loginForm') login(f); else if (f.id === 'registerForm') register(f);
  else if (f.id === 'modalForm') { const d = Object.fromEntries(new FormData(f)); if (modalSave(d) === false) return; }
  else if (f.id === 'profileForm') {
    const email = f.email.value.trim().toLowerCase();
    if (users.some((u) => u.email === email && u.id !== user.id)) return toast('That email is already used.');
    Object.assign(user, { name: f.name.value.trim(), email, bio: f.bio.value }); store('tm_users', users); render(); toast('Profile saved');
  } else if (f.id === 'chatForm') {
    const c = db.chats.find((x) => x.id === ui.chatId), text = f.text.value.trim(); if (!text) return;
    c.messages.push({ role: 'user', text, time: fmtTime() }, { role: 'bot', text: getBotReply(text), time: fmtTime() });
    if (c.messages.length === 3) c.title = text.slice(0, 22); saveDb(); render();
  }
});
$('#globalSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.value.trim()) { ui.gq = e.target.value.trim(); ui.view = 'search'; render(); } });

/* ---------- 8. START ---------- */
(function init() { // restore login after refresh
  const s = load('tm_session', null) || JSON.parse(sessionStorage.getItem('tm_session') || 'null');
  const found = s && users.find((u) => u.id === s.id);
  if (found) startSession(found); else render();
})();
