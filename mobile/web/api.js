/**
 * Certiflow's mobile API. Database RLS and checked RPCs remain the authority for
 * roles, recipients and visibility. Passwords and access tokens stay in memory.
 * Only the renewable credential can be kept in the Android encrypted native store.
 * All records retain their database snake_case names to keep this client small.
 */
export const REQUEST_TYPES = Object.freeze(['Library Clearance', 'Laboratory Access', 'Sports Equipment', 'Internship',
  'Hostel Clearance', 'Fee Clearance', 'Transfer Certificate', 'Migration Certificate', 'Bonafide Certificate',
  'Character Certificate', 'Transcript', 'Scholarship', 'Exam Permission', 'Event Participation',
  'Leave Application', 'Research Project', 'Other']);
export const PROJECT_KINDS = Object.freeze(['Project', 'Certificate', 'Achievement', 'Experience', 'Document']);
const CONFIG = Object.freeze({
  url: 'https://eudohdwwzaqotjxiehqe.supabase.co',
  key: 'sb_publishable_4mcpdqeCz1Jej8i40r-ZIw_cMVaEuBB'
});
const ROLES = ['STUDENT', 'VIEWER', 'TEACHER', 'ADMIN'];
const MIME = Object.freeze({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  gif: 'image/gif', webp: 'image/webp', txt: 'text/plain' });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value, max, label = 'Field', required = false) {
  const clean = String(value ?? '').trim();
  if (required && !clean) throw new Error(`${label} is required.`);
  if (clean.length > max) throw new Error(`${label} must be no longer than ${max} characters.`);
  return clean;
}
function email(value) {
  const clean = text(value, 254, 'Email', true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Error('Enter a valid email address.');
  return clean;
}
function password(value) {
  if (typeof value !== 'string' || value.length < 12 || value.length > 128) throw new Error('Use a password between 12 and 128 characters.');
  return value;
}
function id(value) {
  if (!UUID.test(String(value ?? ''))) throw new Error('Choose a valid record.');
  return value.toLowerCase();
}
function link(value) {
  const clean = text(value, 500, 'Link');
  if (!clean) return '';
  try {
    const url = new URL(clean);
    if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error();
  } catch { throw new Error('Use a full https:// or http:// link, or leave it blank.'); }
  return clean;
}
function source(kind, sourceId) {
  if (!['NOC', 'PROJECT'].includes(kind)) throw new Error('Choose an application or portfolio entry.');
  return { source_kind: kind, source_id: id(sourceId) };
}
function one(value) {
  if (Array.isArray(value) && value.length === 1) return value[0];
  if (value && !Array.isArray(value) && typeof value === 'object') return value;
  throw new Error('The server did not return the saved record. Refresh to check its status.');
}
function nullable(value) { return Array.isArray(value) ? value[0] ?? null : value; }
function storageName(value) {
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|png|jpg|jpeg|gif|webp|txt)$/i.test(String(value ?? ''))) {
    throw new Error('Invalid document path.');
  }
  const [owner, file] = value.split('/');
  id(owner); id(file.slice(0, file.lastIndexOf('.')));
  return value;
}
function errorMessage(value, status) {
  const code = value?.error_code || value?.code || '';
  const friendly = {
    invalid_credentials: 'Incorrect email or password.', email_not_confirmed: 'Verify your email before signing in.',
    '23505': 'You already have a pending application of this type.',
    over_email_send_rate_limit: 'Too many email requests. Wait a little before requesting another code.',
    email_address_not_authorized: 'Email delivery is not ready. Ask your administrator to check mail settings.',
    '42P01': 'Database setup is incomplete. Ask your administrator to complete the migration.',
    PGRST205: 'Database setup is incomplete. Ask your administrator to complete the migration.'
  };
  return friendly[code] || String(value?.msg || value?.message || value?.error_description || value?.error ||
    `The operation could not be completed (${status}).`).slice(0, 300);
}

