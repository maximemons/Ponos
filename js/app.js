import { auth, db, googleProvider } from "./firebase-config.js";
import { prepareImage } from "./images.js";
import { buildReportPdf } from "./report-pdf.js";
import {
  KINDS, KIND_ORDER, COLORS, ICONS, DEFAULT_TYPES, FLOWS, intensityLabel, intensityLevel
} from "./catalog.js";
import {
  onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signOut
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";
import {
  collection, doc, onSnapshot, getDoc, getDocs, setDoc, updateDoc, writeBatch,
  serverTimestamp, terminate, clearIndexedDbPersistence
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js";

/* =========================================================
   État et outils
   ========================================================= */

const state = {
  user: null,
  profile: {},
  types: [],
  episodes: [],
  doctors: [],
  entries: {},            // entrées du suivi ouvert : { [episodeId]: [...] }
  ready: { types: false, episodes: false, doctors: false, profile: false },
  unsub: [],
  entriesSub: null,       // { id, unsub }
  filter: "open",
  calMonth: null,         // "AAAA-MM"
  route: null
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const plural = (n, one, many) => (Math.abs(n) < 2 ? one : many);
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

const userRef = () => doc(db, "users", state.user.uid);
const userCol = name => collection(db, "users", state.user.uid, name);
const userDoc = (name, id) => doc(db, "users", state.user.uid, name, id);
const entriesCol = epId => collection(db, "users", state.user.uid, "episodes", epId, "entries");
const entryDoc = (epId, id) => doc(db, "users", state.user.uid, "episodes", epId, "entries", id);
const filesCol = epId => collection(db, "users", state.user.uid, "episodes", epId, "files");
const fileDoc = (epId, id) => doc(db, "users", state.user.uid, "episodes", epId, "files", id);

const myName = () => state.profile.name || state.user?.displayName || (state.user?.email || "moi").split("@")[0];

/* ---------- Dates : jours au format "AAAA-MM-JJ", heure locale ---------- */

const pad = n => String(n).padStart(2, "0");
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayToDate = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = dayToDate(k); d.setDate(d.getDate() + n); return dayKey(d); };
const diffDays = (a, b) => Math.round((dayToDate(b) - dayToDate(a)) / 86400000);
const today = () => dayKey();
const validDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k || "");

const dfLong = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const dfShort = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const dfWeekday = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const dfWeekdayY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const dfMonth = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });

const fmtDay = k => (k ? dfLong.format(dayToDate(k)) : "");
const fmtDayShort = k => {
  if (!k) return "";
  const d = dayToDate(k);
  return d.getFullYear() === new Date().getFullYear() ? dfShort.format(d) : dfLong.format(d);
};
const fmtWeekday = k => {
  const d = dayToDate(k);
  return cap((d.getFullYear() === new Date().getFullYear() ? dfWeekday : dfWeekdayY).format(d));
};
function relDay(k) {
  const n = diffDays(k, today());
  if (n === 0) return "aujourd’hui";
  if (n === 1) return "hier";
  if (n > 1 && n < 7) return `il y a ${n} jours`;
  return `le ${fmtDayShort(k)}`;
}

/* ---------- Libellés ---------- */

const typeById = id => state.types.find(t => t.id === id);
const doctorById = id => state.doctors.find(d => d.id === id);
const episodeById = id => state.episodes.find(e => e.id === id);
const kindOne = k => KINDS[k]?.one || "Suivi";
const inkClass = color => `ink-${COLORS[color] ? color : "encre"}`;
const lvlClass = n => `lvl-${intensityLevel(n)}`;
const flowLabel = v => FLOWS.find(f => f[0] === v)?.[1] || "";

function doctorName(d, withTitle = true) {
  if (!d) return "";
  const n = [d.firstName, d.lastName].filter(Boolean).join(" ");
  return withTitle ? `Dr ${n}` : n;
}

function episodeEnd(ep) {
  return ep.status === "closed" ? (ep.endDay || ep.lastDay || ep.startDay) : today();
}
function episodeDates(ep) {
  if (ep.status === "closed") {
    const end = ep.endDay || ep.lastDay;
    return end && end !== ep.startDay ? `Du ${fmtDayShort(ep.startDay)} au ${fmtDayShort(end)}` : `Le ${fmtDayShort(ep.startDay)}`;
  }
  const n = diffDays(ep.startDay, today()) + 1;
  return n <= 1 ? "Depuis aujourd’hui" : `Depuis le ${fmtDayShort(ep.startDay)} · ${n} jours`;
}
const dayNumber = (ep, k) => diffDays(ep.startDay, k) + 1;

/* =========================================================
   Toast, panneaux, confirmation
   ========================================================= */

let toastTimer;
function toast(msg, isError = false) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.toggle("is-error", isError);
  el.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-visible"), isError ? 5000 : 2600);
}

const sheets = new Set();

function openSheet({ title, body, footer = "", onMount, onClose, wide = false }) {
  const root = $("#sheet-root");
  const wrap = document.createElement("div");
  wrap.className = "sheet-backdrop";
  wrap.innerHTML = `
    <div class="sheet${wide ? " sheet--wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="sheet-head">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" type="button" data-close aria-label="Fermer"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="sheet-body">${body}</div>
      ${footer ? `<div class="sheet-foot">${footer}</div>` : ""}
    </div>`;
  root.appendChild(wrap);
  document.body.classList.add("no-scroll");
  requestAnimationFrame(() => wrap.classList.add("is-open"));
  const prevFocus = document.activeElement;
  let closed = false;

  const onKey = e => { if (e.key === "Escape" && [...sheets].pop() === api) api.close(); };
  document.addEventListener("keydown", onKey);
  wrap.addEventListener("click", e => {
    if (e.target === wrap || e.target.closest("[data-close]")) api.close();
  });

  const api = {
    el: wrap.querySelector(".sheet"),
    close() {
      if (closed) return;
      closed = true;
      sheets.delete(api);
      document.removeEventListener("keydown", onKey);
      wrap.classList.remove("is-open");
      onClose?.();
      setTimeout(() => {
        wrap.remove();
        if (!root.children.length) document.body.classList.remove("no-scroll");
        prevFocus?.focus?.({ preventScroll: true });
      }, 220);
    }
  };
  sheets.add(api);
  onMount?.(api);
  return api;
}

const closeAllSheets = () => [...sheets].forEach(s => s.close());

function confirmSheet({ title, text, confirm = "Confirmer", danger = false }) {
  return new Promise(resolve => {
    let done = false;
    openSheet({
      title,
      body: `<p class="sheet-text">${text}</p>`,
      footer: `<button class="btn btn-ghost" type="button" data-close>Annuler</button>
               <button class="btn ${danger ? "btn-danger" : "btn-primary"}" type="button" data-ok>${esc(confirm)}</button>`,
      onClose: () => { if (!done) resolve(false); },
      onMount: api => api.el.querySelector("[data-ok]").addEventListener("click", () => {
        done = true; resolve(true); api.close();
      })
    });
  });
}

// Écrit sans attendre le serveur : hors ligne, l'écriture part au retour du réseau
function commit(batch, errMsg = "Enregistrement impossible.") {
  batch.commit().catch(err => { console.error(err); toast(errMsg, true); });
}

/* =========================================================
   Petits composants
   ========================================================= */

function seg(name, opts, value, cls = "") {
  return `<div class="seg ${cls}" role="radiogroup">${opts.map(([v, label, icon]) => `
    <label class="seg-opt">
      <input type="radio" name="${name}" value="${esc(v)}" ${v === value ? "checked" : ""}>
      <span>${icon ? `<i class="fa-solid fa-${icon}" aria-hidden="true"></i>` : ""}${esc(label)}</span>
    </label>`).join("")}</div>`;
}
const radioValue = (root, name) => $(`input[name="${name}"]:checked`, root)?.value;

function chip(text, cls = "") {
  return `<span class="chip ${cls}">${esc(text)}</span>`;
}

function intensityBadge(n) {
  if (n == null) return "";
  return `<span class="int-badge ${lvlClass(n)}" title="${esc(intensityLabel(n))}"><b>${n}</b>/10</span>`;
}

// Bande de points : un point par jour, rempli selon l'intensité
function dotStrip(ep, n = 14) {
  const end = episodeEnd(ep);
  const days = ep.days || {};
  let html = "";
  for (let i = n - 1; i >= 0; i--) {
    const k = addDays(end, -i);
    const before = k < ep.startDay;
    const v = days[k];
    const cls = before ? "dot dot--off" : v == null ? "dot" : v < 0 ? "dot dot--noted" : `dot dot--on ${lvlClass(v)}`;
    html += `<i class="${cls}" title="${esc(fmtDayShort(k))}${v != null && v >= 0 ? ` · ${v}/10` : ""}"></i>`;
  }
  return `<div class="dots" aria-hidden="true">${html}</div>`;
}

/* =========================================================
   Photos
   ========================================================= */

const fileCache = new Map();
async function loadFile(epId, fileId) {
  const k = `${epId}/${fileId}`;
  if (fileCache.has(k)) return fileCache.get(k);
  const p = getDoc(fileDoc(epId, fileId)).then(s => s.data()?.data || null).catch(() => null);
  fileCache.set(k, p);
  const v = await p;
  if (!v) fileCache.delete(k);
  return v;
}

function openPhoto(epId, photo) {
  openSheet({
    title: "Photo",
    wide: true,
    body: `<figure class="photo-view"><img src="${esc(photo.thumb)}" alt="Photo"><figcaption class="muted">Chargement…</figcaption></figure>`,
    onMount(api) {
      loadFile(epId, photo.fileId).then(src => {
        const cap = $("figcaption", api.el);
        if (src) { $("img", api.el).src = src; cap.remove(); }
        else cap.textContent = "Photo en taille réelle indisponible hors ligne.";
      });
    }
  });
}

/* =========================================================
   Connexion Google
   ========================================================= */

const AUTH_ERRORS = {
  "auth/network-request-failed": "Pas de connexion réseau. Réessaie une fois en ligne.",
  "auth/too-many-requests": "Trop de tentatives. Patiente quelques minutes puis réessaie.",
  "auth/unauthorized-domain": "Ce domaine n’est pas autorisé : ajoute-le dans Firebase › Authentication › Paramètres › Domaines autorisés.",
  "auth/operation-not-allowed": "La connexion Google n’est pas activée dans Firebase › Authentication.",
  "auth/popup-blocked": "La fenêtre de connexion a été bloquée par le navigateur."
};

