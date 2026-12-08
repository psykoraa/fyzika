/*
 * Fyzika — backend nad Firebase (přihlášení školním Google účtem + databáze Firestore).
 *
 * ES modul, který auth.js načítá dynamickým import() jen tehdy, když je v config.js
 * zapnutý BACKEND: 'firebase'. Nabízí stejné "akce" jako dřívější Apps Script
 * (getMyResults, saveResult, setPageVisibility…), takže stránky se nemusely měnit.
 *
 * Nic tajného tu není: konfigurace Firebase je veřejná, o přístupu k datům rozhodují
 * bezpečnostní pravidla databáze (soubor firestore.rules v kořeni repozitáře).
 *
 * Data:
 *   users/{uid}     účet: email, name, className, rocnik, rocnikRok, role, active, created, lastLogin,
 *                   results = { "<stránka>|<disciplína>": { best, bestAt, last, attempts } }
 *   config/pages    viditelnost stránek a záložek, názvy disciplín (čte kdokoli, zapisuje admin)
 *   legacy/{email}  výsledky převedené ze starého serveru; sloučí se při prvním přihlášení žáka
 *
 * Konfigurace stránek se čte přes REST bez knihoven — nepřihlášený návštěvník tak nestahuje
 * knihovny Firebase vůbec (načtou se až při přihlášení nebo u přihlášeného).
 */

var CFG = window.FYZIKA_CONFIG || {};
var FB = CFG.FIREBASE || {};
var DOMAIN = String(CFG.SKOLNI_DOMENA || '').toLowerCase();
var SDK_VERSION = '13.4.0';
var SDK_BASE = 'https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/';
var EMULATOR = /^(127\.0\.0\.1|localhost)$/.test(String(CFG.FIREBASE_EMULATOR || '')) &&
  /^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? CFG.FIREBASE_EMULATOR : '';

var RE_PAGE = /^[a-z0-9-]+\.html$/;
var RE_DISC = /^[a-z0-9-]{1,40}$/;
var RE_TAB = /^[a-z0-9-]{1,30}$/;
var MAX_SCORE = 10000000;

function err(code, message) {
  var e = new Error(message || code);
  e.code = code;
  return e;
}

// ---------- načtení knihoven ----------

var sdkPromise = null;
function sdk() {
  if (sdkPromise) return sdkPromise;
  sdkPromise = Promise.all([
    import(SDK_BASE + 'firebase-app.js'),
    import(SDK_BASE + 'firebase-auth.js'),
    import(SDK_BASE + 'firebase-firestore-lite.js')
  ]).then(function (m) {
    var A = m[0], Au = m[1], F = m[2];
    var app = A.getApps().length ? A.getApp() : A.initializeApp(FB);
    var auth = Au.getAuth(app);
    auth.languageCode = 'cs';
    var db = F.getFirestore(app);
    if (EMULATOR) { // jen pro automatické testy na vlastním počítači (config.js ho nikdy nenastavuje)
      Au.connectAuthEmulator(auth, 'http://' + EMULATOR + ':9099', { disableWarnings: true });
      F.connectFirestoreEmulator(db, EMULATOR, 8080);
    }
    return { A: A, Au: Au, F: F, app: app, auth: auth, db: db };
  }, function (e) {
    sdkPromise = null; // příště zkusit znovu (např. výpadek sítě)
    throw err('network', 'Nepodařilo se načíst knihovny pro přihlášení. Zkontrolujte připojení k internetu.');
  });
  return sdkPromise;
}

// Přihlášený uživatel Firebase (po obnovení přihlášení z minula), jinak chyba auth_required.
function currentFbUser() {
  return sdk().then(function (s) {
    return s.auth.authStateReady().then(function () {
      if (!s.auth.currentUser) throw err('auth_required', 'Přihlášení vypršelo. Přihlaste se prosím znovu.');
      return { s: s, u: s.auth.currentUser };
    });
  });
}

