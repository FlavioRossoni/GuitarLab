// Aggiornamenti dell'app: numero di versione nelle Impostazioni e avviso "Nuova versione disponibile".
// Il numero di versione è quello scritto in VERSION dentro sw.js (es. 'basslab-v9' → versione 9).
import { $, el } from './util.js';

export function initUpdates({ name, prefix }) {
  const sw = navigator.serviceWorker;
  const versionEl = $('#app-version');
  const status = $('#update-status');
  const checkBtn = $('#btn-check-update');
  const label = (v) => String(v).replace(new RegExp('^' + prefix + 'v?'), '');

  if (!sw || location.protocol === 'file:') {
    versionEl.textContent = '—';
    checkBtn.hidden = true;
    return;
  }

  // Chiede a un service worker il suo numero di versione
  const askVersion = (worker) => new Promise((resolve) => {
    if (!worker) return resolve(null);
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 3000);
    ch.port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
    worker.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
  });

  async function showCurrentVersion(reg) {
    const v = await askVersion(sw.controller) || await askVersion(reg && reg.active);
    versionEl.textContent = v ? label(v) : '—';
  }

  const setStatus = (text) => { status.textContent = text; status.hidden = !text; };

  let wantReload = false;
  let reloading = false;
  sw.addEventListener('controllerchange', () => {
    // al primo avvio il service worker prende il controllo senza bisogno di ricaricare
    if (!wantReload || reloading) return;
    reloading = true;
    location.reload();
  });

  let dismissed = false;
  async function offerUpdate(worker) {
    if (dismissed || !worker) return;
    const v = await askVersion(worker);
    if (worker.state === 'redundant') return;
    const old = $('#update-banner'); if (old) old.remove();
    const inst = $('#install-banner'); if (inst) inst.remove();
    setStatus('');

    const text = el('div', { class: 'ib-text' },
      el('b', {}, 'Nuova versione disponibile'), el('br'),
      (v ? `È pronta la versione ${label(v)} di ${name}. ` : `È pronta una nuova versione di ${name}. `) +
      'Tocca Aggiorna per usarla subito: l’app si riavvia in un attimo e i tuoi dati restano dove sono.');
    const later = el('button', { class: 'btn', type: 'button', onclick: () => { dismissed = true; banner.remove(); } }, 'Più tardi');
    const update = el('button', {
      class: 'btn primary', type: 'button',
      onclick: () => {
        update.disabled = true; later.disabled = true;
        update.textContent = 'Aggiornamento…';
        wantReload = true;
        worker.postMessage({ type: 'SKIP_WAITING' });
        // se per qualche motivo il cambio non arriva, ricarica comunque
        setTimeout(() => { if (!reloading) { reloading = true; location.reload(); } }, 4000);
      },
    }, 'Aggiorna');
    const banner = el('div', { id: 'update-banner', role: 'dialog', 'aria-label': 'Nuova versione disponibile' },
      el('div', { class: 'ib-row' }, el('img', { src: 'icons/icon-192.png', alt: '', class: 'ib-icon' }), text),
      el('div', { class: 'ib-actions' }, later, update));
    document.body.append(banner);
  }

  function watch(reg) {
    // una versione nuova già scaricata e in attesa
    if (reg.waiting && sw.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        // "installed" con un service worker già attivo = aggiornamento pronto (non il primo avvio)
        if (w.state === 'installed' && sw.controller) offerUpdate(w);
      });
    });
  }

  window.addEventListener('load', async () => {
    let reg;
    try { reg = await sw.register('sw.js'); } catch (e) { versionEl.textContent = '—'; checkBtn.hidden = true; return; }
    watch(reg);
    showCurrentVersion(reg);
    sw.addEventListener('controllerchange', () => showCurrentVersion(reg));
    sw.ready.then(() => showCurrentVersion(reg));

    // Controlla se c'è una versione nuova quando l'app torna in primo piano e ogni 30 minuti
    let lastCheck = Date.now();
    const check = () => { lastCheck = Date.now(); return reg.update(); };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck > 60e3) check().catch(() => {});
    });
    setInterval(() => { if (document.visibilityState === 'visible') check().catch(() => {}); }, 30 * 60e3);

    // Pulsante "Cerca aggiornamenti" nelle Impostazioni
    checkBtn.addEventListener('click', async () => {
      if (reg.waiting && sw.controller) { dismissed = false; offerUpdate(reg.waiting); setStatus('C’è una nuova versione pronta: tocca Aggiorna nel riquadro in basso.'); return; }
      if (navigator.onLine === false) { setStatus('Impossibile controllare: serve la connessione a internet.'); return; }
      checkBtn.disabled = true;
      setStatus('Controllo in corso…');
      try {
        await check();
        if (reg.installing || reg.waiting) {
          dismissed = false;
          setStatus('Nuova versione trovata: la sto scaricando, tra pochi secondi compare l’avviso.');
          if (reg.waiting && sw.controller) offerUpdate(reg.waiting);
        } else {
          setStatus(`Hai già l’ultima versione di ${name}.`);
        }
      } catch (e) {
        setStatus('Impossibile controllare: serve la connessione a internet.');
      }
      checkBtn.disabled = false;
    });
  });
}
