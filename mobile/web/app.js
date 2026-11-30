import { api, REQUEST_TYPES, PROJECT_KINDS } from './api.js';
import { createStudentDiscovery } from './student-discovery.js';
import { startUpdates } from './updates.js';

// Browser storage holds appearance and chat preferences. The native vault handles remembered sign-in.
const root = document.querySelector('#app');
const modal = document.querySelector('#modal');
const actions = new Map();
let actionNumber = 0, navigationVersion = 0, modalVersion = 0, pollTimer, toastTimer;
let authenticationMode = 'login';
const state = { user: null, route: 'home', history: [], drawer: false, requests: [], projects: [], attachments: [], contacts: [], profiles: [], shares: [], inbox: [], canManageAdmins: false, capabilitiesLoaded: false, filter: 'ALL', chat: null, drafts: new Map(), settings: {} };
const icons = {
  home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',
  discover: '<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',
  chat: '<path d="M21 11a9 9 0 0 1-9 9H4l-2 2v-11a9 9 0 0 1 19 0Z"/><path d="M7 8h9M7 12h6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  file: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h5"/>',
  portfolio: '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M8 7V4h8v3M3 12h18M10 12v3h4v-3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-3a8 8 0 0 1 16 0v3"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M17 5a3 3 0 0 1 0 6M19 15a5 5 0 0 1 3 6"/>',
  shield: '<path d="m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6z"/><path d="m8 12 3 3 5-6"/>',
  back: '<path d="m12 5-7 7 7 7M5 12h15"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  refresh: '<path d="M20 7A9 9 0 1 0 21 14M20 3v5h-5"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
  send: '<path d="m3 3 19 9-19 9 4-9zM7 12h15"/>',
  logout: '<path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  link: '<path d="M10 7l2-2a5 5 0 0 1 7 7l-2 2M14 17l-2 2a5 5 0 0 1-7-7l2-2M8 16l8-8"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.file}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const roleName = role => ({ STUDENT: 'Student', VIEWER: 'Recruiter / Viewer', TEACHER: 'Teacher', ADMIN: 'Administrator' }[role] || 'Member');