// Chyby Firebase → srozumitelné chyby se stejnými kódy, jaké znal starý server.
function mapError(e) {
  if (e && e.code && !/\//.test(e.code) && !/^(permission-denied|unavailable|not-found|deadline-exceeded|unauthenticated|failed-precondition|aborted|resource-exhausted|internal|unknown|cancelled|invalid-argument)$/.test(e.code)) return e;
  var c = e && e.code ? String(e.code) : '';
  if (window.console) console.warn('[FyzikaAuth] Firebase: ' + c + ' ' + (e && e.message));
  if (c === 'permission-denied') return err('forbidden', 'K této akci nemáte oprávnění.');
  if (c === 'unauthenticated') return err('auth_required', 'Přihlášení vypršelo. Přihlaste se prosím znovu.');
  if (c === 'resource-exhausted') return err('network', 'Databáze je dnes přetížená (vyčerpaný denní limit). Zkuste to prosím zítra.');
  if (c === 'unavailable' || c === 'deadline-exceeded' || c === 'auth/network-request-failed') {
    var n = err('network', 'Nepodařilo se spojit se serverem. Zkuste to prosím později.');
    n.kind = 'offline';
    return n;
  }
  if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request' || c === 'auth/user-cancelled') {
    return err('cancelled', 'Přihlášení bylo zrušeno.');
  }
  if (c === 'auth/popup-blocked') return err('popup_blocked', 'Prohlížeč zablokoval okno pro přihlášení. Povolte prosím vyskakovací okna pro tento web a zkuste to znovu.');
  if (c === 'auth/unauthorized-domain') return err('config', 'Tato adresa webu není ve Firebase povolená (Authentication → Settings → Authorized domains).');
  if (c === 'auth/operation-not-allowed') return err('config', 'Přihlášení přes Google není ve Firebase zapnuté.');
  if (c === 'auth/admin-restricted-operation' || c === 'auth/internal-error') {
    return err('blocked', 'Přihlášení se nepodařilo. Pokud jste žák, je možné, že školní správce Google účtů ještě tento web nepovolil.');
  }
  return err('error', 'Nastala chyba (' + (c || 'neznámá') + '). Zkuste to prosím znovu.');
}

// ---------- převody dat ----------

function iso(t) {
  if (!t) return null;
  if (typeof t.toDate === 'function') return t.toDate().toISOString();
  if (t instanceof Date) return t.toISOString();
  if (typeof t === 'string') return t;
  return null;
}

function toUser(uid, d) {
  return {
    id: uid,
    username: d.email,
    email: d.email,
    name: d.name || d.email,
    className: d.className || '',
    role: d.role === 'admin' ? 'admin' : 'student',
    active: d.active !== false,
    rocnik: typeof d.rocnik === 'number' ? d.rocnik : null,
    rocnikRok: typeof d.rocnikRok === 'number' ? d.rocnikRok : null,
    created: iso(d.created),
    lastLogin: iso(d.lastLogin)
  };
}

function toResults(uid, d) {
  var out = [];
  var map = d && d.results && typeof d.results === 'object' ? d.results : {};
  Object.keys(map).forEach(function (k) {
    var i = k.indexOf('|');
    if (i < 1) return;
    var r = map[k] || {};
    out.push({
      userId: uid,
      name: d.name || d.email,
      username: d.email,
      className: d.className || '',
      page: k.slice(0, i),
      discipline: k.slice(i + 1),
      best: typeof r.best === 'number' ? r.best : null,
      bestAt: iso(r.bestAt),
      last: typeof r.last === 'number' ? r.last : null,
      attempts: typeof r.attempts === 'number' ? r.attempts : 0
    });
  });
  return out;
}

