import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// All backend traffic is intercepted. Fixtures are never sent to Supabase.
const moduleName = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(moduleName ? (moduleName.includes(':') ? pathToFileURL(moduleName).href : moduleName) : 'playwright');
const webRoot = fileURLToPath(new URL('../web/', import.meta.url));
const screenshotRoot = fileURLToPath(new URL('../build/screenshots/', import.meta.url));
const BACKEND = 'https://eudohdwwzaqotjxiehqe.supabase.co';
const ids = { self: '11111111-1111-4111-8111-111111111111', teacher: '22222222-2222-4222-8222-222222222222',
  student: '33333333-3333-4333-8333-333333333333', project: '44444444-4444-4444-8444-444444444444',
  request: '55555555-5555-4555-8555-555555555555', message: '66666666-6666-4666-8666-666666666666',
  received: '77777777-7777-4777-8777-777777777777', share: '88888888-8888-4888-8888-888888888888' };
const timestamp = '2026-11-01T12:00:00Z';
let browser;
let server;
let origin;

before(async () => {
  server = http.createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const file = resolve(webRoot, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (!file.startsWith(webRoot.endsWith(sep) ? webRoot : `${webRoot}${sep}`)) throw new Error('Invalid path');
      const content = await readFile(file);
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
      res.writeHead(200, { 'Content-Type': `${types[extname(file)] || 'application/octet-stream'}`, 'Cache-Control': 'no-store' });
      res.end(content);
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  await mkdir(screenshotRoot, { recursive: true });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });

function profile(role, overrides = {}) {
  return { id: ids.self, full_name: 'Local Account', email: 'account@example.invalid', role,
    department: 'Computing', student_number: '', programme: '', bio: '', skills: '', website: '', identity_verified: false,
    cgpa: null, graduation_year: null, discovery_enabled: false, ...overrides };
}

async function fixture(t, { role = 'STUDENT', founder = false, width = 390, malicious = false, capabilitiesFail = false,
  nativeSession = false, savedSession = null, updateState = null } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
  // Native bridges are synchronous JavaScript interfaces. Keep test credentials in
  // the bridge fixture, never browser storage, and never contact a real updater.
  await context.addInitScript(({ nativeSession, savedSession, updateState }) => {
    window.__bridge = { saved: savedSession, saves: [], clears: 0, updateCalls: [] };
    if (nativeSession) window.CertiflowSession = {
      loadSession: () => window.__bridge.saved ? JSON.stringify(window.__bridge.saved) : '',
      saveSession: value => { window.__bridge.saved = JSON.parse(value); window.__bridge.saves.push(window.__bridge.saved); return true; },
      clearSession: () => { window.__bridge.saved = null; window.__bridge.clears++; return true; }
    };
    if (updateState) window.CertiflowUpdates = {
      state: () => JSON.stringify(updateState),
      check: manual => window.__bridge.updateCalls.push(['check', manual]),
      download: () => window.__bridge.updateCalls.push(['download']),
      install: () => window.__bridge.updateCalls.push(['install'])
    };
  }, { nativeSession, savedSession, updateState });
  const page = await context.newPage();
  const calls = [];
  const errors = [];
  const forbiddenNetwork = [];
  const unmockedEndpoints = [];
  let account = profile(role);
  const ownerId = ['TEACHER', 'ADMIN'].includes(role) ? ids.student : ids.self;
  const teacher = profile('TEACHER', { id: ids.teacher, full_name: 'Local Teacher', email: 'teacher@example.invalid' });
  const student = profile('STUDENT', { id: ids.student, full_name: 'Local Student', email: 'student@example.invalid' });
  const discoveryStudents = [
    { id: ids.student, full_name: 'Asha Research', department: 'Computing', programme: 'BSc', skills: 'Java, research', bio: 'Building useful tools.', website: '', cgpa: 9.4, graduation_year: 2027, identity_verified: true, shared_count: 1 },
    { id: ids.project, full_name: 'Boundary Student', department: 'Computing', programme: 'BSc', skills: 'Java', bio: '', website: '', cgpa: 9, graduation_year: 2027, identity_verified: true, shared_count: 1 },
    { id: ids.request, full_name: 'No Grade Student', department: 'Computing', programme: 'BSc', skills: 'Java', bio: '', website: '', cgpa: null, graduation_year: 2027, identity_verified: false, shared_count: 0 },
    { id: ids.message, full_name: 'Zara Designer', department: 'Design', programme: 'BA', skills: 'Illustration', bio: '', website: '', cgpa: 9.7, graduation_year: 2028, identity_verified: false, shared_count: 0 }
  ];
  const communityShare = { id: ids.share, token: ids.share, source_kind: 'PROJECT', title: 'Community project', summary: 'Owner-approved summary', display_name: 'Public author', link: '', audience: 'BOTH', category: 'Project', status: '', published_at: timestamp, files: [] };
  let projects = [{ id: ids.project, student_id: ownerId, title: malicious ? '<img src=x onerror="window.__xss=1">' : 'Research notebook',
    kind: 'Project', description: 'Private project description', link: '', recipient_id: ids.teacher, created_at: timestamp }];
  let requests = [{ id: ids.request, student_id: ownerId, student_name: 'Local Student', type: 'Internship',
    reason: 'PRIVATE NOC REASON', status: 'PENDING', submitted_at: timestamp, decided_at: null, decision_note: '', recipient_id: ids.teacher }];
  const attachments = [];
  let messages = [{ id: ids.message, sender_id: ids.self, recipient_id: ids.teacher, body: 'My earlier message', sent_at: timestamp, edited_at: null, read_at: timestamp },
    { id: ids.received, sender_id: ids.teacher, recipient_id: ids.self, body: 'Teacher response', sent_at: '2026-11-01T12:01:00Z', edited_at: null, read_at: null }];
  const result = { page, context, calls, errors, forbiddenNetwork, get account() { return account; } };
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== BACKEND) { forbiddenNetwork.push(req.url()); return route.abort(); }
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let body = null;
    try { body = req.postDataJSON(); } catch { /* Binary uploads are tested separately in API contracts. */ }
    calls.push({ method: req.method(), path: url.pathname, query: url.searchParams, body });
    const reply = (value, status = 200) => route.fulfill({ status, headers, body: value === null ? '' : JSON.stringify(value) });
    const endpoint = url.pathname;
    if (endpoint === '/auth/v1/token') return reply({ access_token: 'fixture-access', refresh_token: 'fixture-refresh', expires_in: 3600, user: { id: ids.self, email_confirmed_at: timestamp } });
    if (endpoint.startsWith('/auth/v1/')) return reply({});
    if (endpoint === '/rest/v1/profiles') {
      if (req.method() === 'PATCH') { account = { ...account, ...body }; return reply([account]); }
      return reply(url.searchParams.has('id') ? [account] : (['TEACHER', 'ADMIN'].includes(role) ? [account, teacher, student] : [account]));
    }
    if (endpoint.endsWith('/rpc/contact_directory')) return reply(['TEACHER', 'ADMIN'].includes(role) ? [teacher, student] : [teacher]);
    if (endpoint.endsWith('/rpc/account_capabilities')) return capabilitiesFail ? reply({ message: 'Temporarily unavailable' }, 503) : reply({ can_manage_admins: founder });
    if (endpoint.endsWith('/rpc/set_account_role')) { const target = body.target_id === ids.teacher ? teacher : student; target.role = body.new_role; return reply(target); }
    if (endpoint === '/rest/v1/portfolio_projects') {
      if (req.method() === 'POST') { const saved = { ...projects[0], ...body, id: crypto.randomUUID(), student_id: ids.self }; projects.unshift(saved); return reply([saved]); }
      if (req.method() === 'PATCH') { projects[0] = { ...projects[0], ...body }; return reply([projects[0]]); }
      return reply(role === 'VIEWER' ? [] : projects);
    }
    if (endpoint === '/rest/v1/portfolios') {
      if (req.method() === 'POST') { const saved = { ...body, id: crypto.randomUUID(), student_id: ids.self, added_at: timestamp }; attachments.push(saved); return reply([saved]); }
      return reply(attachments);
    }
    if (endpoint.startsWith('/storage/v1/object/portfolios/')) return reply({ Key: endpoint.split('/portfolios/')[1] });
    if (endpoint === '/rest/v1/requests') {
      if (req.method() === 'POST') { const saved = { ...requests[0], ...body, id: crypto.randomUUID(), student_id: ids.self }; requests.unshift(saved); return reply([saved]); }
      return reply(role === 'VIEWER' ? [] : requests);
    }
    if (endpoint.endsWith('/rpc/decide_request')) {
      requests[0] = { ...requests[0], status: body.decision, decision_note: body.note, decided_at: timestamp };
      return reply(requests[0]);
    }
    if (endpoint === '/rest/v1/private_remarks') return reply([{ id: ids.share, student_id: ownerId, author_id: ids.teacher, author_name: 'Local Teacher', body: 'PRIVATE REMARK', created_at: timestamp }]);
    if (endpoint.endsWith('/rpc/get_own_share')) return reply(null);
    if (endpoint.endsWith('/rpc/publish_share')) return reply({ id: ids.share, token: ids.share, title: body.public_title, display_name: body.public_author, summary: body.public_summary, source_kind: body.source_kind, audience: body.audience, files: [] });
    if (endpoint.endsWith('/rpc/community_shares')) return reply([communityShare]);
    if (endpoint.endsWith('/rpc/search_students')) {
      const contains = (value, filter) => !filter || String(value || '').toLowerCase().includes(filter.trim().toLowerCase());
      const rows = discoveryStudents.filter(row => contains([row.full_name, row.department, row.programme, row.skills].join(' '), body.search_text)
        && (body.minimum_cgpa == null || row.cgpa != null && row.cgpa > body.minimum_cgpa)
        && (body.maximum_cgpa == null || row.cgpa != null && row.cgpa <= body.maximum_cgpa)
        && contains(row.department, body.department_filter) && contains(row.programme, body.programme_filter)
        && contains(row.skills, body.skill_filter) && (body.graduation_year_filter == null || row.graduation_year === body.graduation_year_filter)
        && (!body.verified_only || row.identity_verified) && (!body.has_shared_work || row.shared_count > 0));
      rows.sort((a, b) => body.sort_by === 'cgpa_desc' ? (b.cgpa ?? -1) - (a.cgpa ?? -1)
        : body.sort_by === 'cgpa_asc' ? (a.cgpa ?? 11) - (b.cgpa ?? 11) : a.full_name.localeCompare(b.full_name));
      return reply({ students: rows.slice(body.page_offset, body.page_offset + body.page_size), total: rows.length });
    }
    if (endpoint.endsWith('/rpc/student_shared_work')) return reply({ shares: body.student_id === ids.student ? [communityShare] : [], total: body.student_id === ids.student ? 1 : 0 });
    if (endpoint.endsWith('/rpc/chat_inbox')) return reply([{ contact_id: ids.teacher, full_name: teacher.full_name, role: 'TEACHER', department: teacher.department, last_message: 'Teacher response', last_sent_at: timestamp, unread_count: 1, can_send: true }]);
    if (endpoint.endsWith('/rpc/chat_history')) return reply(body.before_id ? [] : messages.slice().reverse());
    if (endpoint.endsWith('/rpc/mark_messages_read')) return reply(null);
    if (endpoint.endsWith('/rpc/edit_message')) { const edited = messages.find(item => item.id === body.message_id); Object.assign(edited, { body: body.new_body, edited_at: timestamp }); return reply(edited); }
    if (endpoint === '/rest/v1/messages' && req.method() === 'POST') { const saved = { id: crypto.randomUUID(), sender_id: ids.self, recipient_id: body.recipient_id, body: body.body, sent_at: timestamp, edited_at: null, read_at: null }; messages.push(saved); return reply([saved]); }
    unmockedEndpoints.push(`${req.method()} ${endpoint}`);
    return reply({ message: `Unmocked endpoint: ${req.method()} ${endpoint}` }, 500);
  });
  t.after(async () => {
    try {
      assert.deepEqual(forbiddenNetwork, [], 'Tests must never contact unmocked external services');
      assert.deepEqual(unmockedEndpoints, [], 'Fixture must cover every requested API contract');
      assert.deepEqual(errors, [], 'Application must not emit uncaught JavaScript errors');
    } finally { await context.close(); }
  });
  await page.goto(origin);
  return result;
}