const staff = () => ['TEACHER', 'ADMIN'].includes(state.user?.role);
const initials = name => String(name || 'C').trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase();
const date = value => value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const time = value => value ? new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '';
const excerpt = (text, limit = 160) => String(text || '').length > limit ? String(text).slice(0, limit) + '…' : String(text || '');
const badge = status => `<span class="badge ${esc(String(status).toLowerCase())}">${esc(status)}</span>`;
const loading = (text = 'Loading your workspace…') => `<div class="loading" role="status"><span class="spinner"></span>${esc(text)}</div>`;
function action(fn) { const key = String(++actionNumber); actions.set(key, fn); return `data-action="${key}"`; }
function button(label, fn, classes = '', symbol = '') { return `<button type="button" class="btn ${classes}" ${action(fn)}>${symbol ? icon(symbol) : ''}${esc(label)}</button>`; }
function iconButton(label, fn, symbol) { return `<button type="button" class="icon-button" aria-label="${esc(label)}" ${action(fn)}>${icon(symbol)}</button>`; }
function textButton(label, fn) { return `<button type="button" class="text-button" ${action(fn)}>${esc(label)}</button>`; }
function field(label, name, value = '', opts = {}) {
  const attrs = `name="${esc(name)}" id="field-${esc(name)}" ${opts.required ? 'required' : ''} ${opts.max ? `maxlength="${opts.max}"` : ''} ${opts.min ? `minlength="${opts.min}"` : ''} ${opts.numberMin !== undefined ? `min="${opts.numberMin}"` : ''} ${opts.numberMax !== undefined ? `max="${opts.numberMax}"` : ''} ${opts.step ? `step="${opts.step}"` : ''} ${opts.autocomplete ? `autocomplete="${esc(opts.autocomplete)}"` : ''}`;
  let input;
  if (opts.options) input = `<select ${attrs}>${opts.options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  else if (opts.area) input = `<textarea ${attrs} rows="${opts.rows || 4}" placeholder="${esc(opts.placeholder || '')}">${esc(value)}</textarea>`;
  else input = `<input ${attrs} type="${opts.type || 'text'}" value="${esc(value)}" placeholder="${esc(opts.placeholder || '')}" ${opts.inputmode ? `inputmode="${opts.inputmode}"` : ''}>`;
  return `<label class="field ${opts.full ? 'full' : ''}" for="field-${esc(name)}">${esc(label)}${input}${opts.help ? `<small>${esc(opts.help)}</small>` : ''}</label>`;
}
function check(label, name, checked = false, help = '') { return `<label class="check"><input type="checkbox" name="${esc(name)}" ${checked ? 'checked' : ''}><span>${esc(label)}${help ? `<small class="muted">${esc(help)}</small>` : ''}</span></label>`; }
function safeLink(value) { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; } }
function linkButton(value, label = 'Open link') { const url = safeLink(value); return url ? `<a class="btn small ghost" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon('link')}${esc(label)}</a>` : ''; }
function notify(message) { const node = document.querySelector('#toast'); node.textContent = message; node.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { node.hidden = true; }, 5000); }
function readSettings(id = 'guest') { try { return JSON.parse(localStorage.getItem('certiflow.preferences.' + id) || '{}'); } catch { return {}; } }
function saveSettings() { try { localStorage.setItem('certiflow.preferences.' + (state.user?.id || 'guest'), JSON.stringify(state.settings)); } catch { /* Storage can be unavailable; in-memory preferences still work. */ } applyAppearance(); }
function applyAppearance() { document.documentElement.dataset.palette = state.settings.palette || 'forest'; document.documentElement.dataset.dark = String(!!state.settings.dark); }
function clearPrivateState() {
  studentDiscovery.clear();
  clearInterval(pollTimer); navigationVersion++; modalVersion++; state.user = null; state.history = []; state.chat = null; state.drawer = false;
  for (const key of ['requests', 'projects', 'attachments', 'contacts', 'profiles', 'shares', 'inbox']) state[key] = [];
  state.drafts.clear(); state.canManageAdmins = false; state.capabilitiesLoaded = false; if (modal.open) modal.close(); modal.replaceChildren();
}
async function signOut() { clearPrivateState(); renderAuth('login'); await api.logout(); }
function showError(node, error) { if (node) { node.textContent = error?.message || 'The request could not be completed. Try again.'; node.hidden = false; } else notify(error?.message || 'Something went wrong. Try again.'); }
async function perform(buttonNode, task, errorNode) {
  if (buttonNode?.disabled) return;
  const oldText = buttonNode?.innerHTML;
  if (buttonNode) { buttonNode.disabled = true; buttonNode.setAttribute('aria-busy', 'true'); buttonNode.textContent = 'Please wait…'; }
  if (errorNode) { errorNode.textContent = ''; errorNode.hidden = true; }
  try { await task(); } catch (error) { showError(errorNode, error); }
  finally { if (buttonNode?.isConnected) { buttonNode.disabled = false; buttonNode.removeAttribute('aria-busy'); if (buttonNode.dataset.nextLabel) { buttonNode.textContent = buttonNode.dataset.nextLabel; delete buttonNode.dataset.nextLabel; } else buttonNode.innerHTML = oldText; } }
}
document.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (target && !target.disabled) Promise.resolve(actions.get(target.dataset.action)?.(target, event)).catch(error => notify(error.message || 'Please try again.'));
});
function bindForm(id, task) {
  const form = document.getElementById(id);
  form?.addEventListener('submit', event => { event.preventDefault(); if (!form.reportValidity()) return; const submit = event.submitter || form.querySelector('[type=submit]'); perform(submit, () => task(Object.fromEntries(new FormData(form)), form), form.querySelector('.form-error')); });
}
const formError = '<p class="info error form-error full" role="alert" hidden></p>';
function empty(title, copy, symbol = 'file', cta = '') { return `<div class="empty"><div class="card-icon">${icon(symbol)}</div><h3>${esc(title)}</h3><p>${esc(copy)}</p>${cta}</div>`; }
function head(title, copy, cta = '') { return `<div class="page-head">${state.history.length ? `<button class="back" ${action(back)}>${icon('back')}Back</button>` : ''}<div class="eyebrow">Your campus, connected</div><h1>${esc(title)}</h1><p>${esc(copy)}</p>${cta ? `<div class="head-actions">${cta}</div>` : ''}</div>`; }
function refreshButton() { return button('Refresh', () => go(state.route, false), 'ghost small', 'refresh'); }
function main(html) { const node = document.querySelector('#main'); if (node) node.innerHTML = html; }

function renderAuth(mode = 'login', email = '') {
  authenticationMode = mode;
  navigationVersion++; actions.clear(); state.settings = readSettings(); applyAppearance();
  const titles = { login: ['Your next chapter starts here.', 'Keep your work, applications and campus conversations in one thoughtful space.'], signup: ['Make room for your ambitions.', 'Create your account. Your institution assigns staff access separately.'], verify: ['Check your inbox.', 'Enter the email verification code here to finish creating your account.'], recover: ['Let’s get you back in.', 'We’ll send a recovery code to your verified email address.'], reset: ['A fresh start.', 'Enter the recovery code from your inbox and choose a new password.'] };
  let fields = field('Email address', 'email', email, { type: 'email', required: true, max: 254, autocomplete: 'email' });
  if (mode === 'login') fields += field('Password', 'password', '', { type: 'password', required: true, max: 128, autocomplete: 'current-password' });
  if (mode === 'login' && api.canRememberSession) fields += check('Keep me signed in on this device', 'remember_device', true, 'Turn this off on a shared device. Sign out to forget this account.');
  if (mode === 'signup') fields = field('Full name', 'full_name', '', { required: true, max: 120, autocomplete: 'name' }) + fields + field('I’m joining as', 'account_type', 'STUDENT', { options: [['STUDENT', 'Student'], ['VIEWER', 'Recruiter / Viewer']] }) + field('Department / organisation', 'department', '', { max: 120, help: 'Required for students. Optional for recruiters and viewers.' }) + field('Student / staff ID (optional)', 'student_number', '', { max: 80, help: 'Leave this blank if your institution hasn’t given you an ID.' }) + field('Create a password', 'password', '', { type: 'password', required: true, min: 12, max: 128, autocomplete: 'new-password', help: 'Use 12–128 characters.' });
  if (['verify', 'reset'].includes(mode)) fields += field('Email verification code', 'code', '', { required: true, max: 12, autocomplete: 'one-time-code', inputmode: 'numeric', help: 'Use the latest code sent to this email.' });
  if (mode === 'reset') fields += field('New password', 'password', '', { type: 'password', required: true, min: 12, max: 128, autocomplete: 'new-password', help: 'Use 12–128 characters.' });
  const submitLabel = { login: 'Sign in', signup: 'Create account', verify: 'Verify email', recover: 'Send recovery code', reset: 'Reset password' }[mode];
  root.innerHTML = `<section class="auth"><div class="brand"><img src="assets/logo.png" alt="Certiflow logo"><div>Certiflow<small>Work worth sharing</small></div></div><div class="auth-art"><span>Projects & portfolios</span><span>NOC approvals</span><span>Campus connections</span></div><div class="welcome"><div class="eyebrow">${mode === 'login' ? 'Welcome back' : 'One account. Your world.'}</div><h1>${titles[mode][0]}</h1><p>${titles[mode][1]}</p></div><div class="form-wrap"><form id="auth-form" class="form-grid">${fields}${formError}<button class="btn wide" type="submit">${submitLabel}${icon('arrow')}</button></form><div id="auth-extra" class="secondary-actions"></div></div><p class="footnote">Real work. Real connections.<br>Your private records stay protected by your account access.</p></section>`;
  const currentEmail = () => document.querySelector('#auth-form [name=email]')?.value || email;
  const extra = document.querySelector('#auth-extra');
  if (mode === 'login') extra.innerHTML = textButton('Create an account', () => renderAuth('signup', currentEmail())) + textButton('Verify email / resend code', () => renderAuth('verify', currentEmail())) + textButton('Forgot password?', () => renderAuth('recover', currentEmail()));
  else extra.innerHTML = (mode === 'verify' ? textButton('Send a new code', node => perform(node, async () => { await api.resend(currentEmail()); notify('A new verification code has been requested. Check your inbox.'); }, document.querySelector('.form-error'))) : '') + (mode === 'reset' ? textButton('Send another recovery code', node => perform(node, async () => { await api.recover(currentEmail()); notify('Check your inbox for the recovery code.'); }, document.querySelector('.form-error'))) : '') + (mode === 'signup' ? textButton('Already have a code? Verify email', () => renderAuth('verify', currentEmail())) : '') + textButton('Back to sign in', () => renderAuth('login', currentEmail()));
  if (mode === 'login' && updates) extra.insertAdjacentHTML('beforeend', textButton('App updates', () => {
    openModal('App updates', '<section id="update-settings"></section>');
    updates.settings();
  }));
  bindForm('auth-form', async values => {
    const version = navigationVersion;
    if (mode === 'login') { const profile = await api.login(values.email, values.password, { remember: !!values.remember_device }); if (version === navigationVersion) await enterWorkspace(profile); }
    if (mode === 'signup') { await api.signup(values); if (version === navigationVersion) { renderAuth('verify', values.email); notify('Your next step is email verification. Enter the code from your inbox.'); } }
    if (mode === 'verify') { await api.verify(values.email, values.code); if (version === navigationVersion) { renderAuth('login', values.email); notify('Email verified. Sign in with your password.'); } }
    if (mode === 'recover') { await api.recover(values.email); if (version === navigationVersion) renderAuth('reset', values.email); }
    if (mode === 'reset') { await api.resetPassword(values.email, values.code, values.password); if (version === navigationVersion) { renderAuth('login', values.email); notify('Password updated. You can sign in now.'); } }
  });
}

function routes() {
  const list = [['home', 'Home', 'home']];
  if (state.user?.role !== 'VIEWER') list.push(['nocs', staff() ? 'NOC reviews' : 'My applications', 'file'], ['portfolio', staff() ? 'Student portfolios' : 'My portfolio', 'portfolio']);
  list.push(['discover', 'Discover', 'discover'], ['messages', 'Messages', 'chat']);
  if (staff()) list.push(['people', 'Student directory', 'people'], ['reports', 'Reports & export', 'file']);
  if (state.user?.role === 'ADMIN') list.push(['accounts', 'Accounts & access', 'shield']);
  list.push(['settings', 'Appearance & chat', 'settings']);
  return list;
}
function renderShell() {
  actions.clear(); const u = state.user;
  root.innerHTML = `<header class="topbar">${iconButton('Open menu', toggleDrawer, 'menu')}<div class="brand grow"><img src="assets/logo.png" alt=""><div>Certiflow<small>${esc(roleName(u.role))} workspace</small></div></div><button class="avatar" aria-label="Open your profile" ${action(() => go('profile'))}>${esc(initials(u.full_name))}</button></header><main id="main" class="main" tabindex="-1">${loading()}</main><nav class="bottom-nav" aria-label="Main navigation">${[['home', 'Home', 'home'], ['discover', 'Discover', 'discover'], ['messages', 'Inbox', 'chat']].map(([route, title, symbol]) => `<button class="${state.route === route ? 'active' : ''}" ${state.route === route ? 'aria-current="page"' : ''} ${action(() => go(route))}>${icon(symbol)}${title}</button>`).join('')}<button ${action(toggleDrawer)}>${icon('menu')}More</button></nav><div id="drawer-root"></div>`;
}
function toggleDrawer() {
  state.drawer = !state.drawer; const node = document.querySelector('#drawer-root'); if (!node) return;
  node.innerHTML = state.drawer ? `<div class="drawer-overlay" ${action(toggleDrawer)}></div><aside class="drawer" aria-label="Navigation menu"><div class="between"><div class="brand"><img src="assets/logo.png" alt="">Certiflow</div>${iconButton('Close menu', toggleDrawer, 'close')}</div><nav>${routes().map(([route, title, symbol]) => `<button class="${state.route === route ? 'active' : ''}" ${action(() => go(route))}>${icon(symbol)}${title}</button>`).join('')}</nav><div class="footer"><div class="account"><strong>${esc(state.user.full_name)}</strong><div class="tiny muted break">${esc(state.user.email)}</div></div><button class="menu-link" ${action(() => go('profile'))}>${icon('user')}My profile</button><button class="menu-link" ${action(signOut)}>${icon('logout')}Sign out</button></div></aside>` : '';
}
function back() {
  if (modal.open) { modal.close(); return true; }
  if (!state.user && authenticationMode !== 'login') {
    renderAuth('login', document.querySelector('#auth-form [name=email]')?.value || '');
    return true;
  }
  if (state.drawer) { toggleDrawer(); return true; }
  const route = state.history.pop();
  if (route) { go(route, false); return true; }
  if (state.route !== 'home' && state.user) { go('home', false); return true; }
  return false;
}
window.certiflowBack = back;
window.addEventListener('certiflow:back', back);
modal.addEventListener('close', () => { modalVersion++; if (state.chat) { state.chat = null; clearInterval(pollTimer); } });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && state.drawer) toggleDrawer(); });
async function go(route, remember = true) {
  if (!state.user) return renderAuth();
  if (![...routes().map(r => r[0]), 'profile'].includes(route)) route = 'home';
  if (remember && state.route !== route) state.history.push(state.route);
  if (modal.open) modal.close(); clearInterval(pollTimer); state.drawer = false; state.route = route; state.filter = 'ALL';
  const version = ++navigationVersion, userId = state.user.id; renderShell(); window.scrollTo(0, 0);
  try { await ({ home: homePage, nocs: nocPage, portfolio: portfolioPage, discover: discoverPage, messages: messagesPage, profile: profilePage, accounts: accountsPage, people: peoplePage, reports: reportsPage, settings: settingsPage }[route])(version, userId); }
  catch (error) { if (version === navigationVersion) main(head('We couldn’t load this page.', 'Your data has not been replaced with sample records.') + `<div class="info error" role="alert">${esc(error.message)}</div><div class="head-actions">${button('Try again', () => go(route, false), '', 'refresh')}</div>`); }
}
const fresh = (version, userId) => version === navigationVersion && state.user?.id === userId;
async function loadWork() { const [requests, projects, attachments, contacts] = await Promise.all([api.listRequests(), api.listProjects(), api.listAttachments(), api.contacts()]); return { requests, projects, attachments, contacts }; }
function staffOptions(blank = 'All available reviewers') { return [['', blank], ...state.contacts.filter(c => ['TEACHER', 'ADMIN'].includes(c.role)).map(c => [c.id, `${c.full_name} · ${roleName(c.role)}`])]; }
function contactName(id) { return state.contacts.find(c => c.id === id)?.full_name || state.profiles.find(c => c.id === id)?.full_name || 'Assigned staff member'; }
function completion() { return ['full_name', 'department', 'programme', 'bio', 'skills'].filter(k => state.user[k]?.trim()).length * 20; }

async function homePage(version, id) {
  const data = state.user.role === 'VIEWER' ? { requests: [], projects: [], attachments: [], contacts: await api.contacts() } : await loadWork();
  if (!fresh(version, id)) return; Object.assign(state, data);
  const isViewer = state.user.role === 'VIEWER', pending = data.requests.filter(r => r.status === 'PENDING').length, approved = data.requests.filter(r => r.status === 'APPROVED').length;
  main(`<div class="page-head"><div class="eyebrow">A little progress, every day</div><h1>Hello, ${esc(state.user.full_name.split(' ')[0])}.</h1><p>${staff() ? 'A clear view of the students and work you support.' : isViewer ? 'Find inspiring student work and connect with campus staff.' : 'Your ideas, achievements and next opportunities — all together.'}</p></div><section class="hero"><span class="hero-marker">${icon('check')}Your workspace is ready</span><h2>${staff() ? 'Help the next chapter happen.' : isViewer ? 'Discover the people behind the potential.' : 'Build a story you’re proud to share.'}</h2><p>${staff() ? 'Review applications, explore shared portfolios and give private, constructive feedback.' : isViewer ? 'Explore work students have chosen to share with the Certiflow community.' : 'Keep your projects together, request clearances and bring your work into the spotlight.'}</p>${button(staff() ? 'Open review queue' : isViewer ? 'Explore student work' : 'Add to my portfolio', () => staff() ? go('nocs') : isViewer ? go('discover') : openProjectEditor(), '', 'arrow')}</section>${isViewer ? '' : `<section class="stats" aria-label="Your activity"><div class="stat">${icon('clock')}<strong>${pending}</strong><span>Pending ${staff() ? 'reviews' : 'applications'}</span></div><div class="stat">${icon('check')}<strong>${approved}</strong><span>Approved NOCs</span></div><div class="stat">${icon('portfolio')}<strong>${data.projects.length}</strong><span>${staff() ? 'Visible portfolios' : 'Portfolio entries'}</span></div></section>`}<div class="section-title"><h2>A good next step</h2></div><section class="grid"><article class="card"><div class="card-top"><div class="card-icon gold">${icon('user')}</div><span class="badge neutral">${completion()}% complete</span></div><h3>Let people know you.</h3><p class="muted">Your profile brings context to the work you share.</p><progress class="progress mt" value="${completion()}" max="100" aria-label="Profile completeness ${completion()} percent"></progress><div class="card-actions">${button('Edit my profile', () => go('profile'), 'secondary small', 'arrow')}</div></article><article class="card"><div class="card-top"><div class="card-icon rose">${icon('chat')}</div><span class="eyebrow">Stay connected</span></div><h3>A conversation can help.</h3><p class="muted">Ask a question, follow up or share an update with your campus contacts.</p><div class="card-actions">${button('Open messages', () => go('messages'), 'secondary small', 'arrow')}</div></article></section>${data.requests.length ? `<div class="section-title"><h2>Recent applications</h2>${textButton('View all', () => go('nocs'))}</div><section class="grid">${data.requests.slice(0, 3).map(nocCard).join('')}</section>` : !isViewer ? `<div class="section-title"><h2>Applications</h2></div>${empty(staff() ? 'Your queue is clear.' : 'Start when you’re ready.', staff() ? 'New requests shared with you will appear here.' : 'Submit a real NOC application and follow its progress in one place.', 'file', !staff() ? button('Create an application', openNocEditor, 'secondary', 'plus') : '')}` : ''}`);
}

function nocCard(item) { return `<article class="card"><div class="card-top"><div class="card-icon gold">${icon('file')}</div>${badge(item.status)}</div><h3>${esc(item.type)}</h3><p class="muted pre">${esc(excerpt(item.reason))}</p><div class="meta">${icon('clock')}${esc(date(item.submitted_at))}${staff() ? ` · ${esc(item.student_name)}` : ''}</div><div class="meta">${icon('user')}${item.recipient_id ? esc(contactName(item.recipient_id)) : 'Shared staff queue'}</div><div class="card-actions">${button(staff() && item.status === 'PENDING' ? 'Review application' : 'View application', () => openNoc(item), 'secondary small', 'arrow')}</div></article>`; }
async function nocPage(version, id) {
  const [requests, contacts] = await Promise.all([api.listRequests(), api.contacts()]); if (!fresh(version, id)) return; state.requests = requests; state.contacts = contacts; renderNocs();
}
function renderNocs() {
  const rows = state.requests.filter(item => state.filter === 'ALL' || item.status === state.filter);
  main(head(staff() ? 'A clear path forward.' : 'My applications', staff() ? 'Review the requests assigned to you and the shared staff queue.' : 'Request your next clearance and follow every decision.', (!staff() ? button('New application', openNocEditor, '', 'plus') : '') + refreshButton()) + `<div class="filter-row" aria-label="Filter applications">${['ALL', 'PENDING', 'APPROVED', 'REJECTED'].map(filter => `<button class="${filter === state.filter ? 'active' : ''}" ${action(() => { state.filter = filter; renderNocs(); })}>${filter === 'ALL' ? 'All applications' : filter[0] + filter.slice(1).toLowerCase()} <span class="tiny">(${state.requests.filter(r => filter === 'ALL' || r.status === filter).length})</span></button>`).join('')}</div>` + (rows.length ? `<div class="grid">${rows.map(nocCard).join('')}</div>` : empty('Nothing here yet.', state.filter === 'ALL' ? 'Your applications will appear here once they are submitted.' : 'There are no applications with this status.', 'file')));
}
function openModal(title, content) { modalVersion++; modal.innerHTML = `<div class="modal-head"><h2 id="modal-title">${esc(title)}</h2>${iconButton('Close dialog', () => modal.close(), 'close')}</div><div class="modal-body">${content}</div>`; if (!modal.open) modal.showModal(); return modalVersion; }
function modalForm(title, fields, submit, task, intro = '') { openModal(title, `${intro ? `<p class="muted">${esc(intro)}</p>` : ''}<form id="modal-form" class="form-grid">${fields}${formError}<div class="form-actions">${button('Cancel', () => modal.close(), 'ghost')}<button class="btn" type="submit">${esc(submit)}</button></div></form>`); bindForm('modal-form', task); }
async function openNocEditor() {
  if (state.user.role !== 'STUDENT') return;
  const userId = state.user.id; if (!state.contacts.length) { const contacts = await api.contacts(); if (state.user?.id !== userId) return; state.contacts = contacts; }
  modalForm('Start an application', field('Application type', 'type', REQUEST_TYPES[0], { options: REQUEST_TYPES }) + field('Reason for your request', 'reason', '', { area: true, required: true, max: 2000, placeholder: 'Explain what you need and any relevant dates.' }) + field('Send to a teacher (optional)', 'recipient_id', '', { options: staffOptions(), help: 'Leave this on all available reviewers to use the shared staff queue.' }), 'Submit application', async values => { await api.createRequest(values); modal.close(); notify('Your application has been submitted.'); await go('nocs', false); }, 'Your request and its reason stay within the permitted student and staff accounts.');
}
function openNoc(item) {
  openModal(item.type, `${badge(item.status)}<div class="detail-block"><div class="eyebrow">Submitted by</div><p>${esc(item.student_name)} · ${esc(date(item.submitted_at))}</p></div><div class="detail-block"><div class="eyebrow">Reason</div><p class="pre">${esc(item.reason)}</p></div>${item.decision_note ? `<div class="detail-block"><div class="eyebrow">Decision note</div><p class="pre">${esc(item.decision_note)}</p></div>` : ''}<div class="detail-block"><div class="eyebrow">Reviewer</div><p>${item.recipient_id ? esc(contactName(item.recipient_id)) : 'Shared staff queue'}</p></div><div class="head-actions">${button('Private remarks', () => openRemarks('NOC', item), 'secondary', 'chat')}${item.student_id === state.user.id ? button('Sharing & public preview', () => openSharing('NOC', item), 'ghost', 'link') : ''}</div>${staff() && item.status === 'PENDING' ? `<div class="detail-block"><form id="decision-form" class="form-grid">${field('Decision', 'status', 'APPROVED', { options: [['APPROVED', 'Approve application'], ['REJECTED', 'Reject application']] })}${field('Decision note', 'note', '', { area: true, max: 2000, help: 'A reason is required when rejecting an application.' })}${formError}<button type="submit" class="btn">Save decision</button></form></div>` : ''}`);
  bindForm('decision-form', async values => { if (values.status === 'REJECTED' && !values.note.trim()) throw new Error('Please explain why this application is being rejected.'); await api.decideRequest(item.id, values.status, values.note); modal.close(); notify('Your decision has been saved.'); await go('nocs', false); });
}

function projectCard(item) { const files = state.attachments.filter(f => f.project_id === item.id); return `<article class="card"><div class="card-top"><div class="card-icon">${icon('portfolio')}</div><span class="badge">${esc(item.kind)}</span></div><h3>${esc(item.title)}</h3><p class="muted pre">${esc(excerpt(item.description) || 'A portfolio entry waiting for its story.')}</p><div class="meta">${icon('file')}${files.length} supporting ${files.length === 1 ? 'file' : 'files'}</div><div class="meta">${icon('user')}${item.recipient_id ? `Shared with ${esc(contactName(item.recipient_id))}` : 'Owner & administrators'}</div><div class="card-actions">${button('Open entry', () => openProject(item), 'secondary small', 'arrow')}${item.student_id === state.user.id ? button('Edit', () => openProjectEditor(item), 'ghost small') : ''}</div></article>`; }
async function portfolioPage(version, id) {
  const [projects, attachments, contacts] = await Promise.all([api.listProjects(), api.listAttachments(), api.contacts()]); if (!fresh(version, id)) return; Object.assign(state, { projects, attachments, contacts });
  main(head(staff() ? 'Work with a story.' : 'My portfolio', staff() ? 'Explore student entries shared with your account and offer private feedback.' : 'Collect your projects, milestones and the evidence behind them.', (!staff() ? button('Add an entry', () => openProjectEditor(), '', 'plus') : '') + refreshButton()) + `<div class="info">${staff() ? 'These are private entries shared with you. Community publications are available in Discover.' : 'An entry stays between you and administrators until you select a teacher or explicitly publish a preview.'}</div><div class="section-title"><h2>${projects.length} ${projects.length === 1 ? 'entry' : 'entries'}</h2></div>` + (projects.length ? `<div class="grid">${projects.map(projectCard).join('')}</div>` : empty('Make your work visible.', staff() ? 'Student entries shared with you will appear here.' : 'Add your first project, certificate, achievement or experience.', 'portfolio', !staff() ? button('Create my first entry', () => openProjectEditor(), 'secondary', 'plus') : '')) + (attachments.some(f => !f.project_id) ? `<div class="section-title"><h2>Individual documents</h2></div><div class="card">${attachments.filter(f => !f.project_id).map(f => fileRow(f, f.student_id === state.user.id)).join('')}</div>` : ''));
}
async function openProjectEditor(original = null) {
  if (state.user.role !== 'STUDENT') return; const userId = state.user.id; if (!state.contacts.length) { const contacts = await api.contacts(); if (state.user?.id !== userId) return; state.contacts = contacts; }
  let saved = original, pendingFiles = [];
  const item = original || {};
  const fields = field('Entry title', 'title', item.title, { required: true, max: 150 }) + field('Category', 'kind', item.kind || 'Project', { options: PROJECT_KINDS }) + field('Your story', 'description', item.description, { area: true, max: 4000, placeholder: 'What did you build, learn or achieve?' }) + field('Project / website link (optional)', 'link', item.link, { type: 'url', max: 500, placeholder: 'https://' }) + field('Share privately with a teacher (optional)', 'recipient_id', item.recipient_id || '', { options: staffOptions('Only me & administrators'), help: 'Choosing a teacher shares this entry and its supporting files with them.' }) + '<label class="field" for="project-files">Supporting files<input id="project-files" name="files" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt"><small>Choose multiple PDFs, images or text files. Maximum 25 MB per file.</small></label><p id="upload-feedback" class="info" hidden></p>';
  modalForm(original ? 'Edit portfolio entry' : 'Add a portfolio entry', fields, original ? 'Save changes' : 'Create entry', async (values, form) => {
    const data = { title: values.title, kind: values.kind, description: values.description, link: values.link, recipient_id: values.recipient_id };
    saved = saved ? await api.updateProject(saved.id, data) : await api.createProject(data);
    const failed = [], errors = [];
    for (const file of pendingFiles) { try { await api.uploadAttachment(saved.id, file); } catch (error) { failed.push(file); errors.push(`${file.name}: ${error.message}`); } }
    pendingFiles = failed;
    if (failed.length) { const feedback = form.querySelector('#upload-feedback'); feedback.hidden = false; feedback.textContent = `Entry saved. ${failed.length} file(s) still need uploading. Press Save again to retry those files, or close to keep the saved entry.`; form.querySelector('[type=submit]').dataset.nextLabel = 'Save and retry files'; throw new Error(errors.join('\n')); }
    modal.close(); notify('Your portfolio entry has been saved.'); await go('portfolio', false);
  });
  document.querySelector('#project-files').addEventListener('change', event => { pendingFiles = Array.from(event.target.files); });
}
function fileRow(file, editable = false) {
  return `<div class="file">${icon('file')}<div class="grow break"><strong>${esc(file.title || file.file_name)}</strong><small>${esc(file.file_name)}</small></div>${iconButton('Download ' + file.file_name, node => perform(node, () => downloadFile(file)), 'download')}${editable ? textButton('Edit', () => editAttachment(file)) : ''}</div>`;
}
async function downloadFile(file) {
  const blob = await api.attachmentBlob(file), name = String(file.file_name || 'supporting-file').replace(/[\\/]/g, '_');
  await saveBlob(blob, name);
}
async function saveBlob(blob, name) {
  // The Android host owns user-visible file saving; authentication remains inside the web API.
  if (window.CertiflowNative?.saveFile) {
    const base64 = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(blob); });
    window.CertiflowNative.saveFile(name, blob.type || 'application/octet-stream', base64); notify('Choose where to save your file.');
  } else {
    const url = URL.createObjectURL(blob), anchor = document.createElement('a'); anchor.href = url; anchor.download = name; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
function openProject(item) {
  const own = item.student_id === state.user.id, files = state.attachments.filter(f => f.project_id === item.id);
  openModal(item.title, `<span class="badge">${esc(item.kind)}</span><div class="detail-block"><p class="pre">${esc(item.description || 'No description added.')}</p>${item.link ? `<div class="mt">${linkButton(item.link, 'Visit project')}</div>` : ''}</div><div class="detail-block"><div class="eyebrow">Private sharing</div><p>${item.recipient_id ? esc(contactName(item.recipient_id)) : 'Owner and administrators only'}</p></div><div class="section-title"><h3>Supporting files</h3><span class="badge neutral">${files.length}</span></div>${files.length ? files.map(f => fileRow(f, own)).join('') : '<p class="muted">No files added yet.</p>'}<div class="head-actions">${button('Private remarks', () => openRemarks('PROJECT', item), 'secondary', 'chat')}${own ? button('Sharing & public preview', () => openSharing('PROJECT', item), 'ghost', 'link') + button('Edit entry / add files', () => openProjectEditor(item), 'ghost') + button('Delete entry', () => confirmDeleteProject(item), 'danger') : ''}`);
}
function confirmDeleteProject(item) { modalForm('Delete this entry?', '<p class="muted">This removes the portfolio entry, its attachments and sharing access. This cannot be undone.</p>', 'Delete entry', async () => { await api.deleteProject(item.id); modal.close(); notify('Portfolio entry removed.'); await go('portfolio', false); }); }
function editAttachment(item) { modalForm('Edit supporting file', field('Display title', 'title', item.title, { required: true, max: 150 }) + `<div>${button('Remove this file', () => modalForm('Remove supporting file?', `<p class="muted">Remove ${esc(item.file_name)} from this portfolio?</p>`, 'Remove file', async () => { await api.deleteAttachment(item); modal.close(); notify('File removed.'); await go('portfolio', false); }), 'danger small')}</div>`, 'Save title', async values => { await api.renameAttachment(item.id, values.title); modal.close(); notify('File title updated.'); await go('portfolio', false); }); }

async function openRemarks(kind, source) {
  if (state.user.role === 'VIEWER') return;
  const ownerId = state.user.id; const version = openModal('Private remarks', loading('Opening private feedback…'));
  let rows = [], offset = 0, more = false, draft = '';
  const draw = () => {
    if (version !== modalVersion || !modal.open || ownerId !== state.user?.id) return;
    modal.querySelector('.modal-body').innerHTML = `<div class="info">Only the addressed student, the authorized sender and administrators can read these remarks. They are excluded from public previews.</div><div class="between mt"><h3>${esc(source.title || source.type)}</h3>${textButton('Refresh', async node => perform(node, async () => { const next = await api.remarks(kind, source.id); if (version !== modalVersion) return; rows = next; offset = next.length; more = next.length === 50; draw(); }))}</div><div class="remarks mt">${rows.length ? rows.map(r => `<article class="remark"><div class="between"><strong>${esc(r.author_name)}</strong><time>${esc(date(r.created_at))}</time></div><p class="pre">${esc(r.body)}</p></article>`).join('') : '<p class="muted">No private remarks yet.</p>'}</div>${more ? `<div class="mt">${button('Load earlier remarks', async node => perform(node, async () => { const next = await api.remarks(kind, source.id, offset); if (version !== modalVersion) return; rows.push(...next); offset += next.length; more = next.length === 50; draw(); }), 'ghost wide')}</div>` : ''}${staff() ? `<form id="remark-form" class="form-grid mt">${field('Write a private remark', 'body', '', { area: true, required: true, max: 2000, help: 'This feedback does not approve or reject an application.' })}${formError}<button class="btn" type="submit">Send private remark</button></form>` : ''}`;
    const remarkInput = modal.querySelector('#remark-form [name=body]'); if (remarkInput) { remarkInput.value = draft; remarkInput.addEventListener('input', () => { draft = remarkInput.value; }); }
    bindForm('remark-form', async values => { const remark = await api.addRemark(kind, source.id, values.body); if (version !== modalVersion || ownerId !== state.user?.id) return; rows.unshift(remark); offset++; if (draft === values.body) draft = ''; draw(); notify('Private remark sent.'); });
  };
  try { rows = await api.remarks(kind, source.id); offset = rows.length; more = rows.length === 50; draw(); } catch (error) { if (version === modalVersion) modal.querySelector('.modal-body').innerHTML = `<p class="info error" role="alert">${esc(error.message)}</p>${button('Try again', () => openRemarks(kind, source), 'secondary mt')}`; }
}

async function openSharing(kind, source) {
  const userId = state.user.id, version = openModal('Sharing & public preview', loading('Checking your publication…'));
  try {
    const existing = await api.ownShare(kind, source.id); if (version !== modalVersion || state.user?.id !== userId) return;
    const files = kind === 'PROJECT' ? state.attachments.filter(f => f.project_id === source.id) : [];
    const selected = new Set((existing?.files || []).map(f => f.id));
    // A public preview is its own allowlist. Never copy private reasons, descriptions or remarks here.
    const fields = `<div class="info">Choose exactly what others can see. Private reasons, staff notes, remarks, email and institution ID are never included.</div>` + field('Public title', 'title', existing?.title || source.title || source.type, { required: true, max: 150 }) + field('Public display name', 'display_name', existing?.display_name || state.user.full_name, { required: true, max: 120 }) + field('Public summary', 'summary', existing?.summary || '', { area: true, max: 2000, help: 'Write a summary you are comfortable sharing. Nothing private is copied automatically.' }) + field('Public web link (optional)', 'link', existing?.link || '', { type: 'url', max: 500, placeholder: 'https://' }) + field('Who can view this preview?', 'audience', existing?.audience || 'COMMUNITY', { options: [['COMMUNITY', 'Signed-in Certiflow community'], ['LINK', 'Anyone with the public web link'], ['BOTH', 'Community and public web link']] }) + (files.length ? `<div><strong>Supporting files to publish</strong><p class="tiny muted">Only select files that are safe to share with this audience.</p>${files.map(f => check(f.title || f.file_name, 'file_' + f.id, selected.has(f.id))).join('')}</div>` : '') + (existing ? `<div class="info">Currently published: ${esc(existing.audience)}${['LINK', 'BOTH'].includes(existing.audience) ? `<div class="head-actions">${button('Copy public link', () => copyText(api.publicUrl(existing)), 'ghost small', 'link')}${linkButton(api.publicUrl(existing), 'Open preview')}</div>` : ''}</div>${button('Make private / revoke sharing', () => modalForm('Make this item private?', '<p>Its publication and public link will stop working. Downloaded copies cannot be recalled.</p>', 'Make private', async () => { await api.unpublishShare(kind, source.id); modal.close(); notify('Sharing has been revoked.'); }), 'danger')}` : '');
    modalForm('Sharing & public preview', fields, existing ? 'Update publication' : 'Publish this preview', async (values, form) => {
      const file_ids = files.filter(f => form.elements.namedItem('file_' + f.id)?.checked).map(f => f.id);
      const item = await api.publishShare(kind, source.id, { title: values.title, display_name: values.display_name, summary: values.summary, link: values.link, audience: values.audience, file_ids });
      openModal('Your preview is published.', `<div class="card-icon">${icon('check')}</div><h3 class="mt">${esc(item.title)}</h3><p class="muted mt">${item.audience === 'COMMUNITY' ? 'Signed-in Certiflow members can discover this preview.' : 'Anyone with your public link can view this preview without an account.'}</p><div class="head-actions">${['LINK', 'BOTH'].includes(item.audience) ? button('Copy public link', () => copyText(api.publicUrl(item)), '', 'link') + linkButton(api.publicUrl(item), 'Open preview') : ''}${button('Done', () => modal.close(), 'secondary')}</div>`); notify('Publication saved.');
    });
  } catch (error) { if (version === modalVersion) modal.querySelector('.modal-body').innerHTML = `<p class="info error">${esc(error.message)}</p>${button('Try again', () => openSharing(kind, source), 'secondary mt')}`; }
}
async function copyText(text) { try { await navigator.clipboard.writeText(text); notify('Link copied. You can share it with others.'); } catch { openModal('Your shareable link', `<p class="muted">Press and hold the link to copy it.</p><input readonly aria-label="Public link" value="${esc(text)}">${linkButton(text)}`); modal.querySelector('input').select(); } }

const studentDiscovery = createStudentDiscovery({ api, esc, field, check, button, icon, main, head, empty, loading, fresh, openModal, modalForm, linkButton, openPublication, closeModal: () => modal.close(), modalVersion: () => modalVersion });
function discoveryTabs() {
  return `<div class="discovery-tabs" aria-label="Discovery sections">${button('Students', () => { state.discoveryTab = 'students'; go('discover', false); }, state.discoveryTab === 'work' ? 'secondary' : '', 'people')}${button('Shared work', () => { state.discoveryTab = 'work'; go('discover', false); }, state.discoveryTab === 'work' ? '' : 'secondary', 'portfolio')}</div>`;
}
async function discoverPage(version, id) {
  if (state.discoveryTab === 'work') return sharedWorkPage(version, id);
  return studentDiscovery.render(version, id, discoveryTabs());
}
async function sharedWorkPage(version, id) {
  const shares = await api.community(); if (!fresh(version, id)) return; state.shares = shares;
  main(head('Good work deserves a spotlight.', 'Explore projects, milestones and NOC previews students choose to share.', refreshButton() + (state.user.role !== 'STUDENT' ? button('Manage my previous shares', managePreviousShares, 'ghost small', 'shield') : '')) + discoveryTabs() + `<label class="search">${icon('search')}<input id="discover-search" type="search" placeholder="Search work, people or categories" aria-label="Search shared work"></label><div id="shared-list"></div>`);
  const draw = query => { const rows = state.shares.filter(item => [item.title, item.summary, item.display_name, item.category].some(v => String(v || '').toLowerCase().includes(query.toLowerCase()))); document.querySelector('#shared-list').innerHTML = rows.length ? `<div class="grid">${rows.map(item => `<article class="card"><div class="card-top"><div class="card-icon ${item.source_kind === 'NOC' ? 'gold' : ''}">${icon(item.source_kind === 'NOC' ? 'file' : 'portfolio')}</div><span class="badge neutral">${esc(item.category || item.source_kind)}</span></div><h3>${esc(item.title)}</h3><p class="muted pre">${esc(excerpt(item.summary) || 'Open this publication to explore the shared work.')}</p><div class="meta">${icon('user')}${esc(item.display_name)}</div>${item.source_kind === 'NOC' ? `<div class="mt-small">${badge(item.status)}</div>` : ''}<div class="card-actions">${button('Explore work', () => openPublication(item), 'secondary small', 'arrow')}</div></article>`).join('')}</div>` : empty(query ? 'No matching work yet.' : 'The next great idea could be yours.', query ? 'Try another name, topic or category.' : 'Student previews appear here only after their owners choose to publish them.', 'discover'); };
  draw(''); document.querySelector('#discover-search').addEventListener('input', event => draw(event.target.value));
}
function openPublication(item) { openModal(item.title, `<span class="badge">${esc(item.category || item.source_kind)}</span><div class="meta mt">${icon('user')}Shared by ${esc(item.display_name)}</div><div class="detail-block"><p class="pre">${esc(item.summary || 'No public summary added.')}</p></div>${item.source_kind === 'NOC' ? `<div class="mt">${badge(item.status)}</div>` : ''}<p class="tiny muted mt">${item.source_kind === 'NOC' ? 'Application status comes from the original request. Private reasons and remarks are excluded.' : 'The student supplied this work and display name. Publication does not verify achievements.'}</p><div class="head-actions">${linkButton(item.link)}${['LINK', 'BOTH'].includes(item.audience) ? button('Copy public link', () => copyText(api.publicUrl(item)), 'ghost small', 'link') : ''}</div>${item.files?.length ? `<div class="section-title"><h3>Shared supporting files</h3></div>${item.files.map(f => fileRow(f)).join('')}` : ''}`); }

async function managePreviousShares() {
  const userId = state.user.id, version = openModal('Manage my previous shares', loading('Checking your shared work…'));
  try {
    const [projects, requests] = await Promise.all([api.listProjects(), api.listRequests()]);
    const sources = [...projects.filter(p => p.student_id === userId).map(p => ({ kind: 'PROJECT', source: p })), ...requests.filter(r => r.student_id === userId).map(r => ({ kind: 'NOC', source: r }))];
    const publications = [];
    for (const item of sources) { if (version !== modalVersion || state.user?.id !== userId) return; const publication = await api.ownShare(item.kind, item.source.id); if (publication) publications.push({ ...item, publication }); }
    if (version !== modalVersion || state.user?.id !== userId) return;
    modal.querySelector('.modal-body').innerHTML = `<div class="info">Changing roles never takes away your ability to revoke a previous publication.</div><div class="stack mt">${publications.length ? publications.map(({ kind, source, publication }) => `<article class="card"><span class="badge neutral">${esc(publication.audience)}</span><h3 class="mt">${esc(publication.title)}</h3><p class="muted tiny">${esc(kind === 'NOC' ? source.type : source.kind)}</p><div class="card-actions">${button('Make private', () => modalForm('Revoke this publication?', '<p>Its public preview and link will stop working. Copies already downloaded cannot be recalled.</p>', 'Make private', async () => { await api.unpublishShare(kind, source.id); notify('Sharing revoked.'); await managePreviousShares(); }), 'danger small')}</div></article>`).join('') : empty('No previous publications.', 'You have no active shares from earlier student work.', 'shield')}</div>`;
  } catch (error) { if (version === modalVersion) modal.querySelector('.modal-body').innerHTML = `<p class="info error">${esc(error.message)}</p>${button('Try again', managePreviousShares, 'secondary mt')}`; }
}

async function profilePage(version, id) {
  const user = await api.currentProfile(); if (!fresh(version, id)) return; state.user = user;
  const checks = [['full_name', 'Name'], ['department', 'Department'], ['programme', 'Programme'], ['bio', 'Biography'], ['skills', 'Skills']];
  main(head('A little more you.', 'Tell your story and keep your account details up to date.') + `<section class="grid"><article class="card"><div class="profile-banner"><div class="avatar">${esc(initials(user.full_name))}</div><div class="grow"><h2>${esc(user.full_name)}</h2><span class="badge">${esc(roleName(user.role))}</span></div></div><p class="break">${esc(user.email)}</p><div class="meta">${icon('check')}Verified sign-in email</div><div class="mt-small">${user.identity_verified ? '<span class="badge">Institutional identity verified</span>' : '<span class="badge neutral">Profile details are self-reported</span>'}</div><div class="between mt"><strong>Profile details</strong><span class="muted">${completion()}% complete</span></div><progress class="progress mt-small" max="100" value="${completion()}" aria-label="Profile completeness ${completion()} percent"></progress><div class="profile-checks">${checks.map(([key, title]) => `<span class="${user[key]?.trim() ? 'done' : ''}">${user[key]?.trim() ? '✓ ' : '+ '}${title}</span>`).join('')}</div><p class="tiny muted mt">Completion counts filled details. It does not verify achievements or grant staff access.</p></article><article class="card"><div class="card-icon gold">${icon('shield')}</div><h3 class="mt">Your account, protected.</h3><p class="muted mt-small">Your role and verified email are managed securely. Profile edits cannot change your permissions.</p><p class="tiny muted mt">Changing identity details clears previous identity verification. An administrator can verify your details against institutional records.</p>${button('Change password', () => modalForm('Reset your password', '<p class="muted">You will be signed out so you can request a recovery code and choose a new password.</p>', 'Continue to password reset', async () => { const email = state.user.email; clearPrivateState(); await api.logout(); renderAuth('recover', email); }), 'ghost mt', 'shield')}</article></section><section class="card mt"><h2>Edit your profile</h2><form id="profile-form" class="form-grid two mt">${field('Full name', 'full_name', user.full_name, { required: true, max: 120, autocomplete: 'name' })}${field(user.role === 'VIEWER' ? 'Organisation (optional)' : 'Department', 'department', user.department, { required: user.role !== 'VIEWER', max: 120 })}${field('Student / staff ID (optional)', 'student_number', user.student_number, { max: 80 })}${field(user.role === 'VIEWER' ? 'Professional interests' : 'Programme / teaching area', 'programme', user.programme, { max: 120 })}${field('About you', 'bio', user.bio, { area: true, max: 1000, full: true, placeholder: 'A few lines about your interests, experience and goals.' })}${field('Skills & interests', 'skills', user.skills, { max: 300, full: true, placeholder: 'Design, research, Java, public speaking…' })}${field('Website (optional)', 'website', user.website, { type: 'url', max: 500, full: true, placeholder: 'https://' })}${formError}<div class="form-actions full"><button type="submit" class="btn">Save profile</button></div></form></section>`);
  if (user.role === 'STUDENT') {
    document.querySelector('#profile-form .form-actions').insertAdjacentHTML('beforebegin', `<div class="discovery-profile full"><h3>Student discovery</h3><p class="tiny muted mt-small">Your name, department, programme, skills, bio, website, academic details and community work can appear to signed-in members when you enable discovery.</p><div class="form-grid two mt">${field('CGPA out of 10 (optional)', 'cgpa', user.cgpa ?? '', { type: 'number', step: '0.01', numberMin: 0, numberMax: 10, help: 'Self-reported, up to two decimal places.' })}${field('Graduation year (optional)', 'graduation_year', user.graduation_year ?? '', { type: 'number', numberMin: 2000, numberMax: 2100 })}</div>${check('Show my profile in student discovery', 'discovery_enabled', !!user.discovery_enabled)}</div>`);
  }
  bindForm('profile-form', async values => {
    if (user.role === 'STUDENT') values.discovery_enabled = !!values.discovery_enabled;
    const saved = await api.updateProfile(values); if (!fresh(version, id)) return; state.user = saved; notify('Your profile has been updated.'); await go('profile', false);
  });
}
async function peoplePage(version, id) {
  const people = await api.listProfiles();
  if (!fresh(version, id)) return;
  state.profiles = people;
  let filters = studentDiscovery.defaults();
  main(head('Student roster', 'Student details visible to your staff account.', refreshButton()) +
    `<div class="discovery-search"><button id="roster-filters" class="btn secondary" type="button">${icon('settings')}<span>Filters</span></button><label class="search">${icon('search')}<input id="people-search" type="search" placeholder="Name, skill or programme" aria-label="Search students"></label></div><div id="people-list"></div>`);
  const search = document.querySelector('#people-search');
  const includes = (value, term) => String(value || '').toLowerCase().includes(String(term || '').trim().toLowerCase());
  function draw() {
    const rows = people.filter(student => {
      if (student.role !== 'STUDENT') return false;
      if (!includes([student.full_name, student.department, student.programme, student.skills, student.bio].join(' '), search.value)) return false;
      if (!includes(student.department, filters.department_filter) || !includes(student.programme, filters.programme_filter) || !includes(student.skills, filters.skill_filter)) return false;
      if (filters.verified_only && !student.identity_verified) return false;
      if (filters.graduation_year_filter && Number(student.graduation_year) !== Number(filters.graduation_year_filter)) return false;
      if (filters.minimum_cgpa !== '' && (student.cgpa == null || Number(student.cgpa) <= Number(filters.minimum_cgpa))) return false;
      return filters.maximum_cgpa === '' || (student.cgpa != null && Number(student.cgpa) <= Number(filters.maximum_cgpa));
    });
    rows.sort((a, b) => {
      if (filters.sort_by.startsWith('cgpa_')) {
        if ((a.cgpa == null) !== (b.cgpa == null)) return a.cgpa == null ? 1 : -1;
        const score = Number(a.cgpa) - Number(b.cgpa);
        if (score) return filters.sort_by === 'cgpa_desc' ? -score : score;
      }
      if (filters.sort_by === 'recent') return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      return a.full_name.localeCompare(b.full_name);
    });
    document.querySelector('#people-list').innerHTML = rows.length ? `<div class="grid">${rows.map(p => `<article class="card"><div class="row"><div class="avatar">${esc(initials(p.full_name))}</div><div class="grow"><h3>${esc(p.full_name)}</h3><p class="muted">${esc(p.department || 'Department not added')}</p></div></div><p class="muted mt pre">${esc(excerpt(p.bio) || p.programme || 'This student has not added a biography.')}</p><div class="card-actions">${button('View profile', () => openPerson(p), 'secondary small', 'user')}${button('Message', () => openChat({ contact_id: p.id, full_name: p.full_name, role: p.role, department: p.department, can_send: true }), 'ghost small', 'chat')}</div></article>`).join('')}</div>` : empty('No matching students.', 'Try a different name or department.', 'people');
  }
  document.querySelector('#roster-filters').addEventListener('click', () => studentDiscovery.filterForm(filters, next => {
    filters = next;
    const count = Object.entries(next).filter(([key, value]) => key !== 'sort_by' && value !== '' && value !== false).length;
    document.querySelector('#roster-filters span').textContent = count ? `Filters (${count})` : 'Filters';
    draw();
  }, false));
  search.addEventListener('input', draw);
  draw();
}
function openPerson(person) { openModal(person.full_name, `<div class="profile-banner"><div class="avatar">${esc(initials(person.full_name))}</div><div>${badge(roleName(person.role))}<p class="muted mt-small">${esc(person.department)}</p></div></div>${person.identity_verified ? '<span class="badge">Institutional identity verified</span>' : '<span class="badge neutral">Self-reported profile details</span>'}${[['Programme / interests', person.programme], ['Biography', person.bio], ['Skills', person.skills], ['CGPA (self-reported)', person.cgpa == null ? '' : Number(person.cgpa).toFixed(2) + ' / 10'], ['Graduation year', person.graduation_year], ['Institution ID', person.student_number || 'Not provided'], ['Verified email', person.email]].map(([name, value]) => `<div class="detail-block"><div class="eyebrow">${esc(name)}</div><p class="pre">${esc(value || 'Not added')}</p></div>`).join('')}${linkButton(person.website, 'Visit website')}`); }
async function accountsPage(version, id) {
  const [people, capabilities] = await Promise.all([api.listProfiles(), api.capabilities().catch(() => null)]); if (!fresh(version, id)) return;
  state.profiles = people; state.canManageAdmins = capabilities?.can_manage_admins === true; state.capabilitiesLoaded = capabilities !== null;
  main(head('The right access, for the right people.', 'Manage verified accounts without leaving Certiflow.', refreshButton()) + `<div class="info ${capabilities === null ? 'warning' : ''}">${capabilities === null ? 'Administrator capabilities could not be checked. Refresh before managing administrator access.' : state.canManageAdmins ? 'Your founding administrator account can appoint or remove other administrators. You cannot change your own access.' : 'You can manage Student, Recruiter / Viewer and Teacher access. Only the founding administrator can appoint or remove administrators.'}</div><label class="search mt">${icon('search')}<input id="accounts-search" type="search" placeholder="Search name or email" aria-label="Search accounts"></label><div id="accounts-list"></div>`);
  const draw = query => { const rows = people.filter(p => [p.full_name, p.email, p.role].some(v => String(v || '').toLowerCase().includes(query.toLowerCase()))); document.querySelector('#accounts-list').innerHTML = rows.length ? `<div class="grid">${rows.map(p => `<article class="card"><div class="row"><div class="avatar">${esc(initials(p.full_name))}</div><div class="grow"><h3>${esc(p.full_name)}${p.id === id ? ' (you)' : ''}</h3><p class="muted tiny break">${esc(p.email)}</p></div></div><div class="row wrap mt">${badge(roleName(p.role))}<span class="badge neutral">${p.identity_verified ? 'Identity verified' : 'Self-reported details'}</span></div><div class="card-actions">${p.id !== id && (p.role !== 'ADMIN' || state.canManageAdmins) ? button('Manage access', () => openRoleEditor(p), 'secondary small', 'shield') : ''}${button('View profile', () => openPerson(p), 'ghost small')}${!p.identity_verified ? button('Verify identity', () => confirmIdentity(p), 'ghost small', 'check') : ''}</div></article>`).join('')}</div>` : empty('No matching accounts.', 'Search using a different name or email.', 'people'); };
  draw(''); document.querySelector('#accounts-search').addEventListener('input', event => draw(event.target.value));
}
function openRoleEditor(person) {
  const roles = ['STUDENT', 'VIEWER', 'TEACHER', ...(state.canManageAdmins ? ['ADMIN'] : [])];
  modalForm('Change account access', `<div class="info"><strong>${esc(person.full_name)}</strong><br>${esc(person.email)}<br>Current access: ${esc(roleName(person.role))}</div>` + field('New access', 'role', person.role, { options: roles.map(r => [r, roleName(r)]) }) + check('I have checked this person’s institutional role and intend to change their access.', 'confirmed'), 'Update account access', async values => { if (!values.confirmed) throw new Error('Confirm that you have checked this person’s role.'); await api.setRole(person.id, values.role); modal.close(); notify('Account access updated.'); await go('accounts', false); });
}
function confirmIdentity(person) { modalForm('Verify institutional identity', `<p>Only verify ${esc(person.full_name)} after checking their details against your institution’s records.</p>${check('I have checked their identity and institution details.', 'confirmed')}`, 'Verify identity', async values => { if (!values.confirmed) throw new Error('Please confirm that you checked the institutional records.'); await api.verifyIdentity(person.id); modal.close(); notify('Identity verification recorded.'); await go('accounts', false); }); }

async function reportsPage(version, id) {
  const requests = await api.listRequests(); if (!fresh(version, id)) return; state.requests = requests;
  main(head('A clearer view of progress.', 'Filter applications visible to your account and export a report.', refreshButton()) + `<section class="card"><form id="report-form" class="form-grid two">${field('Status', 'status', 'ALL', { options: [['ALL', 'All statuses'], ['PENDING', 'Pending'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected']] })}${field('Application type', 'type', 'ALL', { options: [['ALL', 'All application types'], ...REQUEST_TYPES] })}${field('Submitted from (optional)', 'from', '', { type: 'date' })}${field('Submitted through (optional)', 'through', '', { type: 'date' })}${formError}<div class="form-actions full"><button class="btn" type="submit">Apply filters</button></div></form></section><section id="report-results"></section>`);
  const draw = rows => { document.querySelector('#report-results').innerHTML = `<section class="stats"><div class="stat">${icon('file')}<strong>${rows.length}</strong><span>Matching applications</span></div><div class="stat">${icon('clock')}<strong>${rows.filter(r => r.status === 'PENDING').length}</strong><span>Pending</span></div><div class="stat">${icon('check')}<strong>${rows.filter(r => r.status === 'APPROVED').length}</strong><span>Approved</span></div></section>${button('Export these results (CSV)', node => perform(node, async () => {
    // Neutralize spreadsheet formula prefixes before exporting user-provided text.
    const cell = value => { let text = String(value ?? ''); if (/^[\s]*[=+@\-]/.test(text)) text = "'" + text; return '"' + text.replaceAll('"', '""') + '"'; };
    const columns = ['Request ID', 'Student', 'Application type', 'Status', 'Submitted', 'Decided', 'Decision note'];
    const csv = '\ufeff' + [columns, ...rows.map(r => [r.id, r.student_name, r.type, r.status, r.submitted_at, r.decided_at || '', r.decision_note || ''])].map(row => row.map(cell).join(',')).join('\r\n');
    await saveBlob(new Blob([csv], { type: 'text/csv' }), 'Certiflow-applications-' + new Date().toISOString().slice(0, 10) + '.csv');
  }), 'secondary', 'download')}<div class="section-title"><h2>Report results</h2></div>${rows.length ? `<div class="grid">${rows.map(nocCard).join('')}</div>` : empty('No applications match.', 'Change the filters or date range and try again.', 'file')}`; };
  draw(requests);
  bindForm('report-form', async values => { if (values.from && values.through && values.from > values.through) throw new Error('The start date must be before the end date.'); draw(requests.filter(r => (values.status === 'ALL' || r.status === values.status) && (values.type === 'ALL' || r.type === values.type) && (!values.from || r.submitted_at.slice(0, 10) >= values.from) && (!values.through || r.submitted_at.slice(0, 10) <= values.through))); });
}

async function messagesPage(version, id) {
  const [inbox, contacts] = await Promise.all([api.inbox(), api.contacts()]); if (!fresh(version, id)) return; state.inbox = inbox; state.contacts = contacts;
  main(head('Stay in the conversation.', 'Your campus conversations, past and present.', button('New conversation', newConversation, '', 'plus') + refreshButton()) + `<label class="search">${icon('search')}<input id="inbox-search" type="search" placeholder="Search conversations" aria-label="Search conversations"></label><div id="inbox-list"></div>`);
  const draw = query => { const rows = inbox.filter(c => [c.full_name, c.department, c.last_message].some(v => String(v || '').toLowerCase().includes(query.toLowerCase()))); document.querySelector('#inbox-list').innerHTML = rows.length ? `<div class="chat-list">${rows.map(c => `<button class="conversation" ${action(() => openChat(c))}><span class="avatar">${esc(initials(c.full_name))}</span><span class="grow"><span class="between"><strong>${esc(c.full_name)}</strong><time>${esc(date(c.last_sent_at))}</time></span><span class="preview">${state.settings.previews === false ? esc(roleName(c.role)) + ' conversation' : esc(excerpt(c.last_message, 100))}</span><span class="tiny muted">${esc(roleName(c.role))}${!c.can_send ? ' · History only' : ''}</span></span>${c.unread_count ? `<span class="unread">${Number(c.unread_count)}</span>` : ''}</button>`).join('')}</div>` : empty(query ? 'No matching conversations.' : 'Say hello.', query ? 'Try searching a different name.' : 'Start a conversation with an eligible campus contact. Your messages are visible only to the participants.', 'chat', button('Start a conversation', newConversation, 'secondary', 'plus')); };
  draw(''); document.querySelector('#inbox-search').addEventListener('input', event => draw(event.target.value));
}
async function newConversation() {
  const version = openModal('New conversation', loading('Finding your contacts…')), userId = state.user.id;
  try {
    const contacts = await api.contacts(); if (version !== modalVersion || state.user?.id !== userId) return; state.contacts = contacts;
    modal.querySelector('.modal-body').innerHTML = '<label class="search">' + icon('search') + '<input id="contact-search" type="search" placeholder="Find a campus contact" aria-label="Search contacts"></label><p class="tiny muted">Students and viewers can contact staff. Staff can contact verified accounts.</p><div id="contact-list" class="stack mt"></div>';
    const draw = query => { const matches = contacts.filter(c => c.id !== userId && (staff() || ['TEACHER', 'ADMIN'].includes(c.role)) && [c.full_name, c.department].some(v => String(v || '').toLowerCase().includes(query.toLowerCase()))); document.querySelector('#contact-list').innerHTML = matches.length ? matches.map(c => `<button class="conversation" ${action(() => openChat({ contact_id: c.id, full_name: c.full_name, role: c.role, department: c.department, can_send: true }))}><span class="avatar">${esc(initials(c.full_name))}</span><span class="grow"><strong>${esc(c.full_name)}</strong><span class="preview">${esc(roleName(c.role))}${c.department ? ' · ' + esc(c.department) : ''}</span></span>${icon('arrow')}</button>`).join('') : '<p class="muted">No available contacts match this search.</p>'; };
    draw(''); document.querySelector('#contact-search').addEventListener('input', event => draw(event.target.value));
  } catch (error) { if (version === modalVersion) modal.querySelector('.modal-body').innerHTML = `<p class="info error">${esc(error.message)}</p>${button('Try again', newConversation, 'secondary mt')}`; }
}
async function openChat(contact) {
  clearInterval(pollTimer); const version = openModal(contact.full_name, loading('Opening your conversation…')), userId = state.user.id;
  const chat = { contact, messages: [], version, userId, more: false, polling: false, editing: null }; state.chat = chat;
  const valid = () => state.chat === chat && modal.open && version === modalVersion && state.user?.id === userId;
  const merge = rows => { const byId = new Map(chat.messages.map(m => [m.id, m])); rows.forEach(m => byId.set(m.id, m)); chat.messages = [...byId.values()].sort((a, b) => a.sent_at.localeCompare(b.sent_at) || a.id.localeCompare(b.id)); };
  const setStatus = text => { const node = document.querySelector('#chat-status'); if (valid() && node) node.textContent = text; };
  const drawMessages = follow => {
    if (!valid()) return; const thread = document.querySelector('#thread'), oldHeight = thread.scrollHeight, oldTop = thread.scrollTop;
    thread.innerHTML = chat.messages.length ? chat.messages.map(message => `<article class="bubble ${message.sender_id === userId ? 'mine' : ''}"><p class="pre">${esc(message.body)}</p><div class="message-meta"><time>${esc(date(message.sent_at))} · ${esc(time(message.sent_at))}</time>${message.edited_at ? '<span>edited</span>' : ''}${message.sender_id === userId && contact.can_send ? `<button type="button" class="edit" ${action(() => editInComposer(message))}>Edit</button>` : ''}</div></article>`).join('') : '<p class="tiny muted">No messages yet. Start the conversation below.</p>';
    if (follow && state.settings.autoFollow !== false) thread.scrollTop = thread.scrollHeight; else thread.scrollTop = oldTop + Math.max(0, thread.scrollHeight - oldHeight);
    const older = document.querySelector('#load-older'); if (older) older.hidden = !chat.more;
  };
  const cancelEdit = () => { chat.editing = null; const textarea = document.querySelector('#chat-body'); textarea.value = state.drafts.get(contact.contact_id) || ''; document.querySelector('#chat-editing').innerHTML = ''; };
  const editInComposer = message => { chat.editing = message; const textarea = document.querySelector('#chat-body'); if (!textarea) return; textarea.value = message.body; textarea.focus(); document.querySelector('#chat-editing').innerHTML = `<div class="between info"><span>Editing your message</span>${textButton('Cancel edit', cancelEdit)}</div>`; };
  const refresh = async () => {
    if (!valid() || chat.polling || document.hidden) return; chat.polling = true;
    try { const rows = await api.messages(contact.contact_id); if (!valid()) return; const thread = document.querySelector('#thread'); const nearBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80; merge(rows); drawMessages(nearBottom); await api.markRead(contact.contact_id); setStatus('Up to date · updates every 8 seconds'); }
    catch (error) { setStatus(error.message || 'Could not refresh. Your draft is safe here.'); }
    finally { chat.polling = false; }
  };
  try {
    chat.messages = await api.messages(contact.contact_id); chat.more = chat.messages.length === 50; if (!valid()) return;
    modal.querySelector('.modal-body').innerHTML = `<div class="${state.settings.largeText ? 'chat-large' : ''} ${state.settings.compact ? 'chat-compact' : ''}"><div class="between"><span class="badge neutral">${esc(roleName(contact.role))}</span>${textButton('Refresh', refresh)}</div><p class="tiny muted mt-small">Only you and ${esc(contact.full_name)} can read this conversation.</p><button id="load-older" class="btn ghost small wide mt" type="button">Load older messages</button><div id="thread" class="thread" role="log" aria-label="Conversation history"></div><div id="chat-editing"></div>${contact.can_send ? `<form id="chat-form"><div class="composer"><label class="grow"><span class="sr-only">Your message</span><textarea id="chat-body" name="body" placeholder="Write a message…" maxlength="4000" required rows="2">${esc(state.drafts.get(contact.contact_id) || '')}</textarea></label><button class="btn" type="submit" aria-label="Send message">${icon('send')}</button></div>${formError}</form>` : '<div class="info">This conversation is now read-only because account access has changed. Your previous messages remain available.</div>'}<div id="chat-status" class="chat-status" role="status">Up to date · updates every 8 seconds</div></div>`;
    drawMessages(true);
    document.querySelector('#load-older').addEventListener('click', event => perform(event.currentTarget, async () => { const thread = document.querySelector('#thread'), height = thread.scrollHeight, top = thread.scrollTop; const rows = await api.messages(contact.contact_id, chat.messages[0]?.id); if (!valid()) return; merge(rows); chat.more = rows.length === 50; drawMessages(false); thread.scrollTop = top + thread.scrollHeight - height; }, document.querySelector('#chat-status')));
    const textarea = document.querySelector('#chat-body');
    if (textarea) {
      textarea.addEventListener('input', () => { if (!chat.editing) state.drafts.set(contact.contact_id, textarea.value); });
      textarea.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && (event.ctrlKey || (state.settings.enterToSend && !event.shiftKey))) { event.preventDefault(); document.querySelector('#chat-form').requestSubmit(); } });
      bindForm('chat-form', async values => {
        const original = chat.editing;
        const saved = original ? await api.editMessage(original, values.body) : await api.sendMessage(contact.contact_id, values.body);
        if (!valid()) return; merge([saved]);
        // A slow send must not erase text the user has already started typing next.
        if (chat.editing === original && textarea.value === values.body) { chat.editing = null; document.querySelector('#chat-editing').innerHTML = ''; if (!original) state.drafts.delete(contact.contact_id); textarea.value = original ? state.drafts.get(contact.contact_id) || '' : ''; }
        drawMessages(true); setStatus(original ? 'Message edited.' : 'Message sent.');
      });
    }
    await api.markRead(contact.contact_id).catch(() => {}); if (valid()) pollTimer = setInterval(refresh, 8000);
  } catch (error) { if (valid()) modal.querySelector('.modal-body').innerHTML = `<p class="info error" role="alert">${esc(error.message)}</p>${button('Try again', () => openChat(contact), 'secondary mt')}`; }
}

function settingsPage() {
  const settings = state.settings;
  main(head('Make yourself at home.', 'Small preferences that make Certiflow feel like your space.') + `<div class="grid"><section class="card"><div class="card-icon gold">${icon('settings')}</div><h2 class="mt">Appearance</h2><p class="muted mt-small">Choose a palette for every page.</p><form id="appearance-form" class="form-grid mt">${field('Colour palette', 'palette', settings.palette || 'forest', { options: [['forest', 'Forest · calm & academic'], ['plum', 'Plum · warm & creative'], ['teal', 'Teal · fresh & focused'], ['terracotta', 'Terracotta · earthy & bright']] })}${check('Dark appearance', 'dark', !!settings.dark)}<button class="btn" type="submit">Save appearance</button></form></section><section class="card"><div class="card-icon">${icon('chat')}</div><h2 class="mt">Chat preferences</h2><p class="muted mt-small">Saved on this device for your account.</p><form id="chat-settings-form" class="mt">${check('Show message previews in the inbox', 'previews', settings.previews !== false)}${check('Follow new messages automatically', 'autoFollow', settings.autoFollow !== false)}${check('Larger message text', 'largeText', !!settings.largeText)}${check('Compact message spacing', 'compact', !!settings.compact)}${check('Enter sends a message', 'enterToSend', !!settings.enterToSend)}<p class="tiny muted">Shift+Enter adds a new line. Ctrl+Enter always sends.</p><button class="btn mt" type="submit">Save chat preferences</button></form></section></div><div class="info mt">Passwords, session tokens, private documents and unsent messages are not saved in browser storage. An internet connection is required.</div>`);
  if (updates) { document.querySelector('#main').insertAdjacentHTML('beforeend', '<section id="update-settings" class="card mt" aria-label="App updates"></section>'); updates.settings(); }
  bindForm('appearance-form', async values => { state.settings.palette = values.palette; state.settings.dark = !!values.dark; saveSettings(); notify('Your appearance has been updated.'); });
  bindForm('chat-settings-form', async values => { for (const key of ['previews', 'autoFollow', 'largeText', 'compact', 'enterToSend']) state.settings[key] = !!values[key]; saveSettings(); notify('Chat preferences saved.'); });
}

// The desktop and Android clients use the same server accounts; role selection never happens here.
async function enterWorkspace(profile) {
  state.user = profile; state.settings = readSettings(profile.id); applyAppearance(); state.history = [];
  state.discoveryTab = 'students'; await go(profile.role === 'VIEWER' ? 'discover' : 'home', false);
}
async function startSession() {
  if (!api.hasSavedSession) { renderAuth('login'); return; }
  root.innerHTML = loading('Opening your saved account…');
  try {
    const profile = await api.restoreSession();
    if (profile) await enterWorkspace(profile); else renderAuth('login');
  } catch (error) {
    renderAuth('login');
    if (api.hasSavedSession) document.querySelector('#auth-extra').insertAdjacentHTML('afterbegin', `<p class="info">${esc(error.message)}</p>${button('Retry saved sign-in', startSession, 'secondary')}`);
    else notify(error.message);
  }
}
const updates = startUpdates();
startSession();