// Sloučí dvě mapy výsledků — platí vyšší nejlepší výsledek, počty her se sečtou.
function mergeResults(a, b) {
  var out = {};
  Object.keys(a || {}).forEach(function (k) { out[k] = a[k]; });
  Object.keys(b || {}).forEach(function (k) {
    var x = out[k], y = b[k];
    if (!x) { out[k] = y; return; }
    var yBetter = typeof y.best === 'number' && (typeof x.best !== 'number' || y.best > x.best);
    out[k] = {
      best: yBetter ? y.best : x.best,
      bestAt: yBetter ? (y.bestAt || null) : (x.bestAt || null),
      last: typeof x.last === 'number' ? x.last : (typeof y.last === 'number' ? y.last : null),
      attempts: (x.attempts || 0) + (y.attempts || 0)
    };
  });
  return out;
}

function skolniRok(d) {
  d = d || new Date();
  return d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
}

function cleanText(s, max) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// ---------- konfigurace stránek (REST, bez knihoven) ----------

function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return null;
}
function decodeFields(f) {
  var o = {};
  Object.keys(f || {}).forEach(function (k) { o[k] = decodeValue(f[k]); });
  return o;
}

function emptyConfig() { return { pages: [], tabs: [], disciplines: [] }; }

function normConfig(d) {
  d = d || {};
  return {
    pages: Array.isArray(d.pages) ? d.pages : [],
    tabs: Array.isArray(d.tabs) ? d.tabs : [],
    disciplines: Array.isArray(d.disciplines) ? d.disciplines : []
  };
}

function getPageConfigRest() {
  var url = (EMULATOR ? 'http://' + EMULATOR + ':8080' : 'https://firestore.googleapis.com') + '/v1/projects/' + encodeURIComponent(FB.projectId) +
    '/databases/(default)/documents/config/pages?key=' + encodeURIComponent(FB.apiKey);
  var ctl = window.AbortController ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
  return fetch(url, { credentials: 'omit', cache: 'no-store', signal: ctl ? ctl.signal : undefined }).then(function (r) {
    clearTimeout(timer);
    if (r.status === 404) return emptyConfig(); // konfigurace ještě nebyla založena
    if (!r.ok) throw err('network', 'Server neodpověděl správně (HTTP ' + r.status + ').');
    return r.json().then(function (j) { return normConfig(decodeFields(j.fields || {})); });
  }, function () {
    clearTimeout(timer);
    var e = err('network', 'Nepodařilo se spojit se serverem. Zkuste to prosím později.');
    e.kind = 'offline';
    throw e;
  });
}

function getPageConfigSdk(s) {
  return s.F.getDoc(s.F.doc(s.db, 'config', 'pages')).then(function (snap) {
    return snap.exists() ? normConfig(snap.data()) : emptyConfig();
  });
}

function withConfig(res, cfg) {
  res.pages = cfg.pages;
  res.tabs = cfg.tabs;
  res.disciplines = cfg.disciplines;
  return res;
}

// ---------- vlastní účet ----------

var myCache = null; // { uid, data } — poslední načtený dokument přihlášeného uživatele

function loadMe(ctx) {
  var F = ctx.s.F;
  return F.getDoc(F.doc(ctx.s.db, 'users', ctx.u.uid)).then(function (snap) {
    if (!snap.exists()) throw err('auth_required', 'Účet nebyl nalezen. Přihlaste se prosím znovu.');
    var d = snap.data();
    if (d.active === false) throw err('inactive', 'Váš účet byl deaktivován. Obraťte se prosím na vyučujícího.');
    myCache = { uid: ctx.u.uid, data: d };
    return d;
  });
}

function myResultsArray() {
  return myCache ? toResults(myCache.uid, myCache.data) : undefined;
}