async function assertFits(page) {
  const dimensions = await page.evaluate(() => ({ width: innerWidth, body: document.body.scrollWidth, root: document.documentElement.scrollWidth }));
  assert.ok(dimensions.body <= dimensions.width + 1 && dimensions.root <= dimensions.width + 1,
    `Horizontal overflow: ${JSON.stringify(dimensions)}`);
}

async function login(page) {
  await page.locator('#auth-form [name=email]').fill('account@example.invalid');
  await page.locator('#auth-form [name=password]').fill('local-test-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('#main h1').waitFor();
  assert.equal(await page.getByText('We couldn’t load this page.', { exact: true }).count(), 0);
}
async function menu(page, name) {
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.locator('.drawer').getByRole('button', { name, exact: true }).click();
  await page.locator('#main h1').waitFor();
}

test('signup without an institution ID immediately opens verification and supports resend', async t => {
  const f = await fixture(t);
  await f.page.getByRole('button', { name: 'Create an account', exact: true }).click();
  assert.deepEqual(await f.page.locator('[name=account_type] option').evaluateAll(nodes => nodes.map(node => node.value)), ['STUDENT', 'VIEWER']);
  await f.page.locator('[name=full_name]').fill('Local Student');
  await f.page.locator('[name=email]').fill('new-student@example.invalid');
  await f.page.locator('[name=department]').fill('Computer science');
  await f.page.locator('[name=password]').fill('safe-local-password');
  await f.page.getByRole('button', { name: 'Create account', exact: true }).click();
  await f.page.getByRole('heading', { name: 'Check your inbox.', exact: true }).waitFor();
  assert.equal(await f.page.locator('[name=email]').inputValue(), 'new-student@example.invalid');
  const signup = f.calls.find(call => call.path === '/auth/v1/signup');
  assert.equal(signup.body.data.student_number, '');
  assert.equal(signup.body.data.account_type, 'STUDENT');
  await f.page.getByRole('button', { name: 'Send a new code', exact: true }).click();
  await f.page.getByText('A new verification code has been requested.', { exact: false }).waitFor();
  assert.equal(f.calls.filter(call => call.path === '/auth/v1/resend').length, 1);
  await f.page.locator('[name=code]').fill('123456');
  await f.page.getByRole('button', { name: 'Verify email', exact: true }).click();
  await f.page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  assert.equal(f.calls.find(call => call.path === '/auth/v1/verify').body.type, 'signup');
  await assertFits(f.page);
});

for (const role of ['STUDENT', 'VIEWER', 'TEACHER', 'ADMIN']) {
  test(`${role} navigation uses the server role and places profile last`, async t => {
    const f = await fixture(t, { role });
    await login(f.page);
    await f.page.getByRole('button', { name: 'Open menu', exact: true }).click();
    const labels = await f.page.locator('.drawer button').allTextContents();
    assert.ok(labels.includes('My profile'));
    assert.deepEqual(labels.slice(-2), ['My profile', 'Sign out']);
    assert.equal(labels.includes('Accounts & access'), role === 'ADMIN');
    assert.equal(labels.includes('NOC reviews'), ['TEACHER', 'ADMIN'].includes(role));
    assert.equal(labels.includes('My applications'), role === 'STUDENT');
    assert.equal(labels.includes('My portfolio'), role === 'STUDENT');
    assert.equal(labels.includes('Student portfolios'), ['TEACHER', 'ADMIN'].includes(role));
    await f.page.locator('.drawer').getByRole('button', { name: 'My profile', exact: true }).click();
    await f.page.locator('#main [name=full_name]').waitFor();
    assert.equal(await f.page.locator('#main [name=role], #main [name=email], #main [name=identity_verified]').count(), 0);
    await assertFits(f.page);
  });
}

test('student submits a real typed application addressed to the selected teacher', async t => {
  const f = await fixture(t);
  await login(f.page);
  await menu(f.page, 'My applications');
  await f.page.getByRole('button', { name: 'New application', exact: true }).click();
  await f.page.locator('#modal [name=type]').selectOption('Scholarship');
  await f.page.locator('#modal [name=reason]').fill('Scholarship application for the coming term.');
  await f.page.locator('#modal [name=recipient_id]').selectOption(ids.teacher);
  await f.page.getByRole('button', { name: 'Submit application', exact: true }).click();
  await f.page.getByRole('heading', { name: 'Scholarship', exact: true }).waitFor();
  const call = f.calls.find(call => call.method === 'POST' && call.path === '/rest/v1/requests');
  assert.deepEqual(call.body, { type: 'Scholarship', reason: 'Scholarship application for the coming term.', recipient_id: ids.teacher });
  await assertFits(f.page);
});

test('teacher must provide a rejection reason and saves through the decision RPC', async t => {
  const f = await fixture(t, { role: 'TEACHER' });
  await login(f.page);
  await menu(f.page, 'NOC reviews');
  await f.page.getByRole('button', { name: 'Review application', exact: true }).first().click();
  await f.page.locator('#modal [name=status]').selectOption('REJECTED');
  await f.page.getByRole('button', { name: 'Save decision', exact: true }).click();
  await f.page.getByRole('alert').filter({ hasText: 'Please explain' }).waitFor();
  assert.equal(f.calls.filter(call => call.path.endsWith('/rpc/decide_request')).length, 0);
  await f.page.locator('#modal [name=note]').fill('Please attach the missing institution letter.');
  await f.page.getByRole('button', { name: 'Save decision', exact: true }).click();
  await f.page.locator('#modal').waitFor({ state: 'hidden' });
  assert.deepEqual(f.calls.find(call => call.path.endsWith('/rpc/decide_request')).body,
    { request_id: ids.request, decision: 'REJECTED', note: 'Please attach the missing institution letter.' });
});

test('student creates a portfolio entry with multiple files and can reopen it', async t => {
  const f = await fixture(t);
  await login(f.page);
  await menu(f.page, 'My portfolio');
  await f.page.getByRole('button', { name: 'Add an entry', exact: true }).click();
  await f.page.locator('#modal [name=title]').fill('Mobile science notebook');
  await f.page.locator('#modal [name=description]').fill('Experiments and the results I collected.');
  await f.page.locator('#modal [name=recipient_id]').selectOption(ids.teacher);
  await f.page.locator('#project-files').setInputFiles([
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Local fixture notes') },
    { name: 'results.txt', mimeType: 'text/plain', buffer: Buffer.from('Local fixture results') }
  ]);
  await f.page.getByRole('button', { name: 'Create entry', exact: true }).click();
  const card = f.page.locator('article').filter({ has: f.page.getByRole('heading', { name: 'Mobile science notebook', exact: true }) });
  await card.waitFor();
  assert.match(await card.textContent(), /2 supporting files/);
  const created = f.calls.find(call => call.path === '/rest/v1/portfolio_projects' && call.method === 'POST');
  assert.equal(created.body.recipient_id, ids.teacher);
  assert.equal(Object.hasOwn(created.body, 'student_id'), false);
  assert.equal(f.calls.filter(call => call.path === '/rest/v1/portfolios' && call.method === 'POST').length, 2);
  await card.getByRole('button', { name: 'Open entry', exact: true }).click();
  await f.page.getByRole('dialog').getByText('notes.txt', { exact: true }).first().waitFor();
  assert.equal(await f.page.getByRole('dialog').getByRole('button', { name: 'Download results.txt', exact: true }).count(), 1);
  await assertFits(f.page);
});

test('nested private remarks and public preview dialogs retain privacy and finish loading', async t => {
  const f = await fixture(t);
  await login(f.page);
  await menu(f.page, 'My applications');
  await f.page.getByRole('button', { name: 'View application', exact: true }).first().click();
  await f.page.getByRole('button', { name: 'Private remarks', exact: true }).click();
  await f.page.getByRole('dialog').getByText('PRIVATE REMARK', { exact: true }).waitFor();
  assert.equal(await f.page.getByRole('button', { name: 'Send private remark', exact: true }).count(), 0);
  await f.page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await f.page.getByRole('button', { name: 'View application', exact: true }).first().click();
  await f.page.getByRole('button', { name: 'Sharing & public preview', exact: true }).click();
  await f.page.locator('#modal [name=summary]').waitFor();
  assert.equal(await f.page.locator('#modal [name=summary]').inputValue(), '');
  const privateText = await f.page.getByRole('dialog').textContent();
  assert.equal(privateText.includes('PRIVATE NOC REASON'), false);
  assert.equal(privateText.includes('PRIVATE REMARK'), false);
  assert.equal(f.calls.filter(call => call.path.endsWith('/rpc/publish_share')).length, 0, 'Opening sharing never publishes automatically');
  await f.page.locator('#modal [name=summary]').fill('An owner-reviewed summary.');
  await f.page.locator('#modal [name=audience]').selectOption('BOTH');
  await f.page.getByRole('button', { name: 'Publish this preview', exact: true }).click();
  await f.page.getByRole('heading', { name: 'Your preview is published.', exact: true }).waitFor();
  const sent = f.calls.find(call => call.path.endsWith('/rpc/publish_share')).body;
  assert.deepEqual(Object.keys(sent).sort(), ['audience', 'file_ids', 'public_author', 'public_link', 'public_summary', 'public_title', 'source_id', 'source_kind']);
  assert.equal(sent.public_summary, 'An owner-reviewed summary.');
  assert.deepEqual(sent.file_ids, []);
});

test('user-supplied HTML remains text in portfolio cards and dialogs', async t => {
  const f = await fixture(t, { malicious: true });
  await login(f.page);
  await menu(f.page, 'My portfolio');
  await f.page.getByRole('heading', { name: '<img src=x onerror="window.__xss=1">', exact: true }).waitFor();
  assert.equal(await f.page.locator('#main img[onerror]').count(), 0);
  assert.equal(await f.page.evaluate(() => window.__xss), undefined);
  await f.page.getByRole('button', { name: 'Open entry', exact: true }).first().click();
  assert.equal(await f.page.locator('#modal img[onerror]').count(), 0);
  await assertFits(f.page);
});

test('profile edits save real fields without changing email or account privileges', async t => {
  const f = await fixture(t);
  await login(f.page);
  await menu(f.page, 'My profile');
  await f.page.locator('#profile-form [name=full_name]').fill('Updated Local Name');
  await f.page.locator('#profile-form [name=bio]').fill('Learning environmental science.');
  await f.page.locator('#profile-form [name=skills]').fill('Research, analysis');
  await f.page.locator('#profile-form [name=programme]').fill('BSc');
  await f.page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await f.page.getByRole('heading', { name: 'Updated Local Name', exact: true }).waitFor();
  const sent = f.calls.find(call => call.path === '/rest/v1/profiles' && call.method === 'PATCH').body;
  assert.equal(sent.bio, 'Learning environmental science.');
  assert.deepEqual(Object.keys(sent).sort(), ['bio', 'cgpa', 'department', 'discovery_enabled', 'full_name', 'graduation_year', 'programme', 'skills', 'student_number', 'website']);
  assert.equal(sent.cgpa, null);
  assert.equal(sent.graduation_year, null);
  assert.equal(sent.discovery_enabled, false);
  assert.equal(f.account.role, 'STUDENT');
  assert.equal(f.account.email, 'account@example.invalid');
  await f.page.getByRole('progressbar', { name: 'Profile completeness 100 percent', exact: true }).waitFor();
});

for (const variant of [{ founder: true }, { founder: false }, { founder: true, capabilitiesFail: true }]) {
  test(`administrator choices respect founder capability (${JSON.stringify(variant)})`, async t => {
    const f = await fixture(t, { role: 'ADMIN', ...variant });
    await login(f.page);
    await menu(f.page, 'Accounts & access');
    const ownCard = f.page.locator('article').filter({ has: f.page.getByRole('heading', { name: 'Local Account (you)', exact: true }) });
    assert.equal(await ownCard.getByRole('button', { name: 'Manage access', exact: true }).count(), 0);
    const teacherCard = f.page.locator('article').filter({ has: f.page.getByRole('heading', { name: 'Local Teacher', exact: true }) });
    await teacherCard.getByRole('button', { name: 'Manage access', exact: true }).click();
    const roles = await f.page.locator('#modal [name=role] option').evaluateAll(options => options.map(option => option.value));
    assert.equal(roles.includes('ADMIN'), variant.founder && !variant.capabilitiesFail);
    if (variant.founder && !variant.capabilitiesFail) {
      await f.page.locator('#modal [name=role]').selectOption('ADMIN');
      await f.page.getByRole('button', { name: 'Update account access', exact: true }).click();
      await f.page.getByRole('alert').filter({ hasText: 'Confirm' }).waitFor();
      assert.equal(f.calls.filter(call => call.path.endsWith('/rpc/set_account_role')).length, 0);
      await f.page.locator('#modal [name=confirmed]').check();
      await f.page.getByRole('button', { name: 'Update account access', exact: true }).click();
      await f.page.locator('#modal').waitFor({ state: 'hidden' });
      assert.deepEqual(f.calls.find(call => call.path.endsWith('/rpc/set_account_role')).body, { target_id: ids.teacher, new_role: 'ADMIN' });
    }
    await assertFits(f.page);
  });
}

test('chat loads old messages, edits only own messages, preserves a draft and clears private UI at logout', async t => {
  const f = await fixture(t);
  await login(f.page);
  await menu(f.page, 'Messages');
  await f.page.locator('.conversation').filter({ hasText: 'Local Teacher' }).click();
  await f.page.locator('#thread').getByText('My earlier message', { exact: true }).waitFor();
  await f.page.locator('#thread').getByText('Teacher response', { exact: true }).waitFor();
  assert.equal(await f.page.locator('.bubble:not(.mine) button.edit').count(), 0);
  await f.page.locator('#chat-body').fill('Unsent draft stays here');
  await f.page.locator('.bubble.mine').getByRole('button', { name: 'Edit', exact: true }).click();
  assert.equal(await f.page.locator('#chat-body').inputValue(), 'My earlier message');
  await f.page.locator('#chat-body').fill('Corrected earlier message');
  await f.page.getByRole('button', { name: 'Send message', exact: true }).click();
  await f.page.getByText('Message edited.', { exact: true }).waitFor();
  assert.equal(await f.page.locator('#chat-body').inputValue(), 'Unsent draft stays here');
  const edit = f.calls.find(call => call.path.endsWith('/rpc/edit_message'));
  assert.deepEqual(edit.body, { message_id: ids.message, new_body: 'Corrected earlier message', original_body: 'My earlier message' });
  await f.page.screenshot({ path: resolve(screenshotRoot, 'chat-390.png'), fullPage: true });
  await f.page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await f.page.locator('.conversation').filter({ hasText: 'Local Teacher' }).click();
  await f.page.locator('#chat-body').waitFor();
  assert.equal(await f.page.locator('#chat-body').inputValue(), 'Unsent draft stays here');
  await f.page.getByRole('button', { name: 'Send message', exact: true }).click();
  await f.page.getByText('Message sent.', { exact: true }).waitFor();
  const sent = f.calls.find(call => call.path === '/rest/v1/messages' && call.method === 'POST');
  assert.deepEqual(sent.body, { recipient_id: ids.teacher, body: 'Unsent draft stays here' });
  await f.page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await f.page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await f.page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await f.page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  assert.equal(await f.page.locator('#modal').textContent(), '', 'Signed-out DOM must not retain private dialog contents');
  const stored = await f.page.evaluate(() => Object.values(localStorage).join(' '));
  assert.doesNotMatch(stored, /fixture-access|fixture-refresh|Unsent draft|Corrected earlier/);
  await assertFits(f.page);
});

test('Android Back returns from account creation to sign in before leaving the app', async t => {
  const f = await fixture(t, { width: 390 });
  await f.page.getByRole('button', { name: 'Create an account', exact: true }).click();
  await f.page.getByLabel('Email address', { exact: true }).fill('back-test@example.invalid');
  assert.equal(await f.page.evaluate(() => window.certiflowBack()), true);
  await f.page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  assert.equal(await f.page.getByLabel('Email address', { exact: true }).inputValue(), 'back-test@example.invalid');
  assert.equal(await f.page.evaluate(() => window.certiflowBack()), false);
});

test('discovery combines academic filters, preserves edits and clears them without losing search', async t => {
  const f = await fixture(t, { role: 'VIEWER' });
  const page = f.page;
  await login(page);
  await page.getByRole('heading', { name: 'Discover your next connection.', exact: true }).waitFor();
  await page.getByRole('heading', { name: '4 students found', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Filter students', exact: true }).click();
  await page.getByLabel('CGPA above', { exact: false }).fill('9');
  await page.getByLabel('CGPA up to', { exact: true }).fill('9.5');
  await page.getByLabel('Department contains', { exact: true }).fill('comput');
  await page.getByLabel('Programme contains', { exact: true }).fill('bsc');
  await page.getByLabel('Skill or interest', { exact: true }).fill('java');
  await page.getByLabel('Graduation year', { exact: true }).fill('2027');
  await page.locator('#modal [name=sort_by]').selectOption('cgpa_desc');
  await page.locator('#modal [name=verified_only]').check();
  await page.locator('#modal [name=has_shared_work]').check();
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await page.getByRole('heading', { name: '1 student found', exact: true }).waitFor();
  assert.deepEqual(await page.locator('.student-result h3').allTextContents(), ['Asha Research']);
  const sent = f.calls.filter(call => call.path.endsWith('/rpc/search_students')).at(-1).body;
  assert.deepEqual(sent, { search_text: '', minimum_cgpa: 9, maximum_cgpa: 9.5, department_filter: 'comput',
    programme_filter: 'bsc', skill_filter: 'java', graduation_year_filter: 2027, verified_only: true,
    has_shared_work: true, sort_by: 'cgpa_desc', page_size: 30, page_offset: 0 });
  await page.getByRole('button', { name: 'Filter students', exact: true }).click();
  assert.equal(await page.locator('#modal [name=minimum_cgpa]').inputValue(), '9');
  assert.equal(await page.locator('#modal [name=verified_only]').isChecked(), true);
  await page.locator('#modal [name=maximum_cgpa]').fill('8');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Maximum CGPA must be greater' }).waitFor();
  assert.equal(f.calls.filter(call => call.path.endsWith('/rpc/search_students')).length, 2, 'Invalid filters stay in the form without a request');
  await page.getByRole('button', { name: 'Reset fields', exact: true }).click();
  assert.equal(await page.locator('#modal [name=minimum_cgpa]').inputValue(), '');
  assert.equal(await page.locator('#modal [name=verified_only]').isChecked(), false);
  assert.equal(await page.locator('#modal [name=sort_by]').inputValue(), 'name');
  await page.locator('#modal [name=minimum_cgpa]').fill('9');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await page.getByRole('heading', { name: '2 students found', exact: true }).waitFor();
  assert.deepEqual(await page.locator('.student-result h3').allTextContents(), ['Asha Research', 'Zara Designer']);
  await page.getByRole('searchbox', { name: 'Search students', exact: true }).fill('Boundary');
  await page.getByRole('heading', { name: '0 students found', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('heading', { name: '1 student found', exact: true }).waitFor();
  assert.equal(await page.getByRole('searchbox', { name: 'Search students', exact: true }).inputValue(), 'Boundary');
  assert.deepEqual(await page.locator('.student-result h3').allTextContents(), ['Boundary Student']);
  await assertFits(page);
});

test('discovery profiles open only shared previews and both discovery tabs remain reachable', async t => {
  const f = await fixture(t, { role: 'VIEWER' });
  const page = f.page;
  await login(page);
  const card = page.locator('.student-result').filter({ hasText: 'Asha Research' });
  await card.getByRole('button', { name: 'View profile', exact: true }).click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Community project', exact: true }).waitFor();
  assert.deepEqual(f.calls.find(call => call.path.endsWith('/rpc/student_shared_work')).body,
    { student_id: ids.student, page_size: 20, page_offset: 0 });
  assert.doesNotMatch(await page.getByRole('dialog').textContent(), /PRIVATE REMARK|PRIVATE NOC REASON|example.invalid|Institution ID/);
  await page.getByRole('button', { name: 'Explore work', exact: true }).click();
  await page.getByRole('dialog').getByText('Owner-approved summary', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByRole('button', { name: 'Shared work', exact: true }).click();
  await page.getByRole('heading', { name: 'Good work deserves a spotlight.', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Students', exact: true }).click();
  await page.getByRole('heading', { name: '4 students found', exact: true }).waitFor();
});

test('academic profile edits save numbers and explicit opt-in, then clear both back to null', async t => {
  const f = await fixture(t);
  const page = f.page;
  await login(page);
  await menu(page, 'My profile');
  assert.equal(await page.locator('[name=discovery_enabled]').isChecked(), false);
  await page.locator('[name=cgpa]').fill('9.25');
  await page.locator('[name=graduation_year]').fill('2027');
  await page.locator('[name=discovery_enabled]').check();
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await page.getByText('Your profile has been updated.', { exact: true }).waitFor();
  await page.locator('#profile-form [name=cgpa]').waitFor();
  assert.equal(f.account.cgpa, 9.25);
  assert.equal(f.account.graduation_year, 2027);
  assert.equal(f.account.discovery_enabled, true);
  await page.locator('[name=cgpa]').fill('');
  await page.locator('[name=graduation_year]').fill('');
  await page.locator('[name=discovery_enabled]').uncheck();
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#profile-form [name=cgpa]')?.value === '' && !document.querySelector('#profile-form [name=discovery_enabled]')?.checked);
  const sent = f.calls.filter(call => call.path === '/rest/v1/profiles' && call.method === 'PATCH').at(-1).body;
  assert.equal(sent.cgpa, null);
  assert.equal(sent.graduation_year, null);
  assert.equal(sent.discovery_enabled, false);
  assert.equal(Object.hasOwn(sent, 'role'), false);
});

test('native remember option stores only the renewable credential and sign-out removes it', async t => {
  const f = await fixture(t, { nativeSession: true });
  const page = f.page;
  assert.equal(await page.locator('[name=remember_device]').isChecked(), true);
  await login(page);
  const saved = await page.evaluate(() => window.__bridge.saved);
  assert.deepEqual(saved, { version: 1, project: BACKEND, subject: ids.self, refresh_token: 'fixture-refresh' });
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify({ ...localStorage })), /fixture-access|fixture-refresh|local-test-password/);
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__bridge.saved), null);
  await page.locator('[name=remember_device]').uncheck();
  await login(page);
  assert.equal(await page.evaluate(() => window.__bridge.saved), null);
});

test('saved native sign-in restores through refresh and routes by the current server role', async t => {
  const f = await fixture(t, { role: 'VIEWER', nativeSession: true,
    savedSession: { version: 1, project: BACKEND, subject: ids.self, refresh_token: 'previous-device-refresh' } });
  await f.page.getByRole('heading', { name: 'Discover your next connection.', exact: true }).waitFor();
  const token = f.calls.find(call => call.path === '/auth/v1/token');
  assert.equal(token.query.get('grant_type'), 'refresh_token');
  assert.deepEqual(token.body, { refresh_token: 'previous-device-refresh' });
  assert.equal(f.calls.some(call => call.query.get('grant_type') === 'password'), false);
  assert.equal(await f.page.evaluate(() => window.__bridge.saved.refresh_token), 'fixture-refresh');
});

test('Android update banner supports defer, download progress and install without network access', async t => {
  const current = { status: 'available', currentVersion: '1.0.0', newVersion: '1.1.0', message: 'An update is available.', progress: -1 };
  const f = await fixture(t, { updateState: current });
  const page = f.page;
  const banner = page.locator('.update-banner');
  await banner.getByRole('button', { name: 'Later', exact: true }).click();
  assert.equal(await banner.isVisible(), false);
  await page.evaluate(next => dispatchEvent(new CustomEvent('certiflow:update', { detail: next })), current);
  assert.equal(await banner.isVisible(), false, 'A deferred version stays hidden for this launch');
  const next = { ...current, newVersion: '1.2.0' };
  await page.evaluate(next => dispatchEvent(new CustomEvent('certiflow:update', { detail: next })), next);
  await banner.getByRole('button', { name: 'Download update', exact: true }).click();
  await page.evaluate(next => dispatchEvent(new CustomEvent('certiflow:update', { detail: { ...next, status: 'downloading', message: 'Downloading.', progress: 42 } })), next);
  assert.match(await banner.textContent(), /42%/);
  assert.equal(await banner.getByRole('button').count(), 0);
  await page.evaluate(next => dispatchEvent(new CustomEvent('certiflow:update', { detail: { ...next, status: 'permission', message: 'Allow Android to install this update.' } })), next);
  await banner.getByRole('button', { name: 'Install update', exact: true }).click();
  assert.deepEqual(await page.evaluate(() => window.__bridge.updateCalls), [['check', false], ['download'], ['install']]);
  await login(page);
  await menu(page, 'Appearance & chat');
  await page.evaluate(() => dispatchEvent(new CustomEvent('certiflow:update', { detail: { status: 'current', currentVersion: '1.2.0', newVersion: '', message: 'You are up to date.' } })));
  assert.equal(await banner.isVisible(), false);
  await page.locator('#update-settings').getByRole('button', { name: 'Check for updates', exact: true }).click();
  assert.deepEqual((await page.evaluate(() => window.__bridge.updateCalls)).at(-1), ['check', true]);
  await page.evaluate(() => dispatchEvent(new CustomEvent('certiflow:update', { detail: { status: 'error', currentVersion: '1.2.0', newVersion: '', message: '<img src=x onerror="window.__xss=1">' } })));
  assert.match(await page.locator('#update-settings').textContent(), /<img src=x/);
  assert.equal(await page.locator('#update-settings img').count(), 0);
  assert.equal(await page.evaluate(() => window.__xss), undefined);
  await assertFits(page);
});

for (const width of [320, 390, 768]) {
  test(`student pages and dialogs fit a ${width}px viewport`, async t => {
    const f = await fixture(t, { width });
    await assertFits(f.page);
    await f.page.screenshot({ path: resolve(screenshotRoot, `login-${width}.png`), fullPage: true });
    await login(f.page);
    await assertFits(f.page);
    await f.page.screenshot({ path: resolve(screenshotRoot, `home-${width}.png`), fullPage: true });
    for (const name of ['My applications', 'My portfolio', 'Discover', 'Messages', 'Appearance & chat', 'My profile']) {
      await menu(f.page, name);
      await assertFits(f.page);
      assert.equal(await f.page.getByText('We couldn’t load this page.', { exact: true }).count(), 0);
    }
    await f.page.screenshot({ path: resolve(screenshotRoot, `profile-${width}.png`), fullPage: true });
    await menu(f.page, 'My portfolio');
    await f.page.getByRole('button', { name: 'Add an entry', exact: true }).click();
    await assertFits(f.page);
    const bounds = await f.page.getByRole('dialog').boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, 'Dialog must stay inside the viewport');
    await f.page.screenshot({ path: resolve(screenshotRoot, `portfolio-editor-${width}.png`), fullPage: true });
  });
}
