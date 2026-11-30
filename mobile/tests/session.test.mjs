import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const code = await readFile(new URL('../web/api.js', import.meta.url), 'utf8');
const { createApi } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const PROJECT = 'https://eudohdwwzaqotjxiehqe.supabase.co';
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const reply = (value, status = 200) => new Response(JSON.stringify(value), { status });
function memoryStore() {
  let value = null;
  return { writes: [], load: () => value && structuredClone(value), save(record) { value = structuredClone(record); this.writes.push(value); }, clear() { value = null; } };
}
function backend(store, state = {}) {
  Object.assign(state, { now: state.now ?? 1000, role: state.role || 'STUDENT', subject: state.subject || A, calls: state.calls || [] });
  const api = createApi({ sessionStore: store, now: () => state.now, fetch: async (url, init) => {
    const path = url.slice(PROJECT.length), body = init.body ? JSON.parse(init.body) : null;
    state.calls.push({ path, body });
    if (path.startsWith('/auth/v1/token')) {
      if (path.includes('refresh_token')) {
        if (state.pending) await state.pending;
        if (state.offline) throw new TypeError('Fixture offline');
        if (state.rejected) return reply({ error_code: 'refresh_token_not_found' }, 400);
        state.rotations = (state.rotations || 0) + 1;
      }
      return reply({ access_token: 'fixture-access', refresh_token: `fixture-refresh-${state.rotations || 0}`,
        expires_in: 3600, user: { id: state.subject, email_confirmed_at: state.unverified ? null : '2026-11-01T00:00:00Z' } });
    }
    if (path.startsWith('/rest/v1/profiles?')) return reply([{ id: state.subject, role: state.role, full_name: 'Fixture Person' }]);
    if (path.startsWith('/auth/v1/logout')) { if (state.offline) throw new TypeError('Fixture offline'); return reply({}); }
    if (path.startsWith('/rest/v1/requests')) return reply([]);
    throw new Error(`Unexpected fixture endpoint ${path}`);
  } });
  return { api, state };
}

test('device stores only renewable credential and restores the current server role', async () => {
  const store = memoryStore(), first = backend(store);
  assert.equal(first.api.canRememberSession, true);
  await first.api.login('fixture@example.invalid', 'password-not-saved');
  assert.deepEqual(store.load(), { version: 1, project: PROJECT, subject: A, refresh_token: 'fixture-refresh-0' });
  assert.doesNotMatch(JSON.stringify(store.load()), /password-not-saved|fixture-access|STUDENT/);
  const reopened = backend(store, { role: 'VIEWER' });
  assert.equal(reopened.api.hasSavedSession, true);
  assert.equal((await reopened.api.restoreSession()).role, 'VIEWER');
  assert.equal(reopened.state.calls[0].body.refresh_token, 'fixture-refresh-0');
  assert.equal(store.load().refresh_token, 'fixture-refresh-1');
});

test('remember opt-out forgets an earlier saved account and does not persist the new login', async () => {
  const store = memoryStore(), { api } = backend(store);
  await api.login('fixture@example.invalid', 'fixture-password');
  await api.login('fixture@example.invalid', 'fixture-password', { remember: false });
  assert.equal(api.profile.id, A);
  assert.equal(api.hasSavedSession, false);
  assert.equal(store.load(), null);
});

test('a temporary restore outage preserves saved login and can be retried', async () => {
  const store = memoryStore(); await backend(store).api.login('fixture@example.invalid', 'fixture-password');
  const reopened = backend(store, { offline: true });
  await assert.rejects(reopened.api.restoreSession(), error => error.retryable === true);
  assert.equal(reopened.api.profile, null);
  assert.equal(reopened.api.hasSavedSession, true);
  reopened.state.offline = false;
  assert.equal((await reopened.api.restoreSession()).id, A);
});

test('a revoked saved refresh credential is removed and returns to normal sign-in', async () => {
  const store = memoryStore(); await backend(store).api.login('fixture@example.invalid', 'fixture-password');
  const reopened = backend(store, { rejected: true });
  assert.equal(await reopened.api.restoreSession(), null);
  assert.equal(reopened.api.hasSavedSession, false);
  assert.equal(store.load(), null);
});

for (const invalid of [{ subject: B }, { unverified: true }]) {
  test(`restore rejects changed or unverified identity ${JSON.stringify(invalid)}`, async () => {
    const store = memoryStore(); await backend(store).api.login('fixture@example.invalid', 'fixture-password');
    const reopened = backend(store, invalid);
    assert.equal(await reopened.api.restoreSession(), null);
    assert.equal(reopened.api.profile, null);
    assert.equal(store.load(), null);
  });
}

test('credential rotation is saved before another process restores the account', async () => {
  const store = memoryStore(), first = backend(store);
  await first.api.login('fixture@example.invalid', 'fixture-password');
  first.state.now += 3600000;
  await first.api.listRequests();
  assert.equal(store.load().refresh_token, 'fixture-refresh-1');
  const reopened = backend(store);
  await reopened.api.restoreSession();
  assert.equal(reopened.state.calls[0].body.refresh_token, 'fixture-refresh-1');
});

test('logout during pending restore prevents a late response from saving credentials again', async () => {
  const store = memoryStore(); await backend(store).api.login('fixture@example.invalid', 'fixture-password');
  let release; const pending = new Promise(resolve => { release = resolve; });
  const reopened = backend(store, { pending });
  const restoring = reopened.api.restoreSession();
  await reopened.api.logout();
  assert.equal(store.load(), null);
  release();
  await assert.rejects(restoring, /session changed/);
  assert.equal(store.load(), null);
  assert.equal(reopened.api.profile, null);
});

test('logout during renewal cannot restore a discarded device session', async () => {
  const store = memoryStore(), active = backend(store);
  await active.api.login('fixture@example.invalid', 'fixture-password');
  let release; active.state.pending = new Promise(resolve => { release = resolve; }); active.state.now += 3600000;
  const request = active.api.listRequests();
  await active.api.logout(); release();
  await assert.rejects(request, /session changed/);
  assert.equal(store.load(), null);
});

test('offline sign-out still immediately forgets this device', async () => {
  const store = memoryStore(), active = backend(store);
  await active.api.login('fixture@example.invalid', 'fixture-password'); active.state.offline = true;
  await active.api.logout();
  assert.equal(store.load(), null); assert.equal(active.api.profile, null);
});

test('credentials from another project are discarded without making any request', async () => {
  const store = memoryStore(); store.save({ version: 1, project: 'https://other.supabase.co', subject: A, refresh_token: 'fixture' });
  const { api, state } = backend(store);
  assert.equal(await api.restoreSession(), null); assert.equal(state.calls.length, 0); assert.equal(store.load(), null);
});

test('switching accounts replaces the saved subject without copying the former profile', async () => {
  const store = memoryStore(), active = backend(store);
  await active.api.login('first@example.invalid', 'fixture-password'); active.state.subject = B;
  await active.api.login('second@example.invalid', 'fixture-password');
  assert.equal(store.load().subject, B); assert.equal(active.api.profile.id, B);
});

test('browser-only testing does not fall back to an unencrypted credential store', async () => {
  const { api } = backend(null);
  assert.equal(api.canRememberSession, false);
  await api.login('fixture@example.invalid', 'fixture-password');
  assert.equal(api.hasSavedSession, false); assert.equal(await api.restoreSession(), null);
});
