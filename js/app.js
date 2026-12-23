// Avvio dell'app: navigazione tra le sezioni, impostazioni, service worker
import { settings } from './settings.js';
import { TUNINGS } from './theory.js';
import { $, el, options } from './util.js';
import tuner from './tuner.js';
import metronome from './metronome.js';
import drums from './drums.js';
import chords from './chords.js';
import dictionary from './dictionary.js';
import scales from './scales.js';
import looper from './looper.js';
import ear from './ear.js';
import slowdown from './slowdown.js';
import diary from './diary.js';
import { initUpdates } from './update.js';

// Le prime 4 sezioni hanno una scheda in basso; le altre stanno sotto "Altro"
const mainModules = [tuner, metronome, drums, chords];
const extraModules = [looper, slowdown, ear, scales, dictionary, diary];

const more = {
  id: 'more',
  title: 'Altri strumenti',
  short: 'Altro',
  icon: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>',
  mount(root) {
    const tile = (m) => {
      const a = el('a', { href: '#' + m.id, class: 'tool' },
        el('span', { class: 'tool-icon' }),
        el('span', { class: 'tool-text' }, el('b', {}, m.title), el('span', {}, m.desc || '')));
      a.querySelector('.tool-icon').innerHTML = m.icon;
      return a;
    };
    root.append(
      el('div', { class: 'tools' }, extraModules.map(tile)),
      el('p', { class: 'hint', style: 'text-align:center' }, 'Le sezioni principali sono nella barra in basso.'),
      el('p', { class: 'credit' }, 'Sviluppato da Flavio Rossoni'),
    );
  },
};

const modules = [...mainModules, ...extraModules, more];
const pages = $('#pages');
const tabbar = $('#tabbar');
let current = null;

for (const m of modules) {
  m.section = el('section', { class: 'page', id: 'page-' + m.id, hidden: true });
  pages.append(m.section);
  m.mount(m.section);
}
for (const m of [...mainModules, more]) {
  const btn = el('a', { href: '#' + m.id, class: 'tab', 'data-id': m.id },
    el('span', { class: 'tab-icon' }), el('span', { class: 'tab-label' }, m.short || m.title));
  btn.querySelector('.tab-icon').innerHTML = m.icon;
  tabbar.append(btn);
}

function route() {
  const id = location.hash.slice(1) || modules[0].id;
  const next = modules.find((m) => m.id === id) || modules[0];
  if (next === current) return;
  if (current) { current.section.hidden = true; current.hide && current.hide(); }
  current = next;
  current.section.hidden = false;
  current.show && current.show();
  $('#page-title').textContent = current.title;
  const tabId = extraModules.includes(current) ? 'more' : current.id;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.id === tabId));
  $('#btn-back').hidden = !extraModules.includes(current);
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
$('#btn-back').addEventListener('click', () => { location.hash = '#more'; });

// ---------- impostazioni ----------
const dlg = $('#settings-dialog');
const notation = $('#set-notation');
const tuning = $('#set-tuning');
const a4 = $('#set-a4');
const vol = $('#set-volume');
options(tuning, Object.entries(TUNINGS).map(([k, t]) => [k, t.label]), settings.get('tuning'));

function syncSettingsUI() {
  notation.value = settings.get('notation');
  tuning.value = settings.get('tuning');
  a4.value = settings.get('a4');
  $('#set-a4-val').textContent = settings.get('a4');
  vol.value = settings.get('volume');
}
$('#btn-settings').addEventListener('click', () => { syncSettingsUI(); dlg.showModal(); });
notation.addEventListener('change', () => settings.set('notation', notation.value));
tuning.addEventListener('change', () => settings.set('tuning', tuning.value));
a4.addEventListener('input', () => { settings.set('a4', Number(a4.value)); $('#set-a4-val').textContent = a4.value; });
vol.addEventListener('input', () => settings.set('volume', Number(vol.value)));
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

// ---------- installazione ----------
const ua = navigator.userAgent;
const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// i browser interni di Instagram, Facebook, TikTok ecc. non permettono di aggiungere alla schermata Home
const inAppBrowser = /FBAN|FBAV|Instagram|Line\/|TikTok|musical_ly|Snapchat|LinkedInApp|GSA\//i.test(ua) || (isIOS && !/Safari\//.test(ua));
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const hint = $('#install-hint');
if (standalone) hint.textContent = 'App installata ✓';
else if (isIOS) hint.textContent = 'Per installarla su iPhone/iPad: in Safari tocca Condividi (su iOS 26 è nel menu ···) → "Aggiungi alla schermata Home".';
else hint.textContent = 'Per installarla: menu del browser → "Installa app" o "Aggiungi a schermata Home".';

const SHARE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-3px"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg>';
const DISMISS_KEY = 'guitarlab.installBanner.v1';
const dismissedRecently = () => {
  try { return Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < 3 * 864e5; } catch (e) { return false; }
};

// Riquadro in basso che invita a installare l'app (non compare se è già installata)
function showInstallBanner({ html, action, actionLabel }) {
  if (standalone || dismissedRecently() || $('#install-banner') || $('#update-banner')) return;
  const close = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) { /* */ }
    banner.remove();
  };
  const text = el('div', { class: 'ib-text' });
  text.innerHTML = html;
  const icon = el('img', { src: 'icons/icon-192.png', alt: '', class: 'ib-icon' });
  const buttons = el('div', { class: 'ib-actions' });
  if (action) buttons.append(el('button', { class: 'btn primary', onclick: async () => { await action(); banner.remove(); } }, actionLabel));
  buttons.append(el('button', { class: 'btn', onclick: close }, 'Non ora'));
  const banner = el('div', { id: 'install-banner', role: 'dialog', 'aria-label': 'Installa GuitarLab' },
    el('button', { class: 'ib-close icon-btn', 'aria-label': 'Chiudi', onclick: close }, '✕'),
    el('div', { class: 'ib-row' }, icon, text), buttons);
  document.body.append(banner);
}

if (!standalone && isIOS) {
  setTimeout(() => {
    if (inAppBrowser) {
      showInstallBanner({ html: '<b>Installa GuitarLab sul tuo iPhone</b><br>Questa pagina è aperta dentro un\'altra app. Apri il menu <b>···</b> e scegli <b>Apri in Safari</b>, poi da Safari aggiungila alla schermata Home.' });
    } else {
      showInstallBanner({ html: `<b>Installa GuitarLab sul tuo iPhone</b><br>Tocca ${SHARE_ICON} <b>Condividi</b> (su iOS 26 è nel menu <b>···</b> accanto all'indirizzo), poi <b>Aggiungi alla schermata Home</b> e <b>Aggiungi</b>. Avrai l'icona sulla Home e l'app funzionerà anche offline.` });
    }
  }, 1500);
}

let deferredPrompt = null;
const promptInstall = async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  const b = $('#install-btn'); if (b) b.remove();
};
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  hint.replaceChildren(el('button', { class: 'btn', type: 'button', id: 'install-btn', onclick: promptInstall }, 'Installa GuitarLab'));
  showInstallBanner({
    html: '<b>Installa GuitarLab</b><br>Aggiungila alla schermata Home: si apre a schermo intero e funziona anche offline.',
    action: promptInstall, actionLabel: 'Installa',
  });
});
window.addEventListener('appinstalled', () => { const b = $('#install-banner'); if (b) b.remove(); });

// Chiede al browser di non cancellare registrazioni e diario quando lo spazio scarseggia
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// Service worker, numero di versione e avviso "Nuova versione disponibile"
initUpdates({ name: 'GuitarLab', prefix: 'guitarlab-' });
