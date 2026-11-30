import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Import the browser module directly, without a package manager or live server.
const code = await readFile(new URL('../web/api.js', import.meta.url), 'utf8');
const { createApi } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const MESSAGE = '44444444-4444-4444-8444-444444444444';
const FILE = '55555555-5555-4555-8555-555555555555';
const ORIGIN = 'https://eudohdwwzaqotjxiehqe.supabase.co';
const user = (role = 'STUDENT') => ({ id: USER, full_name: 'Local Test', role, email: 'local@example.invalid', department: 'Computing' });
const response = (value, status = 200) => new Response(value === null ? '' : JSON.stringify(value), { status });
const session = (options = {}) => ({ access_token: 'local-access', refresh_token: 'local-refresh', expires_in: 3600,
  user: { id: USER, email_confirmed_at: '2026-01-01T00:00:00Z' }, ...options });

function fixture(handler = () => [], role = 'STUDENT', options = {}) {
  const calls = [];
  const api = createApi({ ...options, fetch: async (url, init) => {
    assert.equal(new URL(url).origin, ORIGIN, 'Never send credentials to another origin');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    const path = url.slice(ORIGIN.length);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    const call = { path, ...init, body };
    calls.push(call);
    if (path === '/auth/v1/token?grant_type=password') return response(session());
    if (path === `/rest/v1/profiles?select=*&id=eq.${USER}`) return response([user(role)]);
    const value = await handler(call, calls);
    return value instanceof Response ? value : response(value);
  } });
  return { api, calls, login: () => api.login('LOCAL@example.invalid', 'local-test-password') };
}

test('login obtains server role and never persists credentials', async () => {
  const f = fixture(() => [], 'TEACHER');
  assert.equal((await f.login()).role, 'TEACHER');
  assert.equal(f.calls[0].body.email, 'local@example.invalid');
  assert.deepEqual(Object.keys(f.calls[0].body).sort(), ['email', 'password']);
  assert.equal(f.calls[1].headers.Authorization, 'Bearer local-access');
  const copy = f.api.profile; copy.role = 'ADMIN';
  assert.equal(f.api.profile.role, 'TEACHER');
  assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB/);
});

test('unverified sign-in cannot enter a workspace', async () => {
  const api = createApi({ fetch: async () => response(session({ user: { id: USER, email_confirmed_at: null } })) });
  await assert.rejects(api.login('local@example.invalid', 'password'), /Verify your email/);
  assert.equal(api.profile, null);
});

test('signup accepts only basic roles and sends only expected metadata', async () => {
  const f = fixture(() => ({}));
  const fields = { email: 'local@example.invalid', password: 'local-test-password', full_name: 'Test', department: 'Computer science', account_type: 'ADMIN' };
  await assert.rejects(f.api.signup(fields), /administrator/);
  assert.equal(f.calls.length, 0);
  await f.api.signup({ ...fields, account_type: 'VIEWER', role: 'ADMIN', identity_verified: true });
  assert.deepEqual(f.calls[0].body.data, { full_name: 'Test', department: 'Computer science', student_number: '', account_type: 'VIEWER' });
});

test('profile edits cannot patch role, email or verification', async () => {
  const f = fixture(call => [{ ...user(), ...call.body }]); await f.login();
  await f.api.updateProfile({ full_name: 'Edited', department: 'CS', role: 'ADMIN', email: 'other@example.invalid', identity_verified: true });
  const body = f.calls.at(-1).body;
  assert.equal(body.full_name, 'Edited');
  for (const key of ['role', 'email', 'identity_verified', 'id']) assert.equal(Object.hasOwn(body, key), false);
});

test('privileged operations fail client role checks without network mutations', async () => {
  const f = fixture(); await f.login(); const count = f.calls.length;
  await assert.rejects(f.api.setRole(OTHER, 'ADMIN'), /permission/);
  await assert.rejects(f.api.addRemark('NOC', PROJECT, 'private'), /permission/);
  await assert.rejects(f.api.decideRequest(PROJECT, 'APPROVED'), /permission/);
  assert.equal(f.calls.length, count);
});

test('admin grants use checked RPC, and capabilities fail closed for nonadmins', async () => {
  const f = fixture(call => call.path.includes('capabilities') ? { can_manage_admins: true } : user('ADMIN'), 'ADMIN'); await f.login();
  assert.deepEqual(await f.api.capabilities(), { can_manage_admins: true });
  await f.api.setRole(OTHER, 'ADMIN');
  assert.equal(f.calls.at(-1).path, '/rest/v1/rpc/set_account_role');
  assert.deepEqual(f.calls.at(-1).body, { target_id: OTHER, new_role: 'ADMIN' });
  await assert.rejects(f.api.setRole(USER, 'STUDENT'), /another account/);
  const student = fixture(); await student.login(); const count = student.calls.length;
  assert.deepEqual(await student.api.capabilities(), { can_manage_admins: false });
  assert.equal(student.calls.length, count);
});