function showLoginError(err) {
  if (!err || ["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(err.code)) return;
  const el = $("#login-error");
  el.textContent = AUTH_ERRORS[err.code] || `Connexion impossible (${err.code || err.message}).`;
  el.classList.remove("hidden");
}

const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;

$("#btn-login-google").addEventListener("click", async () => {
  $("#login-error").classList.add("hidden");
  try {
    if (isStandalone()) return await signInWithRedirect(auth, googleProvider);
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    if (err.code === "auth/popup-blocked") return signInWithRedirect(auth, googleProvider);
    showLoginError(err);
  }
});

// Déconnexion : on efface aussi le cache local, rien ne reste sur l'appareil
async function logout() {
  stopEntriesSub();
  state.unsub.forEach(u => u());
  state.unsub = [];
  try { await signOut(auth); } catch (err) { console.error(err); }
  try { await terminate(db); await clearIndexedDbPersistence(db); } catch (err) { console.warn(err); }
  location.replace(location.pathname + "#/");
  location.reload();
}

/* =========================================================
   Données
   ========================================================= */

async function ensureSeed() {
  try {
    const snap = await getDoc(userRef());
    if (snap.exists() && snap.data().seeded) return;
    const batch = writeBatch(db);
    DEFAULT_TYPES.forEach((t, i) => batch.set(userDoc("types", `def-${t.key}`), { ...t, order: i, createdAt: serverTimestamp() }));
    batch.set(userRef(), { seeded: true, createdAt: serverTimestamp() }, { merge: true });
    commit(batch);
  } catch (err) {
    console.warn("Catalogue de départ non créé (hors ligne ?)", err);
  }
}

function subscribe() {
  state.unsub.forEach(u => u());
  state.unsub = [];
  state.ready = { types: false, episodes: false, doctors: false, profile: false };

  state.unsub.push(onSnapshot(userRef(), snap => {
    state.profile = snap.data()?.profile || {};
    state.ready.profile = true;
    renderAccountBits();
    rerender();
  }, err => { console.error(err); state.ready.profile = true; rerender(); }));

  state.unsub.push(onSnapshot(userCol("types"), snap => {
    state.types = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    state.ready.types = true;
    rerender();
  }, err => { console.error(err); toast("Lecture de ta liste impossible.", true); }));

  state.unsub.push(onSnapshot(userCol("episodes"), snap => {
    state.episodes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    state.ready.episodes = true;
    rerender();
  }, err => { console.error(err); toast("Lecture du carnet impossible.", true); }));

  state.unsub.push(onSnapshot(userCol("doctors"), snap => {
    state.doctors = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    state.ready.doctors = true;
    rerender();
  }, err => { console.error(err); toast("Lecture de tes médecins impossible.", true); }));
}

const dataReady = () => Object.values(state.ready).every(Boolean);

const sortTypes = list => [...list].sort((a, b) =>
  KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, "fr"));

const sortEntries = list => [...list].sort((a, b) =>
  (a.day + (a.time || "")).localeCompare(b.day + (b.time || "")) || (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));

/* ---------- Résumé d'un suivi (calculé depuis ses entrées) ---------- */

function computeSummary(entries) {
  const days = {};
  let sum = 0, cnt = 0, max = null, cover = null;
  const sorted = sortEntries(entries);
  for (const e of sorted) {
    const v = e.intensity == null ? -1 : e.intensity;
    days[e.day] = Math.max(days[e.day] ?? -1, v);
    if (e.intensity != null) { sum += e.intensity; cnt++; max = Math.max(max ?? 0, e.intensity); }
    if (e.photos?.length) cover = e.photos[e.photos.length - 1].thumb;
  }
  const last = sorted[sorted.length - 1];
  return {
    days,
    entryCount: Object.keys(days).length,
    lastDay: last?.day || null,
    lastIntensity: last ? (last.intensity ?? null) : null,
    maxIntensity: max,
    avgIntensity: cnt ? Math.round((sum / cnt) * 10) / 10 : null,
    cover
  };
}

const norm = o => JSON.stringify(o, (k, v) => (v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

function syncSummary(ep, entries) {
  const s = computeSummary(entries);
  const cur = {};
  for (const k of Object.keys(s)) cur[k] = ep[k] ?? (k === "days" ? {} : null);
  if (norm(cur) === norm(s)) return;
  updateDoc(userDoc("episodes", ep.id), { ...s, updatedAt: serverTimestamp() }).catch(err => console.error(err));
}

function ensureEntriesSub(id) {
  if (state.entriesSub?.id === id) return;
  stopEntriesSub();
  const unsub = onSnapshot(entriesCol(id), { includeMetadataChanges: false }, snap => {
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    state.entries[id] = list;
    const ep = episodeById(id);
    if (ep && (!snap.metadata.fromCache || snap.metadata.hasPendingWrites)) syncSummary(ep, list);
    if (state.route?.name === "episode" && state.route.id === id) render();
  }, err => { console.error(err); toast("Lecture des jours impossible.", true); });
  state.entriesSub = { id, unsub };
}
function stopEntriesSub() {
  state.entriesSub?.unsub();
  state.entriesSub = null;
}

async function fetchEntries(epId) {
  if (state.entriesSub?.id === epId && state.entries[epId]) return state.entries[epId];
  const snap = await getDocs(entriesCol(epId));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

/* =========================================================
   Navigation
   ========================================================= */

function parseRoute() {
  const h = location.hash.replace(/^#\/?/, "");
  const [path, qs] = h.split("?");
  const parts = path.split("/").filter(Boolean);
  const query = new URLSearchParams(qs || "");
  if (parts[0] === "calendrier") return { name: "calendar", query };
  if (parts[0] === "liste") return { name: "list", query };
  if (parts[0] === "profil") return { name: "profile", query };
  if (parts[0] === "nouveau") return { name: "new", query };
  if (parts[0] === "s" && parts[1]) return { name: "episode", id: decodeURIComponent(parts[1]), query };
  return { name: "home", query };
}

// Un changement de données ne redessine pas le formulaire en cours de saisie
function rerender() {
  if (!state.user) return;
  if (state.route?.name === "new" && state.route.mounted) return;
  render();
}

function setTopbar({ title, kicker = "", back = false, tab = null, fab = null, actions = "" }) {
  $("#topbar-title").textContent = title;
  $("#topbar-kicker").textContent = kicker;
  $("#btn-back").classList.toggle("hidden", !back);
  $("#btn-home").classList.toggle("hidden", back);
  $("#topbar-actions").innerHTML = actions;
  $$(".tabbar a").forEach(a => a.classList.toggle("is-active", a.dataset.tab === tab));
  const f = $("#fab");
  if (fab) {
    f.innerHTML = `<i class="fa-solid fa-${fab.icon}" aria-hidden="true"></i><span>${esc(fab.label)}</span>`;
    f.onclick = fab.action;
    f.classList.remove("hidden");
  } else {
    f.classList.add("hidden");
    f.onclick = null;
  }
}

function render() {
  const route = parseRoute();
  state.route = route;
  const view = $("#view");
  if (route.name !== "episode") stopEntriesSub();
  if (!dataReady()) {
    setTopbar({ title: "Ponos" });
    view.innerHTML = `<div class="loading"><svg class="brand-mark brand-mark--lg"><use href="#mark"/></svg></div>`;
    return;
  }
  if (route.name === "home") renderHome(view);
  else if (route.name === "calendar") renderCalendar(view);
  else if (route.name === "list") renderList(view);
  else if (route.name === "profile") renderProfile(view);
  else if (route.name === "new") { renderNew(view, route); route.mounted = true; }
  else if (route.name === "episode") renderEpisode(view, route);
}

window.addEventListener("hashchange", () => {
  closeAllSheets();
  render();
  window.scrollTo(0, 0);
  $("#view").focus({ preventScroll: true });
});

let navDepth = 0;
window.addEventListener("hashchange", () => { navDepth++; });
$("#btn-back").addEventListener("click", () => {
  if (navDepth > 0) history.back();
  else location.hash = "#/";
});
$("#btn-account").addEventListener("click", () => { location.hash = "#/profil"; });

/* =========================================================
   Carnet (accueil)
   ========================================================= */

function episodeCard(ep) {
  const closed = ep.status === "closed";
  return `
    <a class="ep-card ${inkClass(ep.color)}${closed ? " is-closed" : ""}" href="#/s/${encodeURIComponent(ep.id)}">
      <span class="tape" aria-hidden="true"></span>
      <span class="ep-icon"><i class="fa-solid fa-${esc(ep.icon || "notes-medical")}" aria-hidden="true"></i></span>
      <span class="ep-body">
        <span class="ep-type">${esc(ep.typeName)}${ep.zone ? ` · ${esc(ep.zone)}` : ""}</span>
        <span class="ep-title">${esc(ep.title)}</span>
        <span class="ep-meta">${esc(episodeDates(ep))}${ep.entryCount ? ` · ${ep.entryCount} ${plural(ep.entryCount, "jour noté", "jours notés")}` : ""}</span>
        ${dotStrip(ep)}
      </span>
      ${ep.cover ? `<img class="ep-thumb" src="${esc(ep.cover)}" alt="">` : ""}
      ${closed ? `<span class="stamp">Terminé</span>` : (ep.lastIntensity != null ? intensityBadge(ep.lastIntensity) : "")}
    </a>`;
}

const sortEpisodes = (a, b) =>
  (b.lastDay || b.startDay).localeCompare(a.lastDay || a.startDay) || (b.startDay || "").localeCompare(a.startDay || "");

function renderHome(view) {
  setTopbar({
    title: "Mon carnet",
    kicker: fmtWeekday(today()),
    tab: "home",
    fab: { icon: "feather-pointed", label: "Nouveau suivi", action: () => { location.hash = "#/nouveau"; } }
  });

  const open = state.episodes.filter(e => e.status !== "closed").sort(sortEpisodes);
  const closed = state.episodes.filter(e => e.status === "closed").sort(sortEpisodes);
  const list = state.filter === "open" ? open : state.filter === "closed" ? closed : [...open, ...closed];
  const t = today();
  const todo = open.filter(e => !(e.days || {})[t]);

  if (!state.episodes.length) {
    view.innerHTML = `
      <section class="page page--blank">
        <p class="hand hand--xl">Ton carnet est encore vierge.</p>
        <p>Une migraine, une entorse, des règles douloureuses ? Ouvre un suivi, puis note chaque jour comment ça va : l’intensité, ce que tu ressens, ce que tu as pris, une photo si besoin.</p>
        <a class="btn btn-primary" href="#/nouveau"><i class="fa-solid fa-feather-pointed" aria-hidden="true"></i>Commencer un suivi</a>
        <p class="muted small">Ta liste de départ (douleurs, blessures, cycle…) se modifie dans <a href="#/liste">Ma liste</a>.</p>
      </section>`;
    return;
  }

  view.innerHTML = `
    ${todo.length ? `
      <section class="today-note">
        <p class="hand">Pas encore noté aujourd’hui :</p>
        <div class="today-list">
          ${todo.map(e => `<a class="today-btn ${inkClass(e.color)}" href="#/s/${encodeURIComponent(e.id)}?noter=1">
            <i class="fa-solid fa-${esc(e.icon || "notes-medical")}" aria-hidden="true"></i>${esc(e.title)}<i class="fa-solid fa-plus" aria-hidden="true"></i></a>`).join("")}
        </div>
      </section>` : ""}
    ${seg("filter", [["open", `En cours (${open.length})`], ["closed", `Terminés (${closed.length})`], ["all", "Tout"]], state.filter, "seg--filter")}
    <section class="ep-list">
      ${list.length ? list.map(episodeCard).join("") : `<p class="empty hand">Rien par ici.</p>`}
    </section>`;

  $$("input[name=filter]", view).forEach(i => i.addEventListener("change", () => { state.filter = i.value; render(); }));
}

/* =========================================================
   Nouveau suivi
   ========================================================= */

const ZONES = [
  "Tête", "Front", "Tempe gauche", "Tempe droite", "Nuque", "Mâchoire", "Épaule gauche", "Épaule droite",
  "Bras", "Coude", "Poignet gauche", "Poignet droit", "Main", "Doigt", "Dos", "Haut du dos", "Lombaires",
  "Ventre", "Bas-ventre", "Hanche", "Fesse", "Cuisse", "Genou gauche", "Genou droit", "Mollet",
  "Cheville gauche", "Cheville droite", "Pied", "Orteil"
];

function typePicker(selectedId) {
  const types = sortTypes(state.types);
  return KIND_ORDER.map(k => {
    const list = types.filter(t => t.kind === k);
    if (!list.length) return "";
    return `
      <fieldset class="type-group">
        <legend>${esc(KINDS[k].label)}</legend>
        <div class="type-grid">
          ${list.map(t => `
            <label class="type-opt ${inkClass(t.color)}">
              <input type="radio" name="type" value="${esc(t.id)}" ${t.id === selectedId ? "checked" : ""}>
              <span><i class="fa-solid fa-${esc(t.icon)}" aria-hidden="true"></i>${esc(t.name)}</span>
            </label>`).join("")}
        </div>
      </fieldset>`;
  }).join("");
}

function renderNew(view, route) {
  setTopbar({ title: "Nouveau suivi", back: true });
  if (!state.types.length) {
    view.innerHTML = `
      <section class="page page--blank">
        <p class="hand hand--xl">Ta liste est vide.</p>
        <p>Ajoute une douleur ou une blessure dans ta liste, ou remets les éléments de base.</p>
        <a class="btn btn-primary" href="#/liste"><i class="fa-solid fa-list-ul" aria-hidden="true"></i>Ouvrir ma liste</a>
      </section>`;
    return;
  }
  const preset = route.query.get("type");
  const t0 = typeById(preset);

  view.innerHTML = `
    <form class="page form-page" id="new-form" novalidate>
      <p class="hand hand--lg">Qu’est-ce qui t’arrive ?</p>
      ${typePicker(t0?.id)}

      <label class="field"><span>Titre du suivi</span>
        <input name="title" maxlength="120" required value="${esc(t0?.name || "")}" placeholder="Ex. Entorse cheville droite">
      </label>
      <label class="field" data-zone><span>Où ? <em>(facultatif)</em></span>
        <input name="zone" maxlength="80" list="zones" autocomplete="off" placeholder="Ex. Genou gauche">
        <datalist id="zones">${ZONES.map(z => `<option value="${esc(z)}">`).join("")}</datalist>
      </label>
      <label class="field"><span>Depuis le</span>
        <input name="startDay" type="date" required value="${today()}" max="${today()}">
      </label>
      <label class="field"><span>Contexte <em>(facultatif)</em></span>
        <textarea name="notes" class="lined" maxlength="4000" rows="3" placeholder="Comment c’est arrivé, ce qui a déclenché, ce qu’a dit le médecin…"></textarea>
      </label>
      <label class="check"><input type="checkbox" name="firstDay" checked><span>Noter la première journée tout de suite</span></label>

      <button class="btn btn-primary btn-block" type="submit"><i class="fa-solid fa-book-open" aria-hidden="true"></i>Ouvrir ce suivi</button>
    </form>`;

  const form = $("#new-form", view);
  let titleTouched = false;
  form.title.addEventListener("input", () => { titleTouched = form.title.value.trim() !== ""; });
  const onType = () => {
    const t = typeById(radioValue(form, "type"));
    if (!t) return;
    if (!titleTouched) form.title.value = t.name;
    $("[data-zone]", form).classList.toggle("hidden", t.kind === "cycle");
  };
  $$("input[name=type]", form).forEach(i => i.addEventListener("change", onType));
  onType();

  form.addEventListener("submit", e => {
    e.preventDefault();
    const t = typeById(radioValue(form, "type"));
    if (!t) return toast("Choisis d’abord ce que tu veux suivre.", true);
    const title = form.title.value.trim() || t.name;
    const startDay = validDay(form.startDay.value) ? form.startDay.value : today();
    const id = newId();
    setDoc(userDoc("episodes", id), {
      typeId: t.id, typeKey: t.key || null, typeName: t.name, kind: t.kind, icon: t.icon, color: t.color,
      symptoms: t.symptoms || [],
      title, zone: t.kind === "cycle" ? "" : form.zone.value.trim(),
      startDay, endDay: null, status: "open", notes: form.notes.value.trim(),
      days: {}, entryCount: 0, lastDay: null, lastIntensity: null, maxIntensity: null, avgIntensity: null, cover: null,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    }).catch(err => { console.error(err); toast("Le suivi n’a pas pu être créé.", true); });
    location.replace(`#/s/${encodeURIComponent(id)}${form.firstDay.checked ? `?noter=1&jour=${startDay}` : ""}`);
  });
}

/* =========================================================
   Un suivi
   ========================================================= */

function intensityChart(ep, entries) {
  const s = computeSummary(entries);
  const end = episodeEnd(ep);
  const total = diffDays(ep.startDay, end) + 1;
  const n = Math.min(Math.max(total, 14), 60);   // au moins deux semaines, pour garder des barres fines
  const from = addDays(end, -(n - 1));
  if (!entries.some(e => e.intensity != null)) return "";
  let bars = "";
  for (let i = 0; i < n; i++) {
    const k = addDays(from, i);
    const v = s.days[k];
    const x = i * 10 + 2;
    if (k < ep.startDay) continue;
    if (v == null) bars += `<circle cx="${x + 3}" cy="58" r="1" class="bar-empty"/>`;
    else if (v < 0) bars += `<circle cx="${x + 3}" cy="57" r="2" class="bar-noted"/>`;
    else {
      const h = Math.max(2, v * 5.2);
      bars += `<rect x="${x}" y="${60 - h}" width="6" height="${h}" rx="2" class="bar ${lvlClass(v)}"><title>${esc(fmtDayShort(k))} · ${v}/10</title></rect>`;
    }
  }
  return `
    <figure class="chart">
      <svg viewBox="0 0 ${n * 10} 62" preserveAspectRatio="none" role="img" aria-label="Intensité jour par jour">
        <line x1="0" y1="34" x2="${n * 10}" y2="34" class="grid"/><line x1="0" y1="8" x2="${n * 10}" y2="8" class="grid"/>
        ${bars}
      </svg>
      <figcaption><span>${esc(fmtDayShort(from))}</span><span>${n < total ? `${n} derniers jours` : ""}</span><span>${esc(fmtDayShort(end))}</span></figcaption>
    </figure>`;
}

function entryHtml(ep, e) {
  return `
    <article class="entry" data-entry="${esc(e.id)}" tabindex="0" role="button" aria-label="Modifier cette page">
      <header class="entry-head">
        ${e.time ? `<span class="entry-time">${esc(e.time)}</span>` : ""}
        ${intensityBadge(e.intensity)}
        ${e.intensity != null ? `<span class="muted small">${esc(intensityLabel(e.intensity))}</span>` : ""}
        ${e.flow ? `<span class="flow flow--${esc(e.flow)}"><i class="fa-solid fa-droplet" aria-hidden="true"></i>${esc(flowLabel(e.flow))}</span>` : ""}
      </header>
      ${e.symptoms?.length ? `<div class="chips">${e.symptoms.map(s => chip(s)).join("")}</div>` : ""}
      ${e.care ? `<p class="care"><i class="fa-solid fa-pills" aria-hidden="true"></i>${esc(e.care)}</p>` : ""}
      ${e.note ? `<p class="note">${esc(e.note)}</p>` : ""}
      ${e.photos?.length ? `<div class="polaroids">${e.photos.map((p, i) => `
        <button type="button" class="polaroid" data-photo="${esc(p.fileId)}" style="--r:${((i * 37) % 7) - 3}deg" aria-label="Voir la photo">
          <img src="${esc(p.thumb)}" alt="">
        </button>`).join("")}</div>` : ""}
    </article>`;
}

function renderEpisode(view, route) {
  const ep = episodeById(route.id);
  if (!ep) {
    setTopbar({ title: "Suivi", back: true });
    view.innerHTML = `<section class="page page--blank"><p class="hand hand--lg">Ce suivi n’existe plus.</p><a class="btn btn-ghost" href="#/">Retour au carnet</a></section>`;
    return;
  }
  ensureEntriesSub(ep.id);
  const closed = ep.status === "closed";
  const entries = state.entries[ep.id];

  setTopbar({
    title: ep.title,
    kicker: `${kindOne(ep.kind)} · ${ep.typeName}`,
    back: true,
    actions: `<button class="icon-btn" type="button" data-share aria-label="Envoyer à mon médecin"><i class="fa-solid fa-paper-plane"></i></button>`,
    fab: { icon: "plus", label: "Ajouter un jour", action: () => openEntrySheet(ep) }
  });
  $("[data-share]").onclick = () => openShareSheet({ episodeId: ep.id });

  const sorted = entries ? sortEntries(entries).reverse() : [];
  const byDay = new Map();
  sorted.forEach(e => { if (!byDay.has(e.day)) byDay.set(e.day, []); byDay.get(e.day).push(e); });
  const s = entries ? computeSummary(entries) : null;

  view.innerHTML = `
    <section class="ep-head page ${inkClass(ep.color)}">
      <span class="tape" aria-hidden="true"></span>
      <div class="ep-head-top">
        <span class="ep-icon ep-icon--lg"><i class="fa-solid fa-${esc(ep.icon || "notes-medical")}" aria-hidden="true"></i></span>
        <div>
          <p class="ep-type">${esc(ep.typeName)}${ep.zone ? ` · ${esc(ep.zone)}` : ""}</p>
          <h2 class="hand hand--xl">${esc(ep.title)}</h2>
          <p class="ep-meta">${esc(episodeDates(ep))}</p>
        </div>
        ${closed ? `<span class="stamp">Terminé</span>` : ""}
      </div>
      ${s ? `
        <dl class="stats">
          <div><dt>Jours notés</dt><dd>${s.entryCount}</dd></div>
          <div><dt>Moyenne</dt><dd>${s.avgIntensity != null ? `${String(s.avgIntensity).replace(".", ",")}<small>/10</small>` : "–"}</dd></div>
          <div><dt>Pic</dt><dd>${s.maxIntensity != null ? `${s.maxIntensity}<small>/10</small>` : "–"}</dd></div>
        </dl>
        ${intensityChart(ep, entries)}` : ""}
      ${ep.notes ? `<p class="ep-notes">${esc(ep.notes)}</p>` : ""}
      <div class="ep-actions">
        <button class="btn btn-ghost btn-small" type="button" data-act="edit"><i class="fa-solid fa-pen" aria-hidden="true"></i>Modifier</button>
        <button class="btn btn-ghost btn-small" type="button" data-act="share"><i class="fa-solid fa-file-pdf" aria-hidden="true"></i>Envoyer au médecin</button>
        <button class="btn btn-ghost btn-small" type="button" data-act="toggle"><i class="fa-solid fa-${closed ? "rotate-left" : "check"}" aria-hidden="true"></i>${closed ? "Rouvrir" : "Terminer"}</button>
        <button class="btn btn-ghost btn-small btn-danger-text" type="button" data-act="delete"><i class="fa-solid fa-trash" aria-hidden="true"></i>Supprimer</button>
      </div>
    </section>

    <section class="journal">
      ${!entries ? `<div class="loading"><svg class="brand-mark"><use href="#mark"/></svg></div>`
        : !sorted.length ? `<div class="page page--blank"><p class="hand hand--lg">Aucune page pour l’instant.</p>
            <button class="btn btn-primary" type="button" data-act="add"><i class="fa-solid fa-plus" aria-hidden="true"></i>Noter aujourd’hui</button></div>`
        : [...byDay.entries()].map(([day, list]) => `
          <div class="day-page">
            <h3 class="day-title hand"><span>${esc(fmtWeekday(day))}</span><small>Jour ${dayNumber(ep, day)}</small></h3>
            ${list.map(e => entryHtml(ep, e)).join("")}
          </div>`).join("")}
    </section>`;

  $$("[data-act]", view).forEach(b => b.addEventListener("click", () => {
    const a = b.dataset.act;
    if (a === "edit") openEpisodeSheet(ep);
    else if (a === "share") openShareSheet({ episodeId: ep.id });
    else if (a === "toggle") toggleEpisode(ep);
    else if (a === "delete") deleteEpisode(ep);
    else if (a === "add") openEntrySheet(ep);
  }));
  $$("[data-entry]", view).forEach(el => {
    const open = ev => {
      if (ev.target.closest("[data-photo]")) return;
      const e = (state.entries[ep.id] || []).find(x => x.id === el.dataset.entry);
      if (e) openEntrySheet(ep, e);
    };
    el.addEventListener("click", open);
    el.addEventListener("keydown", ev => { if (ev.key === "Enter" && ev.target === el) open(ev); });
  });
  $$("[data-photo]", view).forEach(b => b.addEventListener("click", () => {
    const e = (state.entries[ep.id] || []).find(x => x.id === b.closest("[data-entry]").dataset.entry);
    const p = e?.photos?.find(x => x.fileId === b.dataset.photo);
    if (p) openPhoto(ep.id, p);
  }));

  // Arrivée depuis « Noter » : ouvre directement la page du jour, une seule fois
  if (route.query.get("noter")) {
    const jour = route.query.get("jour");
    history.replaceState(null, "", `#/s/${encodeURIComponent(ep.id)}`);
    route.query = new URLSearchParams();
    openEntrySheet(ep, null, validDay(jour) ? jour : null);
  }
}

function openEpisodeSheet(ep) {
  openSheet({
    title: "Modifier le suivi",
    body: `
      <form class="stack" novalidate>
        <label class="field"><span>Titre</span><input name="title" maxlength="120" required value="${esc(ep.title)}"></label>
        ${ep.kind !== "cycle" ? `<label class="field"><span>Où ?</span><input name="zone" maxlength="80" list="zones-edit" value="${esc(ep.zone || "")}">
          <datalist id="zones-edit">${ZONES.map(z => `<option value="${esc(z)}">`).join("")}</datalist></label>` : ""}
        <label class="field"><span>Depuis le</span><input name="startDay" type="date" value="${esc(ep.startDay)}" max="${today()}"></label>
        ${ep.status === "closed" ? `<label class="field"><span>Terminé le</span><input name="endDay" type="date" value="${esc(ep.endDay || "")}"></label>` : ""}
        <label class="field"><span>Contexte</span><textarea name="notes" class="lined" rows="4" maxlength="4000">${esc(ep.notes || "")}</textarea></label>
      </form>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>Annuler</button>
             <button class="btn btn-primary" type="button" data-save>Enregistrer</button>`,
    onMount(api) {
      const f = $("form", api.el);
      $("[data-save]", api.el).addEventListener("click", () => {
        const title = f.title.value.trim();
        if (!title) return toast("Le titre ne peut pas être vide.", true);
        const data = { title, notes: f.notes.value.trim(), updatedAt: serverTimestamp() };
        if (f.zone) data.zone = f.zone.value.trim();
        if (validDay(f.startDay.value)) data.startDay = f.startDay.value;
        if (f.endDay && validDay(f.endDay.value)) data.endDay = f.endDay.value;
        updateDoc(userDoc("episodes", ep.id), data).catch(err => { console.error(err); toast("Modification impossible.", true); });
        api.close();
      });
    }
  });
}

async function toggleEpisode(ep) {
  if (ep.status === "closed") {
    updateDoc(userDoc("episodes", ep.id), { status: "open", endDay: null, updatedAt: serverTimestamp() }).catch(console.error);
    toast("Suivi rouvert");
    return;
  }
  const end = ep.lastDay && ep.lastDay > ep.startDay ? ep.lastDay : today();
  openSheet({
    title: "Terminer ce suivi",
    body: `<p class="sheet-text">C’est passé ? Le suivi rejoint les pages terminées, tu pourras toujours le relire ou le rouvrir.</p>
           <label class="field"><span>Terminé le</span><input name="endDay" type="date" value="${end}" min="${esc(ep.startDay)}"></label>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>Annuler</button>
             <button class="btn btn-primary" type="button" data-ok><i class="fa-solid fa-check" aria-hidden="true"></i>Terminer</button>`,
    onMount(api) {
      $("[data-ok]", api.el).addEventListener("click", () => {
        const v = $("input[name=endDay]", api.el).value;
        updateDoc(userDoc("episodes", ep.id), { status: "closed", endDay: validDay(v) ? v : today(), updatedAt: serverTimestamp() }).catch(console.error);
        api.close();
        toast("Suivi terminé");
      });
    }
  });
}

async function deleteSubcollections(epId) {
  const [entries, files] = await Promise.all([getDocs(entriesCol(epId)), getDocs(filesCol(epId))]);
  const refs = [...entries.docs, ...files.docs].map(d => d.ref);
  for (let i = 0; i < refs.length; i += 400) {
    const b = writeBatch(db);
    refs.slice(i, i + 400).forEach(r => b.delete(r));
    await b.commit();
  }
}

async function deleteEpisode(ep) {
  const ok = await confirmSheet({
    title: "Supprimer ce suivi ?",
    text: `« ${esc(ep.title)} » et toutes ses pages (notes, photos) seront effacés définitivement.`,
    confirm: "Supprimer", danger: true
  });
  if (!ok) return;
  stopEntriesSub();
  location.hash = "#/";
  try {
    await deleteSubcollections(ep.id);
    const b = writeBatch(db);
    b.delete(userDoc("episodes", ep.id));
    await b.commit();
    toast("Suivi supprimé");
  } catch (err) {
    console.error(err);
    toast("Suppression incomplète : réessaie une fois en ligne.", true);
  }
}

/* =========================================================
   Une page du carnet (un jour)
   ========================================================= */

const MAX_PHOTOS = 6;

function openEntrySheet(ep, entry = null, presetDay = null) {
  const type = typeById(ep.typeId);
  const suggestions = [...new Set([...(type?.symptoms || ep.symptoms || []), ...(entry?.symptoms || [])])];
  const isCycle = ep.kind === "cycle";
  const noIntensity = entry ? entry.intensity == null : false;
  const startVal = entry?.intensity ?? (isCycle ? 3 : 5);
  const photos = { kept: [...(entry?.photos || [])], added: [], removed: [] };
  let busy = 0;

  openSheet({
    title: entry ? "Modifier la page" : "Nouvelle page",
    wide: true,
    body: `
      <form class="stack entry-form ${inkClass(ep.color)}" novalidate>
        <p class="hand hand--lg entry-for"><i class="fa-solid fa-${esc(ep.icon || "notes-medical")}" aria-hidden="true"></i>${esc(ep.title)}</p>
        <div class="row">
          <label class="field"><span>Jour</span><input name="day" type="date" required value="${esc(entry?.day || presetDay || today())}" max="${today()}"></label>
          <label class="field"><span>Heure <em>(facultatif)</em></span><input name="time" type="time" value="${esc(entry?.time || "")}"></label>
        </div>

        <fieldset class="intensity ${noIntensity ? "is-off" : ""}">
          <legend>Intensité</legend>
          <div class="int-read"><b data-int-val>${startVal}</b><span>/10</span><em data-int-label>${esc(intensityLabel(startVal))}</em></div>
          <input type="range" name="intensity" min="0" max="10" step="1" value="${startVal}" aria-label="Intensité de 0 à 10">
          <div class="int-scale" aria-hidden="true"><span>0 · rien</span><span>5</span><span>10 · insupportable</span></div>
          <label class="check"><input type="checkbox" name="noIntensity" ${noIntensity ? "checked" : ""}><span>Je ne note pas d’intensité</span></label>
        </fieldset>

        ${isCycle ? `<fieldset class="field"><legend>Flux</legend>
          ${seg("flow", [["", "Aucun"], ...FLOWS], entry?.flow || (entry ? "" : "medium"))}</fieldset>` : ""}

        <fieldset class="field">
          <legend>Ce que je ressens</legend>
          <div class="chips chips--pick" data-symptoms>
            ${suggestions.map(s => `<label class="chip-check"><input type="checkbox" value="${esc(s)}" ${entry?.symptoms?.includes(s) ? "checked" : ""}><span>${esc(s)}</span></label>`).join("")}
          </div>
          <div class="add-inline">
            <input type="text" name="newSymptom" maxlength="60" placeholder="Autre symptôme…" autocomplete="off">
            <button type="button" class="btn btn-ghost btn-small" data-add-symptom><i class="fa-solid fa-plus" aria-hidden="true"></i>Ajouter</button>
          </div>
        </fieldset>

        <label class="field"><span>Soins, médicaments</span>
          <input name="care" maxlength="1000" value="${esc(entry?.care || "")}" placeholder="Ex. paracétamol 1 g à 14 h, glace 20 min, repos">
        </label>

        <label class="field"><span>Mon journal</span>
          <textarea name="note" class="lined" rows="5" maxlength="8000" placeholder="Raconte ta journée : ce qui a aidé, ce qui a empiré, comment tu as dormi…">${esc(entry?.note || "")}</textarea>
        </label>

        <fieldset class="field">
          <legend>Photos <em>(${MAX_PHOTOS} max.)</em></legend>
          <div class="photo-grid" data-photos></div>
          <div class="photo-buttons">
            <label class="btn btn-ghost btn-small"><i class="fa-solid fa-camera" aria-hidden="true"></i>Prendre une photo
              <input type="file" accept="image/*" capture="environment" hidden></label>
            <label class="btn btn-ghost btn-small"><i class="fa-solid fa-image" aria-hidden="true"></i>Galerie
              <input type="file" accept="image/*" multiple hidden></label>
          </div>
        </fieldset>
      </form>`,
    footer: `
      ${entry ? `<button class="btn btn-ghost btn-danger-text" type="button" data-del><i class="fa-solid fa-trash" aria-hidden="true"></i></button>` : ""}
      <button class="btn btn-ghost" type="button" data-close>Annuler</button>
      <button class="btn btn-primary" type="button" data-save><i class="fa-solid fa-feather-pointed" aria-hidden="true"></i>Enregistrer</button>`,
    onMount(api) {
      const f = $("form", api.el);
      const range = f.intensity;
      const syncInt = () => {
        const v = Number(range.value);
        $("[data-int-val]", f).textContent = v;
        $("[data-int-label]", f).textContent = intensityLabel(v);
        $(".intensity", f).dataset.level = intensityLevel(v);
      };
      range.addEventListener("input", syncInt);
      syncInt();
      f.noIntensity.addEventListener("change", () => $(".intensity", f).classList.toggle("is-off", f.noIntensity.checked));
      range.addEventListener("pointerdown", () => {
        if (f.noIntensity.checked) { f.noIntensity.checked = false; $(".intensity", f).classList.remove("is-off"); }
      });

      // Symptômes libres
      const addSymptom = () => {
        const v = f.newSymptom.value.trim();
        if (!v) return;
        const box = $("[data-symptoms]", f);
        const existing = $$("input", box).find(i => i.value.toLowerCase() === v.toLowerCase());
        if (existing) existing.checked = true;
        else box.insertAdjacentHTML("beforeend", `<label class="chip-check"><input type="checkbox" value="${esc(v)}" checked><span>${esc(v)}</span></label>`);
        f.newSymptom.value = "";
        f.newSymptom.focus();
      };
      $("[data-add-symptom]", f).addEventListener("click", addSymptom);
      f.newSymptom.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); addSymptom(); } });

      // Photos
      const grid = $("[data-photos]", f);
      const drawPhotos = () => {
        const all = [...photos.kept.map(p => ({ id: p.fileId, thumb: p.thumb, kind: "kept" })),
                     ...photos.added.map(p => ({ id: p.tmp, thumb: p.thumb, kind: "added" }))];
        grid.innerHTML = all.map((p, i) => `
          <div class="polaroid polaroid--edit" style="--r:${((i * 37) % 7) - 3}deg">
            <img src="${esc(p.thumb)}" alt="">
            <button type="button" class="icon-btn photo-remove" data-rm="${esc(p.id)}" data-kind="${p.kind}" aria-label="Retirer la photo"><i class="fa-solid fa-xmark"></i></button>
          </div>`).join("") + (busy ? `<div class="polaroid polaroid--busy"><i class="fa-solid fa-spinner fa-spin"></i></div>` : "");
        $$("[data-rm]", grid).forEach(b => b.addEventListener("click", () => {
          if (b.dataset.kind === "kept") {
            photos.removed.push(b.dataset.rm);
            photos.kept = photos.kept.filter(p => p.fileId !== b.dataset.rm);
          } else photos.added = photos.added.filter(p => p.tmp !== b.dataset.rm);
          drawPhotos();
        }));
        $(".photo-buttons", f).classList.toggle("hidden", photos.kept.length + photos.added.length >= MAX_PHOTOS);
      };
      drawPhotos();
      $$("input[type=file]", f).forEach(input => input.addEventListener("change", async () => {
        const files = [...(input.files || [])];
        input.value = "";
        for (const file of files) {
          if (photos.kept.length + photos.added.length >= MAX_PHOTOS) { toast(`${MAX_PHOTOS} photos maximum par page.`, true); break; }
          busy++; drawPhotos();
          try {
            const img = await prepareImage(file);
            photos.added.push({ tmp: newId(), ...img });
          } catch {
            toast("Cette image ne peut pas être lue. Essaie une photo JPEG ou PNG.", true);
          } finally { busy--; drawPhotos(); }
        }
      }));

      // Enregistrer
      $("[data-save]", api.el).addEventListener("click", () => {
        if (busy) return toast("Patiente, la photo se prépare…");
        const day = validDay(f.day.value) ? f.day.value : today();
        const id = entry?.id || newId();
        const batch = writeBatch(db);
        const newPhotos = photos.added.map(p => {
          const fileId = newId();
          batch.set(fileDoc(ep.id, fileId), { type: "photo", data: p.full, entryId: id, createdAt: serverTimestamp() });
          return { fileId, thumb: p.thumb };
        });
        photos.removed.forEach(fid => batch.delete(fileDoc(ep.id, fid)));
        batch.set(entryDoc(ep.id, id), {
          day,
          time: f.time.value || "",
          intensity: f.noIntensity.checked ? null : Number(range.value),
          flow: isCycle ? (radioValue(f, "flow") || null) : null,
          symptoms: $$("[data-symptoms] input:checked", f).map(i => i.value).slice(0, 40),
          care: f.care.value.trim(),
          note: f.note.value.trim(),
          photos: [...photos.kept, ...newPhotos],
          createdAt: entry?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        // Une page notée avant le début du suivi avance sa date de début
        if (day < ep.startDay) batch.update(userDoc("episodes", ep.id), { startDay: day, updatedAt: serverTimestamp() });
        commit(batch, "La page n’a pas pu être enregistrée.");
        api.close();
        toast(entry ? "Page modifiée" : "Page ajoutée au carnet");
      });

      $("[data-del]", api.el)?.addEventListener("click", async () => {
        const ok = await confirmSheet({ title: "Supprimer cette page ?", text: "La note et ses photos seront effacées.", confirm: "Supprimer", danger: true });
        if (!ok) return;
        const batch = writeBatch(db);
        (entry.photos || []).forEach(p => batch.delete(fileDoc(ep.id, p.fileId)));
        batch.delete(entryDoc(ep.id, entry.id));
        commit(batch, "Suppression impossible.");
        api.close();
        toast("Page supprimée");
      });
    }
  });
}

/* =========================================================
   Calendrier
   ========================================================= */

function renderCalendar(view) {
  setTopbar({ title: "Calendrier", tab: "calendar" });
  const t = today();
  if (!state.calMonth) state.calMonth = t.slice(0, 7);
  const [y, m] = state.calMonth.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const daysIn = new Date(y, m, 0).getDate();
  const offset = (first.getDay() + 6) % 7; // lundi en premier

  // Jour → [{ ep, v }]
  const map = {};
  for (const ep of state.episodes) {
    for (const [k, v] of Object.entries(ep.days || {})) {
      if (!k.startsWith(state.calMonth)) continue;
      (map[k] ||= []).push({ ep, v });
    }
  }

  let cells = "";
  for (let i = 0; i < offset; i++) cells += `<span class="cal-cell cal-cell--pad"></span>`;
  let painDays = 0;
  const seen = new Set();
  for (let d = 1; d <= daysIn; d++) {
    const k = `${state.calMonth}-${pad(d)}`;
    const items = map[k] || [];
    const max = items.reduce((acc, x) => Math.max(acc, x.v), -1);
    if (items.length) painDays++;
    items.forEach(x => seen.add(x.ep.id));
    const cycle = items.some(x => x.ep.kind === "cycle");
    cells += `
      <button type="button" class="cal-cell ${items.length ? `has ${max >= 0 ? lvlClass(max) : ""}` : ""} ${k === t ? "is-today" : ""} ${k > t ? "is-future" : ""}" data-day="${k}">
        <span class="cal-num">${d}</span>
        ${cycle ? `<i class="fa-solid fa-droplet cal-drop" aria-hidden="true"></i>` : ""}
        <span class="cal-dots">${items.slice(0, 4).map(x => `<i class="${inkClass(x.ep.color)}"></i>`).join("")}</span>
      </button>`;
  }

  view.innerHTML = `
    <section class="page calendar">
      <header class="cal-head">
        <button class="icon-btn" type="button" data-m="-1" aria-label="Mois précédent"><i class="fa-solid fa-chevron-left"></i></button>
        <h2 class="hand hand--xl">${esc(cap(dfMonth.format(first)))}</h2>
        <button class="icon-btn" type="button" data-m="1" aria-label="Mois suivant"><i class="fa-solid fa-chevron-right"></i></button>
      </header>
      <div class="cal-grid cal-grid--head" aria-hidden="true">${["L", "M", "M", "J", "V", "S", "D"].map(d => `<span>${d}</span>`).join("")}</div>
      <div class="cal-grid">${cells}</div>
      <p class="cal-sum hand">${painDays ? `${painDays} ${plural(painDays, "jour noté", "jours notés")} ce mois-ci, ${seen.size} ${plural(seen.size, "suivi", "suivis")}.` : "Aucun jour noté ce mois-ci."}</p>
      <div class="legend">
        <span><i class="lg lvl-low"></i>Légère</span><span><i class="lg lvl-mid"></i>Modérée</span>
        <span><i class="lg lvl-high"></i>Forte</span><span><i class="lg lvl-max"></i>Insupportable</span>
        <span><i class="fa-solid fa-droplet cal-drop" aria-hidden="true"></i>Cycle</span>
      </div>
      ${state.calMonth !== t.slice(0, 7) ? `<button class="btn btn-ghost btn-small" type="button" data-today>Revenir à aujourd’hui</button>` : ""}
    </section>`;

  $$("[data-m]", view).forEach(b => b.addEventListener("click", () => {
    const d = new Date(y, m - 1 + Number(b.dataset.m), 1);
    state.calMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    render();
  }));
  $("[data-today]", view)?.addEventListener("click", () => { state.calMonth = t.slice(0, 7); render(); });
  $$("[data-day]", view).forEach(b => b.addEventListener("click", () => openDaySheet(b.dataset.day, map[b.dataset.day] || [])));
}

function openDaySheet(day, items) {
  const open = state.episodes.filter(e => e.status !== "closed" && e.startDay <= day && !(e.days || {})[day]);
  const future = day > today();
  openSheet({
    title: fmtWeekday(day),
    body: `
      ${items.length ? `<div class="day-items">${items.map(({ ep, v }) => `
        <a class="day-item ${inkClass(ep.color)}" href="#/s/${encodeURIComponent(ep.id)}">
          <i class="fa-solid fa-${esc(ep.icon || "notes-medical")}" aria-hidden="true"></i>
          <span><b>${esc(ep.title)}</b><small>${esc(ep.typeName)} · jour ${dayNumber(ep, day)}</small></span>
          ${v >= 0 ? intensityBadge(v) : ""}
        </a>`).join("")}</div>` : `<p class="sheet-text hand">Rien de noté ce jour-là.</p>`}
      ${!future && open.length ? `
        <p class="muted small">Ajouter une page à ce jour :</p>
        <div class="today-list">${open.map(e => `<a class="today-btn ${inkClass(e.color)}" href="#/s/${encodeURIComponent(e.id)}?noter=1&jour=${day}">
          <i class="fa-solid fa-${esc(e.icon || "notes-medical")}" aria-hidden="true"></i>${esc(e.title)}<i class="fa-solid fa-plus" aria-hidden="true"></i></a>`).join("")}</div>` : ""}
      ${!future ? `<a class="btn btn-ghost btn-small" href="#/nouveau"><i class="fa-solid fa-feather-pointed" aria-hidden="true"></i>Nouveau suivi</a>` : ""}`
  });
}

/* =========================================================
   Ma liste (douleurs, blessures, cycle…)
   ========================================================= */

function renderList(view) {
  setTopbar({
    title: "Ma liste",
    kicker: "Ce que tu peux suivre",
    tab: "list",
    fab: { icon: "plus", label: "Ajouter", action: () => openTypeSheet() }
  });
  const types = sortTypes(state.types);
  const keys = new Set(state.types.map(t => t.key).filter(Boolean));
  const missing = DEFAULT_TYPES.filter(t => !keys.has(t.key));
  const count = id => state.episodes.filter(e => e.typeId === id).length;

  view.innerHTML = `
    ${KIND_ORDER.map(k => {
      const list = types.filter(t => t.kind === k);
      return `
        <section class="page list-group">
          <h2 class="hand hand--lg"><i class="fa-solid fa-${KINDS[k].icon}" aria-hidden="true"></i>${esc(KINDS[k].label)}</h2>
          ${list.length ? `<ul class="type-list">${list.map(t => `
            <li class="type-row ${inkClass(t.color)}">
              <button type="button" class="type-main" data-edit="${esc(t.id)}">
                <span class="ep-icon"><i class="fa-solid fa-${esc(t.icon)}" aria-hidden="true"></i></span>
                <span><b>${esc(t.name)}</b><small>${(t.symptoms || []).length} ${plural((t.symptoms || []).length, "symptôme proposé", "symptômes proposés")}${count(t.id) ? ` · ${count(t.id)} ${plural(count(t.id), "suivi", "suivis")}` : ""}</small></span>
              </button>
              <a class="btn btn-ghost btn-small" href="#/nouveau?type=${encodeURIComponent(t.id)}" aria-label="Commencer un suivi ${esc(t.name)}"><i class="fa-solid fa-feather-pointed" aria-hidden="true"></i>Suivre</a>
            </li>`).join("")}</ul>` : `<p class="muted small">Rien dans cette catégorie.</p>`}
        </section>`;
    }).join("")}
    ${missing.length ? `
      <section class="page page--blank">
        <p class="small muted">${missing.length} ${plural(missing.length, "élément de base a été retiré", "éléments de base ont été retirés")} de ta liste.</p>
        <button class="btn btn-ghost btn-small" type="button" data-restore><i class="fa-solid fa-rotate-left" aria-hidden="true"></i>Restaurer les éléments de base</button>
      </section>` : ""}`;

  $$("[data-edit]", view).forEach(b => b.addEventListener("click", () => openTypeSheet(typeById(b.dataset.edit))));
  $("[data-restore]", view)?.addEventListener("click", () => {
    const batch = writeBatch(db);
    missing.forEach(t => batch.set(userDoc("types", `def-${t.key}`), { ...t, order: DEFAULT_TYPES.indexOf(t), createdAt: serverTimestamp() }));
    commit(batch);
    toast(`${missing.length} ${plural(missing.length, "élément restauré", "éléments restaurés")}`);
  });
}

function openTypeSheet(type = null) {
  const t = type || { name: "", kind: "douleur", icon: "bolt", color: "encre", symptoms: [] };
  openSheet({
    title: type ? "Modifier" : "Ajouter à ma liste",
    wide: true,
    body: `
      <form class="stack" novalidate>
        <label class="field"><span>Nom</span><input name="name" maxlength="60" required value="${esc(t.name)}" placeholder="Ex. Douleur au genou, Sinusite…"></label>
        <fieldset class="field"><legend>Catégorie</legend>
          ${seg("kind", KIND_ORDER.map(k => [k, KINDS[k].one, KINDS[k].icon]), t.kind, "seg--wrap")}</fieldset>
        <fieldset class="field"><legend>Icône</legend>
          <div class="icon-grid">${ICONS.map(ic => `
            <label class="icon-opt"><input type="radio" name="icon" value="${ic}" ${ic === t.icon ? "checked" : ""}><span><i class="fa-solid fa-${ic}" aria-hidden="true"></i></span></label>`).join("")}</div>
        </fieldset>
        <fieldset class="field"><legend>Encre</legend>
          <div class="swatches">${Object.entries(COLORS).map(([k, label]) => `
            <label class="swatch ${inkClass(k)}" title="${esc(label)}"><input type="radio" name="color" value="${k}" ${k === t.color ? "checked" : ""}><span aria-label="${esc(label)}"></span></label>`).join("")}</div>
        </fieldset>
        <label class="field"><span>Symptômes proposés <em>(un par ligne)</em></span>
          <textarea name="symptoms" class="lined" rows="5" maxlength="2400">${esc((t.symptoms || []).join("\n"))}</textarea></label>
      </form>`,
    footer: `
      ${type ? `<button class="btn btn-ghost btn-danger-text" type="button" data-del><i class="fa-solid fa-trash" aria-hidden="true"></i>Supprimer</button>` : ""}
      <button class="btn btn-ghost" type="button" data-close>Annuler</button>
      <button class="btn btn-primary" type="button" data-save>Enregistrer</button>`,
    onMount(api) {
      const f = $("form", api.el);
      $("[data-save]", api.el).addEventListener("click", () => {
        const name = f.name.value.trim();
        if (!name) return toast("Donne-lui un nom.", true);
        const symptoms = [...new Set(f.symptoms.value.split(/\n|;/).map(s => s.trim()).filter(Boolean))].slice(0, 40).map(s => s.slice(0, 60));
        const data = {
          name, kind: radioValue(f, "kind") || "autre", icon: radioValue(f, "icon") || "notes-medical",
          color: radioValue(f, "color") || "encre", symptoms, updatedAt: serverTimestamp()
        };
        const id = type?.id || newId();
        const batch = writeBatch(db);
        if (type) batch.update(userDoc("types", id), data);
        else batch.set(userDoc("types", id), { ...data, order: 500 + state.types.length, createdAt: serverTimestamp() });
        commit(batch);
        api.close();
        toast(type ? "Modifié" : "Ajouté à ta liste");
      });
      $("[data-del]", api.el)?.addEventListener("click", async () => {
        const ok = await confirmSheet({
          title: `Retirer « ${esc(type.name)} » ?`,
          text: "Il disparaît de ta liste. Les suivis déjà commencés sont conservés, avec leurs pages.",
          confirm: "Retirer", danger: true
        });
        if (!ok) return;
        const batch = writeBatch(db);
        batch.delete(userDoc("types", type.id));
        commit(batch);
        api.close();
        toast("Retiré de ta liste");
      });
    }
  });
}

/* =========================================================
   Profil : moi, mes médecins, bilans, données
   ========================================================= */

const validEmail = e => !e || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const validUrl = u => !u || /^https:\/\/\S+$/i.test(u);

function doctorCard(d) {
  return `
    <li class="doc-card">
      <span class="doc-avatar" aria-hidden="true"><i class="fa-solid fa-user-doctor"></i></span>
      <div class="doc-body">
        <b>${esc(doctorName(d))}</b>
        ${d.specialty ? `<small>${esc(d.specialty)}</small>` : ""}
        ${d.email ? `<a class="small" href="mailto:${esc(d.email)}">${esc(d.email)}</a>` : `<small class="muted">Pas d’e-mail</small>`}
        <div class="doc-actions">
          ${d.doctolib ? `<a class="btn btn-ghost btn-small btn-doctolib" href="${esc(d.doctolib)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i>Prendre RDV</a>` : ""}
          <button class="btn btn-ghost btn-small" type="button" data-send-doc="${esc(d.id)}"><i class="fa-solid fa-file-pdf" aria-hidden="true"></i>Envoyer un bilan</button>
          <button class="icon-btn" type="button" data-edit-doc="${esc(d.id)}" aria-label="Modifier"><i class="fa-solid fa-pen"></i></button>
        </div>
      </div>
    </li>`;
}

function renderProfile(view) {
  setTopbar({ title: "Mon profil", back: true });
  const u = state.user;
  const p = state.profile;
  const doctors = [...state.doctors].sort((a, b) => (a.lastName || "").localeCompare(b.lastName || "", "fr"));
  const nOpen = state.episodes.filter(e => e.status !== "closed").length;

  view.innerHTML = `
    <section class="page profile-me">
      <div class="me">
        ${u.photoURL ? `<img class="me-photo" src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : `<span class="me-photo"><i class="fa-solid fa-user"></i></span>`}
        <div>
          <h2 class="hand hand--xl">${esc(myName())}</h2>
          <p class="muted small">${esc(u.email || "")}</p>
          ${p.birthDate ? `<p class="small">Né(e) le ${esc(fmtDay(p.birthDate))}</p>` : ""}
        </div>
      </div>
      <p class="small muted">${state.episodes.length} ${plural(state.episodes.length, "suivi", "suivis")} dans ton carnet, dont ${nOpen} en cours.</p>
      <button class="btn btn-ghost btn-small" type="button" data-me><i class="fa-solid fa-pen" aria-hidden="true"></i>Mes infos pour les bilans</button>
    </section>

    <section class="page">
      <h2 class="hand hand--lg"><i class="fa-solid fa-user-doctor" aria-hidden="true"></i>Mes médecins</h2>
      ${doctors.length ? `<ul class="doc-list">${doctors.map(doctorCard).join("")}</ul>`
        : `<p class="small muted">Ajoute ton médecin traitant, ton kiné, ta gynécologue… pour leur envoyer un bilan en un geste et retrouver leur lien Doctolib.</p>`}
      <button class="btn btn-ghost btn-small" type="button" data-add-doc><i class="fa-solid fa-plus" aria-hidden="true"></i>Ajouter un médecin</button>
    </section>

    <section class="page">
      <h2 class="hand hand--lg"><i class="fa-solid fa-file-medical" aria-hidden="true"></i>Bilan complet</h2>
      <p class="small">Un PDF avec tous tes suivis sur une période (courbes d’intensité, symptômes, soins, notes et photos), prêt à envoyer à ton médecin.</p>
      <button class="btn btn-primary" type="button" data-bilan><i class="fa-solid fa-file-pdf" aria-hidden="true"></i>Créer un bilan</button>
    </section>

    <section class="page">
      <h2 class="hand hand--lg"><i class="fa-solid fa-lock" aria-hidden="true"></i>Mes données</h2>
      <p class="small">Ton carnet contient des données de santé. Il n’est lisible que par ton compte ; il est aussi gardé sur cet appareil pour marcher hors ligne, et effacé de l’appareil quand tu te déconnectes.</p>
      <div class="stack-btns">
        <button class="btn btn-ghost btn-small" type="button" data-export><i class="fa-solid fa-download" aria-hidden="true"></i>Exporter mon carnet (JSON)</button>
        <button class="btn btn-ghost btn-small btn-danger-text" type="button" data-wipe><i class="fa-solid fa-trash" aria-hidden="true"></i>Tout effacer</button>
      </div>
    </section>

    <button class="btn btn-ghost btn-block" type="button" data-logout><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i>Se déconnecter</button>`;

  $("[data-me]", view).addEventListener("click", openMeSheet);
  $("[data-add-doc]", view).addEventListener("click", () => openDoctorSheet());
  $$("[data-edit-doc]", view).forEach(b => b.addEventListener("click", () => openDoctorSheet(doctorById(b.dataset.editDoc))));
  $$("[data-send-doc]", view).forEach(b => b.addEventListener("click", () => openShareSheet({ doctorId: b.dataset.sendDoc })));
  $("[data-bilan]", view).addEventListener("click", () => openShareSheet({}));
  $("[data-export]", view).addEventListener("click", exportJson);
  $("[data-wipe]", view).addEventListener("click", wipeAll);
  $("[data-logout]", view).addEventListener("click", logout);
}

function openMeSheet() {
  const p = state.profile;
  openSheet({
    title: "Mes infos pour les bilans",
    body: `
      <form class="stack" novalidate>
        <label class="field"><span>Nom affiché sur les bilans</span><input name="name" maxlength="80" value="${esc(p.name || state.user.displayName || "")}" autocomplete="name"></label>
        <label class="field"><span>Date de naissance <em>(facultatif)</em></span><input name="birthDate" type="date" value="${esc(p.birthDate || "")}" max="${today()}"></label>
        <p class="hint">Ces informations n’apparaissent que dans les PDF que tu génères, pour que ton médecin te reconnaisse.</p>
      </form>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>Annuler</button>
             <button class="btn btn-primary" type="button" data-save>Enregistrer</button>`,
    onMount(api) {
      const f = $("form", api.el);
      $("[data-save]", api.el).addEventListener("click", () => {
        const profile = { name: f.name.value.trim().slice(0, 80), birthDate: validDay(f.birthDate.value) ? f.birthDate.value : "" };
        setDoc(userRef(), { profile }, { merge: true }).catch(err => { console.error(err); toast("Enregistrement impossible.", true); });
        api.close();
        toast("Infos enregistrées");
      });
    }
  });
}

function openDoctorSheet(d = null) {
  openSheet({
    title: d ? "Modifier le médecin" : "Ajouter un médecin",
    body: `
      <form class="stack" novalidate>
        <div class="row">
          <label class="field"><span>Prénom</span><input name="firstName" maxlength="80" value="${esc(d?.firstName || "")}" autocomplete="off"></label>
          <label class="field"><span>Nom</span><input name="lastName" maxlength="80" required value="${esc(d?.lastName || "")}" autocomplete="off"></label>
        </div>
        <label class="field"><span>Spécialité</span><input name="specialty" maxlength="80" list="specialties" value="${esc(d?.specialty || "")}" placeholder="Ex. Médecin généraliste">
          <datalist id="specialties">${["Médecin généraliste", "Kinésithérapeute", "Gynécologue", "Sage-femme", "Neurologue", "Rhumatologue", "Orthopédiste", "Médecin du sport",
            "Dermatologue", "Gastro-entérologue", "Dentiste", "Ostéopathe", "Allergologue", "Pédiatre"].map(s => `<option value="${s}">`).join("")}</datalist>
        </label>
        <label class="field"><span>E-mail</span><input name="email" type="email" maxlength="254" value="${esc(d?.email || "")}" autocomplete="off" placeholder="Pour lui envoyer tes bilans"></label>
        <label class="field"><span>Lien Doctolib</span><input name="doctolib" type="url" maxlength="500" value="${esc(d?.doctolib || "")}" autocomplete="off" placeholder="https://www.doctolib.fr/…"></label>
        <p class="hint">Copie l’adresse de sa page Doctolib : le bouton « Prendre RDV » l’ouvrira directement.</p>
      </form>`,
    footer: `
      ${d ? `<button class="btn btn-ghost btn-danger-text" type="button" data-del><i class="fa-solid fa-trash" aria-hidden="true"></i></button>` : ""}
      <button class="btn btn-ghost" type="button" data-close>Annuler</button>
      <button class="btn btn-primary" type="button" data-save>Enregistrer</button>`,
    onMount(api) {
      const f = $("form", api.el);
      $("[data-save]", api.el).addEventListener("click", () => {
        const data = {
          firstName: f.firstName.value.trim(), lastName: f.lastName.value.trim(),
          specialty: f.specialty.value.trim(), email: f.email.value.trim(), doctolib: f.doctolib.value.trim()
        };
        if (!data.lastName) return toast("Indique au moins son nom.", true);
        if (!validEmail(data.email)) return toast("Cette adresse e-mail n’est pas valide.", true);
        if (data.doctolib && !/^https?:\/\//i.test(data.doctolib)) data.doctolib = `https://${data.doctolib}`;
        data.doctolib = data.doctolib.replace(/^http:\/\//i, "https://");
        if (!validUrl(data.doctolib)) return toast("Le lien Doctolib n’est pas valide.", true);
        setDoc(userDoc("doctors", d?.id || newId()), { ...data, updatedAt: serverTimestamp() }, { merge: true })
          .catch(err => { console.error(err); toast("Enregistrement impossible.", true); });
        api.close();
        toast(d ? "Médecin modifié" : "Médecin ajouté");
      });
      $("[data-del]", api.el)?.addEventListener("click", async () => {
        const ok = await confirmSheet({ title: `Retirer ${esc(doctorName(d))} ?`, text: "Il disparaît de tes médecins.", confirm: "Retirer", danger: true });
        if (!ok) return;
        const b = writeBatch(db);
        b.delete(userDoc("doctors", d.id));
        commit(b);
        api.close();
      });
    }
  });
}

/* =========================================================
   Bilan PDF et envoi au médecin
   ========================================================= */

const PERIODS = [["30", "1 mois"], ["90", "3 mois"], ["365", "12 mois"], ["all", "Tout"]];

function topSymptoms(entries, n = 8) {
  const days = {};
  for (const e of entries) for (const s of e.symptoms || []) (days[s] ||= new Set()).add(e.day);
  return Object.entries(days).map(([s, set]) => [s, set.size]).sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([s, c]) => `${s} (${c} j)`).join(", ");
}

async function buildReport({ episodeId, period, includeClosed, includePhotos, doctor, intro }) {
  const t = today();
  let from = null, to = t;
  let episodes;
  if (episodeId) {
    const ep = episodeById(episodeId);
    episodes = ep ? [ep] : [];
    if (ep) { from = ep.startDay; to = episodeEnd(ep); }
  } else {
    from = period === "all" ? null : addDays(t, -(Number(period) - 1));
    episodes = state.episodes.filter(ep =>
      (includeClosed || ep.status !== "closed")
      && (!from || episodeEnd(ep) >= from) && ep.startDay <= to);
    episodes.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || sortEpisodes(a, b));
  }
  if (!from) from = episodes.reduce((m, e) => (e.startDay < m ? e.startDay : m), t);

  const out = [];
  for (const ep of episodes) {
    const all = await fetchEntries(ep.id);
    const entries = sortEntries(all.filter(e => e.day >= from && e.day <= to));
    const s = computeSummary(entries);
    const sFrom = ep.startDay > from ? ep.startDay : from;
    const sTo = episodeEnd(ep) < to ? episodeEnd(ep) : to;
    const n = Math.min(Math.max(diffDays(sFrom, sTo) + 1, 14), 120);
    const start = addDays(sTo, -(n - 1));
    const series = [];
    for (let i = 0; i < n; i++) { const k = addDays(start, i); series.push({ label: fmtDayShort(k), v: k < sFrom ? null : (s.days[k] ?? null) }); }
    out.push({
      id: ep.id,
      title: ep.title,
      typeName: ep.typeName,
      kindLabel: kindOne(ep.kind),
      zone: ep.zone || "",
      closed: ep.status === "closed",
      dates: episodeDates(ep),
      notes: ep.notes || "",
      stats: { count: s.entryCount, avg: s.avgIntensity != null ? String(s.avgIntensity).replace(".", ",") : null, max: s.maxIntensity },
      topSymptoms: topSymptoms(entries),
      series,
      entries: entries.map(e => ({
        dayLabel: `${fmtWeekday(e.day)}${e.day.slice(0, 4) === t.slice(0, 4) ? ` ${e.day.slice(0, 4)}` : ""}${e.time ? ` · ${e.time}` : ""} · jour ${dayNumber(ep, e.day)}`,
        intensity: e.intensity ?? null,
        intensityLabel: intensityLabel(e.intensity),
        flow: e.flow ? flowLabel(e.flow) : "",
        symptoms: (e.symptoms || []).join(", "),
        care: e.care || "",
        note: e.note || "",
        photos: includePhotos ? (e.photos || []).map(p => p.fileId) : []
      }))
    });
  }

  const single = episodeId && out[0];
  return {
    title: single ? `Suivi : ${single.title}` : "Bilan de santé",
    subtitle: single ? `${single.kindLabel} · ${single.typeName}${single.zone ? ` · ${single.zone}` : ""}` : `${out.length} ${plural(out.length, "suivi", "suivis")}`,
    patient: { name: myName(), birth: state.profile.birthDate ? fmtDay(state.profile.birthDate) : "" },
    period: `Du ${fmtDay(from)} au ${fmtDay(to)}`,
    doctor: doctor ? `${doctorName(doctor)}${doctor.specialty ? `, ${doctor.specialty}` : ""}` : "",
    intro: intro || "",
    generatedOn: fmtDay(t),
    episodes: out,
    loadFile
  };
}

function pdfFileName(ep) {
  const slug = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return ep ? `Ponos_${slug(ep.title) || "suivi"}_${today()}.pdf` : `Ponos_Bilan_${today()}.pdf`;
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const mailto = (to, subject, body) =>
  `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

function shareMessage(doctor, ep) {
  const hello = doctor ? `Bonjour Docteur ${doctor.lastName},` : "Bonjour,";
  const what = ep
    ? `Vous trouverez ci-joint le suivi « ${ep.title} » que je tiens au jour le jour (${episodeDates(ep).toLowerCase()}) : intensité, symptômes, soins et notes.`
    : "Vous trouverez ci-joint un bilan des douleurs et symptômes que je note au jour le jour : intensité, symptômes, soins et notes.";
  return {
    subject: ep ? `Suivi ${ep.title} – ${myName()}` : `Bilan de santé – ${myName()}`,
    body: [hello, "", what, "", "Bien cordialement,", myName()].join("\n")
  };
}

function openShareSheet({ episodeId = null, doctorId = null }) {
  const ep = episodeId ? episodeById(episodeId) : null;
  const doctors = [...state.doctors].sort((a, b) => (a.lastName || "").localeCompare(b.lastName || "", "fr"));
  const firstDoc = doctorById(doctorId) || doctors.find(d => d.email) || null;
  const fileName = pdfFileName(ep);
  const probe = new File([new Blob(["%PDF"], { type: "application/pdf" })], fileName, { type: "application/pdf" });
  const canShareFile = !!navigator.canShare?.({ files: [probe] });
  let pdf = null, gen = 0, msgTouched = false;

  openSheet({
    title: ep ? "Envoyer ce suivi" : "Bilan complet",
    wide: true,
    body: `
      <form class="stack share-form" novalidate>
        ${ep ? `<p class="hand hand--lg"><i class="fa-solid fa-${esc(ep.icon || "notes-medical")}" aria-hidden="true"></i>${esc(ep.title)}</p>` : `
          <fieldset class="field"><legend>Période</legend>${seg("period", PERIODS, "90")}</fieldset>
          <label class="check"><input type="checkbox" name="closed" checked><span>Inclure les suivis terminés</span></label>`}
        <label class="check"><input type="checkbox" name="photos" checked><span>Inclure les photos</span></label>

        <label class="field"><span>À</span>
          <select name="doctor">
            ${doctors.map(d => `<option value="${esc(d.id)}" ${d.id === firstDoc?.id ? "selected" : ""}>${esc(doctorName(d))}${d.specialty ? ` · ${esc(d.specialty)}` : ""}</option>`).join("")}
            <option value="" ${firstDoc ? "" : "selected"}>Autre destinataire…</option>
          </select>
        </label>
        <label class="field"><span>E-mail</span><input name="to" type="email" maxlength="254" autocomplete="off" placeholder="adresse@exemple.fr"></label>
        ${!doctors.length ? `<p class="hint"><a href="#/profil">Ajoute tes médecins dans ton profil</a> pour ne plus avoir à saisir leur adresse.</p>` : ""}
        <label class="field"><span>Message</span><textarea name="text" class="lined" rows="7" maxlength="4000"></textarea></label>

        <div class="pdf-file">
          <i class="fa-solid fa-file-pdf" aria-hidden="true"></i>
          <div><strong>${esc(fileName)}</strong><span class="muted small" data-file-state>Préparation du PDF…</span></div>
          <button type="button" class="btn btn-ghost btn-small" data-download disabled><i class="fa-solid fa-download" aria-hidden="true"></i>Télécharger</button>
        </div>
        <p class="hint" data-send-hint></p>
        <p class="hint warn"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i>Ce PDF contient des données de santé : vérifie bien l’adresse avant d’envoyer, de préférence à une messagerie de santé sécurisée si ton médecin en utilise une.</p>
      </form>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>Annuler</button>
             <button class="btn btn-primary" type="button" data-send disabled><i class="fa-solid fa-paper-plane" aria-hidden="true"></i>Envoyer</button>`,
    onMount(api) {
      const f = $("form", api.el);
      const sendBtn = $("[data-send]", api.el);
      const dlBtn = $("[data-download]", f);
      const state$ = $("[data-file-state]", f);
      const doctor = () => doctorById(f.doctor.value) || null;

      const fillRecipient = () => {
        const d = doctor();
        f.to.value = d?.email || "";
        f.to.closest(".field").classList.toggle("hidden", !!d?.email);
        if (!msgTouched) f.text.value = shareMessage(d, ep).body;
        updateHint();
      };
      const updateHint = () => {
        const to = f.to.value.trim();
        sendBtn.disabled = !pdf;
        $("[data-send-hint]", f).textContent = canShareFile
          ? `Le partage ouvre ton appli d’e-mail avec le PDF joint. Il ne peut pas remplir le destinataire${to ? " : l’adresse est copiée, colle-la dans le champ « À »" : ""}.`
          : "Le PDF est téléchargé et ton appli d’e-mail s’ouvre, pré-remplie : glisse le fichier dans le message.";
      };

      const regenerate = async () => {
        const my = ++gen;
        pdf = null;
        sendBtn.disabled = true; dlBtn.disabled = true;
        state$.textContent = "Préparation du PDF…";
        try {
          const report = await buildReport({
            episodeId: ep?.id || null,
            period: radioValue(f, "period") || "all",
            includeClosed: f.closed ? f.closed.checked : true,
            includePhotos: f.photos.checked,
            doctor: doctor()
          });
          const blob = await buildReportPdf(report);
          if (my !== gen) return;
          pdf = blob;
          const n = report.episodes.length;
          state$.textContent = `${n} ${plural(n, "suivi", "suivis")} · ${Math.max(1, Math.round(blob.size / 1024))} Ko`;
          dlBtn.disabled = false;
          updateHint();
        } catch (err) {
          console.error(err);
          if (my !== gen) return;
          state$.textContent = "Le PDF n’a pas pu être créé. Vérifie ta connexion et réessaie.";
        }
      };

      f.doctor.addEventListener("change", () => { fillRecipient(); regenerate(); });
      f.text.addEventListener("input", () => { msgTouched = true; });
      f.to.addEventListener("input", updateHint);
      $$("input[name=period], input[name=closed], input[name=photos]", f).forEach(i => i.addEventListener("change", regenerate));
      fillRecipient();
      regenerate();

      dlBtn.addEventListener("click", () => { if (pdf) downloadBlob(pdf, fileName); });

      sendBtn.addEventListener("click", async () => {
        if (!pdf) return;
        const to = f.to.value.trim();
        if (to && !validEmail(to)) return toast("Cette adresse e-mail n’est pas valide.", true);
        const msg = shareMessage(doctor(), ep);
        const text = f.text.value;
        const file = new File([pdf], fileName, { type: "application/pdf" });
        if (canShareFile && navigator.canShare({ files: [file] })) {
          if (to) navigator.clipboard?.writeText(to).catch(() => {});
          try {
            await navigator.share({ files: [file], title: msg.subject, text });
            api.close();
            toast("Bilan partagé");
          } catch (err) {
            if (err.name !== "AbortError") { console.error(err); toast("Le partage a échoué. Réessaie.", true); }
          }
          return;
        }
        downloadBlob(pdf, fileName);
        location.href = mailto(to, msg.subject, text);
        toast("PDF téléchargé : glisse-le dans l’e-mail");
        api.close();
      });
    }
  });
}

/* =========================================================
   Export et effacement
   ========================================================= */

async function exportJson() {
  toast("Préparation de l’export…");
  try {
    const episodes = [];
    for (const ep of state.episodes) {
      const entries = await fetchEntries(ep.id);
      episodes.push({ ...ep, entries: sortEntries(entries).map(e => ({ ...e, photos: (e.photos || []).map(p => ({ fileId: p.fileId })) })) });
    }
    const data = {
      app: "Ponos", exportedAt: new Date().toISOString(),
      profile: state.profile, doctors: state.doctors, types: state.types, episodes
    };
    const json = JSON.stringify(data, (k, v) => (v && typeof v === "object" && "seconds" in v && "nanoseconds" in v
      ? new Date(v.seconds * 1000).toISOString() : v), 2);
    downloadBlob(new Blob([json], { type: "application/json" }), `Ponos_export_${today()}.json`);
  } catch (err) {
    console.error(err);
    toast("Export impossible pour l’instant.", true);
  }
}

async function wipeAll() {
  const ok = await confirmSheet({
    title: "Tout effacer ?",
    text: "Tous tes suivis, pages, photos, médecins et ta liste seront supprimés définitivement. Pense à exporter ton carnet avant si tu veux en garder une copie.",
    confirm: "Tout effacer", danger: true
  });
  if (!ok) return;
  stopEntriesSub();
  try {
    for (const ep of state.episodes) await deleteSubcollections(ep.id);
    const refs = [
      ...state.episodes.map(e => userDoc("episodes", e.id)),
      ...state.types.map(t => userDoc("types", t.id)),
      ...state.doctors.map(d => userDoc("doctors", d.id))
    ];
    for (let i = 0; i < refs.length; i += 400) {
      const b = writeBatch(db);
      refs.slice(i, i + 400).forEach(r => b.delete(r));
      await b.commit();
    }
    await setDoc(userRef(), { seeded: true, profile: {} }, { merge: false });
    location.hash = "#/";
    toast("Carnet effacé");
  } catch (err) {
    console.error(err);
    toast("Effacement incomplet : réessaie une fois en ligne.", true);
  }
}

/* =========================================================
   Compte (avatar) et démarrage
   ========================================================= */

function renderAccountBits() {
  const u = state.user;
  const img = $("#user-avatar");
  const btn = $("#btn-account");
  if (u?.photoURL) { img.src = u.photoURL; btn.classList.add("has-photo"); }
  else { img.removeAttribute("src"); btn.classList.remove("has-photo"); }
}

onAuthStateChanged(auth, user => {
  $("#splash").classList.add("hidden");
  state.user = user;
  if (!user) {
    stopEntriesSub();
    state.unsub.forEach(u => u());
    state.unsub = [];
    state.types = []; state.episodes = []; state.doctors = []; state.entries = {}; state.profile = {};
    closeAllSheets();
    $("#app").classList.add("hidden");
    $("#login-screen").classList.remove("hidden");
    return;
  }
  $("#login-screen").classList.add("hidden");
  $("#app").classList.remove("hidden");
  renderAccountBits();
  subscribe();
  ensureSeed();
  render();
});

getRedirectResult(auth).catch(err => { console.error(err); showLoginError(err); });

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(err => console.warn(err)));
}
