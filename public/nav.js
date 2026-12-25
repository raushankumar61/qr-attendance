// Sidebar navigation: one view at a time, chosen by the address hash
function route() {
  const links = [...document.querySelectorAll('#nav a')];
  const active = links.find(a => a.hash === location.hash) ?? links[0];
  for (const a of links) {
    $(`v-${a.hash.slice(1)}`).hidden = a !== active;
    a.toggleAttribute('aria-current', a === active);
  }
  $('title').textContent = active.textContent;
  menu(false);
}
function menu(open) {
  document.body.classList.toggle('open', open);
  $('menu').setAttribute('aria-expanded', open);
}
$('menu').onclick = e => { e.stopPropagation(); menu(!document.body.classList.contains('open')); };
document.addEventListener('click', e => { if (!e.target.closest('#nav')) menu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') menu(false); });
addEventListener('hashchange', route);
route();