test('NOC creation derives ownership from server and validates recipient id', async () => {
  const f = fixture(call => [{ id: PROJECT, ...call.body }]); await f.login();
  await f.api.createRequest({ type: 'Internship', reason: 'Placement', recipient_id: OTHER, student_id: OTHER, status: 'APPROVED' });
  assert.deepEqual(f.calls.at(-1).body, { type: 'Internship', reason: 'Placement', recipient_id: OTHER });
  await assert.rejects(f.api.createRequest({ type: 'Internship', reason: 'Test', recipient_id: 'invalid&select=*' }), /valid record/);
});

test('public sharing explicitly excludes private source data and remarks', async () => {
  const f = fixture(() => ({ id: PROJECT, token: FILE })); await f.login();
  await f.api.publishShare('PROJECT', PROJECT, { title: 'Public', summary: 'Preview', display_name: 'Student',
    audience: 'BOTH', file_ids: [FILE, FILE], reason: 'Private reason', email: 'private@example.invalid', remarks: ['Private'] });
  assert.deepEqual(f.calls.at(-1).body, { source_kind: 'PROJECT', source_id: PROJECT,
    public_title: 'Public', public_summary: 'Preview', public_author: 'Student', public_link: '', audience: 'BOTH', file_ids: [FILE] });
  await assert.rejects(f.api.publishShare('NOC', PROJECT, { title: 'NOC', display_name: 'Student', audience: 'LINK', file_ids: [FILE] }), /NOCs cannot/);
  assert.equal(f.api.publicUrl({ token: FILE }), `https://chiraag-aggarwal.github.io/Certiflow/#${FILE}`);
});

test('former students can revoke old sharing after becoming viewers', async () => {
  const f = fixture(() => ({ id: PROJECT, token: FILE }), 'VIEWER'); await f.login();
  assert.equal((await f.api.ownShare('PROJECT', PROJECT)).token, FILE);
  await f.api.unpublishShare('PROJECT', PROJECT);
  assert.equal(f.calls.at(-1).path, '/rest/v1/rpc/unpublish_share');
  assert.deepEqual(f.calls.at(-1).body, { source_kind: 'PROJECT', source_id: PROJECT });
  await assert.rejects(f.api.publishShare('PROJECT', PROJECT, {
    title: 'Cannot republish', display_name: 'Viewer', audience: 'BOTH'
  }), /permission/);
});

test('promoted student owners can manage an existing publication through checked RPC', async () => {
  const f = fixture(() => ({ id: PROJECT, token: FILE }), 'TEACHER'); await f.login();
  await f.api.publishShare('NOC', PROJECT, { title: 'Existing NOC', display_name: 'Teacher', audience: 'LINK' });
  assert.equal(f.calls.at(-1).path, '/rest/v1/rpc/publish_share');
  assert.equal(f.calls.at(-1).body.source_id, PROJECT);
});

test('community JSONB RPC uses its own ordering without table-column projection', async () => {
  const f = fixture(() => []); await f.login();
  await f.api.community();
  assert.equal(f.calls.at(-1).path, '/rest/v1/rpc/community_shares?limit=500&offset=0');
});

test('chat pages render chronologically and editing uses concurrency guard', async () => {
  const rows = [{ id: MESSAGE, sender_id: USER, body: 'newest' }, { id: FILE, sender_id: OTHER, body: 'oldest' }];
  const f = fixture(call => call.path.endsWith('chat_history') ? rows : { id: MESSAGE, ...call.body }); await f.login();
  const messages = await f.api.messages(OTHER);
  assert.equal(messages[0].body, 'oldest');
  assert.deepEqual(f.calls.at(-1).body, { other_id: OTHER, before_id: null, page_size: 50 });
  await f.api.editMessage(rows[0], 'edited');
  assert.deepEqual(f.calls.at(-1).body, { message_id: MESSAGE, new_body: 'edited', original_body: 'newest' });
  await assert.rejects(f.api.editMessage(rows[1], 'wrong'), /only your own/);
});

test('private remarks stay on their separate RPC and viewers cannot fetch them', async () => {
  const f = fixture(call => ({ id: MESSAGE, ...call.body }), 'TEACHER'); await f.login();
  await f.api.addRemark('PROJECT', PROJECT, 'Student-only feedback');
  assert.equal(f.calls.at(-1).path, '/rest/v1/rpc/add_private_remark');
  assert.deepEqual(f.calls.at(-1).body, { source_kind: 'PROJECT', source_id: PROJECT, remark_text: 'Student-only feedback' });
  const viewer = fixture(() => [], 'VIEWER'); await viewer.login();
  await assert.rejects(viewer.api.remarks('NOC', PROJECT), /permission/);
});

