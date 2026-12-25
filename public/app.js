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

const place = () => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(
  p => ok(p.coords), () => no(new Error('Allow location access and try again')),
  { enableHighAccuracy: true, timeout: 15000 }));
function download(name, table) {
  // quote cells and neutralise spreadsheet formulas
  const cell = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([table.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `${name.replace(/\W+/g, '_')}.csv`;
  a.click();
}

const pages = {
  login() {
    on('login', async e => {
      check(await db.auth.signInWithPassword(fields(e.target)));
      location.href = '/';
    });
  },

  async student() {
    const q = new URLSearchParams(location.search);
    const rules = check(await db.rpc('session_rules', { p_session: q.get('s') })) ?? {};
    const { data: { session: login } } = await db.auth.getSession();
    const form = $('mark');
    if (rules.google) {
      form.usn.required = false;
      form.usn.hidden = true;
      if (!login) form.querySelector('button').textContent = 'Sign in with Google';
    }
    on('mark', async e => {
      if (rules.google && !login) {
        check(await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.href } }));
        return;
      }
      let device = localStorage.getItem('device');
      if (!device) localStorage.setItem('device', (device = crypto.randomUUID()));
      const button = e.target.querySelector('button');
      button.disabled = true;
      try {
        const at = rules.location ? await place() : {};
        const name = check(await db.rpc('mark_attendance', {
          p_session: q.get('s'), p_token: q.get('t'), p_usn: fields(e.target).usn, p_device: device,
          p_lat: at.latitude ?? null, p_lng: at.longitude ?? null }));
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
      for (const [el, blank] of [[$('start').course, 'No course'], [$('reportCourse'), 'All sessions']])
        el.replaceChildren(option('', blank), ...courses.map(c => option(c.id, `${c.code} - ${c.name}`)));
    }

    async function loadSessions(id) {
      list = check(await db.from('sessions').select('*, courses(code)').order('created_at', { ascending: false }));
      $('sessions').replaceChildren(...list.map(s => option(s.id,
        `${s.title} ${s.courses?.code ?? ''} (${new Date(s.created_at).toLocaleDateString()})`)));
      await select(id ?? list[0]?.id);
    }

    async function loadAttendance() {
      rows = current ? check(await db.from('attendance').select('usn, marked_at, students(name)')
        .eq('session_id', current.id).order('usn')) : [];
      $('count').textContent = rows.length;
      $('present').replaceChildren(...rows.map(r => {
        const li = document.createElement('li'), x = document.createElement('button');
        const who = document.createElement('button');
        who.textContent = r.usn;
        who.dataset.usn = r.usn;
        li.append(who, r.students.name); // text nodes prevent script injection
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
      const s = current, open = isOpen(s);
      $('qr').hidden = !open;
      if (!open) return;
      const token = check(await db.rpc('qr_token', { p_session: s.id }));
      new QRious({ element: $('qr'), size: 300,
        value: `${location.origin}/student?s=${s.id}&t=${token}` });
    }

    const isOpen = s => !!s?.is_open && new Date(s.ends_at) > Date.now();
    let wasOpen = false;
    function tick() {
      const open = isOpen(current);
      const left = open ? Math.floor((new Date(current.ends_at) - Date.now()) / 1000) : 0;
      $('timer').textContent = open ? `Closes automatically in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
      $('state').textContent = current ? `${current.title} (${open ? 'open' : 'closed'})` : 'No session';
      if (wasOpen && !open) $('qr').hidden = true;
      wasOpen = open;
    }
    setInterval(tick, 1000);

    async function select(id) {
      current = list.find(s => s.id === id);
      if (current) $('sessions').value = current.id;
      wasOpen = false;
      tick();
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
      const at = f.geo ? await place() : {};
      const s = check(await db.from('sessions').insert({ title: f.title, course_id: f.course || null,
        lat: at.latitude ?? null, lng: at.longitude ?? null, require_google: !!f.google, require_network: !!f.network }).select().single());
      await loadSessions(s.id);
    });
    on('toggle', async () => {
      const s = need();
      check(await db.from('sessions').update({ is_open: !isOpen(s) }).eq('id', s.id));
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
    submit('student', async f => check(await db.from('students').insert({ usn: f.usn.toUpperCase(), name: f.name, email: f.email.toLowerCase() || null })));
    submit('remove', async f => {
      if (!confirm('Delete this student and all their attendance?')) return;
      check(await db.from('students').delete().eq('usn', f.usn.toUpperCase()));
      await loadAttendance();
    });
    submit('reset', async f => {
      const found = check(await db.from('students').update({ device_id: null }).eq('usn', f.usn.toUpperCase()).select());
      if (!found.length) throw new Error('USN not found');
    });
    submit('course', async f => {
      check(await db.from('courses').upsert({ code: f.code.toUpperCase(), name: f.name,
        start_time: f.start_time || null, duration_min: Number(f.duration) }, { onConflict: 'code' }));
      await loadCourses();
    });
    on('export', async () => {
      const s = need();
      download(s.title, [['USN', 'Name', 'Time'], ...rows.map(r =>
        [r.usn, r.students.name, new Date(r.marked_at).toLocaleString()])]);
    });

    on('import-btn', async () => {
      const file = $('import').files[0];
      if (!file) throw new Error('Choose a CSV file first');
      // simple CSV: no commas inside values
      const students = (await file.text()).split(/\r?\n/).map(l => l.split(',').map(v => v.trim()))
        .filter(([usn, name]) => name && usn.toLowerCase() !== 'usn')
        .map(([usn, name, email]) => ({ usn: usn.toUpperCase(), name, email: email?.toLowerCase() || null }));
      check(await db.from('students').upsert(students));
      $('import').value = '';
      $('refresh').click();
      say(`Imported ${students.length} students`);
    });

    on('report-btn', async () => {
      const report = check(await db.rpc('attendance_report', { p_course: $('reportCourse').value || null }));
      $('report').replaceChildren(...report.map(r => {
        const li = document.createElement('li');
        li.textContent = `${r.name} (${r.usn}): ${r.attended}/${r.total}, ${r.percent}%`;
        if (r.total && r.percent < 75) li.className = 'low';
        return li;
      }));
      download('attendance_report', [['USN', 'Name', 'Attended', 'Total', 'Percent'],
        ...report.map(r => [r.usn, r.name, r.attended, r.total, r.percent])]);
    });

    await loadCourses();
    await loadSessions();
  }
};

run(pages[document.body.dataset.page])();
