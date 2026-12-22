/* Wacky account: Google sign-in and sync, shared by the Android app and the web app.
 *
 * Signed in, your alarms (Daybeat blocks too), settings, saved timers and card order live in
 * Firestore at users/{your uid}; only you can read or write that document (see the security rules).
 * Firebase is loaded only when you sign in, or were signed in before, so Wacky without an account
 * stays fully offline.
 */
(() => {
  const CFG = {
    apiKey: 'AIzaSyCwGUJmf-QyFjpj7M28d5HuBCXVKDeqcL8',
    authDomain: 'wacky-152b8.firebaseapp.com',
    projectId: 'wacky-152b8',
    storageBucket: 'wacky-152b8.firebasestorage.app',
    messagingSenderId: '817267758142',
    appId: '1:817267758142:web:b2e733440c14f81024ad6f',
  };
  const BASE = 'https://www.gstatic.com/firebasejs/10.14.1/';
  const DEVICE_ONLY = ['speaker', 'minVolume', 'introDay', 'loudV2'];   // settings that belong to this device
  const ls = window.localStorage;
  const dev = ls.getItem('wacky.device') || (() => { const d = Math.random().toString(36).slice(2, 10); ls.setItem('wacky.device', d); return d; })();

  let fb = null, auth = null, db = null, user = null, unsub = null;
  let status = 'off', error = '', lastPush = '', applying = false, pushTimer = 0, firstSnap = false;
  const subs = new Set();
  const emit = () => subs.forEach(f => { try { f(state()); } catch (e) {} });
  const state = () => ({
    user: user ? { name: user.displayName || 'You', email: user.email || '', photo: user.photoURL || '' } : null,
    status, error, at: +(ls.getItem('wacky.cloudAt') || 0),
  });

  // stable JSON (sorted keys), so the same data always compares equal
  const stable = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, key) => (o[key] = x[key], o), {}) : x);
  const strip = a => { const c = { ...a }; delete c.nextAt; delete c.snoozeAt; delete c.skipUntil; return c; };
  const json = (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } };
  // The last state both sides agreed on. Kept on disk, so a change made offline (and the app closed
  // before it reached the account) is recognised later and kept, instead of being overwritten.
  const getBase = () => json(ls.getItem('wacky.cloudBase'), null);
  const setBase = d => ls.setItem('wacky.cloudBase', stable(d));

  /* Three-way merge: what changed on this device since the last sync wins over the account's copy
     for that same item; everything else takes the account's changes. Deletions on either side stick. */
  function merge(base, mine, theirs) {
    const same = (x, y) => stable(x) === stable(y);
    const B = new Map((base.alarms || []).map(a => [a.id, a])), L = new Map((mine.alarms || []).map(a => [a.id, a])), R = new Map((theirs.alarms || []).map(a => [a.id, a]));
    const alarms = [];
    new Set([...L.keys(), ...R.keys()]).forEach(id => {
      const b = B.get(id), l = L.get(id), r = R.get(id);
      if (l && r) alarms.push(b && same(l, b) ? r : l);           // both have it: a change here beats the account's
      else if (l) { if (!(b && same(l, b))) alarms.push(l); }    // only here: new or changed here (unchanged = deleted elsewhere)
      else if (r) { if (!(b && same(r, b))) alarms.push(r); }    // only there: new or changed there (unchanged = deleted here)
    });
    const pick = k => same(mine[k], base[k]) ? theirs[k] : mine[k];
    const settings = { ...(theirs.settings || {}) };
    Object.keys(mine.settings || {}).forEach(k => { if (!same((mine.settings || {})[k], (base.settings || {})[k])) settings[k] = mine.settings[k]; });
    return { alarms: alarms.sort((x, y) => x.id < y.id ? -1 : 1), settings, presets: pick('presets'), order: pick('order') };
  }

  function local() {
    const s = json(Wacky.settings(), {}); DEVICE_ONLY.forEach(k => delete s[k]);
    return {
      alarms: json(Wacky.alarms(), []).map(strip).sort((x, y) => x.id < y.id ? -1 : 1),
      settings: s,
      presets: json(Wacky.timerPresets ? Wacky.timerPresets() : '[]', []),
      order: json(ls.getItem('cardOrder') || '[]', []),
    };
  }

  function apply(d) {
    applying = true;
    try {
      const mine = json(Wacky.alarms(), []), theirs = new Map((d.alarms || []).map(a => [a.id, a]));
      mine.forEach(a => { if (!theirs.has(a.id)) Wacky.remove(a.id); });
      (d.alarms || []).forEach(r => {
        const l = mine.find(x => x.id === r.id);
        if (!l || stable(strip(l)) !== stable(strip(r))) Wacky.save(JSON.stringify(r));
      });
      if (d.settings) { const s = json(Wacky.settings(), {}); Object.entries(d.settings).forEach(([k, v]) => { if (!DEVICE_ONLY.includes(k)) s[k] = v; }); Wacky.saveSettings(JSON.stringify(s)); }
      if (d.presets && Wacky.timerPresetsSave) Wacky.timerPresetsSave(JSON.stringify(d.presets));
      if (d.order) ls.setItem('cardOrder', JSON.stringify(d.order));
    } finally { applying = false; }
    lastPush = stable(local()); setBase(local());
    window.wackyRefresh && window.wackyRefresh();
    window.applyTheme && window.applyTheme();
  }

  async function push() {
    if (!user || applying) return;
    const snap = local(), key = stable(snap);
    if (key === lastPush) { if (status !== 'synced') { status = 'synced'; emit(); } return; }
    status = 'syncing'; emit();
    try {
      const { c } = fb;
      await c.setDoc(c.doc(db, 'users', user.uid), { data: JSON.stringify(snap), device: dev, v: 1, updatedAt: c.serverTimestamp() });
      lastPush = key; setBase(snap); status = 'synced'; error = ''; ls.setItem('wacky.cloudAt', String(Date.now()));
    } catch (e) { status = 'error'; error = 'Could not save to your account. Will retry.'; }
    emit();
  }
  const touch = () => { if (!user || applying) return; clearTimeout(pushTimer); pushTimer = setTimeout(push, 1200); };

  function startSync() {
    const { c } = fb, ref = c.doc(db, 'users', user.uid);
    firstSnap = true; status = 'syncing'; emit();
    unsub = c.onSnapshot(ref, s => {
      if (s.metadata.hasPendingWrites) return;
      const was = ls.getItem('wacky.cloudUid');
      if (!s.exists()) { ls.setItem('wacky.cloudUid', user.uid); lastPush = ''; firstSnap = false; push(); return; }
      const d = s.data(), remote = json(d.data, null); if (!remote) return;
      if (firstSnap && was !== user.uid) {
        // first time this device meets this account: keep everything from both sides
        const ids = new Set(remote.alarms.map(a => a.id));
        const extra = local().alarms.filter(a => !ids.has(a.id));
        remote.alarms = remote.alarms.concat(extra);
        apply(remote); ls.setItem('wacky.cloudUid', user.uid); firstSnap = false;
        lastPush = ''; push();
        return;
      }
      firstSnap = false;
      const mine = local(), base = getBase();
      if (stable(remote) === stable(mine)) setBase(mine);                    // already the same
      else if (!base) { apply(merge({ alarms: [], settings: {} }, mine, remote)); lastPush = ''; touch(); } // no sync point yet (just updated): keep both
      else if (stable(mine) === stable(base)) apply(remote);                // only the account changed
      else if (stable(remote) === stable(base)) { lastPush = ''; touch(); } // only this device changed (e.g. offline): send it
      else { apply(merge(base, mine, remote)); lastPush = ''; touch(); }    // both changed: keep both
      if (stable(local()) === stable(remote)) lastPush = stable(remote);
      status = 'synced'; error = ''; ls.setItem('wacky.cloudAt', String(Date.now())); emit();
    }, () => { status = 'error'; error = 'Sync is paused (no connection).'; emit(); });
  }
  function stopSync() { if (unsub) unsub(); unsub = null; }

  async function load() {
    if (fb) return fb;
    const [a, b, c] = await Promise.all([import(BASE + 'firebase-app.js'), import(BASE + 'firebase-auth.js'), import(BASE + 'firebase-firestore.js')]);
    const app = a.initializeApp(CFG);
    auth = b.initializeAuth(app, { persistence: [b.indexedDBLocalPersistence, b.browserLocalPersistence], popupRedirectResolver: b.browserPopupRedirectResolver });
    db = c.initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
    fb = { a, b, c };
    b.onAuthStateChanged(auth, u => {
      const had = !!user; user = u;
      if (u) { ls.setItem('wacky.signedIn', '1'); if (!unsub) startSync(); }
      else { stopSync(); if (had || status !== 'signing') status = 'off'; }
      emit();
    });
    return fb;
  }

  const nativeToken = () => new Promise((res, rej) => {
    window.wackyGoogleToken = (t, err) => { window.wackyGoogleToken = null; t ? res(t) : rej(new Error(err || 'Sign-in was cancelled')); };
    Wacky.googleSignIn();
  });

  async function signIn() {
    status = 'signing'; error = ''; emit();
    try {
      const { b } = await load();
      if (typeof Wacky.googleSignIn === 'function') {
        const token = await nativeToken();
        await b.signInWithCredential(auth, b.GoogleAuthProvider.credential(token));
      } else {
        const p = new b.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
        await b.signInWithPopup(auth, p);
      }
      return true;
    } catch (e) {
      const m = String(e && (e.code || e.message) || '');
      status = 'off';
      error = /cancel|closed-by-user|popup-closed|16:/i.test(m) ? '' : /network|offline|Failed to fetch/i.test(m) ? 'No internet connection. Try again when you are online.' : 'Sign-in did not work. Please try again.';
      emit(); return false;
    }
  }

  async function signOut() {
    try { await push(); } catch (e) {}
    if (fb) await fb.b.signOut(auth);
    try { Wacky.googleSignOut && Wacky.googleSignOut(); } catch (e) {}
    ls.removeItem('wacky.signedIn'); ls.removeItem('wacky.cloudUid'); ls.removeItem('wacky.cloudBase');
    user = null; status = 'off'; emit();
  }

  window.Cloud = { state, signIn, signOut, touch, sync: push, on: f => { subs.add(f); return () => subs.delete(f); } };
  window.onCloudReady && window.onCloudReady();

  // signed in before: reconnect quietly in the background
  if (ls.getItem('wacky.signedIn')) setTimeout(() => load().catch(() => { status = 'error'; error = 'Sync is paused (no connection).'; emit(); }), 1500);
  // catch changes that don't go through a redraw (timers saved, settings toggled…)
  setInterval(() => { if (user && !document.hidden) touch(); }, 8000);
  document.addEventListener('visibilitychange', () => { if (user && document.hidden) push(); });
})();