test('upload metadata failure deletes only the just-uploaded object', async () => {
  const f = fixture(call => call.path === '/rest/v1/portfolios' ? response({ message: 'metadata denied' }, 403) : {}); await f.login();
  const file = new File(['hello'], 'proof.txt', { type: 'text/plain' });
  await assert.rejects(f.api.uploadAttachment(PROJECT, file), /metadata denied/);
  const upload = f.calls.find(call => call.path.startsWith('/storage/v1/object/portfolios/') && call.method === 'POST');
  assert.equal(upload.headers['Content-Type'], 'text/plain');
  assert.deepEqual(f.calls.at(-1).body, { prefixes: [upload.path.slice('/storage/v1/object/portfolios/'.length)] });
  assert.equal(f.calls.at(-1).method, 'DELETE');
});

test('unsafe upload, traversal and executable links are rejected locally', async () => {
  const f = fixture(); await f.login(); const count = f.calls.length;
  await assert.rejects(f.api.uploadAttachment(PROJECT, new File(['x'], 'bad.html')), /PDF, image/);
  await assert.rejects(f.api.uploadAttachment(PROJECT, { name: 'big.pdf', size: 26 * 1024 * 1024 }), /25 MB/);
  assert.throws(() => f.api.attachmentBlob({ stored_name: '../private.txt' }), /Invalid document path/);
  await assert.rejects(f.api.createProject({ kind: 'Project', title: 'x', link: 'javascript:alert(1)' }), /https/);
  assert.equal(f.calls.length, count);
});

test('concurrent expired requests share one token refresh', async () => {
  let clock = 0, refreshCount = 0;
  const f = fixture(async call => {
    if (call.path.includes('grant_type=refresh_token')) { refreshCount++; await new Promise(resolve => setTimeout(resolve, 10)); return session({ access_token: 'renewed' }); }
    return [];
  }, 'STUDENT', { now: () => clock });
  await f.login(); clock = 3600000;
  await Promise.all([f.api.listRequests(), f.api.listProjects()]);
  assert.equal(refreshCount, 1);
  assert.equal(f.calls.at(-1).headers.Authorization, 'Bearer renewed');
});

test('refresh cannot replace the authenticated identity', async () => {
  let clock = 0;
  const f = fixture(call => call.path.includes('refresh_token') ? session({ user: { id: OTHER } }) : [], 'STUDENT', { now: () => clock });
  await f.login(); clock = 3600000;
  await assert.rejects(f.api.listRequests(), /session expired/);
  assert.equal(f.api.profile, null);
});

test('logout prevents a late profile response from restoring private state', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const f = fixture(async call => call.method === 'PATCH' ? pending : {}); await f.login();
  const update = f.api.updateProfile({ full_name: 'Changed', department: 'CS' });
  await new Promise(resolve => setTimeout(resolve, 0));
  await f.api.logout(); release([user()]);
  await assert.rejects(update, /session changed/);
  assert.equal(f.api.profile, null);
});

test('logout during preflight stops a pending mutation before it is sent', async () => {
  const f = fixture(() => ({})); await f.login();
  const pending = f.api.sendMessage(OTHER, 'Must not send after logout');
  const signedOut = f.api.logout();
  await assert.rejects(pending, /session changed/);
  await signedOut;
  assert.equal(f.calls.some(call => call.path === '/rest/v1/messages'), false);
});

test('email verification does not silently retain an authenticated session', async () => {
  const f = fixture(() => session());
  await f.api.verify('local@example.invalid', '123456');
  assert.deepEqual(f.calls.at(-1).body, { type: 'signup', email: 'local@example.invalid', token: '123456' });
  assert.equal(f.api.profile, null);
  await assert.rejects(f.api.listRequests(), /sign in again/);
});

test('password recovery uses a temporary session and clears it after reset', async () => {
  const f = fixture(call => call.path === '/auth/v1/verify' ? session() : {});
  await f.api.resetPassword('local@example.invalid', '654321', 'new-local-test-password');
  const change = f.calls.find(call => call.path === '/auth/v1/user');
  assert.equal(change.method, 'PUT');
  assert.deepEqual(change.body, { password: 'new-local-test-password' });
  assert.equal(change.headers.Authorization, 'Bearer local-access');
  assert.equal(f.calls.at(-1).path, '/auth/v1/logout?scope=local');
  assert.equal(f.api.profile, null);
});

test('pagination keeps fetching after the first API page', async () => {
  const f = fixture(call => call.path.includes('offset=0') ? Array.from({ length: 500 }, (_, i) => ({ id: i })) : [{ id: 500 }]); await f.login();
  assert.equal((await f.api.listRequests()).length, 501);
  assert.match(f.calls.at(-1).path, /offset=500/);
});