// Po přihlášení přes Google: najde nebo založí účet, sloučí případné výsledky ze starého serveru.
function ensureAccount(s, fu) {
  var F = s.F;
  var email = String(fu.email || '').toLowerCase();
  var ref = F.doc(s.db, 'users', fu.uid);
  var now = F.Timestamp.now();
  return F.getDoc(ref).then(function (snap) {
    if (snap.exists()) {
      var d = snap.data();
      if (d.active === false) throw err('inactive', 'Váš účet byl deaktivován. Obraťte se prosím na vyučujícího.');
      return F.updateDoc(ref, { lastLogin: now }).then(function () {
        d.lastLogin = now;
        return d;
      });
    }
    // Nový účet. Starý server mohl mít výsledky pod stejným e-mailem (legacy/{email}).
    return F.getDoc(F.doc(s.db, 'legacy', email)).then(function (ls) {
      return ls.exists() ? ls.data() : null;
    }, function () { return null; }).then(function (old) {
      var d = {
        email: email,
        name: cleanText((old && old.name) || fu.displayName || email.split('@')[0], 80),
        className: cleanText(old && old.className, 20),
        rocnik: old && typeof old.rocnik === 'number' ? old.rocnik : null,
        rocnikRok: old && typeof old.rocnikRok === 'number' ? old.rocnikRok : null,
        role: 'student',
        active: true,
        created: now,
        lastLogin: now,
        results: old && old.results && typeof old.results === 'object' ? old.results : {}
      };
      return F.setDoc(ref, d).then(function () { return d; });
    });
  });
}

function signIn(remember) {
  return sdk().then(function (s) {
    var Au = s.Au;
    var provider = new Au.GoogleAuthProvider();
    var params = { prompt: 'select_account' };
    if (DOMAIN) params.hd = DOMAIN; // Google nabídne jen školní účty (kontrolu dělá i databáze)
    provider.setCustomParameters(params);
    // Okno Googlu se musí otevřít hned (bez čekání), jinak ho prohlížeč zablokuje jako vyskakovací.
    // "Nezůstat přihlášen" se proto nastaví až po přihlášení — Firebase přesune relaci do sessionStorage.
    return Au.signInWithPopup(s.auth, provider)
      .then(function (cred) {
        return (remember ? Promise.resolve() : Au.setPersistence(s.auth, Au.browserSessionPersistence))
          .then(function () { return cred; }, function () { return cred; });
      })
      .then(function (cred) {
        var fu = cred.user;
        var email = String(fu.email || '').toLowerCase();
        if (DOMAIN && !(email.slice(-(DOMAIN.length + 1)) === '@' + DOMAIN)) {
          return Au.signOut(s.auth).then(function () {
            throw err('wrong_domain', 'Přihlaste se prosím školním účtem (…@' + DOMAIN + ').');
          });
        }
        return ensureAccount(s, fu).then(function (d) {
          myCache = { uid: fu.uid, data: d };
          return getPageConfigSdk(s).catch(emptyConfig).then(function (cfg) {
            return withConfig({ ok: true, user: toUser(fu.uid, d), results: toResults(fu.uid, d) }, cfg);
          });
        }, function (e) {
          // Účet nejde použít (deaktivovaný, zakázaný) — nenechat Firebase přihlášený.
          return Au.signOut(s.auth).then(function () { throw e; }, function () { throw e; });
        });
      });
  }).then(null, function (e) { throw mapError(e); });
}

function signOutFb() {
  myCache = null;
  if (!sdkPromise) return Promise.resolve();
  return sdk().then(function (s) { return s.Au.signOut(s.auth); }).catch(function () {});
}

// ---------- akce ----------