function nativeSessionStore() {
  const bridge = globalThis.CertiflowSession;
  if (!bridge?.loadSession || !bridge?.saveSession || !bridge?.clearSession) return null;
  return {
    load() { const value = bridge.loadSession(); return value ? JSON.parse(value) : null; },
    save(value) { if (!bridge.saveSession(JSON.stringify(value))) throw new Error('Could not securely save sign-in on this device. Uncheck Keep me signed in and try again.'); },
    clear() { if (!bridge.clearSession()) throw new Error('Could not remove saved sign-in from this device. Try signing out again.'); }
  };
}

/** The injected transport and secure store allow tests without real accounts or credentials. */
export function createApi({ fetch: fetcher = (...args) => globalThis.fetch(...args), now = () => Date.now(), sessionStore = nativeSessionStore() } = {}) {
  let session = null;
  let profile = null;
  let generation = 0;
  let refreshing = null;
  let rememberSession = false;

  function clear() { generation++; session = null; profile = null; refreshing = null; rememberSession = false; }
  function forgetSaved() { rememberSession = false; sessionStore?.clear(); }
  function readSaved() {
    if (!sessionStore) return null;
    let saved;
    try { saved = sessionStore.load(); }
    catch { return null; }
    if (!saved) return null;
    if (saved.version !== 1 || saved.project !== CONFIG.url || Object.keys(saved).length !== 4 || !UUID.test(saved.subject || '')
        || typeof saved.refresh_token !== 'string' || !saved.refresh_token.trim() || saved.refresh_token.length > 4096) {
      forgetSaved(); return null;
    }
    return saved;
  }
  function permanentAuthFailure(error) { return [400, 401, 403].includes(error?.status) || error?.code === 'session_invalid'; }
  function current() {
    if (!session || !profile) throw new Error('Please sign in again.');
    return profile;
  }
  function role(...allowed) {
    const user = current();
    if (!allowed.includes(user.role)) throw new Error('Your account does not have permission for this action.');
    return user;
  }
  function acceptSession(result, expectedGeneration, expectedUser = null) {
    if (generation !== expectedGeneration) throw new Error('Your session changed. Please sign in again.');
    if (!result?.access_token || !result?.refresh_token || !UUID.test(result?.user?.id ?? '') ||
        !Number.isFinite(Number(result.expires_in)) || Number(result.expires_in) <= 0 ||
        !result?.user?.email_confirmed_at || result.refresh_token.length > 4096 || (expectedUser && result.user.id !== expectedUser)) {
      const error = new Error('Sign-in did not return a valid verified session. Please sign in again.'); error.code = 'session_invalid'; throw error;
    }
    session = { access: result.access_token, refresh: result.refresh_token, userId: result.user.id,
      expiresAt: now() + Number(result.expires_in) * 1000 };
    if (rememberSession && sessionStore) {
      // Persist the rotated credential before another request or app process can use it.
      sessionStore.save({ version: 1, project: CONFIG.url, subject: session.userId, refresh_token: session.refresh });
    }
  }

  async function renew(force = false) {
    if (!session) throw new Error('Please sign in again.');
    if (!force && session.expiresAt > now() + 60000) return;
    if (refreshing) return refreshing;
    const epoch = generation;
    const expectedUser = session.userId;
    const token = session.refresh;
    const pending = (async () => {
      try {
        const result = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false,
          body: { refresh_token: token } });
        acceptSession(result, epoch, expectedUser);
      } catch (error) {
        if (generation === epoch && permanentAuthFailure(error)) { clear(); forgetSaved(); }
        if (permanentAuthFailure(error)) throw new Error('Your session expired. Sign in again.', { cause: error });
        // Offline and temporary server failures must not delete a valid saved credential.
        throw error;
      }
    })();
    refreshing = pending;
    try { await pending; } finally { if (refreshing === pending) refreshing = null; }
  }

  async function request(path, { method = 'GET', body, auth = true, binary = false, contentType = 'application/json', retry = true } = {}) {
    // Tokens only travel to the configured Supabase origin, with redirects refused.
    if (!path.startsWith('/') || path.startsWith('//') || new URL(path, CONFIG.url).origin !== CONFIG.url) {
      throw new Error('Invalid API path.');
    }
    const epoch = generation;
    if (auth) await renew();
    if (auth && (generation !== epoch || !session)) throw new Error('Your session changed. Please sign in again.');
    const headers = { apikey: CONFIG.key, 'Content-Type': contentType, Prefer: 'return=representation' };
    if (auth) headers.Authorization = `Bearer ${session.access}`;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 45000);
    let response;
    try {
      response = await fetcher(`${CONFIG.url}${path}`, { method, headers, signal: abort.signal,
        cache: 'no-store', credentials: 'omit', redirect: 'error',
        ...(body === undefined ? {} : { body: binary ? body : JSON.stringify(body) }) });
    } catch (error) {
      clearTimeout(timer);
      throw new Error('Could not reach Certiflow. Check your internet connection and try again.', { cause: error });
    }
    try {
      if (auth && generation !== epoch) throw new Error('Your session changed. Please sign in again.');
      if (response.status === 401 && auth && retry) {
        await renew(true);
        if (generation !== epoch || !session) throw new Error('Your session changed. Please sign in again.');
        return request(path, { method, body, auth, binary, contentType, retry: false });
      }
      if (!response.ok) {
        let value = null;
        try { value = await response.json(); } catch { /* Non-JSON error pages are not displayed. */ }
        const error = new Error(errorMessage(value, response.status));
        error.code = value?.error_code || value?.code || '';
        error.status = response.status;
        throw error;
      }
      if (binary && method === 'GET') {
        const blob = await response.blob();
        if (auth && generation !== epoch) throw new Error('Your session changed. Please sign in again.');
        return blob;
      }
      const raw = await response.text();
      if (auth && generation !== epoch) throw new Error('Your session changed. Please sign in again.');
      if (!raw) return null;
      try { return JSON.parse(raw); } catch { throw new Error('The server returned an unreadable response.'); }
    } finally { clearTimeout(timer); }
  }

  async function all(table, order, extra = '', selectRows = true) {
    current();
    const epoch = generation;
    const result = [];
    for (let offset = 0; ; offset += 500) {
      if (generation !== epoch) throw new Error('Your session changed. Please sign in again.');
      const rows = await request(`/rest/v1/${table}?${selectRows ? 'select=*&' : ''}${order ? `order=${order}&` : ''}${extra ? extra.slice(1) + '&' : ''}limit=500&offset=${offset}`);
      if (!Array.isArray(rows)) throw new Error('The server returned an unreadable list.');
      result.push(...rows);
      if (rows.length < 500) return result;
    }
  }
  function rpc(name, body = {}) { return request(`/rest/v1/rpc/${name}`, { method: 'POST', body }); }
  function other(contactId) {
    const target = id(contactId);
    if (target === current().id) throw new Error('Choose another person.');
    return target;
  }
  function projectFields(fields) {
    if (!PROJECT_KINDS.includes(fields.kind)) throw new Error('Choose an entry type.');
    return { title: text(fields.title, 150, 'Title', true), kind: fields.kind,
      description: text(fields.description, 4000, 'Description'), link: link(fields.link),
      recipient_id: fields.recipient_id ? id(fields.recipient_id) : null };
  }

  const client = {
    get profile() { return profile ? { ...profile } : null; },
    get canRememberSession() { return !!sessionStore; },
    get hasSavedSession() { return !!readSaved(); },
    async restoreSession() {
      clear();
      const saved = readSaved();
      if (!saved) return null;
      const epoch = generation;
      rememberSession = true;
      try {
        const result = await request('/auth/v1/token?grant_type=refresh_token', { auth: false, method: 'POST', body: { refresh_token: saved.refresh_token } });
        acceptSession(result, epoch, saved.subject);
        return await client.currentProfile();
      } catch (error) {
        if (generation === epoch) {
          clear();
          if (permanentAuthFailure(error)) { forgetSaved(); return null; }
        }
        error.retryable = true;
        throw error;
      }
    },
    async login(address, secret, { remember = true } = {}) {
      clear();
      forgetSaved();
      const epoch = generation;
      rememberSession = !!sessionStore && remember;
      const cleanEmail = email(address);
      if (typeof secret !== 'string' || !secret) throw new Error('Enter your password.');
      try {
        const result = await request('/auth/v1/token?grant_type=password', { auth: false, method: 'POST', body: { email: cleanEmail, password: secret } });
        if (!result?.user?.email_confirmed_at) throw new Error('Verify your email before signing in.');
        acceptSession(result, epoch);
        return await client.currentProfile();
      } catch (error) { if (generation === epoch) clear(); throw error; }
    },
    async signup(fields) {
      const accountType = fields.account_type || 'STUDENT';
      if (!['STUDENT', 'VIEWER'].includes(accountType)) throw new Error('Staff access must be assigned by an administrator.');
      await request('/auth/v1/signup', { method: 'POST', auth: false, body: {
        email: email(fields.email), password: password(fields.password), data: {
          full_name: text(fields.full_name, 120, 'Full name', true),
          department: text(fields.department, 120, 'Department', accountType === 'STUDENT'),
          student_number: text(fields.student_number, 80, 'Student / staff ID'), account_type: accountType
        }
      } });
    },
    async verify(address, code) {
      // Verification deliberately does not keep the returned session. Sign-in follows.
      await request('/auth/v1/verify', { method: 'POST', auth: false, body: {
        type: 'signup', email: email(address), token: text(code, 12, 'Verification code', true)
      } });
    },
    async resend(address) { await request('/auth/v1/resend', { method: 'POST', auth: false, body: { type: 'signup', email: email(address) } }); },
    async recover(address) { await request('/auth/v1/recover', { method: 'POST', auth: false, body: { email: email(address) } }); },
    async resetPassword(address, code, secret) {
      const clean = password(secret);
      clear();
      forgetSaved();
      const epoch = generation;
      try {
        const result = await request('/auth/v1/verify', { method: 'POST', auth: false, body: {
          type: 'recovery', email: email(address), token: text(code, 12, 'Recovery code', true)
        } });
        acceptSession(result, epoch);
        await request('/auth/v1/user', { method: 'PUT', body: { password: clean } });
        await client.logout();
      } finally { if (generation === epoch) clear(); }
    },
    async logout() {
      // Clear immediately so pending loads cannot repopulate a signed-out screen.
      const access = session?.access;
      clear();
      let storageError = null;
      try { forgetSaved(); } catch (error) { storageError = error; }
      if (!access) { if (storageError) throw storageError; return; }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        await fetcher(`${CONFIG.url}/auth/v1/logout?scope=local`, { method: 'POST', cache: 'no-store',
          credentials: 'omit', redirect: 'error', signal: controller.signal,
          headers: { apikey: CONFIG.key, Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' }, body: '{}' });
      } catch { /* Offline sign-out still destroys this device's credentials. */ }
      finally { clearTimeout(timer); }
      if (storageError) throw storageError;
    },
    async currentProfile() {
      if (!session) throw new Error('Please sign in again.');
      const rows = await request(`/rest/v1/profiles?select=*&id=eq.${id(session.userId)}`);
      const user = one(rows);
      if (!ROLES.includes(user.role) || user.id !== session?.userId) throw new Error('Your account profile is unavailable. Contact your administrator.');
      profile = { ...user };
      return { ...profile };
    },
    async updateProfile(fields) {
      const user = current();
      // Never copy email, role or identity_verified from a client form into PATCH.
      const body = {
        full_name: text(fields.full_name, 120, 'Full name', true),
        department: text(fields.department, 120, 'Department', user.role !== 'VIEWER'),
        student_number: text(fields.student_number, 80, 'Student / staff ID'), bio: text(fields.bio, 1000, 'About'),
        skills: text(fields.skills, 300, 'Skills'), programme: text(fields.programme, 120, 'Programme'), website: link(fields.website)
      };
      // Only send new discovery fields when the form includes them; older clients remain compatible.
      if (Object.hasOwn(fields, 'cgpa')) {
        const value = String(fields.cgpa ?? '').trim();
        if (value && (!/^\d{1,2}(\.\d{1,2})?$/.test(value) || Number(value) > 10)) throw new Error('CGPA must be between 0 and 10, with up to two decimal places.');
        body.cgpa = value ? Number(value) : null;
      }
      if (Object.hasOwn(fields, 'graduation_year')) {
        const value = String(fields.graduation_year ?? '').trim();
        if (value && (!/^\d{4}$/.test(value) || Number(value) < 2000 || Number(value) > 2100)) throw new Error('Enter a graduation year from 2000 to 2100.');
        body.graduation_year = value ? Number(value) : null;
      }
      if (Object.hasOwn(fields, 'discovery_enabled')) body.discovery_enabled = fields.discovery_enabled === true || fields.discovery_enabled === 'on';
      const saved = one(await request(`/rest/v1/profiles?id=eq.${id(user.id)}`, { method: 'PATCH', body }));
      profile = { ...saved }; return saved;
    },
    async searchStudents(filters = {}, offset = 0) {
      current();
      const number = (value, name, min, max, integer = false) => {
        if (value == null || String(value).trim() === '') return null;
        const n = Number(value);
        if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw new Error(`${name} must be between ${min} and ${max}.`);
        return n;
      };
      const minimum = number(filters.minimum_cgpa, 'Minimum CGPA', 0, 10);
      const maximum = number(filters.maximum_cgpa, 'Maximum CGPA', 0, 10);
      if (minimum !== null && maximum !== null && minimum >= maximum) throw new Error('Maximum CGPA must be greater than the lower limit.');
      if (!Number.isInteger(offset) || offset < 0) throw new Error('Invalid results page.');
      const sort = filters.sort_by || 'name';
      if (!['name', 'cgpa_desc', 'cgpa_asc', 'recent'].includes(sort)) throw new Error('Choose a valid sorting option.');
      return rpc('search_students', {
        search_text: text(filters.search_text, 200, 'Search'), minimum_cgpa: minimum, maximum_cgpa: maximum,
        department_filter: text(filters.department_filter, 120, 'Department'), programme_filter: text(filters.programme_filter, 120, 'Programme'),
        skill_filter: text(filters.skill_filter, 300, 'Skill'), graduation_year_filter: number(filters.graduation_year_filter, 'Graduation year', 2000, 2100, true),
        verified_only: filters.verified_only === true, has_shared_work: filters.has_shared_work === true,
        sort_by: sort, page_size: 30, page_offset: offset
      });
    },
    studentSharedWork(studentId, offset = 0) {
      current();
      if (!Number.isInteger(offset) || offset < 0) throw new Error('Invalid results page.');
      return rpc('student_shared_work', { student_id: id(studentId), page_size: 20, page_offset: offset });
    },
    listProfiles() { return all('profiles', 'full_name.asc,id.asc'); },
    contacts() { return all('rpc/contact_directory', 'full_name.asc,id.asc'); },
    async capabilities() {
      if (current().role !== 'ADMIN') return { can_manage_admins: false };
      const result = await request('/rest/v1/rpc/account_capabilities');
      return { can_manage_admins: result?.can_manage_admins === true };
    },
    async setRole(targetId, nextRole) {
      const user = role('ADMIN');
      if (!ROLES.includes(nextRole) || id(targetId) === user.id) throw new Error('Choose access for another account.');
      // The RPC independently enforces the founding-administrator restriction.
      return one(await rpc('set_account_role', { target_id: id(targetId), new_role: nextRole }));
    },
    async verifyIdentity(targetId) { role('ADMIN'); return one(await rpc('verify_identity', { target_id: id(targetId) })); },
    listRequests() { return all('requests', 'submitted_at.desc,id.asc'); },
    async createRequest(fields) {
      role('STUDENT');
      if (!REQUEST_TYPES.includes(fields.type)) throw new Error('Choose a request type.');
      return one(await request('/rest/v1/requests', { method: 'POST', body: {
        type: fields.type, reason: text(fields.reason, 2000, 'Reason', true),
        ...(fields.recipient_id ? { recipient_id: id(fields.recipient_id) } : {})
      } }));
    },
    async decideRequest(requestId, status, note = '') {
      role('TEACHER', 'ADMIN');
      if (!['APPROVED', 'REJECTED'].includes(status)) throw new Error('Choose Approve or Reject.');
      return one(await rpc('decide_request', { request_id: id(requestId), decision: status,
        note: text(note, 2000, 'Decision note', status === 'REJECTED') }));
    },
    listProjects() { return all('portfolio_projects', 'created_at.desc,id.asc'); },
    async createProject(fields) { role('STUDENT'); return one(await request('/rest/v1/portfolio_projects', { method: 'POST', body: projectFields(fields) })); },
    async updateProject(projectId, fields) { role('STUDENT'); return one(await request(`/rest/v1/portfolio_projects?id=eq.${id(projectId)}`, { method: 'PATCH', body: projectFields(fields) })); },
    async deleteProject(projectId) {
      role('STUDENT');
      const files = await client.listAttachments(projectId);
      one(await request(`/rest/v1/portfolio_projects?id=eq.${id(projectId)}`, { method: 'DELETE' }));
      if (files.length) {
        try { await request('/storage/v1/object/portfolios', { method: 'DELETE', body: { prefixes: files.map(file => storageName(file.stored_name)) } }); }
        catch { throw new Error('Entry removed, but some stored files could not be cleaned up. Ask your administrator to remove the orphaned files.'); }
      }
    },
    listAttachments(projectId = null) { return all('portfolios', 'added_at.desc,id.asc', projectId ? `&project_id=eq.${id(projectId)}` : ''); },
    async uploadAttachment(projectId, file, title = '') {
      const user = role('STUDENT');
      if (!file || typeof file.name !== 'string' || !Number.isFinite(file.size) || file.size < 1 || file.size > 25 * 1024 * 1024) {
        throw new Error('Choose a non-empty file no larger than 25 MB.');
      }
      const extension = file.name.split('.').pop().toLowerCase();
      if (!Object.hasOwn(MIME, extension)) throw new Error('Choose a PDF, image, or text document.');
      const body = { title: text(title || file.name, 150, 'Document title', true),
        file_name: text(file.name, 255, 'File name', true),
        stored_name: `${id(user.id)}/${crypto.randomUUID()}.${extension}`,
        ...(projectId ? { project_id: id(projectId) } : {}) };
      await request(`/storage/v1/object/portfolios/${body.stored_name}`, { method: 'POST', body: file, binary: true, contentType: MIME[extension] });
      try { return one(await request('/rest/v1/portfolios', { method: 'POST', body })); }
      catch (error) {
        // Upload and row creation cannot share a transaction; roll back unregistered files.
        try { await request('/storage/v1/object/portfolios', { method: 'DELETE', body: { prefixes: [body.stored_name] } }); }
        catch { error.message += ' Upload cleanup was incomplete; contact your administrator.'; }
        throw error;
      }
    },
    async renameAttachment(attachmentId, title) {
      role('STUDENT'); return one(await request(`/rest/v1/portfolios?id=eq.${id(attachmentId)}`, { method: 'PATCH', body: { title: text(title, 150, 'Document title', true) } }));
    },
    async deleteAttachment(item) {
      const user = role('STUDENT');
      if (item?.student_id !== user.id) throw new Error('Choose one of your attachments.');
      const path = storageName(item.stored_name);
      one(await request(`/rest/v1/portfolios?id=eq.${id(item.id)}`, { method: 'DELETE' }));
      try { await request('/storage/v1/object/portfolios', { method: 'DELETE', body: { prefixes: [path] } }); }
      catch { throw new Error('Attachment removed, but the stored file could not be cleaned up. Contact your administrator.'); }
    },
    attachmentBlob(item) { current(); return request(`/storage/v1/object/authenticated/portfolios/${storageName(item?.stored_name)}`, { binary: true }); },
    inbox() { return all('rpc/chat_inbox', 'last_sent_at.desc,contact_id.asc'); },
    async messages(contactId, beforeId = null, pageSize = 50) {
      if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new Error('Load between 1 and 100 messages at a time.');
      const rows = await rpc('chat_history', { other_id: other(contactId), before_id: beforeId ? id(beforeId) : null, page_size: pageSize });
      if (!Array.isArray(rows)) throw new Error('The server returned an unreadable conversation.');
      return rows.slice().reverse();
    },
    async sendMessage(contactId, body) { return one(await request('/rest/v1/messages', { method: 'POST', body: { recipient_id: other(contactId), body: text(body, 4000, 'Message', true) } })); },
    async editMessage(original, body) {
      if (original?.sender_id !== current().id) throw new Error('You can edit only your own messages.');
      return one(await rpc('edit_message', { message_id: id(original.id), new_body: text(body, 4000, 'Message', true), original_body: original.body }));
    },
    markRead(contactId) { return rpc('mark_messages_read', { other_id: other(contactId) }); },
    async remarks(kind, sourceId, offset = 0) {
      role('STUDENT', 'TEACHER', 'ADMIN'); source(kind, sourceId);
      if (!Number.isInteger(offset) || offset < 0) throw new Error('Invalid remark page.');
      return request(`/rest/v1/private_remarks?select=*&${kind === 'NOC' ? 'request_id' : 'project_id'}=eq.${id(sourceId)}&order=created_at.desc,id.desc&limit=50&offset=${offset}`);
    },
    async addRemark(kind, sourceId, body) {
      role('TEACHER', 'ADMIN');
      return one(await rpc('add_private_remark', { ...source(kind, sourceId), remark_text: text(body, 2000, 'Remark', true) }));
    },
    // This scalar JSONB RPC supplies its own stable published_at/id order.
    community() { return all('rpc/community_shares', '', '', false); },
    async ownShare(kind, sourceId) { current(); return nullable(await rpc('get_own_share', source(kind, sourceId))); },
    async publishShare(kind, sourceId, fields) {
      role('STUDENT', 'TEACHER', 'ADMIN');
      if (!['COMMUNITY', 'LINK', 'BOTH'].includes(fields.audience)) throw new Error('Choose a sharing audience.');
      const files = [...new Set((fields.file_ids || []).map(id))];
      if (files.length > 30 || (kind === 'NOC' && files.length)) throw new Error('Choose up to 30 project attachments; NOCs cannot include project files.');
      // Deliberately allowlist public fields; never copy the private source or remarks.
      return one(await rpc('publish_share', { ...source(kind, sourceId), public_title: text(fields.title, 150, 'Title', true),
        public_summary: text(fields.summary, 2000, 'Public summary'), public_author: text(fields.display_name, 120, 'Display name', true),
        public_link: link(fields.link), audience: fields.audience, file_ids: files }));
    },
    // Role changes must never take away an owner's ability to revoke an old link.
    async unpublishShare(kind, sourceId) { current(); await rpc('unpublish_share', source(kind, sourceId)); },
    publicUrl(item) { return `https://chiraag-aggarwal.github.io/Certiflow/#${id(item?.token)}`; }
  };
  return Object.freeze(client);
}

export const api = createApi();
