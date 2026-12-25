const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const say = text => ($('msg').textContent = text);
const check = ({ data, error }) => { if (error) throw error; return data; };
// One place for error handling
const run = fn => async e => {
  e?.preventDefault?.();
  try { say(''); await fn(e); } catch (err) { say(err.message); }
};
const on = (id, fn) => ($(id)[$(id).tagName === 'FORM' ? 'onsubmit' : 'onclick'] = run(fn));
const fields = form => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));

const pages = {
  login() {
    on('login', async e => {
      check(await db.auth.signInWithPassword(fields(e.target)));
      location.href = '/';
    });
  },

  student() {
    const q = new URLSearchParams(location.search);
    on('mark', async e => {
      let device = localStorage.getItem('device');
      if (!device) localStorage.setItem('device', (device = crypto.randomUUID()));
      const button = e.target.querySelector('button');
      button.disabled = true;
      try {
        const name = check(await db.rpc('mark_attendance', {
          p_session: q.get('s'), p_token: q.get('t'), p_usn: fields(e.target).usn, p_device: device }));
        say(`Done. Attendance marked for ${name}.`);
        e.target.hidden = true;
      } finally { button.disabled = false; }
    });
  },

  async dashboard() {
    const { data: { session: login } } = await db.auth.getSession();
    if (!login) return location.replace('/login');
    if (!check(await db.rpc('is_faculty'))) return say('This account is not registered as faculty.');

    let list = [], rows = [], current, channel, timer;
    const option = (value, text) => new Option(text, value);

    async function loadCourses() {
      const courses = check(await db.from('courses').select().order('name'));
      document.querySelector('[name=course]').replaceChildren(
        option('', 'No course'), ...courses.map(c => option(c.id, `${c.code} - ${c.name}`)));
    }

    async function loadSessions(id) {
      list = check(await db.from('sessions').select('*, courses(code)').order('created_at', { ascending: false }));
      $('sessions').replaceChildren(...list.map(s => option(s.id,
        `${s.title} ${s.courses?.code ?? ''} (${new Date(s.created_at).toLocaleDateString()})`)));
      await select(id ?? list[0]?.id);
    }

    async function loadAttendance() {
      rows = current ? check(await db.from('attendance').select('usn, marked_at, students(name)')
        .eq('session_id', current.id).order('marked_at')) : [];
      $('count').textContent = rows.length;
      $('present').replaceChildren(...rows.map(r => {
        const li = document.createElement('li'), x = document.createElement('button');
        li.textContent = `${r.students.name} (${r.usn})`; // textContent prevents script injection
        x.textContent = 'Remove';
        x.onclick = run(async () => {
          check(await db.from('attendance').delete().eq('session_id', current.id).eq('usn', r.usn));
          await loadAttendance();
        });
        li.append(x);
        return li;
      }));
    }

    async function drawQR() {
      const s = current;
      $('qr').hidden = !s?.is_open;
      if (!s?.is_open) return;
      const token = check(await db.rpc('qr_token', { p_session: s.id }));
      new QRious({ element: $('qr'), size: 300,
        value: `${location.origin}/student?s=${s.id}&t=${token}` });
    }

    async function select(id) {
      current = list.find(s => s.id === id);
      if (current) $('sessions').value = current.id;
      $('state').textContent = current ? `${current.title} (${current.is_open ? 'open' : 'closed'})` : 'No session';
      clearInterval(timer);
      if (channel) db.removeChannel(channel);
      if (current) {
        timer = setInterval(run(drawQR), 20000);
        channel = db.channel(`a-${id}`).on('postgres_changes',
          { event: '*', schema: 'public', table: 'attendance' }, run(loadAttendance)).subscribe();
      }
      await Promise.all([drawQR(), loadAttendance()]);
    }

    const need = () => { if (!current) throw new Error('Start a session first'); return current; };
    const submit = (id, fn) => on(id, async e => { await fn(fields(e.target)); e.target.reset(); say('Saved'); });

    $('sessions').onchange = run(() => select($('sessions').value));
    on('logout', async () => { await db.auth.signOut(); location.href = '/login'; });
    submit('start', async f => {
      const s = check(await db.from('sessions').insert({ title: f.title, course_id: f.course || null }).select().single());
      await loadSessions(s.id);
    });
    on('toggle', async () => {
      const s = need();
      check(await db.from('sessions').update({ is_open: !s.is_open }).eq('id', s.id));
      await loadSessions(s.id);
    });
    on('del', async () => {
      const s = need();
      if (!confirm('Delete this session and its attendance?')) return;
      check(await db.from('sessions').delete().eq('id', s.id));
      await loadSessions();
    });
    submit('manual', async f => {
      check(await db.from('attendance').insert({ session_id: need().id, usn: f.usn.toUpperCase() }));
      await loadAttendance();
    });
    submit('student', async f => check(await db.from('students').insert({ usn: f.usn.toUpperCase(), name: f.name })));
    submit('remove', async f => {
      if (!confirm('Delete this student and all their attendance?')) return;
      check(await db.from('students').delete().eq('usn', f.usn.toUpperCase()));
      await loadAttendance();
    });
    submit('course', async f => {
      check(await db.from('courses').insert({ code: f.code.toUpperCase(), name: f.name }));
      await loadCourses();
    });
    on('export', async () => {
      const s = need();
      // quote cells and neutralise spreadsheet formulas
      const cell = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
      const csv = [['USN', 'Name', 'Time'], ...rows.map(r =>
        [r.usn, r.students.name, new Date(r.marked_at).toLocaleString()])]
        .map(r => r.map(cell).join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `${s.title.replace(/\W+/g, '_')}.csv`;
      a.click();
    });

    await loadCourses();
    await loadSessions();
  }
};

run(pages[document.body.dataset.page])();