function saveResult(ctx, data) {
  var F = ctx.s.F;
  var items = Array.isArray(data.results) ? data.results.slice(0, 50) : [];
  items = items.filter(function (it) {
    return it && RE_PAGE.test(String(it.page)) && RE_DISC.test(String(it.discipline)) &&
      typeof it.score === 'number' && isFinite(it.score) && it.score >= 0 && it.score <= MAX_SCORE;
  });
  if (!items.length) return Promise.resolve({ ok: true, results: myResultsArray() });
  var ref = F.doc(ctx.s.db, 'users', ctx.u.uid);
  return F.runTransaction(ctx.s.db, function (tx) {
    return tx.get(ref).then(function (snap) {
      if (!snap.exists()) throw err('auth_required', 'Účet nebyl nalezen. Přihlaste se prosím znovu.');
      var d = snap.data();
      if (d.active === false) throw err('inactive', 'Váš účet byl deaktivován.');
      var map = {};
      var old = d.results || {};
      Object.keys(old).forEach(function (k) { map[k] = old[k]; });
      var now = F.Timestamp.now();
      var changed = false;
      items.forEach(function (it) {
        var k = it.page + '|' + it.discipline;
        var score = Math.trunc(it.score);
        var r = map[k] ? { best: map[k].best, bestAt: map[k].bestAt || null, last: map[k].last, attempts: map[k].attempts || 0 }
                       : { best: null, bestAt: null, last: null, attempts: 0 };
        if (it.attempt === true) { r.attempts += 1; r.last = score; changed = true; }
        if (typeof r.best !== 'number' || score > r.best) { r.best = score; r.bestAt = now; changed = true; }
        if (typeof r.last !== 'number') r.last = null;
        map[k] = r;
      });
      if (changed) tx.update(ref, { results: map });
      d.results = map;
      return d;
    });
  }).then(function (d) {
    myCache = { uid: ctx.u.uid, data: d };
    return { ok: true, results: toResults(ctx.u.uid, d) };
  });
}

function updateMe(ctx, patch) {
  var F = ctx.s.F;
  var ref = F.doc(ctx.s.db, 'users', ctx.u.uid);
  return F.updateDoc(ref, patch).then(function () { return loadMe(ctx); }).then(function (d) {
    return { ok: true, user: toUser(ctx.u.uid, d) };
  });
}

function setRocnik(ctx, data) {
  var r = +data.rocnik || 0;
  if (!(r >= 0 && r <= 4)) throw err('invalid_input', 'Neplatný ročník.');
  return updateMe(ctx, r ? { rocnik: r, rocnikRok: skolniRok() } : { rocnik: null, rocnikRok: null });
}

function updateProfile(ctx, data) {
  var patch = {};
  if ('jmeno' in data) {
    var n = cleanText(data.jmeno, 80);
    if (n.length < 3) throw err('invalid_input', 'Zadejte prosím jméno a příjmení.');
    patch.name = n;
  }
  if ('trida' in data) {
    var t = cleanText(data.trida, 20);
    if (!t) throw err('invalid_input', 'Zadejte prosím třídu.');
    patch.className = t;
  }
  if ('rocnik' in data) {
    var r = +data.rocnik || 0;
    if (!(r >= 1 && r <= 4)) throw err('invalid_input', 'Vyberte prosím ročník.');
    patch.rocnik = r;
    patch.rocnikRok = skolniRok();
  }
  return updateMe(ctx, patch);
}

function deleteMyAccount(ctx) {
  var s = ctx.s, F = s.F, Au = s.Au;
  var ref = F.doc(s.db, 'users', ctx.u.uid);
  function delAuth() {
    return Au.deleteUser(ctx.u).then(null, function (e) {
      if (!e || e.code !== 'auth/requires-recent-login') throw e;
      var provider = new Au.GoogleAuthProvider();
      if (DOMAIN) provider.setCustomParameters({ hd: DOMAIN });
      return Au.reauthenticateWithPopup(ctx.u, provider).then(function () { return Au.deleteUser(ctx.u); });
    });
  }
  // Nejdřív data (dokud je uživatel přihlášený, pravidla to dovolí), pak samotné přihlášení.
  return F.deleteDoc(ref).then(function () {
    myCache = null;
    return delAuth().catch(function () { return Au.signOut(s.auth); });
  }).then(function () { return { ok: true }; });
}

// ---------- administrace ----------

function requireAdmin(ctx) {
  return loadMe(ctx).then(function (d) {
    if (d.role !== 'admin') throw err('forbidden', 'Tento účet nemá administrátorská oprávnění.');
    return ctx;
  });
}

