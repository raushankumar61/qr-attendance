// Restored features. Uses the helpers defined in app.js.
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

if (document.body.dataset.page === 'login') {
  $('login').after(
    el('button', { id: 'forgot', type: 'button', textContent: 'Forgot password?' }),
    el('form', { id: 'newpass', hidden: true },
      el('input', { name: 'password', type: 'password', placeholder: 'New password', required: true, minLength: 8 }),
      el('button', { textContent: 'Save new password' })));
  on('forgot', async () => {
    const email = $('login').email.value.trim();
    if (!email) throw new Error('Enter your email first');
    check(await db.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/login` }));
    say('Check your email for the reset link');
  });
  db.auth.onAuthStateChange(event => {
    if (event === 'PASSWORD_RECOVERY') { $('newpass').hidden = false; $('login').hidden = true; }
  });
  on('newpass', async e => {
    check(await db.auth.updateUser({ password: fields(e.target).password }));
    location.href = '/';
  });
}

if (document.body.dataset.page === 'dashboard') {
  const more = el('section', { id: 'more' },
    el('h2', { textContent: 'Overview' }), el('p', { id: 'stats' }),
    el('button', { id: 'refresh', textContent: 'Refresh data' }),
    el('button', { id: 'copy', textContent: 'Copy student link' }),
    el('h3', { textContent: 'Session history' }), el('ul', { id: 'history' }),
    el('h3', { textContent: 'Students' }), el('input', { id: 'find', placeholder: 'Search name or USN' }), el('ul', { id: 'people' }),
    el('h3', { textContent: 'Courses' }), el('ul', { id: 'courses' }),
    el('datalist', { id: 'usns' }));
  $('msg').before(more);
  $('manual').usn.setAttribute('list', 'usns');
  $('manual').usn.placeholder = 'Add by name or USN';

  let data = { students: [], courses: [], history: [] };
  const button = (text, fn) => el('button', { type: 'button', className: 'small', textContent: text, onclick: run(fn) });
  const remove = (table, column, value, question) => button('Delete', async () => {
    if (!confirm(question)) return;
    check(await db.from(table).delete().eq(column, value));
    location.reload();
  });

  function stats() {
    const total = data.students.length, present = Number($('count').textContent);
    $('stats').textContent = `Students: ${total}. Courses: ${data.courses.length}. Sessions: ${data.history.length}. ` +
      `Present now: ${present} (${total ? Math.round(present / total * 100) : 0}%).`;
  }
  function people() {
    const term = $('find').value.toLowerCase();
    $('people').replaceChildren(...data.students.filter(s => `${s.name} ${s.usn}`.toLowerCase().includes(term))
      .map(s => el('li', {}, `${s.name} (${s.usn}) `, remove('students', 'usn', s.usn, `Delete ${s.name} and their attendance?`))));
  }
  async function exportSession(s) {
    const rows = check(await db.from('attendance').select('usn, marked_at, students(name)').eq('session_id', s.id).order('marked_at'));
    download(s.title, [['USN', 'Name', 'Time'], ...rows.map(r => [r.usn, r.students.name, new Date(r.marked_at).toLocaleString()])]);
  }
  async function load() {
    const [students, courses, history] = (await Promise.all([
      db.from('students').select('usn, name').order('name'),
      db.from('courses').select().order('name'),
      db.from('sessions').select('*, courses(code), attendance(count)').order('created_at', { ascending: false })
    ])).map(check);
    data = { students, courses, history };
    stats(); people();
    $('usns').replaceChildren(...students.map(s => el('option', { value: s.usn, label: s.name })));
    $('courses').replaceChildren(...courses.map(c => el('li', {}, `${c.code} - ${c.name} `,
      remove('courses', 'id', c.id, `Delete course ${c.code}?`))));
    $('history').replaceChildren(...history.map(s => el('li', {},
      `${s.title} ${s.courses?.code ?? ''}, ${new Date(s.created_at).toLocaleString()}: ${s.attendance[0].count} present `,
      button('Open', () => { $('sessions').value = s.id; $('sessions').dispatchEvent(new Event('change')); scrollTo(0, 0); }),
      button('Export', () => exportSession(s)))));
  }

  $('find').oninput = people;
  new MutationObserver(stats).observe($('count'), { childList: true });
  on('refresh', load);
  on('copy', async () => {
    const id = $('sessions').value;
    if (!id) throw new Error('Start a session first');
    const token = check(await db.rpc('qr_token', { p_session: id }));
    await navigator.clipboard.writeText(`${location.origin}/student?s=${id}&t=${token}`);
    say('Link copied. It expires in about 2 minutes');
  });
  run(load)();
}
