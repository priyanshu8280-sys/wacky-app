/* Web-only changes to the page, loaded after its own script */
(() => {
  if (window.__leaving) return;
  const APK = 'https://github.com/priyanshu8280-sys/wacky-releases/releases/latest/download/Wacky.apk';
  window.toastWeb = m => toast(m);
  window.isWeb = true;
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isAndroid = /Android/i.test(navigator.userAgent), isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  let installEvt = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (page === 'settings') renderCheck(); });
  addEventListener('appinstalled', () => { installEvt = null; toast('Wacky is installed'); if (page === 'settings') renderCheck(); });

  // The Check tab, for a browser instead of an Android phone
  window.checks = function () {
    const r = JSON.parse(Wacky.readiness());
    const list = [
      { k: 'sound', ok: r.sound, t: 'Sound', d: r.sound ? 'Alarms can play sound.' : 'Browsers stay silent until you tap once. Tap Allow to turn sound on.' },
      { k: 'notifications', ok: r.notifications, t: 'Notifications', d: 'Shows the alarm when Wacky is in the background.' },
      { k: 'install', ok: standalone(), soft: true, t: standalone() ? 'Installed as an app' : 'Install as an app', d: standalone() ? 'Wacky opens from your home screen, full screen.' : isIOS ? 'In Safari: Share, then “Add to Home Screen”.' : 'Puts Wacky on your home screen like a normal app.' },
      { k: 'open', ok: null, t: 'Keep Wacky open', d: 'A web app can only ring while it\'s open (in front or in the background). If you close it, alarms wait until you open it again.' },
    ];
    if (isAndroid) list.push({ k: 'android', ok: null, t: 'Android app', d: 'For alarms that ring even when the app is closed and the phone is locked.' });
    return { r, list };
  };
  Wacky.fix = k => {
    if (k === 'sound') { Wacky.preview('wacky:pulse', 60); setTimeout(() => renderCheck(), 300); }
    else if (k === 'notifications') {
      if (!('Notification' in window)) return toast('This browser can\'t show notifications');
      if (Notification.permission === 'denied') return toast('Notifications are blocked. Allow them in the site settings.');
      Notification.requestPermission().then(() => renderCheck());
    }
    else if (k === 'install') {
      if (installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; renderCheck(); }); }
      else toast(isIOS ? 'Tap Share, then “Add to Home Screen”' : 'Open the browser menu (⋮) and tap “Install app” or “Add to Home screen”');
    }
    else if (k === 'open') toast('Leave Wacky open, or in the background, so it can ring');
    else if (k === 'android') location.href = APK;
  };
  window.testAlarm = function () { hap('confirm'); Wacky.test(10); toast('Test alarm in 10 seconds. Keep Wacky open.'); };

  // The phone-speaker setting is an Android thing
  const rs = window.renderSettings;
  window.renderSettings = function () { rs(); const sp = document.querySelector('#setBox .row[data-k="speaker"]'); sp && sp.remove(); const mv = document.getElementById('mv'); mv && mv.closest('.blockrow').remove(); };

  // Computer layout: each page's cards in two columns (on a phone the columns simply stack)
  function columns(pageId, rightFrom, full) {
    const pg = document.getElementById(pageId); if (!pg || pg.querySelector(':scope > .cols')) return;
    const kids = [...pg.children].filter(k => !k.classList.contains('head') && !(full || []).includes(k));
    const cut = kids.indexOf(rightFrom); if (cut < 0) return;
    const wrap = document.createElement('div'), L = document.createElement('div'), R = document.createElement('div');
    wrap.className = 'cols'; L.className = 'colL'; R.className = 'colR';
    kids[0].before(wrap); wrap.append(L, R);
    kids.slice(0, cut).forEach(k => L.append(k)); kids.slice(cut).forEach(k => R.append(k));
  }
  const q = s => document.querySelector(s);
  columns('p-alarms', q('#p-alarms > .zone.zrep'));
  columns('p-timer', [...q('#p-timer').querySelectorAll(':scope > .sec')].find(k => k.textContent.trim() === 'Name'), [q('#tWrap')]);
  columns('p-settings', [...q('#p-settings').querySelectorAll(':scope > .label')][2]);
  // Settings: "Look" goes on the left, under your mornings
  const sl = q('#p-settings .colL'), sr = q('#p-settings .colR');
  if (sl && sr) { const look = [...sr.children].find(k => k.classList.contains('label') && /Look/.test(k.textContent)); if (look) { sl.append(look, q('#themeSeg')); } }
  // Opening Wacky again (Start menu, a shortcut) brings back this window instead of a new one;
  // a shortcut like "New alarm" then opens that screen here.
  if ('launchQueue' in window) launchQueue.setConsumer(p => {
    try {
      const g = new URL(p.targetURL).searchParams.get('go');
      if (g === 'new') wackyShortcut('new', 0); else if (g === 'timer' || g === 'timers') go('timer'); else if (g === 'settings' || g === 'daybeat') go(g);
    } catch (e) {}
  });

  badge();
})();