function allUsers(ctx) {
  var F = ctx.s.F;
  return F.getDocs(F.collection(ctx.s.db, 'users')).then(function (qs) {
    var users = [], results = [];
    qs.forEach(function (doc) {
      var d = doc.data();
      users.push(toUser(doc.id, d));
      Array.prototype.push.apply(results, toResults(doc.id, d));
    });
    return { users: users, results: results };
  });
}

function setUserActive(ctx, data) {
  var F = ctx.s.F;
  if (data.userId === ctx.u.uid) throw err('invalid_input', 'Vlastní účet nelze deaktivovat.');
  return F.updateDoc(F.doc(ctx.s.db, 'users', String(data.userId)), { active: data.aktivni === true })
    .then(function () { return { ok: true }; });
}

function deleteUserDoc(ctx, data) {
  var F = ctx.s.F;
  if (data.userId === ctx.u.uid) throw err('invalid_input', 'Vlastní účet nelze smazat.');
  return F.deleteDoc(F.doc(ctx.s.db, 'users', String(data.userId))).then(function () { return { ok: true }; });
}

// Změna konfigurace stránek v transakci (dva admini/karty si zápisy nepřepíšou).
function changeConfig(ctx, fn) {
  var F = ctx.s.F;
  var ref = F.doc(ctx.s.db, 'config', 'pages');
  return F.runTransaction(ctx.s.db, function (tx) {
    return tx.get(ref).then(function (snap) {
      var cfg = snap.exists() ? normConfig(snap.data()) : emptyConfig();
      fn(cfg);
      tx.set(ref, cfg);
      return cfg;
    });
  }).then(function (cfg) { return withConfig({ ok: true }, cfg); });
}

function setPageVisibility(ctx, data) {
  var file = String(data.soubor || '');
  if (!RE_PAGE.test(file)) throw err('invalid_input', 'Neplatná stránka.');
  return changeConfig(ctx, function (cfg) {
    var p = null;
    cfg.pages.forEach(function (x) { if (x.file === file) p = x; });
    if (!p) { p = { file: file, title: file, visible: true, requiresLogin: false }; cfg.pages.push(p); }
    if ('viditelna' in data) p.visible = data.viditelna === true;
    if ('vyzadujePrihlaseni' in data) p.requiresLogin = data.vyzadujePrihlaseni === true;
  });
}

function setTabVisibility(ctx, data) {
  var file = String(data.soubor || ''), tab = String(data.zalozka || '');
  if (!RE_PAGE.test(file) || !RE_TAB.test(tab)) throw err('invalid_input', 'Neplatná záložka.');
  return changeConfig(ctx, function (cfg) {
    var t = null;
    cfg.tabs.forEach(function (x) { if (x.page === file && x.tab === tab) t = x; });
    if (!t) { t = { page: file, tab: tab, title: tab, visible: true }; cfg.tabs.push(t); }
    t.visible = data.viditelna === true;
  });
}

