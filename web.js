/* Wacky on the web: does what the Android side does, inside the browser.
 * Data lives in localStorage. Alarms and timers ring while the app is open
 * (in front or in the background); a browser can't wake a closed web page. */
(() => {
  if (window.__leaving) return;
  const VERSION = '1.14.0';
  const P = 'wacky.';
  const L = (k, d) => { try { const v = JSON.parse(localStorage.getItem(P + k)); return v ?? d; } catch (e) { return d; } };
  const S = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) {} };
  const now = () => Date.now();
  const uid = p => (p || '') + Math.random().toString(36).slice(2, 12);

  /* ---------- alarms ---------- */
  const alarmsAll = () => L('alarms', []);
  const alarmsSave = l => { S('alarms', l); arm(); };
  const isRepeating = a => a.monthDay > 0 || (a.days || []).some(Boolean);
  function nextTime(a, from) {
    const c = new Date(from); c.setHours(a.hour, a.minute, 0, 0);
    if (!isRepeating(a)) {
      const p = String(a.date || '').split('-').map(Number);
      if (p.length === 3 && p[1] >= 1 && p[1] <= 12) { const d = new Date(p[0], p[1] - 1, p[2], a.hour, a.minute); return d.getTime() > from ? d.getTime() : 0; }
      if (c.getTime() <= from) c.setDate(c.getDate() + 1);
      return c.getTime();
    }
    if (a.monthDay > 0) {   // every month on this date (short months: their last day)
      const m = new Date(from); m.setDate(1); m.setHours(a.hour, a.minute, 0, 0);
      for (let i = 0; i < 26; i++) {
        const last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(); m.setDate(Math.min(a.monthDay, last));
        if (m.getTime() > from && m.getTime() > (a.skipUntil || 0)) return m.getTime();
        m.setDate(1); m.setMonth(m.getMonth() + 1);
      }
      return 0;
    }
    for (let i = 0; i < 15; i++) {
      if (a.days[c.getDay()] && c.getTime() > from && c.getTime() > (a.skipUntil || 0)) return c.getTime();
      c.setDate(c.getDate() + 1);
    }
    return 0;
  }
  const snoozes = () => L('snoozes', {}), checksAt = () => L('checks', {});
  const setSnooze = (id, at, count) => { const m = snoozes(); m[id] = { at, count }; S('snoozes', m); arm(); };
  const clearSnooze = id => { const m = snoozes(); if (m[id]) { delete m[id]; S('snoozes', m); } };
  const snoozeCount = id => (snoozes()[id] || {}).count || 0;
  const addHistory = e => { const h = L('history', []); h.push(e); S('history', h.slice(-400)); };
  const settings = () => Object.assign({ speaker: true, minVolume: 100, theme: 'auto', clock24: false, autoSnoozeMin: 10 }, L('settings', {}));

  /* ---------- timers ---------- */
  const timersAll = () => L('timers', []);
  const timersSave = l => { S('timers', l); arm(); };
  const timerEdit = (id, f) => { const l = timersAll(), t = l.find(x => x.id === id); if (t) { f(t); timersSave(l); } return t; };

  /* ---------- what is due: like Android's alarm clock list ---------- */
  // armed: [{ id, kind, at }], kept in storage so a reopened app knows what it missed
  function arm() {
    const t = now(), out = [];
    for (const a of alarmsAll()) {
      if (a.enabled) { const n = nextTime(a, t); if (n) out.push({ id: a.id, kind: 'main', at: n }); }
      const s = snoozes()[a.id]; if (s && s.at > t) out.push({ id: a.id, kind: 'snooze', at: s.at });
    }
    const ck = checksAt(); for (const id in ck) if (ck[id] > t - 60000) out.push({ id, kind: 'check', at: Math.max(ck[id], t + 1000) });
    for (const tm of timersAll()) if (tm.state === 'running') out.push({ id: tm.id, kind: 'timer', at: tm.endAt });
    const test = L('testAt', 0); if (test > t) out.push({ id: 'test', kind: 'test', at: test });
    S('armed', out);
    keepAlive(out.length > 0);
  }

  /* ---------- tones: the same five, made with Web Audio ---------- */
  const RATE = 22050, hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const warm = [[1, 1], [2, .35], [3, .12]], bell = [[1, 1], [2.76, .45], [5.4, .25], [8.93, .1]], wood = [[1, 1], [4, .3], [10, .08]];
  function note(o, start, len, f, amp, parts, attack, decay) {
    const s0 = Math.floor(start * RATE), n = Math.floor(len * RATE);
    for (let i = 0; i < n; i++) {
      const idx = s0 + i; if (idx >= o.length) break;
      const t = i / RATE, env = Math.min(1, t / attack) * Math.exp(-t * decay);
      let v = 0; for (const [m, a] of parts) v += a * Math.sin(2 * Math.PI * f * m * t);
      o[idx] += v * env * amp;
    }
  }
  const SYN = {
    sunrise: () => { const o = new Float32Array(4 * RATE); [60, 64, 67, 72, 76, 79].forEach((m, i) => note(o, i * .32, 2.2, hz(m), .32, warm, .03, 1.6)); note(o, 2, 1.8, hz(84), .22, bell, .01, 2.2); return o; },
    chimes: () => { const o = new Float32Array(4 * RATE); [79, 74, 71, 86, 79].forEach((m, i) => note(o, i * .55, 2.8, hz(m), .3, bell, .004, 1.4)); return o; },
    marimba: () => { const o = new Float32Array(2.4 * RATE); [72, 76, 79, 84, 79, 76, 79, 84].forEach((m, i) => note(o, i * .2, .9, hz(m), .45, wood, .002, 7)); return o; },
    pulse: () => { const o = new Float32Array(1.6 * RATE); for (let k = 0; k < 4; k++) note(o, k * .2, .12, 880, .42, [[1, 1], [3, .25]], .004, 0); return o; },
    rush: () => { const o = new Float32Array(1.2 * RATE); for (let k = 0; k < 6; k++) note(o, k * .18, .13, k % 2 ? 1319 : 988, .5, [[1, 1], [3, .33], [5, .2]], .003, 0); return o; },
  };
  const BUILT_IN = [['wacky:sunrise', 'Sunrise'], ['wacky:chimes', 'Temple chimes'], ['wacky:marimba', 'Marimba morning'], ['wacky:pulse', 'Classic pulse'], ['wacky:rush', 'Rush (heavy sleepers)']];
  let ctx = null; const buffers = {};
  const audio = () => { if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) ctx = new C(); } return ctx; };
  function unlock() { const c = audio(); if (c && c.state !== 'running') c.resume().then(() => ring && startSound(ring)).catch(() => {}); else if (ring) startSound(ring); }
  ['pointerdown', 'keydown', 'touchend'].forEach(e => addEventListener(e, unlock, { capture: true, passive: true }));
  const soundOn = () => !!ctx && ctx.state === 'running';

  // Your own sounds, kept in the browser (IndexedDB)
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('wacky', 1); r.onupgradeneeded = () => r.result.createObjectStore('tones'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const idbGet = k => idb().then(db => new Promise(res => { const q = db.transaction('tones').objectStore('tones').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }));
  const idbPut = (k, v) => idb().then(db => new Promise(res => { const tx = db.transaction('tones', 'readwrite'); tx.objectStore('tones').put(v, k); tx.oncomplete = res; tx.onerror = res; }));

  async function buffer(uri) {
    const c = audio(); if (!c) return null;
    const key = uri && (uri.startsWith('wacky:') || uri.startsWith('web:')) ? uri : 'wacky:sunrise';
    if (buffers[key]) return buffers[key];
    if (key.startsWith('web:')) {
      const blob = await idbGet(key);
      if (blob) { try { return buffers[key] = await c.decodeAudioData(await blob.arrayBuffer()); } catch (e) {} }
      return buffer('wacky:sunrise');
    }
    const pcm = (SYN[key.slice(6)] || SYN.sunrise)();
    let peak = 0.001; for (const v of pcm) peak = Math.max(peak, Math.abs(v));
    const b = c.createBuffer(1, pcm.length, RATE), ch = b.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / peak * .92;
    return buffers[key] = b;
  }
  async function play(uri, vol, loop) {
    const c = audio(); if (!c) return null;
    if (c.state !== 'running') { try { await c.resume(); } catch (e) {} }
    const b = await buffer(uri); if (!b) return null;
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = b; src.loop = loop; g.gain.value = vol; src.connect(g).connect(c.destination); src.start();
    return { src, g, stop: () => { try { src.stop(); } catch (e) {} } };
  }

  // While something is set, a silent sound keeps the browser from freezing the page in the background
  let keep = null;
  function keepAlive(on) {
    const c = ctx;
    if (on && !keep && c && c.state === 'running') {
      const src = c.createBufferSource(); src.buffer = c.createBuffer(1, RATE, RATE); src.loop = true;
      const g = c.createGain(); g.gain.value = 0; src.connect(g).connect(c.destination); src.start(); keep = src;
    } else if (!on && keep) { try { keep.stop(); } catch (e) {} keep = null; }
  }
  addEventListener('pointerdown', () => setTimeout(() => keepAlive(L('armed', []).length > 0), 50), { capture: true, passive: true });

  /* ---------- ringing ---------- */
  let ring = null;   // { id, kind, alarm, startedAt, player, ... }
  let preview = null;
  const quickDefaults = { sound: '', soundName: 'Sunrise', volume: 100, fade: 0, vibrate: true, snoozeMin: 5, snoozeMax: 3, mission: 'none', level: 1, wakeCheck: false };
  const testAlarm = () => ({ id: 'test', label: 'Test alarm', sound: '', soundName: 'Sunrise', volume: 0, fade: 0, vibrate: true, snoozeMin: 1, snoozeMax: 1, mission: 'none', level: 1, wakeCheck: false });
  const timerAlarm = t => ({ id: t.id, label: t.label || '', sound: t.sound || '', soundName: t.soundName || 'Chimes', volume: 100, fade: 0, vibrate: t.vibrate !== false,
    snoozeMin: 1, snoozeMax: 0, mission: 'none', level: 1, wakeCheck: false, timer: true, total: t.total, ringFor: t.ringFor ?? 60, repeat: !!t.repeat, rounds: t.rounds || 0 });

  function due() {
    if (ring) return;
    const t = now(), list = L('armed', []).filter(x => x.at <= t).sort((a, b) => a.at - b.at);
    if (!list.length) return;
    const d = list[0];
    // Too late to be useful (the app was closed): note it and move on
    if (t - d.at > 10 * 60000 && d.kind !== 'timer') {
      if (d.kind === 'main' || d.kind === 'snooze') addHistory({ at: d.at, id: d.id, event: 'missed' });
      bookkeep(d); arm(); refresh(); return due();
    }
    let alarm;
    if (d.kind === 'test') alarm = testAlarm();
    else if (d.kind === 'timer') { const tm = timersAll().find(x => x.id === d.id); if (!tm || tm.state !== 'running') { arm(); return; } alarm = timerAlarm(tm); }
    else { alarm = alarmsAll().find(a => a.id === d.id); if (!alarm) { arm(); return; } }
    start(d, alarm);
    bookkeep(d); arm(); refresh();
  }
  function bookkeep(d) {
    if (d.kind === 'timer') {
      timerEdit(d.id, t => { t.rounds = (t.rounds || 0) + 1;
        if (t.repeat) { t.state = 'running'; t.endAt = now() + t.total * 1000; } else { t.state = 'idle'; t.left = t.total * 1000; t.endAt = 0; } });
    } else if (d.kind === 'main') {
      const l = alarmsAll(), a = l.find(x => x.id === d.id);
      if (a && !isRepeating(a)) { a.enabled = false; a.skipUntil = 0; S('alarms', l); }
      clearSnooze(d.id);
    } else if (d.kind === 'snooze') { const m = snoozes(); if (m[d.id]) { m[d.id].at = 0; S('snoozes', m); } }
    else if (d.kind === 'check') { const m = checksAt(); delete m[d.id]; S('checks', m); }
    else if (d.kind === 'test') S('testAt', 0);
  }

  async function start(d, alarm) {
    const startedAt = now();
    ring = { id: d.id, kind: d.kind, alarm, startedAt, quietUntil: 0, player: null };
    const r = ring;
    // The screen first, always: sound may have to wait for a tap (browsers block it until then)
    showRing(r);
    notify(r);
    document.title = '⏰ ' + (alarm.label || (d.kind === 'timer' ? "Time's up" : 'Wacky'));
    if (alarm.vibrate !== false && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) { const v = () => navigator.vibrate([600, 400, 600, 400, 1200]); v(); r.buzz = setInterval(v, 3200); }
    const autoMs = d.kind === 'timer' && alarm.ringFor > 0 ? alarm.ringFor * 1000 : alarm.routine ? 60000 : settings().autoSnoozeMin * 60000;
    r.auto = setTimeout(() => autoStop(r), autoMs);
    startSound(r);
  }
  const wait = ms => new Promise(res => setTimeout(res, ms));
  async function startSound(r) {
    if (r.player || r.starting || ring !== r) return;
    const c = audio(); if (!c) return;
    if (c.state !== 'running') { await Promise.race([c.resume().catch(() => {}), wait(400)]); }
    if (c.state !== 'running') { soundBanner(true); return; }   // waits for a tap: unlock() comes back here
    r.starting = true;
    const own = r.alarm.volume || 0, vol = own > 0 ? own / 100 : 1, fadeMs = (r.alarm.fade || 0) * 1000;
    const p = await play(r.alarm.sound, fadeMs > 0 ? .3 * vol : vol, true);
    r.starting = false;
    if (ring !== r) { p && p.stop(); return; }
    r.player = p; soundBanner(false);
    r.loop = setInterval(() => {
      if (!r.player) return;
      const f = fadeMs > 0 ? Math.min(1, .3 + .7 * (now() - r.startedAt) / fadeMs) : 1;
      r.player.g.gain.value = (now() < r.quietUntil ? Math.min(f, .18) : f) * vol;
    }, 250);
  }
  function soundBanner(on) {
    const doc = frame && frame.contentDocument; if (!doc || !doc.body) { if (on && frame) frame.addEventListener('load', () => soundBanner(!ring || !ring.player), { once: true }); return; }
    let b = doc.getElementById('webSound');
    if (on && !b) { doc.body.insertAdjacentHTML('beforeend', '<div id="webSound" style="position:fixed;left:16px;right:16px;top:calc(env(safe-area-inset-top) + 12px);padding:12px 14px;border-radius:14px;background:#FF4D2E;color:#fff;font:600 15px Roboto,system-ui,sans-serif;text-align:center">🔇 Tap anywhere to hear the alarm</div>'); }
    if (!on && b) b.remove();
  }
  function stopSound(r) {
    if (!r) return;
    clearInterval(r.loop); clearInterval(r.buzz); clearTimeout(r.auto);
    r.player && r.player.stop(); r.player = null;
    if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(0);
  }
  function end() {
    const r = ring; stopSound(r); ring = null; hideRing(); closeNotif(); document.title = 'Wacky';
    arm(); refresh(); setTimeout(due, 300);
  }
  function autoStop(r) {
    if (ring !== r) return;
    if (r.kind === 'timer') return end();
    if (r.alarm.routine) { clearSnooze(r.id); return end(); }
    addHistory({ at: now(), id: r.id, event: 'missed' });
    if (r.kind !== 'check' && (r.alarm.snoozeMax ?? 3) > snoozeCount(r.id)) snooze(); else end();
  }
  function snooze() {
    const r = ring; if (!r) return;
    const max = r.alarm.snoozeMax ?? 3, count = snoozeCount(r.id);
    if (r.kind === 'check' || max <= 0 || count >= max) return;
    if (r.id === 'test') S('testAt', now() + (r.alarm.snoozeMin || 1) * 60000);
    else setSnooze(r.id, now() + (r.alarm.snoozeMin || 5) * 60000, count + 1);
    end();
  }
  function dismiss(ms) {
    const r = ring; if (!r) return;
    if (r.id !== 'test' && r.kind !== 'timer') {
      addHistory({ at: now(), id: r.id, event: 'up', snoozes: snoozeCount(r.id), missionMs: ms || 0, label: r.alarm.label || '' });
      clearSnooze(r.id);
      if (r.alarm.wakeCheck && r.kind !== 'check') { const m = checksAt(); m[r.id] = now() + 3 * 60000; S('checks', m); setTimeout(() => window.toastWeb && toastWeb('Wake-up check in 3 minutes. Tap “I\'m awake” in Check to skip it.'), 600); }
      if (r.alarm.temp && !r.alarm.wakeCheck) { S('alarms', alarmsAll().filter(a => a.id !== r.id)); clearSnooze(r.id); }
    }
    end();
  }
  function oneMore() {
    const r = ring; if (!r) return;
    timerEdit(r.id, t => { t.state = 'running'; t.endAt = now() + 60000; });
    end();
  }

  /* the ring screen: ring.html on top of everything */
  let frame = null;
  function showRing(r) {
    hideRing();
    frame = document.createElement('iframe');
    frame.src = 'ring.html';
    frame.setAttribute('title', 'Alarm');
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2147483647;background:#141210';
    document.body.appendChild(frame);
    setTheme('#141210');
  }
  function hideRing() { if (frame) { frame.remove(); frame = null; } stopShake(); setTheme(null); }
  let shakeOn = false, shakes = 0, lastShake = 0;
  const onMotion = e => {
    const a = e.accelerationIncludingGravity || e.acceleration; if (!a) return;
    const g = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
    if (g > 17 && now() - lastShake > 280) { lastShake = now(); shakes++; frame && frame.contentWindow.onShake && frame.contentWindow.onShake(shakes); }
  };
  function startShake() {
    shakes = 0; if (shakeOn) return; shakeOn = true;
    const go = () => addEventListener('devicemotion', onMotion);
    if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) DeviceMotionEvent.requestPermission().then(p => p === 'granted' && go()).catch(() => {}); else go();
  }
  function stopShake() { shakeOn = false; removeEventListener('devicemotion', onMotion); }

  window.WackyRing = {
    info: () => ring ? JSON.stringify({ id: ring.id, kind: ring.kind, alarm: ring.alarm, startedAt: ring.startedAt }) : '{}',
    clock24: () => !!settings().clock24,
    snoozeLeft: () => { if (!ring) return 0; const m = ring.alarm.snoozeMax ?? 3; return ring.kind === 'check' || m <= 0 ? 0 : Math.max(0, m - snoozeCount(ring.id)); },
    snooze, dismiss, oneMore,
    quiet: () => { if (ring) ring.quietUntil = now() + 20000; },
    startShake, stopShake,
    unlock: () => unlock(),
    haptic: () => { navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive) && navigator.vibrate(12); },
  };

  /* ---------- notifications (when the app is in the background) ---------- */
  async function notify(r) {
    if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
    const title = r.kind === 'timer' ? "Time's up · " + (r.alarm.label || 'Timer') : r.kind === 'check' ? 'Are you awake?' : (r.alarm.label || 'Alarm');
    const opts = { body: 'Tap to open Wacky and turn it off', tag: 'wacky-ring', renotify: true, requireInteraction: true, icon: 'icon-192.png', badge: 'icon-192.png', vibrate: [600, 400, 600] };
    try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) return reg.showNotification(title, opts); new Notification(title, opts); } catch (e) {}
  }
  async function closeNotif() { try { const reg = await navigator.serviceWorker?.getRegistration(); (await reg?.getNotifications({ tag: 'wacky-ring' }) || []).forEach(n => n.close()); } catch (e) {} }

  /* ---------- small things ---------- */
  function setTheme(c) {
    let m = document.querySelector('meta[name=theme-color]');
    if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
    m.content = c || getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#141210';
  }
  const refresh = () => { try { window.wackyRefresh && window.wackyRefresh(); } catch (e) {} };

  function stopPreview() { if (preview) { preview.stop(); preview = null; } }
  function pickTone() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'audio/*';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const uri = 'web:' + uid(), name = f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'My sound';
      await idbPut(uri, f);
      S('myTones', [{ uri, name }].concat(L('myTones', [])).slice(0, 12));
      window.wackyTonePicked && window.wackyTonePicked(JSON.stringify({ uri, name }));
    };
    inp.click();
  }

  /* ---------- the bridge the page talks to ---------- */
  window.Wacky = {
    alarms: () => { const t = now(), sn = snoozes();
      return JSON.stringify(alarmsAll().map(a => ({ ...a, nextAt: a.enabled ? nextTime(a, t) : 0, snoozeAt: sn[a.id] && sn[a.id].at > t ? sn[a.id].at : 0 }))
        .sort((x, y) => x.hour * 60 + x.minute - y.hour * 60 - y.minute)); },
    save: j => { const a = JSON.parse(j), l = alarmsAll(); if (!a.id) a.id = uid('a'); delete a.nextAt; delete a.snoozeAt;
      const i = l.findIndex(x => x.id === a.id); i >= 0 ? l[i] = a : l.push(a); alarmsSave(l); return String(a.enabled ? nextTime(a, now()) : 0); },
    remove: id => { alarmsSave(alarmsAll().filter(a => a.id !== id)); clearSnooze(id); const m = checksAt(); delete m[id]; S('checks', m); arm(); },
    setEnabled: (id, on) => { const l = alarmsAll(), a = l.find(x => x.id === id); if (!a) return '0'; a.enabled = on; a.skipUntil = 0; if (!on) clearSnooze(id); alarmsSave(l); return String(on ? nextTime(a, now()) : 0); },
    skipNext: (id, skip) => { const l = alarmsAll(), a = l.find(x => x.id === id); if (!a) return; a.skipUntil = 0; if (skip) a.skipUntil = nextTime(a, now()); alarmsSave(l); },
    cancelSnooze: id => { clearSnooze(id); arm(); },
    quick: (m, label) => { const d = new Date(now() + m * 60000);
      Wacky.save(JSON.stringify(Object.assign({ hour: d.getHours(), minute: d.getMinutes(), days: [false, false, false, false, false, false, false], enabled: true, label, temp: true }, quickDefaults))); },
    next: () => { const a = L('armed', []).filter(x => x.kind === 'main' || x.kind === 'snooze').sort((x, y) => x.at - y.at)[0];
      return a ? JSON.stringify({ id: a.id, at: a.at, kind: a.kind }) : ''; },
    settings: () => JSON.stringify(settings()),
    saveSettings: j => { S('settings', JSON.parse(j)); },
    history: () => JSON.stringify(L('history', [])),
    tones: () => JSON.stringify(BUILT_IN.map(([uri, name]) => ({ uri, name, group: 'Wacky' })).concat(L('myTones', []).map(t => ({ ...t, group: 'Yours' })))),
    pickTone,
    preview: (uri, volume) => { stopPreview(); unlock(); play(uri, Math.max(.2, (volume || 100) / 100), false).then(p => { stopPreview(); preview = p; }); },
    stopPreview,
    readiness: () => JSON.stringify({ notifications: 'Notification' in window && Notification.permission === 'granted', sound: soundOn(), exact: true, fullScreen: true, battery: true, volume: 100, dndBlocks: false, autostartBrand: false }),
    fix: () => {}, setAlarmVolume: () => {},
    test: n => { S('testAt', now() + (n || 10) * 1000); arm(); },
    timers: () => JSON.stringify(timersAll()),
    timerSave: (j, start) => { const t = JSON.parse(j), l = timersAll(); if (!t.id) t.id = uid('t');
      t.total = Math.min(360000, Math.max(1, t.total | 0 || 300));
      const old = l.find(x => x.id === t.id);
      if (!old || old.total !== t.total || (old.state || 'idle') === 'idle') { t.state = 'idle'; t.left = t.total * 1000; t.endAt = 0; t.rounds = 0; }
      else for (const k of ['state', 'left', 'endAt', 'rounds']) t[k] = old[k];
      if (start) { t.state = 'running'; t.endAt = now() + (t.left || t.total * 1000); }
      const i = l.findIndex(x => x.id === t.id); i >= 0 ? l[i] = t : l.unshift(t); timersSave(l); return JSON.stringify(t); },
    timerStart: id => timerEdit(id, t => { if (t.state === 'running') return; t.state = 'running'; t.endAt = now() + (t.left > 0 ? t.left : t.total * 1000); }),
    timerPause: id => timerEdit(id, t => { if (t.state !== 'running') return; t.state = 'paused'; t.left = Math.max(1000, t.endAt - now()); t.endAt = 0; }),
    timerAdd: (id, sec) => timerEdit(id, t => { if (t.state === 'running') t.endAt = Math.max(now() + 1000, t.endAt + sec * 1000); else t.left = Math.max(1000, (t.left || 0) + sec * 1000); }),
    timerReset: id => timerEdit(id, t => { t.state = 'idle'; t.left = t.total * 1000; t.endAt = 0; t.rounds = 0; }),
    timerDelete: id => timersSave(timersAll().filter(t => t.id !== id)),
    timerPresets: () => JSON.stringify(L('timerPresets', [{ label: 'Tea', sec: 180 }, { label: 'Eggs', sec: 420 }, { label: 'Focus', sec: 1500 }, { label: 'Nap', sec: 1200 }])),
    timerPresetsSave: j => S('timerPresets', JSON.parse(j)),
    appVersion: () => VERSION + ' (web)',
    checkUpdate: async () => {
      try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch (e) {}
      window.toastWeb && toastWeb(navigator.onLine ? 'You have the latest version' : 'You\'re offline. Wacky checks again when you\'re back online.');
    },
    haptic: k => { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(k === 'confirm' ? [10, 40, 18] : k === 'tick' ? 6 : 12); },
    is24: () => false,
    statusBar: () => setTimeout(() => !frame && setTheme(null), 50),
  };

  /* ---------- run ---------- */
  arm();
  setInterval(due, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { due(); refresh(); } });
  addEventListener('storage', e => { if (e.key && e.key.startsWith(P)) refresh(); });   // another tab changed something
  setTimeout(due, 1500);
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  navigator.serviceWorker && navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'focus') due(); });
  // A new version took over: show it (not while an alarm is ringing)
  let hadController = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  navigator.serviceWorker && navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; }
    // Wait for a quiet moment: not while ringing, editing or typing (the update would throw that away)
    const busy = () => ring || (typeof stack !== 'undefined' && stack.length) || (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName));
    const reload = () => busy() && !document.hidden ? setTimeout(reload, 4000) : (top === self ? location.reload() : parent.location.reload());
    if (document.hidden || !busy()) reload(); else setTimeout(reload, 4000);
  });
})();
