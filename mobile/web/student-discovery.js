/** Opt-in student search. The server applies filters before paging and returns public fields only. */
export function createStudentDiscovery(ui) {
  const { api, esc, field, check, button, icon, main, head, empty, loading, fresh, openModal, modalForm, linkButton, openPublication } = ui;
  let filters = defaults(), query = '', page = 0, requestNumber = 0, debounce;
  function defaults() { return { minimum_cgpa: '', maximum_cgpa: '', department_filter: '', programme_filter: '', skill_filter: '', graduation_year_filter: '', verified_only: false, has_shared_work: false, sort_by: 'name' }; }
  const activeCount = () => Object.entries(filters).filter(([key, value]) => key !== 'sort_by' && value !== '' && value !== false).length;
  const academic = student => `${student.cgpa == null ? 'CGPA not provided' : `${Number(student.cgpa).toFixed(2)} / 10 CGPA`}${student.graduation_year ? ` · Class of ${student.graduation_year}` : ''}`;
  function clear() { filters = defaults(); query = ''; page = 0; requestNumber++; clearTimeout(debounce); }
  async function render(version, userId, tabs) {
    const valid = () => fresh(version, userId);
    main(head('Discover your next connection.', 'Find students by their interests, academic details and shared work.') + tabs +
      `<div class="discovery-search"><button id="student-filters" class="btn secondary" type="button" aria-label="Filter students">${icon('settings')}<span>Filters${activeCount() ? ` (${activeCount()})` : ''}</span></button><label class="search">${icon('search')}<input id="student-search" type="search" maxlength="200" placeholder="Name, skill or programme" aria-label="Search students" value="${esc(query)}"></label></div><div id="student-filter-summary" class="filter-summary"></div><div id="student-results" aria-live="polite"></div>`);
    const refreshSummary = () => {
      const values = [];
      if (filters.minimum_cgpa !== '') values.push(`CGPA above ${filters.minimum_cgpa}`);
      if (filters.maximum_cgpa !== '') values.push(`CGPA up to ${filters.maximum_cgpa}`);
      for (const [key, label] of [['department_filter', 'Department'], ['programme_filter', 'Programme'], ['skill_filter', 'Skill'], ['graduation_year_filter', 'Class of']]) if (filters[key] !== '') values.push(`${label}: ${filters[key]}`);
      if (filters.verified_only) values.push('Verified identity');
      if (filters.has_shared_work) values.push('Has shared work');
      document.querySelector('#student-filter-summary').innerHTML = values.map(value => `<span class="badge neutral">${esc(value)}</span>`).join('') + (values.length ? button('Clear filters', () => { filters = defaults(); page = 0; refreshSummary(); load(); }, 'ghost small') : '');
      document.querySelector('#student-filters span').textContent = `Filters${activeCount() ? ` (${activeCount()})` : ''}`;
    };
    const load = async () => {
      const thisRequest = ++requestNumber;
      const container = document.querySelector('#student-results');
      if (!valid() || !container) return;
      container.innerHTML = loading('Finding students…');
      try {
        const result = await api.searchStudents({ ...filters, search_text: query }, page * 30);
        if (!valid() || thisRequest !== requestNumber) return;
        const rows = result.students || [], total = Number(result.total || 0);
        container.innerHTML = `<div class="section-title"><h2>${total} ${total === 1 ? 'student' : 'students'} found</h2><span class="tiny muted">${filters.sort_by === 'cgpa_desc' ? 'Highest CGPA first' : filters.sort_by === 'cgpa_asc' ? 'Lowest CGPA first' : filters.sort_by === 'recent' ? 'Newest profiles first' : 'Name A–Z'}</span></div>` +
          (rows.length ? `<div class="grid">${rows.map(student => `<article class="card student-result"><div class="card-top"><div class="avatar">${esc(student.full_name.trim().split(/\s+/).slice(0, 2).map(s => s[0]).join(''))}</div>${student.identity_verified ? '<span class="badge">Identity verified</span>' : ''}</div><h3>${esc(student.full_name)}</h3><p class="muted">${esc([student.department, student.programme].filter(Boolean).join(' · ') || 'Programme not provided')}</p><div class="academic-strip">${esc(academic(student))}</div><p class="tiny muted">CGPA and skills are self-reported.</p>${student.skills ? `<p class="student-skills">${esc(student.skills)}</p>` : ''}<div class="card-actions"><span class="tiny muted">${Number(student.shared_count || 0)} shared ${Number(student.shared_count || 0) === 1 ? 'item' : 'items'}</span>${button('View profile', () => details(student), 'secondary small', 'arrow')}</div></article>`).join('')}</div>` : empty('No students match yet.', 'Try fewer filters. Students appear here after enabling profile discovery in My profile.', 'people')) +
          `<div class="discovery-pages">${page > 0 ? button('Previous', () => { page--; load(); }, 'ghost small', 'back') : ''}<span class="tiny muted">${total ? `Showing ${page * 30 + 1}–${Math.min((page + 1) * 30, total)} of ${total}` : 'Only opted-in student profiles are shown'}</span>${(page + 1) * 30 < total ? button('Next', () => { page++; load(); }, 'secondary small', 'arrow') : ''}</div>`;
      } catch (error) {
        if (valid() && thisRequest === requestNumber) container.innerHTML = `<p class="info error" role="alert">${esc(error.message)}</p>${button('Try again', load, 'secondary mt', 'refresh')}`;
      }
    };
    document.querySelector('#student-filters').addEventListener('click', () => filterForm(filters, async next => {
      filters = next; page = 0; refreshSummary(); await load();
    }));
    document.querySelector('#student-search').addEventListener('input', event => { query = event.target.value; page = 0; clearTimeout(debounce); debounce = setTimeout(load, 300); });
    refreshSummary();
    await load();
  }
  function filterForm(filters, applied, community = true) {
    modalForm('Find the right students', `<div class="form-grid two">${field('CGPA above', 'minimum_cgpa', filters.minimum_cgpa, { type: 'number', step: '0.01', numberMin: 0, numberMax: 10, help: 'Above 9 excludes exactly 9.00. Out of 10.' })}${field('CGPA up to', 'maximum_cgpa', filters.maximum_cgpa, { type: 'number', step: '0.01', numberMin: 0, numberMax: 10 })}${field('Department contains', 'department_filter', filters.department_filter, { max: 120, placeholder: 'Computer Science' })}${field('Programme contains', 'programme_filter', filters.programme_filter, { max: 120, placeholder: 'B.Tech' })}${field('Skill or interest', 'skill_filter', filters.skill_filter, { max: 300, placeholder: 'Python' })}${field('Graduation year', 'graduation_year_filter', filters.graduation_year_filter, { type: 'number', numberMin: 2000, numberMax: 2100 })}${field('Sort results', 'sort_by', filters.sort_by, { options: [['name', 'Name A–Z'], ['cgpa_desc', 'Highest CGPA'], ['cgpa_asc', 'Lowest CGPA'], ['recent', 'Newest profiles']], full: true })}</div>${check('Institutional identity verified', 'verified_only', filters.verified_only, 'Identity verification does not verify CGPA or achievements.')}${community ? check('Has shared portfolio work or NOCs', 'has_shared_work', filters.has_shared_work) : ''}${button('Reset fields', () => { const form = document.querySelector('#modal form'); for (const node of form.elements) { if (node.type === 'checkbox') node.checked = false; else if (node.tagName === 'SELECT') node.value = 'name'; else if (node.tagName === 'INPUT') node.value = ''; } }, 'ghost small')}`, 'Apply filters', async values => {
      const next = { ...values, verified_only: !!values.verified_only, has_shared_work: !!values.has_shared_work };
      // Validate before closing, so invalid numeric ranges keep their form and error message.
      const min = next.minimum_cgpa === '' ? null : Number(next.minimum_cgpa), max = next.maximum_cgpa === '' ? null : Number(next.maximum_cgpa);
      if ((min !== null && (!Number.isFinite(min) || min < 0 || min > 10)) || (max !== null && (!Number.isFinite(max) || max < 0 || max > 10))) throw new Error('CGPA must be between 0 and 10.');
      if (min !== null && max !== null && min >= max) throw new Error('Maximum CGPA must be greater than the lower limit.');
      ui.closeModal(); await applied(next);
    }, 'Filters use students’ saved profile information. Blank CGPA values are excluded when a CGPA filter is active.');
  }
  async function details(student) {
    const version = openModal(student.full_name, `<div class="academic-strip">${esc(academic(student))}</div><p class="muted mt">${esc([student.department, student.programme].filter(Boolean).join(' · '))}</p><p class="tiny muted">Academic details, skills and work are self-reported. A verified identity does not verify marks.</p>${student.bio ? `<p class="pre detail-block">${esc(student.bio)}</p>` : ''}${student.skills ? `<h3 class="mt">Skills & interests</h3><p>${esc(student.skills)}</p>` : ''}${linkButton(student.website, 'Student website')}<h3 class="mt">Shared work</h3><div id="student-work">${loading('Loading shared previews…')}</div>`);
    let busy = false;
    const rows = [];
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const result = await api.studentSharedWork(student.id, rows.length);
        if (version !== ui.modalVersion()) return;
        rows.push(...(result.shares || []));
        document.querySelector('#student-work').innerHTML = rows.length ? rows.map(item => `<article class="card mt"><span class="badge neutral">${esc(item.category || item.source_kind)}</span><h3 class="mt">${esc(item.title)}</h3><p class="muted">${esc(item.summary || '')}</p>${button('Explore work', () => openPublication(item), 'secondary small mt', 'arrow')}</article>`).join('') + (rows.length < Number(result.total) ? button('Load more', load, 'ghost mt') : '') : '<p class="muted mt">No community previews are currently shared.</p>';
      } catch (error) { if (version === ui.modalVersion()) document.querySelector('#student-work').innerHTML = `<p class="info error">${esc(error.message)}</p>${button('Try again', load, 'ghost')}`; }
      finally { busy = false; }
    };
    await load();
  }
  return { render, clear, filterForm, defaults };
}