// Doplnění konfigurace: stránky/záložky/disciplíny, které v ní chybí (nové stránky webu,
// převod ze starého serveru). Existující záznamy (a jejich viditelnost) se nemění.
// overwrite = true (převod ze starého serveru): u existujících záznamů převezme i názvy a viditelnost.
function mergeConfig(ctx, data) {
  var add = normConfig(data);
  var overwrite = data.overwrite === true;
  return changeConfig(ctx, function (cfg) {
    var have = {};
    cfg.pages.forEach(function (p) { have['p|' + p.file] = p; });
    cfg.tabs.forEach(function (t) { have['t|' + t.page + '|' + t.tab] = t; });
    cfg.disciplines.forEach(function (d) { have['d|' + d.page + '|' + d.discipline] = d; });
    if (overwrite) {
      add.pages.forEach(function (p) {
        var e = p && have['p|' + p.file];
        if (!e) return;
        if (p.title) e.title = cleanText(p.title, 120);
        e.visible = p.visible !== false;
        e.requiresLogin = p.requiresLogin === true;
      });
      add.tabs.forEach(function (t) {
        var e = t && have['t|' + t.page + '|' + t.tab];
        if (!e) return;
        if (t.title) e.title = cleanText(t.title, 80);
        e.visible = t.visible !== false;
      });
      add.disciplines.forEach(function (d) {
        var e = d && have['d|' + d.page + '|' + d.discipline];
        if (e && d.title) e.title = cleanText(d.title, 80);
      });
    }
    add.pages.forEach(function (p) {
      if (!p || !RE_PAGE.test(String(p.file)) || have['p|' + p.file]) return;
      cfg.pages.push({ file: p.file, title: cleanText(p.title || p.file, 120), visible: p.visible !== false, requiresLogin: p.requiresLogin === true });
      have['p|' + p.file] = 1;
    });
    add.tabs.forEach(function (t) {
      if (!t || !RE_PAGE.test(String(t.page)) || !RE_TAB.test(String(t.tab)) || have['t|' + t.page + '|' + t.tab]) return;
      cfg.tabs.push({ page: t.page, tab: t.tab, title: cleanText(t.title || t.tab, 80), visible: t.visible !== false });
      have['t|' + t.page + '|' + t.tab] = 1;
    });
    add.disciplines.forEach(function (d) {
      if (!d || !RE_PAGE.test(String(d.page)) || !RE_DISC.test(String(d.discipline)) || have['d|' + d.page + '|' + d.discipline]) return;
      cfg.disciplines.push({ page: d.page, discipline: d.discipline, title: cleanText(d.title || d.discipline, 80) });
      have['d|' + d.page + '|' + d.discipline] = 1;
    });
  });
}

// Převod účtů ze starého serveru: pro každý e-mail jeden dokument legacy/{email}.
// Žák, který už se přes Google přihlásil, dostane výsledky rovnou do svého účtu.
// Výsledky ze starého serveru → stejný tvar jako v users/{uid}.results (data jako Timestamp).
function legacyResults(F, map) {
  var out = {};
  if (!map || typeof map !== 'object') return out;
  Object.keys(map).forEach(function (k) {
    var i = k.indexOf('|'), r = map[k];
    if (i < 1 || !r || !RE_PAGE.test(k.slice(0, i)) || !RE_DISC.test(k.slice(i + 1))) return;
    if (typeof r.best !== 'number' || !isFinite(r.best)) return;
    var at = r.bestAt ? new Date(r.bestAt) : null;
    out[k] = {
      best: Math.trunc(r.best),
      bestAt: at && !isNaN(at.getTime()) ? F.Timestamp.fromDate(at) : null,
      last: typeof r.last === 'number' && isFinite(r.last) ? Math.trunc(r.last) : null,
      attempts: typeof r.attempts === 'number' && r.attempts > 0 ? Math.trunc(r.attempts) : 0
    };
  });
  return out;
}

function importLegacy(ctx, data) {
  var F = ctx.s.F, db = ctx.s.db;
  var accounts = Array.isArray(data.accounts) ? data.accounts : [];
  return F.getDocs(F.collection(db, 'users')).then(function (qs) {
    var byEmail = {};
    qs.forEach(function (doc) { var d = doc.data(); if (d.email) byEmail[d.email] = { id: doc.id, d: d }; });
    var batches = [], batch = F.writeBatch(db), ops = 0, merged = 0, stored = 0;
    function op() {
      ops++;
      if (ops >= 450) { batches.push(batch); batch = F.writeBatch(db); ops = 0; }
    }
    accounts.forEach(function (a) {
      var email = String(a.email || '').toLowerCase();
      if (!/^[^@\s\/]+@[^@\s\/]+$/.test(email)) return;
      var r = +a.rocnik;
      var doc = {
        name: cleanText(a.name, 80),
        className: cleanText(a.className, 20),
        rocnik: r >= 1 && r <= 4 ? r : null,
        rocnikRok: r >= 1 && r <= 4 ? (+a.rocnikRok > 2000 ? +a.rocnikRok : skolniRok()) : null,
        results: legacyResults(F, a.results)
      };
      batch.set(F.doc(db, 'legacy', email), doc);
      stored++;
      op();
      var cur = byEmail[email];
      if (cur) {
        var patch = { results: mergeResults(cur.d.results || {}, doc.results) };
        if (!cur.d.className && doc.className) patch.className = doc.className;
        if (typeof cur.d.rocnik !== 'number' && doc.rocnik) { patch.rocnik = doc.rocnik; patch.rocnikRok = doc.rocnikRok; }
        batch.update(F.doc(db, 'users', cur.id), patch);
        merged++;
        op();
      }
    });
    batches.push(batch);
    return batches.reduce(function (p, b) { return p.then(function () { return b.commit(); }); }, Promise.resolve())
      .then(function () { return { ok: true, stored: stored, merged: merged }; });
  });
}

