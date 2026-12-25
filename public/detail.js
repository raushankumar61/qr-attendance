// Student details (click any USN) and the subject-wise report
const percent = (a, t) => (t ? Math.round((a / t) * 100) : 0);
const table = rows => el('div', { className: 'scroll' }, el('table', {},
  ...rows.map((row, i) => el('tr', {}, ...row.map(v => el(i ? 'td' : 'th', {}, v))))));
const dialog = el('dialog', { id: 'detail' });
document.body.append(dialog);

async function showStudent(usn) {
  const s = check(await db.rpc('student_report', { p_usn: usn }));
  if (!s) throw new Error('Student not found');
  const subjects = {};
  for (const c of s.classes) {
    const x = (subjects[c.course] ??= { attended: 0, total: 0 });
    x.total++;
    if (c.present) x.attended++;
  }
  const summary = [['Subject', 'Attended', 'Total', '%'], ...Object.entries(subjects)
    .map(([k, v]) => [k, v.attended, v.total, percent(v.attended, v.total)])];
  const history = [['Date', 'Subject', 'Class', 'Status'], ...s.classes.map(c =>
    [new Date(c.date).toLocaleString(), c.course, c.title, c.present ? 'Present' : 'Absent'])];
  const attended = s.classes.filter(c => c.present).length;
  dialog.replaceChildren(
    el('h2', { textContent: `${s.name} (${s.usn})` }),
    el('p', { textContent: `${s.email ?? 'No email'}. Device ${s.device ? 'linked' : 'not linked'}. Overall ${percent(attended, s.classes.length)}%.` }),
    el('button', { textContent: 'Download report', onclick: () => download(`report_${s.usn}`, [...summary, [], ...history]) }),
    el('button', { textContent: 'Close', onclick: () => dialog.close() }),
    el('h3', { textContent: 'By subject' }), table(summary),
    el('h3', { textContent: 'All classes' }), table(history));
  dialog.showModal();
}
document.addEventListener('click', e => {
  const target = e.target.closest('[data-usn]');
  if (target) run(() => showStudent(target.dataset.usn))();
});

on('subject-btn', async () => {
  const rows = check(await db.rpc('subject_report'));
  if (!rows.length) throw new Error('Add students and courses first');
  const courses = [...new Set(rows.map(r => r.course))];
  const students = new Map();
  for (const r of rows) {
    if (!students.has(r.usn)) students.set(r.usn, [r.usn, r.name]);
    students.get(r.usn).push(r.total ? `${r.attended}/${r.total} (${percent(r.attended, r.total)}%)` : '-');
  }
  const report = [['USN', 'Name', ...courses], ...students.values()];
  $('matrix').replaceChildren(table(report.map((r, i) =>
    i ? [el('button', { className: 'small', textContent: r[0], onclick: () => run(() => showStudent(r[0]))() }), ...r.slice(1)] : r)));
  download('subject_report', report);
});