// ---------- vstupní bod ----------

var ACTIONS = {
  me: function (ctx) { return loadMe(ctx).then(function (d) { return { ok: true, user: toUser(ctx.u.uid, d) }; }); },
  getMyResults: function (ctx) {
    return Promise.all([loadMe(ctx), getPageConfigSdk(ctx.s).catch(emptyConfig)]).then(function (r) {
      return withConfig({ ok: true, user: toUser(ctx.u.uid, r[0]), results: toResults(ctx.u.uid, r[0]) }, r[1]);
    });
  },
  saveResult: saveResult,
  setRocnik: setRocnik,
  updateProfile: updateProfile,
  deleteMyAccount: deleteMyAccount,
  logout: function () { return signOutFb().then(function () { return { ok: true }; }); },

  adminOverview: function (ctx) {
    return requireAdmin(ctx).then(function () {
      return Promise.all([allUsers(ctx), getPageConfigSdk(ctx.s)]);
    }).then(function (r) { return withConfig({ ok: true, users: r[0].users, results: r[0].results }, r[1]); });
  },
  listUsers: function (ctx) { return requireAdmin(ctx).then(allUsers).then(function (r) { return { ok: true, users: r.users }; }); },
  listResults: function (ctx) { return requireAdmin(ctx).then(allUsers).then(function (r) { return { ok: true, results: r.results }; }); },
  setUserActive: function (ctx, d) { return requireAdmin(ctx).then(function () { return setUserActive(ctx, d); }); },
  deleteUser: function (ctx, d) { return requireAdmin(ctx).then(function () { return deleteUserDoc(ctx, d); }); },
  setPageVisibility: function (ctx, d) { return requireAdmin(ctx).then(function () { return setPageVisibility(ctx, d); }); },
  setTabVisibility: function (ctx, d) { return requireAdmin(ctx).then(function () { return setTabVisibility(ctx, d); }); },
  mergeConfig: function (ctx, d) { return requireAdmin(ctx).then(function () { return mergeConfig(ctx, d); }); },
  importLegacy: function (ctx, d) { return requireAdmin(ctx).then(function () { return importLegacy(ctx, d); }); }
};

// Akce, které starý server měl a s Google účty nedávají smysl.
var UNSUPPORTED = { login: 1, registerStart: 1, registerFinish: 1, resetStart: 1, resetFinish: 1, changePassword: 1, resetPassword: 1 };

export function call(action, data) {
  data = data || {};
  if (action === 'getPageConfig') {
    return getPageConfigRest().then(function (cfg) { return withConfig({ ok: true }, cfg); });
  }
  if (UNSUPPORTED[action]) return Promise.reject(err('unsupported', 'S přihlašováním přes Google tohle není potřeba.'));
  var fn = ACTIONS[action];
  if (!fn) return Promise.reject(err('unknown_action', 'Neznámá akce: ' + action));
  return currentFbUser().then(function (ctx) {
    return fn(ctx, data);
  }).then(null, function (e) { throw mapError(e); });
}

export { signIn, signOutFb as signOut };

// Předem stáhnout knihovny (přihlašovací stránka) — okno Googlu se pak otevře hned po kliknutí.
export function preload() { return sdk().then(function () { return true; }, function () { return false; }); }
