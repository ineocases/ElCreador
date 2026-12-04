import { initializeApp } from "https://www.gstatic.com/firebasejs/12.2.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, getDocs, getDoc, doc, setDoc, updateDoc, deleteDoc,
  serverTimestamp, writeBatch, runTransaction
} from "https://www.gstatic.com/firebasejs/12.2.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBE1fkzet-PCIc0njsT7fDFwtrCRV9bPvA",
  authDomain: "gestion-366bf.firebaseapp.com",
  projectId: "gestion-366bf",
  storageBucket: "gestion-366bf.firebasestorage.app",
  messagingSenderId: "586049690063",
  appId: "1:586049690063:web:4eaa434f7ef64b03059aba",
  measurementId: "G-N5S571M01D"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const state = {
  view: "dashboard",
  business: { name: "Mi negocio", currency: "ARS" },
  products: [], sales: [], clients: [], debts: [], cash: [], loans: [], purchases: [], suppliers: [], stockMoves: [], tiendaNubeProducts: [],
  importPreview: null,
  selectedProducts: new Set(),
  selectionMode: false,
  collapsedProducts: new Set(),
  reportPeriod: "month",
  reportStart: "", reportEnd: "", monthlyReports: [],
  inventoryFilters: { category: "", brand: "", minPrice: "", maxPrice: "", minCost: "", maxCost: "", minMargin: "", maxMargin: "", stockStatus: "", photo: "" }
};

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const money = (n = 0) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(Number(n) || 0);
const today = () => { const d = new Date(), p2 = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }; // fecha LOCAL (antes usaba UTC y corría las ventas de la noche al día siguiente)
const esc = (v = "") => String(v).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[m]));
const dateFmt = (v) => {
  if (!v) return "—";
  const d = v?.toDate ? v.toDate() : new Date(v);
  return isNaN(d) ? "—" : d.toLocaleDateString("es-AR");
};


function setLoading(on, text = "Conectando con tus datos…") {
  const pill = $("#connectionPill");
  if (!pill) return;
  pill.classList.toggle("offline", !on);
  $("#connectionPill span").textContent = text;
}

function stableVariantId(v = {}, index = 0) {
  const seed = `${v.sku || ""}|${v.name || v.title || "Variante"}|${index}`;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return `v_${(h >>> 0).toString(36)}`;
}
function normalizeVariant(v = {}, index = 0) {
  return {
    id: v.id || stableVariantId(v, index),
    name: v.name || v.title || "Variante",
    sku: v.sku || "",
    // Moneda configurada: el precio y el costo son en pesos (ARS) salvo que se hayan configurado en dólares (USD).
    price: derivePrice(v), // en USD es "priceUsd × dólar de hoy" (el precio nuevo)
    priceCurrency: v.priceCurrency === "USD" ? "USD" : "ARS",
    priceUsd: v.priceCurrency === "USD" ? Number(v.priceUsd ?? 0) || 0 : 0,
    cost: Number(v.cost ?? 0) || 0, // en pesos: lo que gastaste (en USD, al dólar del día de la compra)
    costCurrency: v.costCurrency === "USD" ? "USD" : "ARS",
    costUsd: v.costCurrency === "USD" ? Number(v.costUsd ?? 0) || 0 : 0,
    costRate: v.costCurrency === "USD" ? Number(v.costRate ?? 0) || 0 : 0,
    costDate: v.costCurrency === "USD" ? v.costDate || "" : "",
    stock: Math.max(0, Number(v.stock ?? 0) || 0),
    minStock: Math.max(0, Number(v.minStock ?? 2) || 0),
    attributes: v.attributes || {},
    barcode: v.barcode || ""
  };
}

function normalizeProduct(p = {}) {
  const rawVariants = Array.isArray(p.variants) ? p.variants.map(normalizeVariant) : [];
  const variants = rawVariants.filter(v => v.name || v.sku || v.price || v.stock);
  const stock = variants.length ? variants.reduce((s, v) => s + v.stock, 0) : Math.max(0, Number(p.stock ?? 0) || 0);
  const minStock = variants.length ? variants.reduce((s, v) => s + v.minStock, 0) : Math.max(0, Number(p.minStock ?? 2) || 0);
  // El producto resume la moneda y los valores de su primera variante (o los propios si es simple).
  const first = variants[0], src = first || p, priceCur = src.priceCurrency === "USD" ? "USD" : "ARS", costCur = src.costCurrency === "USD" ? "USD" : "ARS";
  const price = priceCur === "USD" ? (first ? first.price : derivePrice(p)) : Number(p.price ?? first?.price ?? 0) || 0;
  return { ...p, price, priceCurrency: priceCur, priceUsd: priceCur === "USD" ? Number(src.priceUsd) || 0 : 0, cost: Number(p.cost ?? first?.cost ?? 0) || 0, costCurrency: costCur, costUsd: costCur === "USD" ? Number(src.costUsd) || 0 : 0, costRate: costCur === "USD" ? Number(src.costRate) || 0 : 0, costDate: costCur === "USD" ? src.costDate || "" : "", stock, minStock, variants };
}

async function ensureSettings() {
  const ref = doc(db, "configuracion", "general");
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, { name: "Mi negocio", currency: "ARS", createdAt: serverTimestamp() });
  } else {
    state.business = { ...state.business, ...snap.data() };
  }
  $("#businessNameSide").textContent = state.business.name || "Mi negocio";
}

async function loadCollection(name, target) {
  const snap = await getDocs(collection(db, name));
  state[target] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (target === "products") state[target] = state[target].map(normalizeProduct);
  state[target].sort((a, b) => {
    const value = x => x?.createdAt?.seconds ?? (new Date(x?.createdAt || x?.date || 0).getTime() / 1000);
    return value(b) - value(a);
  });
}


async function addDocData(collectionName, data) {
  const ref = await addDoc(collection(db, collectionName), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return ref.id;
}
async function updateDocData(collectionName, id, data) {
  await updateDoc(doc(db, collectionName, id), { ...data, updatedAt: serverTimestamp() });
}

/* ===================== Núcleo de interfaz y datos (v39) ===================== */
const SOURCES = {
  products: "productos", sales: "ventas", clients: "clientes", debts: "deudas", cash: "movimientosCaja",
  loans: "prestamos", purchases: "compras", suppliers: "proveedores", stockMoves: "movimientosStock",
  tiendaNubeProducts: "tiendaNubeSnapshot", monthlyReports: "reportesMensuales"
};
// Se cargan al iniciar. Las colecciones de Tienda Nube y cierres mensuales se piden solo al abrir su sección.
const CORE_KEYS = ["products", "sales", "clients", "debts", "cash", "loans", "purchases", "suppliers", "stockMoves"];
const LAZY_VIEWS = { "stock-compare": "tiendaNubeProducts", reports: "monthlyReports" };
state.loaded = new Set();
state.inventoryLimit = 100;

// Traduce errores de Firebase a mensajes que expliquen qué hacer. Los errores propios de la app ya vienen en español.
function errMsg(err, fallback = "No se pudo completar la operación.") {
  const code = err?.code || "";
  if (!navigator.onLine || code === "unavailable") return "Sin conexión con Firebase. No se guardó nada: revisá tu internet e intentá de nuevo.";
  if (code === "permission-denied") return "Firebase rechazó la operación por permisos. Revisá las reglas de Firestore.";
  if (code === "resource-exhausted") return "Se alcanzó el límite de uso de Firebase. Esperá unos minutos o revisá tu plan.";
  if (code === "aborted" || code === "failed-precondition") return "Otro cambio se guardó al mismo tiempo. Actualizá los datos e intentá de nuevo.";
  if (code === "deadline-exceeded") return "La conexión tardó demasiado. Revisá tu internet y verificá si la operación quedó guardada antes de repetirla.";
  const m = err?.message;
  if (m && !/firebase|firestore|FirebaseError/i.test(m)) return m;
  return fallback;
}

function toast(msg, type = "normal") {
  const root = $("#toast-root"); if (!root || !msg) return;
  if ([...root.children].some(el => el.textContent === msg)) return; // evita mensajes repetidos
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.setAttribute("role", type === "error" ? "alert" : "status");
  el.textContent = msg;
  root.appendChild(el);
  while (root.children.length > 4) root.firstElementChild.remove();
  setTimeout(() => el.remove(), type === "error" ? 6500 : 3200);
}

// Diálogo de confirmación propio (reemplaza a confirm()). Devuelve una promesa true/false.
function askConfirm({ title = "¿Confirmás la acción?", message = "", confirmText = "Confirmar", cancelText = "Cancelar", danger = false } = {}) {
  const dlg = $("#confirmDialog");
  if (!dlg || typeof dlg.showModal !== "function") return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise(resolve => {
    dlg.innerHTML = `<form method="dialog" class="confirm-box"><h3>${esc(title)}</h3>${message ? `<p>${esc(message)}</p>` : ""}<div class="confirm-actions"><button class="btn" value="cancel">${esc(cancelText)}</button><button class="btn ${danger ? "danger" : "dark"}" value="ok">${esc(confirmText)}</button></div></form>`;
    dlg.returnValue = "";
    dlg.onclose = () => resolve(dlg.returnValue === "ok");
    dlg.showModal();
    dlg.querySelector('[value="cancel"]')?.focus();
  });
}

function ensureOnline() {
  if (navigator.onLine) return true;
  toast("Sin conexión. No se guardó nada: revisá tu internet e intentá de nuevo.", "error");
  return false;
}

// Bloquea el formulario mientras se guarda para impedir dobles registros. Devuelve la función que lo libera (o null si ya estaba ocupado/sin conexión).
function lockForm(form) {
  if (!form || form.dataset.busy === "1") return null;
  if (!ensureOnline()) return null;
  form.dataset.busy = "1"; form.setAttribute("aria-busy", "true");
  const buttons = [...form.querySelectorAll("button")].filter(b => !b.disabled);
  const submit = form.querySelector('button:not([type="button"]):not([data-close])') || form.querySelector(".sale-submit");
  const label = submit?.textContent;
  buttons.forEach(b => { b.disabled = true; });
  if (submit) submit.textContent = "Guardando…";
  return () => {
    form.dataset.busy = ""; form.removeAttribute("aria-busy");
    buttons.forEach(b => { b.disabled = false; });
    if (submit && label) submit.textContent = label;
  };
}

// Evita ejecutar dos veces la misma operación (anular, devolver, eliminar…). Devuelve liberador o null.
const inflight = new Set();
function lockOp(key) {
  if (inflight.has(key)) return null;
  if (!ensureOnline()) return null;
  inflight.add(key);
  return () => inflight.delete(key);
}

async function loadAll(showErrors = true, only = null) {
  const keys = only ? [...only] : [...new Set([...CORE_KEYS, ...state.loaded])];
  setLoading(true, "Cargando…");
  try {
    await Promise.all(keys.map(k => loadCollection(SOURCES[k], k)));
    keys.forEach(k => state.loaded.add(k));
    setLoading(true, "Conectado");
    render();
    return true;
  } catch (e) {
    console.error("Firebase load error:", e);
    setLoading(false, "Error");
    if (showErrors) {
      $("#content").innerHTML = `<div class="card"><div class="empty"><strong>No se pudo cargar Firebase</strong><div>${esc(errMsg(e, "Revisá tu conexión e intentá de nuevo."))}</div><br><button class="btn dark" data-retry>Reintentar</button></div></div>`;
      $("[data-retry]")?.addEventListener("click", () => loadAll());
    }
    return false;
  }
}

async function removeDocData(collectionName, id) {
  await deleteDoc(doc(db, collectionName, id));
  toast("Eliminado", "success");
  await loadAll(true, [collectionName === "clientes" ? "clients" : collectionName === "proveedores" ? "suppliers" : "products"]);
}

/* ===================== Dólar y costos en dólares (v40) =====================
   La cotización se guarda en Firestore: configuracion/dolar
   { type, history: { "AAAA-MM-DD": { blue, oficial, bolsa, …, m: [tipos cargados a mano] } }, backfilled: { tipo: "AAAA-MM-DD" }, rateAt }
   Todo es opcional: si falta la cotización, el sistema sigue funcionando igual (solo sin el análisis contra el dólar). */
const FX_TYPES = { blue: "Dólar blue", oficial: "Dólar oficial", bolsa: "Dólar MEP", contadoconliqui: "Contado con liqui", mayorista: "Dólar mayorista", cripto: "Dólar cripto" };
const FX_SHORT = { blue: "Blue", oficial: "Oficial", bolsa: "MEP", contadoconliqui: "CCL", mayorista: "Mayorista", cripto: "Cripto" };
state.fx = { type: "blue", history: {}, backfilled: {}, rateMs: 0, busy: false, error: "", histError: "" };
state.fxV = 0; // sube cada vez que cambia el historial (invalida el índice de búsqueda)
const FX_DOC = () => doc(db, "configuracion", "dolar");
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const r4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;
const fxMoney = (n) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n) || 0);
const usd = (n) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);
const pctFmt = (n) => `${n > 0 ? "+" : ""}${(Number(n) || 0).toFixed(1).replace(".", ",")}%`;
const dayKey = (v) => { const s = String(v || ""); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ""; };
const dayLabel = (k) => { const [y, m, d] = String(k).split("-"); return d && m ? `${d}/${m}${y && y !== String(new Date().getFullYear()) ? "/" + y.slice(2) : ""}` : String(k || "—"); };
function shiftDay(key, delta) {
  const [y, m, d] = key.split("-").map(Number), dt = new Date(y, m - 1, d + delta), p2 = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}`;
}

let _fxIdx = { v: -1, type: "", keys: [] };
function fxKeys(type) {
  if (_fxIdx.v !== state.fxV || _fxIdx.type !== type) {
    _fxIdx = { v: state.fxV, type, keys: Object.keys(state.fx.history).filter(k => Number(state.fx.history[k]?.[type]) > 0).sort() };
  }
  return _fxIdx.keys;
}
// Cotización de venta para una fecha. Si ese día no hay dato (fin de semana, feriado) usa el último día anterior conocido.
// Devuelve { rate, date, exact, stale } o null si no hay ningún dato anterior a esa fecha.
function fxRateOn(date, type = state.fx.type) {
  const day = dayKey(date) || today(), keys = fxKeys(type);
  let lo = 0, hi = keys.length - 1, best = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (keys[mid] <= day) { best = mid; lo = mid + 1; } else hi = mid - 1; }
  if (best < 0) return null;
  const k = keys[best], gapDays = Math.round((new Date(day + "T12:00:00") - new Date(k + "T12:00:00")) / 86400000);
  return { rate: Number(state.fx.history[k][type]), date: k, exact: k === day, stale: gapDays > 5 };
}

async function fxLoad() {
  try {
    const snap = await getDoc(FX_DOC());
    if (snap.exists()) {
      const d = snap.data();
      Object.assign(state.fx, { type: FX_TYPES[d.type] ? d.type : "blue", history: d.history && typeof d.history === "object" ? d.history : {}, backfilled: d.backfilled || {}, rateMs: d.rateAt?.toMillis?.() || 0 });
      state.fxV++;
    }
  } catch (e) { console.warn("Dólar: no se pudo leer la configuración", e); }
}
async function fxFetchJson(url, ms = 9000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal, cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
// Cotización de hoy de todos los tipos (DolarApi.com). Se usa el valor de venta: es lo que cuesta comprar dólares.
async function fxFetchCurrent() {
  const data = await fxFetchJson("https://dolarapi.com/v1/dolares");
  const out = {};
  (Array.isArray(data) ? data : []).forEach(x => { const v = Number(x?.venta); if (FX_TYPES[x?.casa] && v > 0) out[x.casa] = r2(v); });
  if (!Object.keys(out).length) throw new Error("La API no devolvió cotizaciones");
  return out;
}
// Completa los días que faltan desde la operación más antigua (ArgentinaDatos). Nunca pisa un dato ya guardado. Como máximo una vez por día y por tipo.
async function fxBackfill(type) {
  const fx = state.fx, todayKey = today();
  if (fx.backfilled?.[type] === todayKey) return 0;
  const dates = [...state.purchases, ...state.sales].map(x => dayKey(x.date)).filter(Boolean).sort();
  const limit = shiftDay(todayKey, -800);
  let since = dates[0] || shiftDay(todayKey, -90); if (since < limit) since = limit;
  let missing = false;
  for (let d = since; d < todayKey; d = shiftDay(d, 1)) {
    const wd = new Date(d + "T12:00:00").getDay();
    if (wd !== 0 && wd !== 6 && !(Number(fx.history[d]?.[type]) > 0)) { missing = true; break; }
  }
  const patch = {};
  if (missing) {
    const rows = await fxFetchJson(`https://api.argentinadatos.com/v1/cotizaciones/dolares/${encodeURIComponent(type)}`, 25000);
    (Array.isArray(rows) ? rows : []).forEach(r => { const d = dayKey(r?.fecha), v = Number(r?.venta); if (d && d >= since && v > 0 && !(Number(fx.history[d]?.[type]) > 0)) patch[d] = { [type]: r2(v) }; });
  }
  // Ojo: en Firestore un mapa vacío dentro de un "merge" REEMPLAZA el campo (borraría el historial), por eso solo se envía si tiene datos.
  const payload = { backfilled: { [type]: todayKey }, updatedAt: serverTimestamp() };
  if (Object.keys(patch).length) payload.history = patch;
  await setDoc(FX_DOC(), payload, { merge: true });
  Object.entries(patch).forEach(([d, v]) => { fx.history[d] = { ...(fx.history[d] || {}), ...v }; });
  fx.backfilled = { ...(fx.backfilled || {}), [type]: todayKey }; state.fxV++;
  return Object.keys(patch).length;
}
// Actualiza la cotización de hoy (si pasaron más de 3 horas o cambió el día) y completa el historial. Se llama sola al abrir la app y cada tanto.
async function fxRefresh({ force = false } = {}) {
  const fx = state.fx;
  if (fx.busy) return false;
  if (!navigator.onLine) { fx.error = "Sin conexión."; fxPaint(); return false; }
  fx.busy = true; fx.error = ""; fx.histError = ""; fxPaint();
  let ok = false;
  try {
    const todayKey = today();
    if (force || !(Number(fx.history[todayKey]?.[fx.type]) > 0) || Date.now() - (fx.rateMs || 0) > 3 * 3600 * 1000) {
      try {
        const rates = await fxFetchCurrent(), manual = new Set(fx.history[todayKey]?.m || []), entry = {};
        Object.keys(rates).forEach(t => { if (!manual.has(t)) entry[t] = rates[t]; });
        const payload = { rateAt: serverTimestamp(), updatedAt: serverTimestamp() };
        if (Object.keys(entry).length) payload.history = { [todayKey]: entry }; // (un mapa vacío en un merge borraría lo guardado)
        await setDoc(FX_DOC(), payload, { merge: true });
        fx.history[todayKey] = { ...(fx.history[todayKey] || {}), ...entry }; fx.rateMs = Date.now(); state.fxV++; ok = true;
      } catch (e) { console.warn("Dólar: no se pudo traer la cotización de hoy", e); fx.error = "No se pudo actualizar la cotización de hoy."; }
    } else ok = true;
    try { await fxBackfill(fx.type); }
    catch (e) { console.warn("Dólar: no se pudo traer el historial", e); fx.histError = "No se pudo completar el historial de cotizaciones anteriores (las fechas sin dato usan el último día conocido)."; }
  } finally { fx.busy = false; fxReprice(); fxPaint(); }
  return ok;
}
async function fxSaveManual(date, value, type = state.fx.type) {
  const d = dayKey(date), v = r2(value);
  if (!d || !(v > 0)) throw new Error("Ingresá una fecha y una cotización válidas.");
  if (!ensureOnline()) return;
  const cur = state.fx.history[d] || {}, m = [...new Set([...(cur.m || []), type])];
  await setDoc(FX_DOC(), { history: { [d]: { [type]: v, m } }, updatedAt: serverTimestamp() }, { merge: true });
  state.fx.history[d] = { ...cur, [type]: v, m }; state.fxV++; fxReprice();
}
async function fxSetType(type) {
  if (!FX_TYPES[type] || !ensureOnline()) return;
  await setDoc(FX_DOC(), { type, updatedAt: serverTimestamp() }, { merge: true });
  state.fx.type = type; state.fxV++; fxReprice(); fxPaint();
  await fxRefresh({ force: true });
}
// Botón del encabezado: muestra la cotización de hoy y avisa si es un dato viejo o hubo un problema.
function fxPaint() {
  const pill = $("#fxPill"); if (!pill) return;
  const fx = state.fx, r = fxRateOn(today());
  $("#fxPillLabel").textContent = FX_SHORT[fx.type] || "Dólar";
  $("#fxPillValue").textContent = r ? fxMoney(r.rate) : "—";
  pill.classList.toggle("warn", !r || r.stale || !!fx.error);
  pill.classList.toggle("busy", !!fx.busy);
  pill.title = r ? `${FX_TYPES[fx.type]} (venta): ${fxMoney(r.rate)} · ${r.exact ? "cotización de hoy" : "último dato: " + dayLabel(r.date)}${fx.error ? " · " + fx.error : ""}` : "Todavía no hay cotización del dólar. Tocá para verla o cargarla.";
  window.dispatchEvent(new Event("ineo-fx"));
}
function fxModal() {
  const fx = state.fx, r = fxRateOn(today()), rows = fxKeys(fx.type).slice(-30).reverse();
  const stamp = fx.rateMs ? new Date(fx.rateMs).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "";
  openModal(`<div class="fx-modal"><div class="eyebrow">COTIZACIÓN</div><h2>Dólar</h2>
    <div class="modal-sub">Se actualiza sola todos los días. La usamos para convertir tus compras en dólares y para saber si ganás o perdés contra el dólar.</div>
    <div class="fx-now"><div><span>${esc(FX_TYPES[fx.type])} · venta</span><strong>${r ? fxMoney(r.rate) : "Sin dato"}</strong><small>${r ? (r.exact ? "Cotización de hoy" : `Último dato: ${esc(dayLabel(r.date))}`) : "Todavía no hay cotización guardada"}${stamp ? ` · consultada ${esc(stamp)}` : ""}</small></div><button type="button" class="btn dark" id="fxRefreshNow" ${fx.busy ? "disabled" : ""}>${fx.busy ? "Actualizando…" : "Actualizar ahora"}</button></div>
    ${fx.error ? `<div class="notice fx-warn">${esc(fx.error)} Podés cargar la cotización a mano acá abajo.</div>` : ""}${fx.histError ? `<div class="notice fx-warn">${esc(fx.histError)}</div>` : ""}
    <div class="field"><label>Tipo de dólar</label><select class="select" id="fxTypeSel">${Object.entries(FX_TYPES).map(([k, n]) => `<option value="${k}" ${k === fx.type ? "selected" : ""}>${n}</option>`).join("")}</select><small class="field-help">Se usa la cotización de venta. Cambiarlo afecta solo a las operaciones nuevas: las ya guardadas conservan el dólar con el que se cargaron.</small></div>
    <div class="fx-manual"><strong>Cargar una cotización a mano</strong><div class="fx-manual-row"><input class="input" type="date" id="fxManualDate" value="${today()}"><div class="price-input-wrap"><span>$</span><input class="input" type="number" min="0" step="0.01" id="fxManualValue" placeholder="Valor de venta"></div><button type="button" class="btn" id="fxManualSave">Guardar</button></div><small class="field-help">Queda guardada para el tipo seleccionado y la actualización automática no la pisa.</small></div>
    <div class="section-head"><h3>Últimos 30 días</h3></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>${esc(FX_SHORT[fx.type])} (venta)</th><th>Origen</th></tr></thead><tbody>${rows.length ? rows.map(k => `<tr><td>${esc(dayLabel(k))}</td><td><strong>${fxMoney(fx.history[k][fx.type])}</strong></td><td>${(fx.history[k].m || []).includes(fx.type) ? "Manual" : "Automático"}</td></tr>`).join("") : `<tr><td colspan="3" class="empty">Sin datos todavía.</td></tr>`}</tbody></table></div>
    <div class="modal-actions"><button type="button" class="btn" data-close>Cerrar</button></div></div>`);
  $("#fxRefreshNow").onclick = async () => { await fxRefresh({ force: true }); if ($(".fx-modal")) fxModal(); };
  $("#fxTypeSel").onchange = async e => {
    try { await fxSetType(e.target.value); toast("Tipo de dólar actualizado", "success"); } catch (err) { console.error(err); toast(errMsg(err, "No se pudo cambiar el tipo de dólar."), "error"); }
    if ($(".fx-modal")) fxModal();
  };
  $("#fxManualSave").onclick = async () => {
    try { await fxSaveManual($("#fxManualDate").value, $("#fxManualValue").value); toast("Cotización guardada", "success"); fxPaint(); fxModal(); } catch (err) { console.error(err); toast(errMsg(err, "No se pudo guardar la cotización."), "error"); }
  };
}

// ---- Moneda de cada producto (v42) ----
// El precio y el costo de un producto se configuran en pesos (ARS) o en dólares (USD):
//  · Precio en USD: se guarda priceUsd y el precio en pesos ("precio nuevo") es priceUsd × dólar de hoy; se actualiza solo con el dólar.
//  · Costo en USD: se guarda costUsd; "cost" son los pesos que gastaste al dólar del día de la compra (costRate, costDate).
// Si un producto no está configurado en dólares, el sistema no le calcula ni le muestra nada en dólares.
const NEED_RATE = "No hay cotización del dólar para convertir. Cargala desde el botón del dólar (arriba a la derecha) y volvé a intentar.";
function derivePrice(x = {}) {
  if (x.priceCurrency === "USD" && Number(x.priceUsd) > 0) { const r = fxRateOn(today()); if (r) return r2(Number(x.priceUsd) * r.rate); }
  return Number(x.price) || 0;
}
// Costo escrito en la moneda elegida → campos guardados. En USD se convierte al dólar de hoy (los pesos que gastaste); si no cambió se conserva el dólar original.
function costFromInput(currency, value, old = {}) {
  const v = Math.max(0, Number(value) || 0);
  if (currency !== "USD") return { costCurrency: "ARS", cost: v, costUsd: 0, costRate: 0, costDate: "" };
  if (old.costCurrency === "USD" && r4(old.costUsd) === r4(v)) return { costCurrency: "USD", cost: Number(old.cost) || 0, costUsd: Number(old.costUsd) || 0, costRate: Number(old.costRate) || 0, costDate: old.costDate || "" };
  const r = fxRateOn(today());
  if (!r) throw new Error(NEED_RATE);
  return { costCurrency: "USD", cost: r2(v * r.rate), costUsd: v, costRate: r.rate, costDate: today() };
}
function priceFromInput(currency, value, old = {}) {
  const v = Math.max(0, Number(value) || 0);
  if (currency !== "USD") return { priceCurrency: "ARS", price: v, priceUsd: 0 };
  const r = fxRateOn(today());
  if (!r) { if (old.priceCurrency === "USD" && r4(old.priceUsd) === r4(v)) return { priceCurrency: "USD", priceUsd: v, price: Number(old.price) || 0 }; throw new Error(NEED_RATE); }
  return { priceCurrency: "USD", priceUsd: v, price: r2(v * r.rate) };
}
// Todos los campos de dinero de un producto/variante (para copiarlos al producto o guardarlos juntos).
const fxFieldsOf = (x = {}) => ({
  price: Number(x.price) || 0, priceCurrency: x.priceCurrency === "USD" ? "USD" : "ARS", priceUsd: x.priceCurrency === "USD" ? Number(x.priceUsd) || 0 : 0,
  cost: Number(x.cost) || 0, costCurrency: x.costCurrency === "USD" ? "USD" : "ARS", costUsd: x.costCurrency === "USD" ? Number(x.costUsd) || 0 : 0, costRate: x.costCurrency === "USD" ? Number(x.costRate) || 0 : 0, costDate: x.costCurrency === "USD" ? x.costDate || "" : ""
});
// Cuando cambia la cotización, el precio en pesos de los productos configurados en USD pasa al dólar de hoy.
function fxReprice() {
  let changed = false;
  const touch = (x) => { if (x.priceCurrency === "USD" && x.priceUsd > 0) { const np = derivePrice(x); if (np !== x.price) { x.price = np; changed = true; } } };
  state.products.forEach(p => { p.variants.forEach(touch); touch(p); if (p.variants.length && p.priceCurrency === "USD") p.price = p.variants[0].price; });
  if (changed && $("#invBody") && !inv.edit) { invRender(); }
  return changed;
}

// Una línea de venta frente al dólar. "Reponerlo hoy" = costo en USD × dólar del día de la venta.
function saleLineFx(s) {
  const q = Math.max(0, Number(s.qty || 0) - Number(s.returnedQty || 0));
  const cost = Number(s.costAtSale ?? s.cost ?? 0), costUsd = Number(s.costUsdAtSale || 0), rate = Number(s.saleFxRate || 0);
  const has = s.costCurrencyAtSale === "USD" && costUsd > 0 && rate > 0 && q > 0, revenue = saleLineNet(s), costNominal = cost * q;
  return { q, revenue, costNominal, has, rate, costUsd: has ? costUsd * q : 0, costRepl: has ? costUsd * q * rate : costNominal, buyRate: Number(s.costRateAtSale || 0), buyDate: s.costDateAtSale || "" };
}
// Diferencia entre lo que pagaste y lo que te costaría reponerlo: negativa si el dólar subió desde la compra.
const fxEffect = (lines) => lines.reduce((n, s) => { const L = saleLineFx(s); return n + (L.costNominal - L.costRepl); }, 0);
function saleGroupProfit(g) {
  if (g.status === "anulada") return { nominal: 0, adjusted: 0, has: false };
  const nominal = g.netTotal - g.lines.reduce((n, x) => n + Number(x.costAtSale ?? x.cost ?? 0) * Math.max(0, Number(x.qty || 0) - Number(x.returnedQty || 0)), 0) - g.netExpense;
  return { nominal, adjusted: nominal + fxEffect(g.lines), has: g.lines.some(x => saleLineFx(x).has) };
}
const saleTypeLabel = (t) => t === "mayorista" ? "Mayorista" : t === "minorista" ? "Minorista" : "Sin clasificar";
// Resultado de una venta que todavía no se guardó (carrito del formulario).
function saleFxAnalysis(items, revenue, expenses, rate) {
  let cost = 0, repl = 0, usdCost = 0, costWithFx = 0, without = 0;
  items.forEach(x => {
    const q = Number(x.qty) || 0, c = Number(x.costAtSale) || 0, u = Number(x.costUsdAtSale) || 0;
    cost += c * q;
    if (u > 0 && rate > 0) { repl += u * q * rate; usdCost += u * q; costWithFx += c * q; } else { repl += c * q; without += q; }
  });
  const nominal = revenue - cost - expenses, adjusted = revenue - repl - expenses;
  return { cost, repl, nominal, adjusted, effect: adjusted - nominal, without, avgBuyRate: usdCost > 0 ? costWithFx / usdCost : 0, usdProfit: rate > 0 && !without ? (revenue - expenses) / rate - usdCost : null };
}

/* ===================== Fotos de productos (v43) =====================
   Cada producto puede tener una foto. Se achica en el navegador y se guarda en tu propio Firebase (no hace falta Storage ni otra cuenta):
   · imageThumb (72 px, ~3 KB) dentro del producto: es la que se ve en listas, buscador de ventas y paneles.
   · imagenesProducto/{id}.data (hasta 640 px, ~40 KB) en su propio documento: se descarga solo al abrir la ficha o el panel.
   También se puede usar un link (imageUrl), como las fotos que vienen de Tienda Nube. Si hay foto subida, esa tiene prioridad. */
const PHOTO_THUMB = 72, PHOTO_MEDIUM = 640, photoCache = new Map();
const photoOf = (p) => p?.imageThumb || p?.imageUrl || "";
const isImageUrl = (u) => /^https?:\/\/\S+$/i.test(String(u || "").trim());
let formPhotoSet = null; // lo define el formulario de producto mientras está abierto (recibe archivos pegados o arrastrados)

// Lee una foto cualquiera (JPG, PNG, WebP…) y devuelve { thumb, medium } como JPEG chicos. La miniatura es cuadrada (recorte al centro).
async function makeProductImages(file) {
  if (!file || !/^image\//.test(file.type || "")) throw new Error("Elegí un archivo de imagen (JPG, PNG o WebP).");
  if (file.size > 30 * 1024 * 1024) throw new Error("La imagen pesa demasiado (máximo 30 MB).");
  const url = URL.createObjectURL(file), img = new Image();
  try { img.src = url; await img.decode(); }
  catch { URL.revokeObjectURL(url); throw new Error("No se pudo leer esa imagen. Probá con otra (JPG o PNG)."); }
  const sw = img.naturalWidth, sh = img.naturalHeight;
  if (!sw || !sh) { URL.revokeObjectURL(url); throw new Error("La imagen está vacía o dañada."); }
  const draw = (src, w, h, sx, sy, sWidth, sHeight) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = "high"; g.drawImage(src, sx, sy, sWidth, sHeight, 0, 0, w, h); return c; };
  const k = Math.min(1, PHOTO_MEDIUM / Math.max(sw, sh));
  const big = draw(img, Math.max(1, Math.round(sw * k)), Math.max(1, Math.round(sh * k)), 0, 0, sw, sh); // fondo blanco para PNG con transparencia
  const side = Math.min(big.width, big.height), small = draw(big, PHOTO_THUMB, PHOTO_THUMB, (big.width - side) / 2, (big.height - side) / 2, side, side);
  URL.revokeObjectURL(url);
  return { thumb: small.toDataURL("image/jpeg", 0.74), medium: big.toDataURL("image/jpeg", 0.82) };
}

/* ---------- Guardado ---------- */
async function saveProductPhoto(productId, { thumb, medium }) {
  if (!ensureOnline()) throw new Error("Sin conexión. No se guardó la foto.");
  const batch = writeBatch(db);
  batch.update(doc(db, "productos", productId), { imageThumb: thumb, updatedAt: serverTimestamp() });
  batch.set(doc(db, "imagenesProducto", productId), { productId, data: medium, updatedAt: serverTimestamp() });
  await batch.commit();
  photoCache.set(productId, medium); photoApplied(productId, { imageThumb: thumb });
}
async function saveProductPhotoLink(productId, url) {
  if (!isImageUrl(url)) throw new Error("Pegá un link que empiece con http:// o https://");
  if (!ensureOnline()) throw new Error("Sin conexión. No se guardó la foto.");
  const batch = writeBatch(db);
  batch.update(doc(db, "productos", productId), { imageUrl: url.trim(), imageThumb: "", updatedAt: serverTimestamp() });
  batch.delete(doc(db, "imagenesProducto", productId));
  await batch.commit();
  photoCache.set(productId, ""); photoApplied(productId, { imageUrl: url.trim(), imageThumb: "" });
}
async function removeProductPhoto(productId) {
  if (!ensureOnline()) throw new Error("Sin conexión. No se quitó la foto.");
  const batch = writeBatch(db);
  batch.update(doc(db, "productos", productId), { imageThumb: "", imageUrl: "", updatedAt: serverTimestamp() });
  batch.delete(doc(db, "imagenesProducto", productId));
  await batch.commit();
  photoCache.set(productId, ""); photoApplied(productId, { imageThumb: "", imageUrl: "" });
}
// La foto grande se baja una sola vez y queda en memoria.
async function productPhotoLarge(id) {
  if (photoCache.has(id)) return photoCache.get(id);
  try { const s = await getDoc(doc(db, "imagenesProducto", id)); const d = s.exists() ? s.data().data || "" : ""; photoCache.set(id, d); return d; } catch { return ""; }
}
// Refleja el cambio en todas las pantallas abiertas sin recargar.
function photoApplied(id, patch) {
  const p = state.products.find(x => x.id === id); if (!p) return;
  Object.assign(p, patch); invIdx.delete(p);
  invPaintProduct(p);
  if (qe.open && qe.id === id) qePhotoPaint();
  if ($(`[data-detail-photo="${CSS.escape(id)}"]`)) productDetail(id);
}
// Cuando termina de bajar la foto grande, reemplaza la chica en la ficha y en el panel.
function photoUpgrade(id, data) {
  if (!data) return;
  $$(`[data-detail-photo="${CSS.escape(id)}"] img, #qePhoto[data-photo-drop="${CSS.escape(id)}"] .qe-photo-img img`).forEach(i => (i.src = data));
}

/* ---------- Interfaz ---------- */
const photoActionsHtml = (id, p) => `<div class="photo-actions"><button type="button" class="btn" data-photo-act="pick" data-photo-id="${esc(id)}">${ico("camera")}<span>${photoOf(p) ? "Cambiar foto" : "Subir foto"}</span></button><button type="button" class="btn" data-photo-act="link" data-photo-id="${esc(id)}">Usar un link</button>${photoOf(p) ? `<button type="button" class="btn" data-photo-act="remove" data-photo-id="${esc(id)}">Quitar</button>` : ""}<div class="photo-link hidden"><input class="input" type="url" placeholder="https://…" aria-label="Link de la imagen"><button type="button" class="btn dark" data-photo-act="link-apply" data-photo-id="${esc(id)}">Usar</button></div></div>`;
let photoCb = null;
function pickPhoto(cb) { const inp = $("#photoInput"); if (!inp) return; photoCb = cb; inp.value = ""; inp.click(); }
async function setPhotoFromFile(productId, file) {
  try { await saveProductPhoto(productId, await makeProductImages(file)); toast("Foto guardada", "success"); }
  catch (err) { console.error(err); toast(errMsg(err, "No se pudo guardar la foto."), "error"); }
}
document.addEventListener("change", e => { if (e.target.id !== "photoInput") return; const f = e.target.files?.[0], cb = photoCb; photoCb = null; if (f && cb) cb(f); });
document.addEventListener("click", async e => {
  const cam = e.target.closest("[data-inv-photo]");
  if (cam) { e.preventDefault(); const id = cam.dataset.invPhoto; pickPhoto(f => setPhotoFromFile(id, f)); return; }
  const b = e.target.closest("[data-photo-act]"); if (!b) return;
  const id = b.dataset.photoId, act = b.dataset.photoAct;
  if (act === "pick") pickPhoto(f => setPhotoFromFile(id, f));
  else if (act === "link") { const row = b.closest(".photo-actions").querySelector(".photo-link"); row.classList.toggle("hidden"); row.querySelector("input")?.focus(); }
  else if (act === "link-apply") {
    const url = b.closest(".photo-link").querySelector("input").value;
    try { await saveProductPhotoLink(id, url); toast("Foto guardada", "success"); } catch (err) { toast(errMsg(err, "No se pudo guardar el link."), "error"); }
  } else if (act === "remove") {
    if (!(await askConfirm({ title: "¿Quitar la foto?", message: "El producto queda sin foto. Podés subir otra cuando quieras.", confirmText: "Quitar foto", danger: true }))) return;
    try { await removeProductPhoto(id); toast("Foto quitada", "success"); } catch (err) { toast(errMsg(err, "No se pudo quitar la foto."), "error"); }
  }
});
// Arrastrar una imagen sobre la miniatura de la lista, la ficha, el panel o el formulario.
const photoDropTarget = (e) => e.target.closest?.("[data-inv-photo], [data-photo-drop]");
document.addEventListener("dragover", e => { const t = photoDropTarget(e); if (t && [...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); t.classList.add("drop-on"); } });
document.addEventListener("dragleave", e => photoDropTarget(e)?.classList.remove("drop-on"));
document.addEventListener("drop", e => {
  const t = photoDropTarget(e); if (!t) return;
  t.classList.remove("drop-on");
  const file = [...(e.dataTransfer?.files || [])].find(f => /^image\//.test(f.type)); if (!file) return;
  e.preventDefault();
  const id = t.dataset.invPhoto || t.dataset.photoDrop;
  if (id === "form") formPhotoSet?.(file); else setPhotoFromFile(id, file);
});
// Pegar una imagen (Ctrl+V) con el panel rápido o el formulario abiertos.
document.addEventListener("paste", e => {
  const file = [...(e.clipboardData?.files || [])].find(f => /^image\//.test(f.type)); if (!file) return;
  if (qe.open) { e.preventDefault(); setPhotoFromFile(qe.id, file); }
  else if (formPhotoSet && $("#formPhotoBox")) { e.preventDefault(); formPhotoSet(file); }
});

/* ===================== Inventario profesional (v41) =====================
   Lista rápida (60 filas por tanda, búsqueda sin acentos y por varias palabras), edición directa en cada celda
   (clic → escribir → Enter / Tab) y panel de "Edición rápida" para cambiar todo un producto de una vez.
   Todos los cambios pasan por saveProductChanges(): una transacción que lee el producto actual y cambia SOLO lo editado. */
const inv = { limit: 60, chunk: 60, sort: { key: "recent", dir: "desc" }, q: "", expanded: new Set(), edit: null, list: [], observer: null, keysBound: false };
const invIdx = new WeakMap();
const invNorm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const invNum = (n) => new Intl.NumberFormat("es-AR").format(Number(n) || 0);
const invStatus = (stock, min) => (Number(stock) <= 0 ? "zero" : Number(stock) <= Number(min) ? "low" : "ok");
const invAvg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const invPrices = (p) => (p.variants.length ? p.variants.map(v => v.price) : [p.price]);
const invCosts = (p) => (p.variants.length ? p.variants.map(v => v.cost) : [p.cost]);
// Margen sobre el precio. Sin costo cargado no se muestra (daría 100% y confunde).
function invMarginOf(price, cost) { return Number(price) > 0 && Number(cost) > 0 ? (price - cost) / price * 100 : null; }
const invMargin = (p) => invMarginOf(invAvg(invPrices(p)), invAvg(invCosts(p)));
function invHay(p) {
  let h = invIdx.get(p);
  if (h === undefined) { h = invNorm(`${p.name} ${p.sku || ""} ${p.barcode || ""} ${p.category || ""} ${p.brand || ""} ${p.variants.map(v => `${v.name} ${v.sku || ""} ${v.barcode || ""} ${Object.values(v.attributes || {}).join(" ")}`).join(" ")}`); invIdx.set(p, h); }
  return h;
}

/* ---------- Datos: filtrar y ordenar ---------- */
function invFiltered() {
  const f = state.inventoryFilters, terms = invNorm(inv.q).trim().split(/\s+/).filter(Boolean);
  const rows = state.products.filter(p => {
    if (terms.length) { const h = invHay(p); if (!terms.every(t => h.includes(t))) return false; }
    if (f.category && p.category !== f.category) return false;
    if (f.brand && p.brand !== f.brand) return false;
    const prices = invPrices(p), costs = invCosts(p);
    if (f.minPrice !== "" && !prices.some(v => v >= Number(f.minPrice))) return false;
    if (f.maxPrice !== "" && !prices.some(v => v <= Number(f.maxPrice))) return false;
    if (f.minCost !== "" && !costs.some(v => v >= Number(f.minCost))) return false;
    if (f.maxCost !== "" && !costs.some(v => v <= Number(f.maxCost))) return false;
    if (f.minMargin !== "" || f.maxMargin !== "") {
      const margins = prices.map((pr, i) => invMarginOf(pr, costs[i]) ?? 0);
      if (f.minMargin !== "" && !margins.some(v => v >= Number(f.minMargin))) return false;
      if (f.maxMargin !== "" && !margins.some(v => v <= Number(f.maxMargin))) return false;
    }
    if (f.stockStatus === "low" && p.stock > p.minStock) return false;
    if (f.stockStatus === "zero" && p.stock > 0) return false;
    if (f.stockStatus === "ok" && p.stock <= 0) return false;
    if (f.photo === "with" && !photoOf(p)) return false;
    if (f.photo === "without" && photoOf(p)) return false;
    return true;
  });
  const { key, dir } = inv.sort, sign = dir === "asc" ? 1 : -1;
  const val = { name: p => invNorm(p.name), stock: p => p.stock, cost: p => invAvg(invCosts(p)), price: p => invAvg(invPrices(p)), margin: p => invMargin(p) ?? -1e9 }[key];
  if (val) rows.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === "string" ? x.localeCompare(y, "es") : x - y) * sign; });
  return rows;
}
function invTotals() {
  let units = 0, low = 0, zero = 0, cost = 0, sale = 0;
  state.products.forEach(p => {
    units += p.stock; if (p.stock <= 0) zero++; if (p.stock <= p.minStock) low++;
    if (p.variants.length) p.variants.forEach(v => { cost += v.stock * v.cost; sale += v.stock * v.price; }); else { cost += p.stock * p.cost; sale += p.stock * p.price; }
  });
  return { count: state.products.length, units, low, zero, cost, sale };
}

/* ---------- Piezas visuales ---------- */
const invThumb = (p) => { const src = photoOf(p); return src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : esc((p.name || "?").trim().slice(0, 1).toUpperCase()); };
const invCam = () => `<span class="inv-thumb-cam">${ico("camera")}</span>`;
function invProdTxt(p) {
  const bits = [p.sku ? `<span>SKU ${esc(p.sku)}</span>` : "", p.category ? `<span>${esc(p.category)}</span>` : "", p.brand ? `<span>${esc(p.brand)}</span>` : "", p.variants.length ? `<span>${p.variants.length} variante${p.variants.length === 1 ? "" : "s"}</span>` : ""].filter(Boolean).join("");
  return `<button type="button" class="inv-name" data-inv-open="${esc(p.id)}">${esc(p.name)}</button><div class="inv-meta">${bits || "<span>Sin código ni categoría</span>"}</div>`;
}
// Solo para lo configurado en dólares: el monto en USD y, en el costo, cuánto costaría hoy ("precio nuevo" al dólar del día).
function invUsdSub(x, col, parent) {
  const key = col === "price" ? "priceUsd" : "costUsd", cur = col === "price" ? "priceCurrency" : "costCurrency", list = parent ? x.variants : [x];
  if (!list.length || !list.every(v => v[cur] === "USD")) return "";
  const u = list.map(v => v[key]).filter(n => n > 0); if (!u.length) return "";
  const lo = Math.min(...u), hi = Math.max(...u), r = fxRateOn(today());
  return `<small>${hi > lo ? `${usd(lo)} – ${usd(hi)}` : usd(lo)}</small>${col === "cost" && r && hi === lo ? `<small>hoy ${money(lo * r.rate)}</small>` : ""}`;
}
// Contenido de una celda numérica. x = producto o variante; parent = producto con variantes (muestra rangos).
function invCellHtml(x, col, parent) {
  if (col === "stock") {
    const st = invStatus(x.stock, x.minStock);
    return `<span class="inv-stock ${st}"><i></i>${invNum(x.stock)}</span>${st === "zero" ? "<small>Agotado</small>" : st === "low" ? `<small>Bajo · mín. ${invNum(x.minStock)}</small>` : ""}`;
  }
  if (col === "margin") {
    const m = parent ? invMargin(x) : invMarginOf(x.price, x.cost);
    return m === null ? '<span class="inv-dash" title="Cargá el costo para ver el margen">—</span>' : `<span class="inv-margin ${m < 0 ? "neg" : m < 15 ? "low" : m >= 30 ? "high" : ""}">${m.toFixed(0)}%</span>`;
  }
  const vals = parent ? x.variants.map(v => v[col]) : [x[col]], lo = Math.min(...vals), hi = Math.max(...vals);
  const main = Number(lo) > 0 || col === "price" ? money(lo) : '<span class="inv-dash" title="Sin costo cargado">—</span>';
  const sub = invUsdSub(x, col, parent) || (hi > lo ? `<small>hasta ${money(hi)}</small>` : "");
  return `${main}${sub}`;
}
function invCells(x, p, vid, parent) {
  const ed = (col) => (parent ? "" : ` data-edit="${col}" data-pid="${esc(p.id)}"${vid ? ` data-vid="${esc(vid)}"` : ""} tabindex="0" title="Clic para editar"`);
  const cls = parent ? "" : " inv-edit";
  return ["stock", "cost", "price", "margin"].map(col => `<div class="inv-cell inv-num${col === "margin" ? "" : cls}" role="cell" data-col="${col}" data-label="${{ stock: "Stock", cost: "Costo", price: "Precio", margin: "Margen" }[col]}"${col === "margin" ? "" : ed(col)}>${invCellHtml(x, col, parent)}</div>`).join("");
}
function invRowHtml(p) {
  const hasV = p.variants.length > 0, open = inv.expanded.has(p.id), sel = state.selectedProducts.has(p.id);
  const lead = hasV ? `<button type="button" class="inv-chev ${open ? "open" : ""}" data-inv-toggle="${esc(p.id)}" aria-expanded="${open}" aria-label="${open ? "Ocultar" : "Mostrar"} variantes de ${esc(p.name)}">${ico("chevron")}</button>` : '<span class="inv-chev-gap"></span>';
  let html = `<div class="inv-row${hasV ? " inv-parent" : ""}${sel ? " selected" : ""}" role="row" data-pid="${esc(p.id)}"><div class="inv-check" role="cell"><input type="checkbox" data-inv-sel="${esc(p.id)}" ${sel ? "checked" : ""} aria-label="Seleccionar ${esc(p.name)}"></div><div class="inv-prod" role="cell">${lead}<button type="button" class="inv-thumb" data-inv-photo="${esc(p.id)}" title="Cambiar foto" aria-label="Cambiar la foto de ${esc(p.name)}">${invThumb(p)}${invCam()}</button><div class="inv-prod-txt">${invProdTxt(p)}</div></div>${invCells(p, p, "", hasV)}<div class="inv-actions" role="cell"><button type="button" class="inv-qe" data-inv-qe="${esc(p.id)}" title="Edición rápida: precio, costo, stock y datos">${ico("bolt")}<span>Editar rápido</span></button><button type="button" class="inv-more" data-inv-more="${esc(p.id)}" aria-label="Más acciones de ${esc(p.name)}" aria-haspopup="menu">${ico("dots")}</button></div></div>`;
  if (hasV && open) p.variants.forEach(v => { html += invVarRowHtml(p, v); });
  return html;
}
function invVarRowHtml(p, v) {
  const attrs = Object.entries(v.attributes || {}).map(([k, val]) => `${k}: ${val}`).join(", "), label = attrs || v.name || "Variante";
  return `<div class="inv-row inv-var" role="row" data-pid="${esc(p.id)}" data-vid="${esc(v.id)}"><div class="inv-check" role="cell"></div><div class="inv-prod" role="cell"><span class="inv-chev-gap"></span><span class="inv-var-line"></span><div class="inv-prod-txt"><span class="inv-vname">${esc(label)}</span><div class="inv-meta"><span>${v.sku ? "SKU " + esc(v.sku) : "Sin SKU"}</span></div></div></div>${invCells(v, p, v.id, false)}<div class="inv-actions" role="cell"></div></div>`;
}
function invKpiHtml() {
  const t = invTotals();
  return `<div><span>Productos</span><strong>${invNum(t.count)}</strong></div><div><span>Unidades en stock</span><strong>${invNum(t.units)}</strong></div><button type="button" class="inv-kpi-btn ${t.low ? "attention" : ""}" data-inv-lowkpi title="Ver los productos para reponer"><span>Para reponer</span><strong>${invNum(t.low)}</strong><small>${t.zero ? `${invNum(t.zero)} agotado${t.zero === 1 ? "" : "s"}` : "todo en orden"}</small></button><div><span>Valor del stock</span><strong>${money(t.cost)}</strong><small>a precio de venta ${money(t.sale)}</small></div>`;
}
function invPaintKpis() { const k = $("#invKpis"); if (k) k.innerHTML = invKpiHtml(); const t = invTotals(), c = $("#invChipLow"), z = $("#invChipZero"), a = $("#invChipAll"); if (a) a.textContent = invNum(t.count); if (c) c.textContent = invNum(t.low); if (z) z.textContent = invNum(t.zero); }

/* ---------- Página ---------- */
function inventoryPro() {
  const cats = [...new Set(state.products.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), brands = [...new Set(state.products.map(p => p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const t = invTotals(), f = state.inventoryFilters;
  const th = (key, label, num) => `<button type="button" class="inv-th${num ? " inv-num" : ""}" data-inv-sort="${key}">${label}<i aria-hidden="true"></i></button>`;
  return `<div class="inv${state.products.some(p => p.variants.length) ? "" : " inv-flat"}" id="invRoot">
    <section class="inv-kpis" id="invKpis" aria-label="Resumen del inventario">${invKpiHtml()}</section>
    <section class="inv-toolbar" aria-label="Buscar y filtrar">
      <div class="inv-toolbar-top">
        <label class="inv-search"><span class="sr-only">Buscar productos</span>${ico("search")}<input id="invSearch" type="search" placeholder="Buscar por nombre, SKU, código, variante…" autocomplete="off" spellcheck="false"><kbd title="Atajo de teclado">/</kbd></label>
        <div class="inv-toolbar-actions"><button class="btn" id="importBtn" type="button">Importar</button><button class="btn" id="exportBtn" type="button">Exportar</button><button class="btn dark" id="pageAction" type="button">${ico("plus")}<span>Nuevo producto</span></button></div>
      </div>
      <div class="inv-toolbar-bottom">
        <div class="inv-seg" role="group" aria-label="Estado del stock"><button type="button" data-inv-chip="">Todos <b id="invChipAll">${invNum(t.count)}</b></button><button type="button" data-inv-chip="low">Para reponer <b id="invChipLow">${invNum(t.low)}</b></button><button type="button" data-inv-chip="zero">Agotados <b id="invChipZero">${invNum(t.zero)}</b></button></div>
        <select class="select inv-select" id="invCategory" aria-label="Categoría"><option value="">Todas las categorías</option>${cats.map(c => `<option value="${esc(c)}" ${f.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <select class="select inv-select inv-sort-select" id="invSortSel" aria-label="Ordenar por"><option value="recent:desc">Más recientes</option><option value="name:asc">Nombre A–Z</option><option value="stock:asc">Menos stock primero</option><option value="stock:desc">Más stock primero</option><option value="price:desc">Mayor precio</option><option value="margin:asc">Menor margen</option></select>
        <button type="button" class="btn inv-ghost" id="invFiltersBtn" aria-expanded="false">Más filtros <span id="invFilterCount" class="filter-count hidden">0</span></button>
        <button type="button" class="btn inv-ghost hidden" id="invExpandAll">Expandir variantes</button>
        <span class="inv-count" id="invCount" role="status" aria-live="polite"></span>
      </div>
      <div class="inv-adv hidden" id="invAdv"><div class="inv-adv-grid">
        <div class="field"><label>Marca</label><select class="select" id="filterBrand"><option value="">Todas</option>${brands.map(c => `<option value="${esc(c)}" ${f.brand === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
        <div class="field"><label>Foto</label><select class="select" id="filterPhoto"><option value="">Todos</option><option value="with" ${f.photo === "with" ? "selected" : ""}>Con foto</option><option value="without" ${f.photo === "without" ? "selected" : ""}>Sin foto</option></select></div>
        <div class="field"><label>Precio desde</label><input class="input" id="filterMinPrice" type="number" min="0" inputmode="decimal"></div><div class="field"><label>Precio hasta</label><input class="input" id="filterMaxPrice" type="number" min="0" inputmode="decimal"></div>
        <div class="field"><label>Costo desde</label><input class="input" id="filterMinCost" type="number" min="0" inputmode="decimal"></div><div class="field"><label>Costo hasta</label><input class="input" id="filterMaxCost" type="number" min="0" inputmode="decimal"></div>
        <div class="field"><label>Margen desde %</label><input class="input" id="filterMinMargin" type="number" inputmode="decimal"></div><div class="field"><label>Margen hasta %</label><input class="input" id="filterMaxMargin" type="number" inputmode="decimal"></div>
      </div><div class="inv-adv-foot"><button type="button" class="btn" id="invClearFilters">Limpiar filtros</button></div></div>
    </section>
    <section class="inv-table" role="table" aria-label="Productos">
      <div class="inv-head" role="row"><div class="inv-check" role="columnheader"><input type="checkbox" id="invSelectAll" aria-label="Seleccionar los productos visibles"></div>${th("name", "Producto")}${th("stock", "Stock", 1)}${th("cost", "Costo", 1)}${th("price", "Precio", 1)}${th("margin", "Margen", 1)}<div class="inv-hint" role="columnheader">Clic en una cifra para editarla</div></div>
      <div id="invBody" role="rowgroup"></div>
      <div class="inv-foot" id="invFoot"></div>
    </section>
    <div class="inv-bulk hidden" id="invBulk" role="region" aria-label="Acciones sobre la selección"><strong><span id="invBulkCount">0</span> seleccionados</strong><button type="button" class="btn danger-bulk" id="invBulkDelete">Borrar</button><button type="button" class="btn" id="invBulkClear">Cancelar</button></div>
  </div>`;
}

function invRender() {
  const body = $("#invBody"); if (!body) return;
  inv.edit = null;
  inv.list = invFiltered();
  const shown = inv.list.slice(0, inv.limit), f = state.inventoryFilters, anyVariants = state.products.some(p => p.variants.length);
  body.innerHTML = shown.map(invRowHtml).join("");
  // encabezado, filtros y contadores
  $$(".inv-th").forEach(b => { const on = b.dataset.invSort === inv.sort.key; b.classList.toggle("active", on); b.setAttribute("aria-sort", on ? (inv.sort.dir === "asc" ? "ascending" : "descending") : "none"); b.dataset.dir = on ? inv.sort.dir : ""; });
  $$("[data-inv-chip]").forEach(b => b.classList.toggle("active", (f.stockStatus === "ok" ? "" : f.stockStatus) === b.dataset.invChip));
  const sel = $("#invSortSel"); if (sel) sel.value = `${inv.sort.key}:${inv.sort.dir}` in { "recent:desc": 1, "name:asc": 1, "stock:asc": 1, "stock:desc": 1, "price:desc": 1, "margin:asc": 1 } ? `${inv.sort.key}:${inv.sort.dir}` : "recent:desc";
  const nAdv = ["brand", "photo", "minPrice", "maxPrice", "minCost", "maxCost", "minMargin", "maxMargin"].filter(k => f[k] !== "").length, fc = $("#invFilterCount");
  if (fc) { fc.textContent = nAdv; fc.classList.toggle("hidden", !nAdv); }
  const ex = $("#invExpandAll"); if (ex) { ex.classList.toggle("hidden", !anyVariants); ex.textContent = state.products.filter(p => p.variants.length).every(p => inv.expanded.has(p.id)) ? "Ocultar variantes" : "Expandir variantes"; }
  const active = inv.q.trim() || f.category || f.stockStatus || nAdv;
  $("#invCount").textContent = `${invNum(inv.list.length)} de ${invNum(state.products.length)} producto${state.products.length === 1 ? "" : "s"}`;
  // pie: más filas o estado vacío
  const foot = $("#invFoot"), rest = inv.list.length - shown.length;
  if (!state.products.length) foot.innerHTML = `<div class="inv-empty"><strong>Todavía no cargaste productos</strong><p>Creá el primero o importá tu catálogo desde un CSV de Tienda Nube.</p><div><button type="button" class="btn dark" data-inv-new>${ico("plus")}<span>Nuevo producto</span></button></div></div>`;
  else if (!inv.list.length) foot.innerHTML = `<div class="inv-empty"><strong>No hay productos con esos filtros</strong><p>Probá con otra búsqueda o limpiá los filtros.</p><div>${active ? '<button type="button" class="btn" data-inv-reset>Limpiar búsqueda y filtros</button>' : ""}</div></div>`;
  else foot.innerHTML = rest > 0 ? `<button type="button" class="btn" id="invMore">Mostrar ${Math.min(inv.chunk, rest)} más <span class="muted">(${invNum(rest)} restantes)</span></button>` : "";
  invObserve();
  invPaintSelection();
}
// Carga más filas solas al llegar al final de la lista (si el navegador lo permite; si no, queda el botón).
function invObserve() {
  if (inv.observer) { inv.observer.disconnect(); inv.observer = null; }
  const more = $("#invMore"); if (!more || !("IntersectionObserver" in window)) return;
  inv.observer = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { inv.observer.disconnect(); inv.limit += inv.chunk; const y = window.scrollY; invRender(); window.scrollTo({ top: y }); } }, { rootMargin: "400px" });
  inv.observer.observe(more);
}
function invPaintSelection() {
  const n = state.selectedProducts.size, bar = $("#invBulk"); if (!bar) return;
  bar.classList.toggle("hidden", n === 0); $("#invBulkCount").textContent = n;
  const ids = inv.list.slice(0, inv.limit).map(p => p.id), selected = ids.filter(id => state.selectedProducts.has(id)).length, master = $("#invSelectAll");
  if (master) { master.checked = ids.length > 0 && selected === ids.length; master.indeterminate = selected > 0 && selected < ids.length; }
  $$("#invBody .inv-parent, #invBody .inv-row:not(.inv-var)").forEach(r => r.classList.toggle("selected", state.selectedProducts.has(r.dataset.pid)));
}

/* ---------- Guardado: una sola transacción para todo lo editable ---------- */
// changes = { name, sku, barcode, category, brand, priceCurrency, costCurrency, price, cost, stock, minStock, variants: { [id]: { price, cost, stock, minStock } } }
// "price" y "cost" vienen en la moneda configurada (priceCurrency / costCurrency; si no se manda, la que ya tiene el producto).
async function saveProductChanges(productId, changes) {
  if (!ensureOnline()) throw new Error("Sin conexión. No se guardó nada.");
  let updated = null;
  const moves = [];
  await runTransaction(db, async tx => {
    moves.length = 0;
    const ref = doc(db, "productos", productId), snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("El producto ya no existe. Actualizá los datos.");
    const cur = normalizeProduct({ id: snap.id, ...snap.data() }), patch = {};
    ["name", "sku", "barcode", "category", "brand"].forEach(k => { if (k in changes) patch[k] = String(changes[k] ?? "").trim(); });
    if ("name" in patch && !patch.name) throw new Error("El nombre no puede quedar vacío.");
    const whole = (v) => Math.max(0, Math.floor(Number(v) || 0));
    // Si solo cambia la moneda (sin número nuevo), se convierte el valor actual al dólar de hoy.
    const asCur = (ars, c) => { if (c !== "USD") return ars; const r = fxRateOn(today()); if (!r) throw new Error(NEED_RATE); return r2(ars / r.rate); };
    const applyMoney = (x, c) => {
      let nx = { ...x };
      const pc = changes.priceCurrency || x.priceCurrency, cc = changes.costCurrency || x.costCurrency;
      if ("price" in c || pc !== x.priceCurrency) nx = { ...nx, ...priceFromInput(pc, "price" in c ? c.price : asCur(x.price, pc), x) };
      if ("cost" in c || cc !== x.costCurrency) nx = { ...nx, ...costFromInput(cc, "cost" in c ? c.cost : asCur(x.cost, cc), x) };
      return nx;
    };
    if (cur.variants.length) {
      const variants = cur.variants.map(v => {
        const c = changes.variants?.[v.id] || {}, nv = applyMoney(v, c);
        if ("minStock" in c) nv.minStock = whole(c.minStock);
        if ("stock" in c) { const after = whole(c.stock); if (after !== v.stock) moves.push({ v, before: v.stock, after }); nv.stock = after; }
        return nv;
      });
      const upd = normalizeProduct({ ...cur, variants, price: variants[0]?.price ?? cur.price, cost: variants[0]?.cost ?? cur.cost });
      Object.assign(patch, { variants: upd.variants, ...fxFieldsOf(upd), stock: upd.stock, minStock: upd.minStock });
    } else {
      const moneyChanged = ["price", "cost", "priceCurrency", "costCurrency"].some(k => k in changes);
      if (moneyChanged) Object.assign(patch, fxFieldsOf(applyMoney(cur, changes)));
      if ("minStock" in changes) patch.minStock = whole(changes.minStock);
      if ("stock" in changes) { const after = whole(changes.stock); if (after !== cur.stock) moves.push({ v: null, before: cur.stock, after }); patch.stock = after; }
    }
    tx.update(ref, { ...patch, updatedAt: serverTimestamp() });
    // El ajuste de stock queda en el Historial de stock.
    moves.forEach(m => tx.set(doc(collection(db, "movimientosStock")), { actor: "Administrador", productId, productName: patch.name || cur.name, variantId: m.v?.id || "", variantName: m.v?.name || "", type: m.after > m.before ? "entrada" : "salida", qty: Math.abs(m.after - m.before), reason: "Ajuste de inventario", date: today(), beforeStock: m.before, afterStock: m.after, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    updated = normalizeProduct({ ...cur, ...patch });
  });
  moves.forEach(m => state.stockMoves.unshift({ id: "local_" + Date.now() + Math.random().toString(36).slice(2, 6), actor: "Administrador", productId, productName: updated.name, variantId: m.v?.id || "", variantName: m.v?.name || "", type: m.after > m.before ? "entrada" : "salida", qty: Math.abs(m.after - m.before), reason: "Ajuste de inventario", date: today(), beforeStock: m.before, afterStock: m.after }));
  return updated;
}
function invApplyUpdated(updated) {
  const p = state.products.find(x => x.id === updated.id); if (!p) return;
  Object.assign(p, updated); invIdx.delete(p);
  invPaintProduct(p);
}
// Actualiza en el lugar los números de un producto (sin redibujar la lista ni tocar la celda que se está editando).
function invPaintProduct(p) {
  const body = $("#invBody"); if (!body) return;
  const paint = (row, x, parent) => row.querySelectorAll(".inv-cell").forEach(c => { if (c.classList.contains("editing")) return; c.classList.remove("saving"); c.innerHTML = invCellHtml(x, c.dataset.col, parent); });
  const sid = CSS.escape(p.id), row = body.querySelector(`.inv-row[data-pid="${sid}"]:not(.inv-var)`);
  if (row) { paint(row, p, p.variants.length > 0); const t = row.querySelector(".inv-prod-txt"); if (t) t.innerHTML = invProdTxt(p); const th = row.querySelector(".inv-thumb"); if (th) th.innerHTML = invThumb(p) + invCam(); }
  p.variants.forEach(v => { const vr = body.querySelector(`.inv-row.inv-var[data-pid="${sid}"][data-vid="${CSS.escape(v.id)}"]`); if (vr) paint(vr, v, false); });
  invPaintKpis();
}

/* ---------- Edición directa en la celda ---------- */
function invTarget(pid, vid) { const p = state.products.find(x => x.id === pid); return { p, v: vid ? p?.variants.find(x => x.id === vid) : null }; }
function invStartEdit(cell) {
  if (!cell || cell.classList.contains("editing")) return;
  invCommitEdit();
  const { p, v } = invTarget(cell.dataset.pid, cell.dataset.vid); if (!p) return;
  const col = cell.dataset.edit, src = v || p, inUsd = col !== "stock" && src[col === "price" ? "priceCurrency" : "costCurrency"] === "USD";
  const raw = inUsd ? Number(src[col === "price" ? "priceUsd" : "costUsd"]) || 0 : Number(src[col]) || 0;
  cell.classList.add("editing");
  cell.innerHTML = `<div class="inv-input-wrap${inUsd ? " usd" : ""}">${inUsd ? '<span class="inv-usd-tag">US$</span>' : ""}<input class="inv-input" type="number" min="0" step="${col === "stock" ? 1 : 0.01}" inputmode="${col === "stock" ? "numeric" : "decimal"}" value="${raw}" aria-label="${{ stock: "Stock", cost: "Costo", price: "Precio" }[col]}${inUsd ? " en dólares" : ""} de ${esc(p.name)}"></div>`;
  const input = cell.querySelector("input"); input.focus(); input.select();
  inv.edit = { cell, input, pid: p.id, vid: v?.id || "", col, raw };
}
// Termina la edición actual: si cambió el valor, lo muestra enseguida y lo guarda en segundo plano.
// Cómo se vería la celda con el valor nuevo, antes de que termine de guardarse.
function invOptimistic(src, col, val) {
  if (col === "stock") return { ...src, stock: val };
  if (src[col === "price" ? "priceCurrency" : "costCurrency"] !== "USD") return { ...src, [col]: val };
  const r = fxRateOn(today());
  return col === "price" ? { ...src, priceUsd: val, price: r ? r2(val * r.rate) : src.price } : { ...src, costUsd: val, cost: r ? r2(val * r.rate) : src.cost };
}
function invCommitEdit() {
  const e = inv.edit; if (!e) return;
  inv.edit = null;
  const { cell, input, pid, vid, col, raw } = e, { p, v } = invTarget(pid, vid), src = v || p;
  const n = Number(input.value), val = col === "stock" ? Math.floor(n) : Math.round(n * 100) / 100;
  cell.classList.remove("editing");
  if (!p || input.value === "" || !Number.isFinite(val) || val < 0 || val === raw) { if (src) cell.innerHTML = invCellHtml(src, col, false); return; }
  cell.innerHTML = invCellHtml(invOptimistic(src, col, val), col, false); cell.classList.add("saving");
  saveProductChanges(pid, vid ? { variants: { [vid]: { [col]: val } } } : { [col]: val }).then(u => {
    invApplyUpdated(u); const c = $(`#invBody .inv-cell[data-edit="${col}"][data-pid="${CSS.escape(pid)}"]${vid ? `[data-vid="${CSS.escape(vid)}"]` : ":not([data-vid])"}`); if (c) { c.classList.add("flash"); setTimeout(() => c.classList.remove("flash"), 900); }
  }).catch(err => { console.error(err); toast(errMsg(err, "No se pudo guardar el cambio."), "error"); const t = invTarget(pid, vid); if (t.p) invPaintProduct(t.p); });
}
function invCancelEdit() { const e = inv.edit; if (!e) return; inv.edit = null; e.cell.classList.remove("editing"); const { p, v } = invTarget(e.pid, e.vid); if (p) e.cell.innerHTML = invCellHtml(v || p, e.col, false); }
// Celda vecina: "next"/"prev" recorren stock → costo → precio de cada fila; "down" baja a la misma columna de la fila siguiente.
function invNeighbor(cell, dir) {
  const all = [...$$("#invBody .inv-edit")], i = all.indexOf(cell); if (i < 0) return null;
  if (dir === "next") return all[i + 1] || null;
  if (dir === "prev") return all[i - 1] || null;
  return all.slice(i + 1).find(c => c.dataset.edit === cell.dataset.edit) || null;
}

/* ---------- Eventos de la lista ---------- */
function invOnClick(e) {
  const t = e.target;
  const act = (sel) => t.closest(sel);
  let el;
  if ((el = act("[data-inv-qe]"))) return quickEditOpen(el.dataset.invQe, el);
  if ((el = act("[data-inv-more]"))) return invMenuOpen(el);
  if ((el = act("[data-inv-open]"))) return productDetail(el.dataset.invOpen);
  if ((el = act("[data-inv-toggle]"))) { const id = el.dataset.invToggle; inv.expanded.has(id) ? inv.expanded.delete(id) : inv.expanded.add(id); return invRender(); }
  if ((el = act("[data-inv-sort]"))) { const k = el.dataset.invSort; inv.sort = inv.sort.key === k ? { key: k, dir: inv.sort.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "name" ? "asc" : "desc" }; inv.limit = inv.chunk; return invRender(); }
  if ((el = act("[data-inv-chip]"))) { state.inventoryFilters.stockStatus = el.dataset.invChip; inv.limit = inv.chunk; return invRender(); }
  if (act("[data-inv-lowkpi]")) { state.inventoryFilters.stockStatus = "low"; inv.limit = inv.chunk; return invRender(); }
  if (act("#invMore")) { inv.limit += inv.chunk; return invRender(); }
  if (act("#invFiltersBtn")) { const adv = $("#invAdv"), open = adv.classList.toggle("hidden") === false; $("#invFiltersBtn").setAttribute("aria-expanded", String(open)); return; }
  if (act("#invClearFilters") || act("[data-inv-reset]")) { Object.keys(state.inventoryFilters).forEach(k => (state.inventoryFilters[k] = "")); inv.q = ""; const s = $("#invSearch"); if (s) s.value = ""; $$("#invAdv input").forEach(i => (i.value = "")); ["invCategory", "filterBrand", "filterPhoto"].forEach(id => { const x = $("#" + id); if (x) x.value = ""; }); inv.limit = inv.chunk; return invRender(); }
  if (act("#invExpandAll")) { const withV = state.products.filter(p => p.variants.length), all = withV.every(p => inv.expanded.has(p.id)); withV.forEach(p => (all ? inv.expanded.delete(p.id) : inv.expanded.add(p.id))); return invRender(); }
  if (act("[data-inv-new]")) return productForm();
  if (act("#invBulkDelete")) return bulkDeleteProducts();
  if (act("#invBulkClear")) { state.selectedProducts.clear(); return invPaintSelection(); }
  if ((el = act(".inv-edit")) && !t.closest("input")) return invStartEdit(el);
}
function invOnChange(e) {
  const t = e.target, f = state.inventoryFilters;
  if (t.matches("[data-inv-sel]")) { t.checked ? state.selectedProducts.add(t.dataset.invSel) : state.selectedProducts.delete(t.dataset.invSel); return invPaintSelection(); }
  if (t.id === "invSelectAll") { inv.list.slice(0, inv.limit).forEach(p => (t.checked ? state.selectedProducts.add(p.id) : state.selectedProducts.delete(p.id))); $$("#invBody [data-inv-sel]").forEach(c => (c.checked = t.checked)); return invPaintSelection(); }
  if (t.id === "invCategory") { f.category = t.value; inv.limit = inv.chunk; return invRender(); }
  if (t.id === "invSortSel") { const [key, dir] = t.value.split(":"); inv.sort = { key, dir }; inv.limit = inv.chunk; return invRender(); }
  const map = { filterBrand: "brand", filterPhoto: "photo", filterMinPrice: "minPrice", filterMaxPrice: "maxPrice", filterMinCost: "minCost", filterMaxCost: "maxCost", filterMinMargin: "minMargin", filterMaxMargin: "maxMargin" };
  if (map[t.id]) { f[map[t.id]] = t.value; inv.limit = inv.chunk; invRender(); }
}
function invOnKeydown(e) {
  const t = e.target;
  if (t.classList?.contains("inv-input") && inv.edit) {
    const cell = inv.edit.cell;
    if (e.key === "Enter") { e.preventDefault(); const nx = invNeighbor(cell, "down"); invCommitEdit(); if (nx) invStartEdit(nx); }
    else if (e.key === "Tab") { e.preventDefault(); const nx = invNeighbor(cell, e.shiftKey ? "prev" : "next"); invCommitEdit(); if (nx) invStartEdit(nx); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); const c = cell; invCancelEdit(); c.focus(); }
    return;
  }
  if ((e.key === "Enter" || e.key === "F2") && t.classList?.contains("inv-edit")) { e.preventDefault(); invStartEdit(t); }
}
function bindInventory() {
  const root = $("#invRoot"); if (!root) return;
  inv.limit = inv.chunk; inv.edit = null;
  const search = $("#invSearch"); search.value = inv.q;
  let timer; search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { inv.q = search.value; inv.limit = inv.chunk; invRender(); }, 120); });
  search.addEventListener("keydown", e => { if (e.key === "Escape" && search.value) { e.preventDefault(); search.value = ""; inv.q = ""; invRender(); } });
  root.addEventListener("click", invOnClick); root.addEventListener("change", invOnChange); root.addEventListener("keydown", invOnKeydown);
  root.addEventListener("input", e => { if (e.target.closest("#invAdv")) invOnChange(e); });
  root.addEventListener("focusout", e => { if (e.target.classList?.contains("inv-input") && inv.edit && inv.edit.input === e.target) setTimeout(() => { if (inv.edit && inv.edit.input === e.target) invCommitEdit(); }, 0); });
  const f = state.inventoryFilters;
  [["filterMinPrice", "minPrice"], ["filterMaxPrice", "maxPrice"], ["filterMinCost", "minCost"], ["filterMaxCost", "maxCost"], ["filterMinMargin", "minMargin"], ["filterMaxMargin", "maxMargin"]].forEach(([id, k]) => { const el = $("#" + id); if (el) el.value = f[k] || ""; });
  if (["brand", "photo", "minPrice", "maxPrice", "minCost", "maxCost", "minMargin", "maxMargin"].some(k => f[k] !== "")) { $("#invAdv").classList.remove("hidden"); $("#invFiltersBtn").setAttribute("aria-expanded", "true"); }
  // Atajos: "/" busca, "N" crea un producto (solo si no estás escribiendo).
  if (!inv.keysBound) {
    inv.keysBound = true;
    document.addEventListener("keydown", e => {
      if (state.view !== "inventory" || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target?.tagName; if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || e.target?.isContentEditable) return;
      if (!$("#modalBackdrop").classList.contains("hidden") || qe.open) return;
      if (e.key === "/") { e.preventDefault(); $("#invSearch")?.focus(); }
      else if (e.key === "n" || e.key === "N") { e.preventDefault(); productForm(); }
    });
  }
  invRender();
}

/* ---------- Menú "más acciones" ---------- */
function invMenuClose() { const m = $("#invMenu"); if (m) { m.classList.add("hidden"); m.innerHTML = ""; } }
function invMenuOpen(btn) {
  const m = $("#invMenu"), id = btn.dataset.invMore, p = state.products.find(x => x.id === id); if (!m || !p) return;
  if (!m.classList.contains("hidden") && m.dataset.for === id) return invMenuClose();
  m.dataset.for = id;
  m.innerHTML = `<button type="button" role="menuitem" data-m="detail">Ver ficha del producto</button><button type="button" role="menuitem" data-m="full">Editar ficha completa<small>Variantes, códigos y descripción</small></button><button type="button" role="menuitem" data-m="label">Imprimir etiqueta</button>${p.variants.length ? '<button type="button" role="menuitem" data-m="copyv">Copiar variantes<small>Una por línea, con el stock (x2)</small></button>' : ""}<hr><button type="button" role="menuitem" class="danger" data-m="delete">Borrar producto</button>`;
  m.classList.remove("hidden");
  const r = btn.getBoundingClientRect(), w = m.offsetWidth || 230, h = m.offsetHeight || 190;
  m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + "px";
  m.style.top = (r.bottom + h + 12 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + "px";
  m.querySelector("button")?.focus();
}
async function deleteProductFlow(id) {
  const product = state.products.find(p => String(p.id) === String(id));
  if (!product) { toast("No se encontró el producto para borrar. Actualizá el inventario e intentá de nuevo.", "error"); return; }
  if (!(await askConfirm({ title: `¿Borrar ${product.name || "este producto"}?`, message: "El historial de ventas y compras se conserva, pero el producto no se puede recuperar.", confirmText: "Borrar producto", danger: true }))) return;
  if (!ensureOnline()) return;
  try {
    await deleteDoc(doc(db, "productos", id));
    deleteDoc(doc(db, "imagenesProducto", id)).catch(() => { /* puede no tener foto */ });
    photoCache.delete(id);
    state.selectedProducts.delete(id); state.products = state.products.filter(p => String(p.id) !== String(id));
    toast("Producto eliminado correctamente", "success");
    await loadAll(false, ["products"]);
  } catch (err) {
    console.error("Error al borrar producto de Firestore:", err);
    toast(err?.code === "permission-denied" ? "Firebase no permite borrar productos. Revisá las reglas de Firestore." : (err?.message || "Revisá la conexión y los permisos de Firebase."), "error");
  }
}
document.addEventListener("click", e => {
  const m = $("#invMenu"); if (!m || m.classList.contains("hidden")) return;
  const item = e.target.closest("#invMenu [data-m]");
  if (!item) { if (!e.target.closest("[data-inv-more]")) invMenuClose(); return; }
  const id = m.dataset.for, p = state.products.find(x => x.id === id), what = item.dataset.m; invMenuClose();
  if (!p) return;
  if (what === "detail") productDetail(id); else if (what === "full") productForm(p); else if (what === "label") printBarcodeLabel(id); else if (what === "copyv") copyVariantsOf(p.variants); else if (what === "delete") deleteProductFlow(id);
});
document.addEventListener("keydown", e => { if (e.key === "Escape") invMenuClose(); });
window.addEventListener("scroll", () => invMenuClose(), { passive: true });

/* ---------- Panel de edición rápida ---------- */
// Precio y costo se editan en la moneda configurada del producto (ARS o USD). Al pasar a USD se muestra siempre la conversión del día.
const qe = { id: "", orig: null, open: false, opener: null, saving: false, cur: { price: "ARS", cost: "ARS" } };
const qeVal = (x, kind) => (x[kind + "Currency"] === "USD" ? x[kind + "Usd"] : x[kind]); // valor en la moneda configurada
const qeSnap = (p) => ({ name: p.name || "", sku: p.sku || "", barcode: p.barcode || "", category: p.category || "", brand: p.brand || "", priceCurrency: p.priceCurrency, costCurrency: p.costCurrency, price: qeVal(p, "price"), cost: qeVal(p, "cost"), stock: p.stock, minStock: p.minStock, spent: { cost: p.cost, rate: p.costRate, date: p.costDate }, variants: p.variants.map(v => ({ id: v.id, name: v.name, price: qeVal(v, "price"), cost: qeVal(v, "cost"), stock: v.stock, minStock: v.minStock, spent: { cost: v.cost, rate: v.costRate, date: v.costDate } })) });
const qeIsUsd = (kind) => qe.cur[kind] === "USD";
const qePre = (kind) => (qeIsUsd(kind) ? "US$" : "$");
// Pesos equivalentes a lo escrito: en USD, al dólar de hoy.
function qeArs(kind, value) { const v = Number(value) || 0, r = fxRateOn(today()); return qeIsUsd(kind) ? v * (r?.rate || 0) : v; }
function qeFxHtml() {
  if (!qeIsUsd("price") && !qeIsUsd("cost")) return "";
  const r = fxRateOn(today()), o = qe.orig;
  if (!r) return `<div class="qe-fx warn">${esc(NEED_RATE)}</div>`;
  if (o.variants.length) return `<div class="qe-fx"><div><span>Dólar de hoy (${esc(FX_SHORT[state.fx.type])})</span><strong>${fxMoney(r.rate)}</strong></div><div class="wide"><small>Debajo de cada monto en USD ves su conversión al dólar de hoy.</small></div></div>`;
  const read = qeRead();
  let rows = `<div><span>Dólar de hoy (${esc(FX_SHORT[state.fx.type])})</span><strong>${fxMoney(r.rate)}</strong></div>`;
  if (qeIsUsd("price")) rows += `<div><span>Precio nuevo en pesos</span><strong>${money((Number(read.price) || 0) * r.rate)}</strong></div>`;
  if (qeIsUsd("cost")) {
    const same = o.costCurrency === "USD" && Number(read.cost) === Number(o.cost), spent = same ? o.spent.cost : (Number(read.cost) || 0) * r.rate, rate = same ? o.spent.rate : r.rate, date = same ? o.spent.date : today();
    rows += `<div><span>Gastaste${rate ? ` (dólar ${fxMoney(rate)}${date ? ` del ${dayLabel(date)}` : ""})` : ""}</span><strong>${money(spent)}</strong></div><div><span>Costo hoy en pesos</span><strong>${money((Number(read.cost) || 0) * r.rate)}</strong></div>`;
  }
  return `<div class="qe-fx">${rows}</div>`;
}
function quickEditOpen(pid, opener) {
  const p = state.products.find(x => x.id === pid), box = $("#qe"); if (!p || !box) return;
  invMenuClose(); invCommitEdit();
  Object.assign(qe, { id: pid, orig: qeSnap(p), open: true, opener: opener || document.activeElement, saving: false, cur: { price: p.priceCurrency, cost: p.costCurrency } });
  const o = qe.orig, hasV = p.variants.length > 0;
  const toggle = (kind) => `<div class="qe-cur" role="group" aria-label="Moneda del ${kind === "price" ? "precio" : "costo"}">${["ARS", "USD"].map(c => `<button type="button" data-qe-cur="${kind}:${c}" class="${qe.cur[kind] === c ? "on" : ""}" aria-pressed="${qe.cur[kind] === c}">${c}</button>`).join("")}</div>`;
  const moneyField = (kind, label, val) => `<div class="qe-field"><div class="qe-fieldhead"><span>${label}</span>${toggle(kind)}</div><div class="qe-input ${qeIsUsd(kind) ? "usd" : ""}"><i data-qe-pre="${kind}">${qePre(kind)}</i><input type="number" min="0" step="0.01" inputmode="decimal" data-qe="${kind}" value="${val}" aria-label="${label}"></div></div>`;
  const stockField = (val, attrs, label = "Stock") => `<label class="qe-field"><div class="qe-fieldhead"><span>${label}</span></div><div class="qe-stepper"><button type="button" data-qe-step="-1" tabindex="-1" aria-label="Restar 1">−</button><input type="number" min="0" step="1" inputmode="numeric" value="${val}" ${attrs}><button type="button" data-qe-step="1" tabindex="-1" aria-label="Sumar 1">+</button></div></label>`;
  const vcell = (kind, id, val, label) => `<div class="qe-vcell"><input type="number" min="0" step="${kind === "stock" || kind === "minStock" ? 1 : 0.01}" inputmode="decimal" data-qe-vf="${kind}" value="${val}" aria-label="${label}">${kind === "price" || kind === "cost" ? `<small data-qe-conv="${kind}"></small>` : ""}</div>`;
  const main = hasV ? `<div class="qe-curs"><div><span>Precio en</span>${toggle("price")}</div><div><span>Costo en</span>${toggle("cost")}</div></div><div id="qeFx">${qeFxHtml()}</div>
      <div class="qe-bulk"><span>Aplicar a todas las variantes</span><div><div class="qe-input sm ${qeIsUsd("price") ? "usd" : ""}"><i data-qe-pre="price">${qePre("price")}</i><input type="number" min="0" step="0.01" id="qeAllPrice" placeholder="Precio" aria-label="Precio para todas"></div><div class="qe-input sm ${qeIsUsd("cost") ? "usd" : ""}"><i data-qe-pre="cost">${qePre("cost")}</i><input type="number" min="0" step="0.01" id="qeAllCost" placeholder="Costo" aria-label="Costo para todas"></div><button type="button" class="btn" id="qeApplyAll">Aplicar</button></div></div>
      <div class="qe-vtable" role="table"><div class="qe-vhead" role="row"><span>Variante</span><span>Precio</span><span>Costo</span><span>Stock</span><span>Mín.</span></div>${o.variants.map(v => `<div class="qe-vrow" role="row" data-qe-v="${esc(v.id)}"><div class="qe-vname"><strong>${esc(v.name || "Variante")}</strong>${p.variants.find(x => x.id === v.id)?.sku ? `<small>${esc(p.variants.find(x => x.id === v.id).sku)}</small>` : ""}</div>${vcell("price", v.id, v.price, `Precio de ${esc(v.name)}`)}${vcell("cost", v.id, v.cost, `Costo de ${esc(v.name)}`)}${vcell("stock", v.id, v.stock, `Stock de ${esc(v.name)}`)}${vcell("minStock", v.id, v.minStock, `Stock mínimo de ${esc(v.name)}`)}</div>`).join("")}</div>`
    : `<div class="qe-grid">${moneyField("price", "Precio de venta", o.price)}${moneyField("cost", "Costo", o.cost)}${stockField(o.stock, 'data-qe="stock"')}${stockField(o.minStock, 'data-qe="minStock"', "Stock mínimo")}</div><div id="qeFx">${qeFxHtml()}</div><div class="qe-calc" id="qeCalc" aria-live="polite"></div>`;
  box.innerHTML = `<header class="qe-head"><button type="button" class="qe-thumb" data-inv-photo="${esc(pid)}" title="Cambiar foto" aria-label="Cambiar la foto">${invThumb(p)}${invCam()}</button><div class="qe-title"><span>Edición rápida</span><h2 id="qeTitle">${esc(p.name)}</h2></div><button type="button" class="qe-x" data-qe-close aria-label="Cerrar edición rápida">${ico("x")}</button></header>
    <div class="qe-body"><section class="qe-sec"><h3>${hasV ? "Variantes: precio, costo y stock" : "Precio y stock"}</h3>${main}</section>
    <section class="qe-sec"><h3>Foto y datos del producto</h3><div class="qe-photo" id="qePhoto" data-photo-drop="${esc(pid)}">${qePhotoInner(p)}</div><div class="qe-grid one"><label class="qe-field"><span>Nombre</span><input class="qe-text" data-qe="name" value="${esc(p.name)}" autocomplete="off"></label></div><div class="qe-grid"><label class="qe-field"><span>SKU</span><input class="qe-text" data-qe="sku" value="${esc(p.sku || "")}" autocomplete="off"></label><label class="qe-field"><span>Código de barras</span><input class="qe-text" data-qe="barcode" value="${esc(p.barcode || "")}" autocomplete="off"></label><label class="qe-field"><span>Categoría</span><input class="qe-text" data-qe="category" list="qeCats" value="${esc(p.category || "")}" autocomplete="off"></label><label class="qe-field"><span>Marca</span><input class="qe-text" data-qe="brand" list="qeBrands" value="${esc(p.brand || "")}" autocomplete="off"></label></div>
      <datalist id="qeCats">${[...new Set(state.products.map(x => x.category).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join("")}</datalist><datalist id="qeBrands">${[...new Set(state.products.map(x => x.brand).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join("")}</datalist></section></div>
    <footer class="qe-foot"><span class="qe-status" id="qeStatus" role="status">Sin cambios</span><div><button type="button" class="btn" data-qe-close>Cancelar</button><button type="button" class="btn" id="qeSaveNext" title="Guardar y abrir el siguiente (Ctrl + Mayús + Enter)">Guardar y siguiente</button><button type="button" class="btn dark" id="qeSave" title="Guardar (Ctrl + Enter)">Guardar</button></div></footer>`;
  box.classList.remove("hidden"); $("#qeScrim").classList.remove("hidden"); document.body.classList.add("modal-open");
  requestAnimationFrame(() => box.classList.add("open"));
  qeRefresh();
  setTimeout(() => (box.querySelector('[data-qe="price"], [data-qe-vf="price"]') || box.querySelector("input"))?.select(), 40);
  productPhotoLarge(pid).then(d => { if (qe.open && qe.id === pid) photoUpgrade(pid, d); });
}
function qeInputs() { return [...$$("#qe input:not([type=hidden]):not([tabindex='-1'])")].filter(i => i.id !== "qeAllPrice" && i.id !== "qeAllCost" && !i.closest(".photo-link")); }
const qePhotoInner = (p) => `<div class="qe-photo-img">${invThumb(p)}</div><div class="qe-photo-body">${photoActionsHtml(p.id, p)}<small>Arrastrá una imagen acá o pegala con Ctrl + V.</small></div>`;
// La foto se guarda en el momento (no espera al botón Guardar) y se refleja acá y en la lista.
function qePhotoPaint() {
  const p = state.products.find(x => x.id === qe.id), box = $("#qePhoto"); if (!p || !box) return;
  box.innerHTML = qePhotoInner(p); const th = $("#qe .qe-thumb"); if (th) th.innerHTML = invThumb(p) + invCam();
  productPhotoLarge(p.id).then(d => photoUpgrade(p.id, d));
}
function qeRead() {
  const o = qe.orig, out = { ...Object.fromEntries(["name", "sku", "barcode", "category", "brand"].map(k => [k, $(`#qe [data-qe="${k}"]`)?.value ?? o[k]])), priceCurrency: qe.cur.price, costCurrency: qe.cur.cost, variants: [] };
  if (o.variants.length) out.variants = o.variants.map(v => { const row = $(`#qe [data-qe-v="${CSS.escape(v.id)}"]`), g = (f) => Number(row?.querySelector(`[data-qe-vf="${f}"]`)?.value); return { id: v.id, price: g("price"), cost: g("cost"), stock: g("stock"), minStock: g("minStock") }; });
  else ["price", "cost", "stock", "minStock"].forEach(k => (out[k] = Number($(`#qe [data-qe="${k}"]`)?.value)));
  return out;
}
// Cambios respecto de lo que se abrió (solo eso se manda a guardar). Si cambia la moneda, se manda también el monto de ese rubro.
function qeDiff() {
  const o = qe.orig, n = qeRead(), changes = {}; let count = 0;
  ["name", "sku", "barcode", "category", "brand"].forEach(k => { if (String(n[k]).trim() !== String(o[k]).trim()) { changes[k] = n[k]; count++; } });
  const curChanged = { price: n.priceCurrency !== o.priceCurrency, cost: n.costCurrency !== o.costCurrency };
  if (curChanged.price) { changes.priceCurrency = n.priceCurrency; count++; }
  if (curChanged.cost) { changes.costCurrency = n.costCurrency; count++; }
  const fields = ["price", "cost", "stock", "minStock"];
  if (o.variants.length) {
    n.variants.forEach(nv => { const ov = o.variants.find(v => v.id === nv.id), c = {}; fields.forEach(f => { const force = (f === "price" || f === "cost") && curChanged[f]; if (Number.isFinite(nv[f]) && (nv[f] !== ov[f] || force)) { c[f] = nv[f]; if (nv[f] !== ov[f]) count++; } }); if (Object.keys(c).length) (changes.variants ||= {})[nv.id] = c; });
  } else fields.forEach(k => { const force = (k === "price" || k === "cost") && curChanged[k]; if (Number.isFinite(n[k]) && (n[k] !== o[k] || force)) { changes[k] = n[k]; if (n[k] !== o[k]) count++; } });
  const bad = [n.price, n.cost, n.stock, n.minStock, ...n.variants.flatMap(v => [v.price, v.cost, v.stock, v.minStock])].some(x => x !== undefined && (!Number.isFinite(x) || x < 0));
  return { changes, count, bad, nameEmpty: !String(n.name).trim() };
}
function qeRefresh() {
  const d = qeDiff(), o = qe.orig, st = $("#qeStatus"), save = $("#qeSave"), next = $("#qeSaveNext"); if (!st) return;
  st.textContent = d.nameEmpty ? "Falta el nombre" : d.bad ? "Revisá los números: no pueden ser negativos" : d.count ? `${d.count} cambio${d.count === 1 ? "" : "s"} sin guardar` : "Sin cambios";
  st.classList.toggle("dirty", d.count > 0 && !d.bad && !d.nameEmpty); st.classList.toggle("bad", d.bad || d.nameEmpty);
  const blocked = d.bad || d.nameEmpty || qe.saving;
  if (save) save.disabled = blocked || !d.count; if (next) next.disabled = blocked;
  const fxBox = $("#qeFx"); if (fxBox) fxBox.innerHTML = qeFxHtml();
  const r = fxRateOn(today());
  if (o.variants.length) {
    $$("#qe [data-qe-v]").forEach(row => ["price", "cost"].forEach(k => { const c = row.querySelector(`[data-qe-conv="${k}"]`), v = Number(row.querySelector(`[data-qe-vf="${k}"]`)?.value); if (c) c.textContent = qeIsUsd(k) && r && Number.isFinite(v) ? `= ${money(v * r.rate)}` : ""; }));
    return;
  }
  const calc = $("#qeCalc");
  if (calc) {
    const price = qeArs("price", $('#qe [data-qe="price"]').value), cost = (qe.orig.costCurrency === "USD" && qeIsUsd("cost") && Number($('#qe [data-qe="cost"]').value) === o.cost) ? o.spent.cost : qeArs("cost", $('#qe [data-qe="cost"]').value), m = invMarginOf(price, cost);
    calc.innerHTML = price > 0 ? `<div><span>Ganancia por unidad</span><strong class="${price - cost < 0 ? "neg" : ""}">${money(price - cost)}</strong></div><div><span>Margen</span><strong class="${m === null ? "" : m < 0 ? "neg" : m < 15 ? "low" : ""}">${m === null ? "—" : m.toFixed(1).replace(".", ",") + "%"}</strong></div><div><span>Valor del stock a costo</span><strong>${money((Number($('#qe [data-qe="stock"]').value) || 0) * cost)}</strong></div>` : "";
  }
}
// Cambia la moneda de "price" o "cost": convierte lo escrito con el dólar de hoy, o restaura el valor original si volvés a la moneda de apertura.
function qeToggleCur(kind, to) {
  const from = qe.cur[kind]; if (from === to) return;
  const o = qe.orig, r = fxRateOn(today());
  if (to !== o[kind + "Currency"] && !r) { toast(NEED_RATE, "error"); return; }
  const restore = to === o[kind + "Currency"];
  const simple = $(`#qe [data-qe="${kind}"]`);
  if (simple) simple.value = restore ? o[kind] : (Number(simple.value) || 0) === 0 ? 0 : (to === "USD" ? r2(simple.value / r.rate) : r2(simple.value * r.rate));
  $$(`#qe [data-qe-vf="${kind}"]`).forEach(inp => { const id = inp.closest("[data-qe-v]").dataset.qeV, ov = o.variants.find(v => v.id === id); inp.value = restore ? ov[kind] : (Number(inp.value) || 0) === 0 ? 0 : (to === "USD" ? r2(inp.value / r.rate) : r2(inp.value * r.rate)); });
  qe.cur[kind] = to;
  $$(`#qe [data-qe-cur^="${kind}:"]`).forEach(b => { const on = b.dataset.qeCur === `${kind}:${to}`; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  $$(`#qe [data-qe-pre="${kind}"]`).forEach(i => { i.textContent = qePre(kind); i.parentElement.classList.toggle("usd", to === "USD"); });
  qeRefresh();
}
async function quickEditClose(force) {
  if (!qe.open) return true;
  if (!force && qeDiff().count && !(await askConfirm({ title: "¿Cerrar sin guardar?", message: "Tenés cambios sin guardar en este producto.", confirmText: "Cerrar sin guardar", cancelText: "Seguir editando", danger: true }))) return false;
  const box = $("#qe"); box.classList.remove("open"); qe.open = false;
  setTimeout(() => { if (!qe.open) { box.classList.add("hidden"); box.innerHTML = ""; $("#qeScrim").classList.add("hidden"); } }, 220);
  $("#qeScrim").classList.add("hidden"); if ($("#modalBackdrop").classList.contains("hidden")) document.body.classList.remove("modal-open");
  const o = qe.opener; qe.opener = null; if (o && o.isConnected) { try { o.focus({ preventScroll: true }); } catch { /* sin foco */ } }
  return true;
}
async function quickEditSave(andNext) {
  if (qe.saving || !qe.open) return;
  const d = qeDiff(); if (d.bad || d.nameEmpty) return;
  if (!d.count) { if (andNext) quickEditNext(); else quickEditClose(true); return; }
  if (!ensureOnline()) return;
  qe.saving = true; qeRefresh(); const sv = $("#qeSave"), label = sv?.textContent; if (sv) sv.textContent = "Guardando…";
  try {
    const updated = await saveProductChanges(qe.id, d.changes);
    invApplyUpdated(updated); toast("Cambios guardados", "success"); qe.saving = false;
    if (andNext) quickEditNext(); else quickEditClose(true);
  } catch (err) {
    console.error(err); qe.saving = false; if (sv) sv.textContent = label; qeRefresh(); toast(errMsg(err, "No se pudo guardar el producto."), "error");
  }
}
// Abre el siguiente producto de la lista que estás viendo (con los mismos filtros y orden).
function quickEditNext() {
  const i = inv.list.findIndex(p => p.id === qe.id), nx = i >= 0 ? inv.list[i + 1] : null;
  if (!nx) { toast("Era el último producto de la lista", "success"); quickEditClose(true); return; }
  const opener = qe.opener; quickEditOpen(nx.id, opener);
  const row = $(`#invBody .inv-row[data-pid="${CSS.escape(nx.id)}"]:not(.inv-var)`); row?.scrollIntoView({ block: "nearest" });
}
function bindQuickEdit() {
  const box = $("#qe"); if (!box) return;
  box.addEventListener("input", qeRefresh);
  box.addEventListener("click", e => {
    if (e.target.closest("[data-qe-close]")) return quickEditClose(false);
    const cur = e.target.closest("[data-qe-cur]"); if (cur) { const [k, c] = cur.dataset.qeCur.split(":"); return qeToggleCur(k, c); }
    const stp = e.target.closest("[data-qe-step]");
    if (stp) { const inp = stp.parentElement.querySelector("input"), v = Math.max(0, (Number(inp.value) || 0) + Number(stp.dataset.qeStep)); inp.value = v; qeRefresh(); return; }
    if (e.target.closest("#qeApplyAll")) { const pr = $("#qeAllPrice").value, co = $("#qeAllCost").value; $$("#qe [data-qe-v]").forEach(r => { if (pr !== "") r.querySelector('[data-qe-vf="price"]').value = pr; if (co !== "") r.querySelector('[data-qe-vf="cost"]').value = co; }); qeRefresh(); return; }
    if (e.target.closest("#qeSave")) return quickEditSave(false);
    if (e.target.closest("#qeSaveNext")) return quickEditSave(true);
  });
  box.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); quickEditClose(false); return; }
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); quickEditSave(e.shiftKey); return; }
    const t = e.target;
    if (e.key === "Enter" && t.tagName === "INPUT" && !t.id.startsWith("qeAll")) { // Enter pasa al campo siguiente; en el último guarda
      e.preventDefault(); const all = qeInputs(), i = all.indexOf(t);
      if (i >= 0 && i < all.length - 1) { all[i + 1].focus(); all[i + 1].select?.(); } else quickEditSave(false); return;
    }
    if (e.key === "Tab") { const f = [...box.querySelectorAll("input, button")].filter(x => !x.disabled && x.tabIndex >= 0 && x.offsetParent !== null); if (!f.length) return; const first = f[0], last = f[f.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
  });
  $("#qeScrim").addEventListener("click", () => quickEditClose(false));
}
bindQuickEdit();

/* ---- Modales ---- */
const modalState = { dirty: false, cleanups: [], opener: null, pressedBackdrop: false };
const ICON_X = '<svg class="ico" aria-hidden="true"><use href="#i-x"/></svg>';
function runModalCleanups() { modalState.cleanups.splice(0).forEach(fn => { try { fn(); } catch (e) { console.warn(e); } }); }
function onModalClose(fn) { modalState.cleanups.push(fn); }
function markModalDirty() { modalState.dirty = true; }

function openModal(html) {
  const modal = $("#modal"), backdrop = $("#modalBackdrop");
  const wasHidden = backdrop.classList.contains("hidden");
  runModalCleanups();
  if (wasHidden) modalState.opener = document.activeElement;
  modalState.dirty = false;
  modal.innerHTML = `<button type="button" class="modal-x" data-request-close aria-label="Cerrar ventana">${ICON_X}</button>${html}`;
  modal.setAttribute("aria-label", modal.querySelector("h2")?.textContent || "Ventana");
  modal.className = "modal" + (modal.querySelector(".sale-modal, .purchase-modal, .product-detail-v14, .client-profile, .sale-detail, .profile-modal-v14, .purchase-detail-v2, .sale-edit-modal") ? " wide" : modal.querySelector("#productForm, .import-preview") ? " mid" : "");
  backdrop.classList.remove("hidden");
  document.body.classList.add("modal-open");
  modal.scrollTop = 0;
  // En celulares no se enfoca automáticamente para no abrir el teclado y tapar el formulario.
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    setTimeout(() => modal.querySelector("input:not([type=hidden]):not([type=checkbox]):not([disabled]), select, textarea")?.focus({ preventScroll: true }), 30);
  }
}
// Cierre forzado: se usa después de guardar o cuando el código decide cambiar de ventana.
function closeModal() {
  runModalCleanups();
  $("#modalBackdrop").classList.add("hidden");
  $("#modal").innerHTML = "";
  document.body.classList.remove("modal-open");
  modalState.dirty = false;
  state.importPreview = null;
  const o = modalState.opener; modalState.opener = null;
  if (o && o.isConnected) { try { o.focus({ preventScroll: true }); } catch { /* sin foco */ } }
}
// Cierre pedido por la persona (X, Cancelar, fondo, Escape): pregunta si hay datos sin guardar.
async function requestCloseModal() {
  if (modalState.dirty) {
    const ok = await askConfirm({ title: "¿Cerrar sin guardar?", message: "Tenés cambios sin guardar. Si cerrás ahora se pierden.", confirmText: "Cerrar sin guardar", cancelText: "Seguir editando", danger: true });
    if (!ok) return false;
  }
  closeModal(); return true;
}

$("#modalBackdrop").addEventListener("mousedown", e => { modalState.pressedBackdrop = e.target.id === "modalBackdrop"; });
$("#modalBackdrop").addEventListener("click", e => {
  if (e.target.closest("[data-close], [data-request-close]")) { requestCloseModal(); return; }
  // Solo cierra si el clic empezó y terminó en el fondo (no al soltar una selección de texto fuera de la ventana).
  if (e.target.id === "modalBackdrop" && modalState.pressedBackdrop) requestCloseModal();
});
// Cualquier cambio en un campo marca el formulario como "con cambios".
$("#modal").addEventListener("input", e => { if (e.target.closest("form") && !e.target.closest("[data-no-dirty]")) markModalDirty(); });
$("#modal").addEventListener("change", e => { if (e.target.closest("form") && !e.target.closest("[data-no-dirty]")) markModalDirty(); });
// Con el teclado abierto en celular, lleva el campo enfocado a una zona visible.
document.addEventListener("focusin", e => {
  if (!e.target.matches?.("#modal input, #modal select, #modal textarea")) return;
  if (window.matchMedia("(max-width: 900px)").matches) setTimeout(() => e.target.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if ($("#confirmDialog")?.open) return;
  if (!$("#modalBackdrop").classList.contains("hidden")) { e.preventDefault(); requestCloseModal(); }
});

/* ---------- Copiar y pegar variantes (v42) ---------- */
// Formato de texto: una variante por línea → "iPhone: 11" o "iPhone: 11 Pro x2" (la "x2" es el stock; sin "x" queda 1).
const variantLabel = (v) => (v.name && v.name !== "Variante" ? v.name : Object.entries(v.attributes || {}).map(([k, val]) => `${k}: ${val}`).join(" · ") || "Variante");
const variantsToText = (variants, { onlyStock = false } = {}) => variants.filter(v => !onlyStock || Number(v.stock) > 0).map(v => `${variantLabel(v)}${Number(v.stock) === 1 ? "" : ` x${Number(v.stock) || 0}`}`).join("\n");
function parseVariantLines(text) {
  return String(text || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
    const m = line.match(/^(.*\S)\s+[x×]\s*(\d+)$/i), name = m ? m[1].trim() : line, stock = m ? Number(m[2]) : 1, attributes = {};
    name.split(/\s*[·,;|]\s*/).forEach(part => { const i = part.indexOf(":"); if (i > 0 && part.slice(i + 1).trim()) attributes[part.slice(0, i).trim()] = part.slice(i + 1).trim(); });
    return { name, attributes, stock };
  });
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* sin permiso: se prueba el método clásico */ }
  const ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0;top:0;left:0"; document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand("copy"); } catch { /* sin permiso */ } ta.remove(); return ok;
}
async function copyVariantsOf(variants, opts = {}) {
  const text = variantsToText(variants, opts); if (!text) { toast("No hay variantes para copiar", "error"); return false; }
  const n = text.split("\n").length, ok = await copyText(text);
  toast(ok ? `Copiaste ${n} variante${n === 1 ? "" : "s"}` : "No se pudo copiar. Probá de nuevo o copialas a mano.", ok ? "success" : "error");
  return ok;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-copy-variants]"); if (!b) return;
  const p = state.products.find(x => x.id === b.dataset.copyVariants); if (p) copyVariantsOf(p.variants, { onlyStock: b.dataset.onlyStock === "1" });
});

function variantRows(variants) {
  return variants.map((v, i) => `<div class="variant-row" data-variant-row="${i}" data-variant-id="${esc(v.id)}" data-attrs="${esc(JSON.stringify(v.attributes || {}))}">
    <div class="variant-grid">
      <div class="field"><label>Nombre / opción</label><input class="input" data-v-name value="${esc(v.name)}" placeholder="Ej. Negro / 128 GB"></div>
      <div class="field"><label>SKU</label><input class="input" data-v-sku value="${esc(v.sku)}"></div>
      <div class="field"><label>Código de barras</label><input class="input" data-v-barcode value="${esc(v.barcode||"")}" placeholder="Ej. 750123456789"></div>
      <div class="field"><label>Precio</label><input class="input" data-v-price type="number" min="0" step="0.01" value="${v.priceCurrency === "USD" ? v.priceUsd : v.price}"></div>
      <div class="field"><label>Costo</label><input class="input" data-v-cost type="number" min="0" step="0.01" value="${v.costCurrency === "USD" ? v.costUsd : v.cost}"></div>
      <div class="field"><label>Stock</label><input class="input" data-v-stock type="number" min="0" value="${v.stock}"></div>
      <div class="field"><label>Mínimo</label><input class="input" data-v-min type="number" min="0" value="${v.minStock}"></div>
      <button type="button" class="btn" data-remove-variant>Quitar</button>
    </div>
  </div>`).join("");
}

function readVariantsFromForm() {
  return $$("[data-variant-row]").map((row, i) => normalizeVariant({
    id: row.dataset.variantId,
    name: row.querySelector("[data-v-name]")?.value.trim(),
    sku: row.querySelector("[data-v-sku]")?.value.trim(),
    barcode: row.querySelector("[data-v-barcode]")?.value.trim(),
    attributes: (() => { try { return JSON.parse(row.dataset.attrs || "{}"); } catch { return {}; } })(),
    price: row.querySelector("[data-v-price]")?.value,
    cost: row.querySelector("[data-v-cost]")?.value,
    stock: row.querySelector("[data-v-stock]")?.value,
    minStock: row.querySelector("[data-v-min]")?.value
  }, i)).map((v, i) => { const row = $$("[data-variant-row]")[i]; return { ...v, priceInput: Number(row.querySelector("[data-v-price]")?.value) || 0, costInput: Number(row.querySelector("[data-v-cost]")?.value) || 0 }; });
}

function productForm(p = {}, options = {}) {
  const product = normalizeProduct(p);
  const hasVariants = product.variants.length > 0;
  openModal(`<h2>${product.id ? "Editar producto" : "Nuevo producto"}</h2>
    <div class="modal-sub">Podés usar un producto simple o agregar variantes con SKU, precio y stock independientes.</div>
    <form id="productForm"><div class="form-photo" id="formPhotoBox" data-photo-drop="form"><div class="form-photo-img" id="formPhotoImg"></div><div class="form-photo-body"><strong>Foto del producto</strong><span class="muted">Opcional. Subila desde el celular o la compu, arrastrala acá o pegala con Ctrl + V.</span><div class="form-photo-actions"><button type="button" class="btn" id="formPhotoPick">Subir foto</button><button type="button" class="btn" id="formPhotoLink">Usar un link</button><button type="button" class="btn" id="formPhotoRemove">Quitar</button></div><div class="photo-link hidden" id="formPhotoLinkRow"><input class="input" type="url" id="formPhotoUrl" placeholder="https://…" aria-label="Link de la imagen"><button type="button" class="btn dark" id="formPhotoApply">Usar</button></div></div></div><div class="form-grid">
      <div class="field"><label>Nombre del producto *</label><input class="input" name="name" required value="${esc(product.name || "")}" placeholder="Ej. Funda MagSafe"></div>
      <div class="field"><label>SKU principal</label><input class="input" name="sku" value="${esc(product.sku || "")}" placeholder="Ej. FUN-MAG-001"></div>
      <div class="field"><label>Código de barras</label><input class="input" name="barcode" value="${esc(product.barcode || "")}" placeholder="Opcional"></div>
      <div class="field"><label>Categoría</label><input class="input" name="category" value="${esc(product.category || "")}" placeholder="Fundas"></div>
      <div class="field"><label>Marca</label><input class="input" name="brand" value="${esc(product.brand || "")}"></div>
      <div class="field full"><label>Descripción</label><textarea class="textarea" name="description" rows="3">${esc(product.description || "")}</textarea></div>
      <div class="field full"><label>Compatible con</label><textarea class="textarea" name="compat" rows="2" placeholder="Ej. iPhone 15, iPhone 15 Pro, Galaxy S23">${esc((product.compat || []).join(", "))}</textarea><label class="check-row"><input type="checkbox" name="compatAll" ${product.compatAll ? "checked" : ""}> Sirve para cualquier modelo (universal)</label><small class="field-help">Modelos de celular a los que les sirve, separados por coma. Si tus variantes ya se llaman como el modelo (ej. “iPhone: 15”), no hace falta repetirlos.</small></div>
    </div>
    <div class="form-grid currency-row">
      <div class="field"><label>Precio en</label><select class="select" name="priceCurrency"><option value="ARS">Pesos (ARS)</option><option value="USD" ${product.priceCurrency === "USD" ? "selected" : ""}>Dólares (USD)</option></select><small class="field-help" id="priceCurHelp"></small></div>
      <div class="field"><label>Costo en</label><select class="select" name="costCurrency"><option value="ARS">Pesos (ARS)</option><option value="USD" ${product.costCurrency === "USD" ? "selected" : ""}>Dólares (USD)</option></select><small class="field-help" id="costCurHelp"></small></div>
    </div>
    <div class="variant-header"><div><strong>Variantes</strong><div class="muted">Si no agregás variantes, se usa stock/precio general.</div></div><div class="variant-tools"><button type="button" class="btn" id="addVariant">+ Agregar variante</button><button type="button" class="btn" id="pasteVariants">Pegar lista</button><button type="button" class="btn" id="copyVariants">Copiar lista</button>${state.products.some(x => x.variants.length && x.id !== product.id) ? '<button type="button" class="btn" id="copyFromProduct">Copiar de otro producto</button>' : ""}</div></div>
    <div id="variantPastePanel" class="variant-panel hidden"><label for="variantPasteText">Pegá una variante por línea</label><textarea class="textarea" id="variantPasteText" rows="6" placeholder="iPhone: 11&#10;iPhone: 11 Pro x2&#10;iPhone: 12 x5"></textarea><div class="field-help">Cada línea es una variante. Al final podés poner <b>x2</b> para el stock (sin “x” queda en 1). Usan el precio y el costo de la primera variante.</div><div class="variant-panel-actions"><button type="button" class="btn dark" id="applyPasteVariants">Agregar variantes</button></div></div>
    <div id="variantFromPanel" class="variant-panel hidden"><label for="variantFromSelect">Producto del que copiar las variantes</label><select class="select" id="variantFromSelect">${state.products.filter(x => x.variants.length && x.id !== product.id).map(x => `<option value="${esc(x.id)}">${esc(x.name)} (${x.variants.length})</option>`).join("")}</select><label class="check-row"><input type="checkbox" id="variantFromStock"> Copiar también el stock</label><div class="variant-panel-actions"><button type="button" class="btn dark" id="applyFromProduct">Copiar variantes</button></div></div>
    <div id="variantList">${variantRows(product.variants)}</div>
    <div id="simpleStock" class="form-grid ${hasVariants ? "hidden" : ""}">
      <div class="field"><label>Precio de venta *</label><input class="input" name="price" type="number" min="0" step="0.01" value="${(product.priceCurrency === "USD" ? product.priceUsd : product.price) || ""}" ${hasVariants ? "" : "required"}></div>
      <div class="field"><label>Costo</label><input class="input" name="cost" type="number" min="0" step="0.01" value="${(product.costCurrency === "USD" ? product.costUsd : product.cost) || ""}"></div>
      <div class="field"><label>Stock</label><input class="input" name="stock" type="number" min="0" value="${product.stock || 0}" ${hasVariants ? "" : "required"}></div>
      <div class="field"><label>Stock mínimo</label><input class="input" name="minStock" type="number" min="0" value="${product.minStock || 2}"></div>
    </div>
    <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">${product.id ? "Guardar cambios" : "Crear producto"}</button></div></form>`);

  const refreshMode = () => {
    const rows = $$("[data-variant-row]");
    $("#simpleStock")?.classList.toggle("hidden", rows.length > 0);
    ["price", "stock"].forEach(n => { const el = $("#productForm [name=" + n + "]"); if (el) el.required = rows.length === 0; });
  };
  $("#addVariant").onclick = () => {
    const list = $("#variantList");
    const idx = list.children.length;
    list.insertAdjacentHTML("beforeend", variantRows([normalizeVariant({ name: `Variante ${idx + 1}` }, idx)]));
    bindVariantButtons(); refreshMode();
  };
  function bindVariantButtons() { $$('[data-remove-variant]').forEach(b => b.onclick = () => { b.closest('[data-variant-row]')?.remove(); refreshMode(); }); }
  bindVariantButtons(); refreshMode();
  // Agrega varias variantes de una vez (pegadas o copiadas de otro producto), sin repetir las que ya están.
  const baseMoney = () => { const row = $("[data-variant-row]"); return { price: row ? row.querySelector("[data-v-price]")?.value : $('#productForm [name="price"]')?.value, cost: row ? row.querySelector("[data-v-cost]")?.value : $('#productForm [name="cost"]')?.value }; };
  function addVariantRows(items, { price, cost, keepStock = true } = {}) {
    const list = $("#variantList"), seen = new Set($$("[data-variant-row]").map(r => invNorm(r.querySelector("[data-v-name]")?.value)));
    let added = 0, skipped = 0;
    items.forEach(it => {
      const key = invNorm(it.name); if (!key || seen.has(key)) { skipped++; return; } seen.add(key);
      list.insertAdjacentHTML("beforeend", variantRows([normalizeVariant({ name: it.name, attributes: it.attributes, stock: keepStock ? it.stock : 0 }, list.children.length)]));
      const row = list.lastElementChild, put = (sel, v) => { const el = row.querySelector(sel); if (el && v !== undefined && v !== "") el.value = v; };
      put("[data-v-price]", price); put("[data-v-cost]", cost); added++;
    });
    bindVariantButtons(); refreshMode(); markModalDirty();
    return { added, skipped };
  }
  const says = (added, skipped) => `${added} variante${added === 1 ? "" : "s"} agregada${added === 1 ? "" : "s"}${skipped ? ` · ${skipped} ya existían` : ""}`;
  const togglePanel = (id, other) => { $("#" + other)?.classList.add("hidden"); const p = $("#" + id); p.classList.toggle("hidden"); return !p.classList.contains("hidden"); };
  $("#pasteVariants").onclick = () => { if (togglePanel("variantPastePanel", "variantFromPanel")) $("#variantPasteText").focus(); };
  $("#applyPasteVariants").onclick = () => {
    const items = parseVariantLines($("#variantPasteText").value);
    if (!items.length) return toast("Pegá al menos una línea, por ejemplo: iPhone: 11 Pro x2", "error");
    const { added, skipped } = addVariantRows(items, baseMoney());
    $("#variantPasteText").value = ""; $("#variantPastePanel").classList.add("hidden"); toast(says(added, skipped), added ? "success" : "error");
  };
  $("#copyVariants").onclick = () => copyVariantsOf(readVariantsFromForm());
  $("#copyFromProduct")?.addEventListener("click", () => togglePanel("variantFromPanel", "variantPastePanel"));
  $("#applyFromProduct").onclick = () => {
    const src = state.products.find(x => x.id === $("#variantFromSelect").value); if (!src) return toast("Elegí un producto", "error");
    const { added, skipped } = addVariantRows(src.variants.map(v => ({ name: v.name, attributes: v.attributes, stock: v.stock })), { ...baseMoney(), keepStock: $("#variantFromStock").checked });
    $("#variantFromPanel").classList.add("hidden"); toast(says(added, skipped), added ? "success" : "error");
  };
  // Cambiar la moneda convierte lo escrito con el dólar de hoy; si volvés a la original, vuelve al valor guardado.
  const curState = { price: product.priceCurrency, cost: product.costCurrency };
  const curHelp = () => {
    const r = fxRateOn(today());
    $("#priceCurHelp").textContent = curState.price === "USD" ? `El precio en pesos ("precio nuevo") se calcula con el dólar de hoy${r ? ` (${fxMoney(r.rate)})` : ""} y se actualiza solo.` : "";
    $("#costCurHelp").textContent = curState.cost === "USD" ? "Se guarda en dólares y el sistema calcula cuántos pesos gastaste al dólar de hoy." : "";
  };
  ["price", "cost"].forEach(kind => {
    const sel = $(`#productForm [name="${kind}Currency"]`);
    sel.onchange = () => {
      const to = sel.value, from = curState[kind], r = fxRateOn(today());
      if (to === from) return;
      if (to !== product[kind + "Currency"] && !r) { toast(NEED_RATE, "error"); sel.value = from; return; }
      const restore = to === product[kind + "Currency"];
      const conv = (inp, orig) => { inp.value = restore ? (orig || "") : (Number(inp.value) ? String(to === "USD" ? r2(inp.value / r.rate) : r2(inp.value * r.rate)) : inp.value); };
      const simple = $(`#productForm [name="${kind}"]`); if (simple) conv(simple, qeVal(product, kind));
      $$("[data-variant-row]").forEach(row => { const old = product.variants.find(x => x.id === row.dataset.variantId); conv(row.querySelector(kind === "price" ? "[data-v-price]" : "[data-v-cost]"), old ? qeVal(old, kind) : ""); });
      curState[kind] = to; curHelp(); markModalDirty();
    };
  });
  curHelp();
  // Foto: se elige acá y se guarda junto con el resto del producto.
  let pendingPhoto = null; // { thumb, medium } | { url } | { remove: true }
  const shownPhoto = () => pendingPhoto?.thumb || pendingPhoto?.url || (pendingPhoto?.remove ? "" : photoOf(product));
  const paintFormPhoto = () => { const src = shownPhoto(), nm = ($('#productForm [name="name"]')?.value || product.name || "?").trim(); $("#formPhotoImg").innerHTML = src ? `<img src="${esc(src)}" alt="">` : esc((nm.slice(0, 1) || "?").toUpperCase()); $("#formPhotoRemove").classList.toggle("hidden", !src); };
  formPhotoSet = async file => { try { pendingPhoto = await makeProductImages(file); paintFormPhoto(); markModalDirty(); } catch (err) { toast(errMsg(err, "No se pudo leer la foto."), "error"); } };
  onModalClose(() => { formPhotoSet = null; });
  $("#formPhotoPick").onclick = () => pickPhoto(formPhotoSet);
  $("#formPhotoLink").onclick = () => { $("#formPhotoLinkRow").classList.toggle("hidden"); $("#formPhotoUrl").focus(); };
  $("#formPhotoApply").onclick = () => { const u = $("#formPhotoUrl").value.trim(); if (!isImageUrl(u)) return toast("Pegá un link que empiece con http:// o https://", "error"); pendingPhoto = { url: u }; paintFormPhoto(); $("#formPhotoLinkRow").classList.add("hidden"); markModalDirty(); };
  $("#formPhotoRemove").onclick = () => { pendingPhoto = { remove: true }; paintFormPhoto(); markModalDirty(); };
  paintFormPhoto();

  $("#productForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    // El precio y el costo se escriben en la moneda elegida; en USD se convierten al dólar de hoy (si no cambiaron, se conserva lo guardado).
    let variants, top;
    try {
      const pcur = f.get("priceCurrency") === "USD" ? "USD" : "ARS", ccur = f.get("costCurrency") === "USD" ? "USD" : "ARS";
      variants = readVariantsFromForm().map(({ priceInput, costInput, ...v }) => { const old = product.variants.find(x => x.id === v.id) || {}; return { ...v, ...priceFromInput(pcur, priceInput, old), ...costFromInput(ccur, costInput, old) }; });
      top = variants.length ? variants[0] : { ...priceFromInput(pcur, f.get("price"), product), ...costFromInput(ccur, f.get("cost"), product) };
    } catch (err) { return toast(errMsg(err, "No se pudo convertir con el dólar."), "error"); }
    const data = {
      name: f.get("name").trim(), sku: f.get("sku").trim(), barcode: f.get("barcode").trim(), category: f.get("category").trim(), brand: f.get("brand").trim(),
      description: f.get("description").trim(), compat: parseModelList(f.get("compat")), compatAll: f.get("compatAll") === "on", variants,
      ...fxFieldsOf(top),
      stock: variants.length ? variants.reduce((s, v) => s + v.stock, 0) : Number(f.get("stock") || 0),
      minStock: variants.length ? variants.reduce((s, v) => s + v.minStock, 0) : Number(f.get("minStock") || 0)
    };
    if (!data.name) return toast("El nombre es obligatorio", "error");
    if (pendingPhoto?.thumb) data.imageThumb = pendingPhoto.thumb;
    else if (pendingPhoto?.url) { data.imageUrl = pendingPhoto.url; data.imageThumb = ""; }
    else if (pendingPhoto?.remove) { data.imageThumb = ""; data.imageUrl = ""; }
    const release = lockForm(e.target); if (!release) return;
    try {
      let savedId = product.id;
      if (product.id) await updateDocData("productos", product.id, data);
      else savedId = await addDocData("productos", data);
      if (pendingPhoto) { // la foto grande va en su propio documento
        try {
          if (pendingPhoto.thumb) await setDoc(doc(db, "imagenesProducto", savedId), { productId: savedId, data: pendingPhoto.medium, updatedAt: serverTimestamp() });
          else await deleteDoc(doc(db, "imagenesProducto", savedId));
          photoCache.set(savedId, pendingPhoto.thumb ? pendingPhoto.medium : "");
        } catch (err) { console.error(err); toast("El producto se guardó, pero no se pudo guardar la versión grande de la foto.", "error"); }
      }
      toast(product.id ? "Producto actualizado" : "Producto creado", "success");
      closeModal();
      if (options.onSaved) {
        const saved = { id: savedId, ...data };
        await options.onSaved(saved);
      } else await loadAll(true, ["products"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo guardar el producto."), "error"); }
    finally { release(); }
  };
}

function clientForm(c = {}, options = {}) {
  openModal(`<h2>${c.id ? "Editar cliente" : "Nuevo cliente"}</h2><div class="modal-sub">Datos básicos para ventas y cuentas corrientes.</div>
    <form id="clientForm"><div class="form-grid">
    <div class="field"><label>Nombre *</label><input class="input" name="name" required value="${esc(c.name || "")}"></div>
    <div class="field"><label>Teléfono</label><input class="input" name="phone" value="${esc(c.phone || "")}"></div>
    <div class="field full"><label>Email</label><input class="input" name="email" type="email" value="${esc(c.email || "")}"></div>
    <div class="field full"><label>Notas</label><textarea class="textarea" name="notes">${esc(c.notes || "")}</textarea></div></div>
    <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">${c.id ? "Guardar cambios" : "Crear cliente"}</button></div></form>`);
  $("#clientForm").onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); if (!String(f.get("name") || "").trim()) return toast("Escribí el nombre del cliente.", "error"); const release = lockForm(e.target); if (!release) return; try {
    let saved;
    if (c.id) { saved = { ...c, name: f.get("name"), phone: f.get("phone"), email: f.get("email"), notes: f.get("notes") }; await updateDocData("clientes", c.id, { name: saved.name, phone: saved.phone, email: saved.email, notes: saved.notes }); }
    else { const id = await addDocData("clientes", { name: f.get("name"), phone: f.get("phone"), email: f.get("email"), notes: f.get("notes") }); saved = { id, name: f.get("name"), phone: f.get("phone"), email: f.get("email"), notes: f.get("notes") }; }
    toast(c.id ? "Cliente actualizado" : "Cliente creado", "success");
    if (options.onCreated && !c.id) { state.clients.unshift(saved); closeModal(); options.onCreated(saved); }
    else { closeModal(); await loadAll(true, ["clients"]); }
  } catch (err) { toast(errMsg(err, "No se pudo guardar el cliente."), "error"); console.error(err); } finally { release(); } };
}

function supplierForm(s = {}) {
  openModal(`<h2>${s.id ? "Editar proveedor" : "Nuevo proveedor"}</h2><form id="supplierForm"><div class="form-grid">
    <div class="field"><label>Nombre *</label><input class="input" name="name" required value="${esc(s.name || "")}"></div><div class="field"><label>Teléfono</label><input class="input" name="phone" value="${esc(s.phone || "")}"></div>
    <div class="field full"><label>Email</label><input class="input" name="email" value="${esc(s.email || "")}"></div></div>
    <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Guardar</button></div></form>`);
  $("#supplierForm").onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); if (!String(f.get("name") || "").trim()) return toast("Escribí el nombre del proveedor.", "error"); const release = lockForm(e.target); if (!release) return; try { await (s.id ? updateDocData("proveedores", s.id, { name: f.get("name"), phone: f.get("phone"), email: f.get("email") }) : addDocData("proveedores", { name: f.get("name"), phone: f.get("phone"), email: f.get("email") })); toast("Proveedor guardado", "success"); closeModal(); await loadAll(true, ["suppliers"]); } catch (err) { toast(errMsg(err, "No se pudo guardar el proveedor."), "error"); console.error(err); } finally { release(); } };
}

function saleForm() {
  const draft=state.saleDraft||null; state.saleDraft=null; const prior=Math.max(0,Number(draft?.priorPaid)||0); // seña ya cobrada de una reserva que se completa
  const products=state.products.filter(p=>p.stock>0||p.variants.length), clients=state.clients;
  openModal(`<div class="sale-modal sale-modal-pro sale-modal-v13">
    <div class="sale-modal-top">
      <div class="sale-title-wrap"><div class="sale-icon">$</div><div><div class="eyebrow">NUEVA VENTA</div><h2>Crear venta</h2><div class="modal-sub">Primero agregá los productos. Después completá el cobro.</div></div></div>
      <div class="sale-step-pill"><span>1</span> Productos <i>→</i><span>2</span> Cobro</div>
    </div>
    <form id="saleForm" novalidate>
      <div id="saleDraftBanner" class="notice good hidden" data-no-dirty></div>
      <section class="sale-section sale-section-products">
        <div class="sale-section-title"><span class="sale-section-number">1</span><div><strong>Productos</strong><small>Seleccioná, buscá y agregá cada producto</small></div></div>
        <div class="sale-product-box" data-no-dirty>
          <div class="sale-product-search-row">
            <div class="field sale-product-search-field">
              <label>Buscar producto</label>
              <div class="sale-search-wrap"><span class="sale-search-icon"><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg></span><input class="input" id="saleProductSearch" autocomplete="off" placeholder="Nombre, SKU o código…"><button type="button" class="sale-search-clear hidden" id="saleProductSearchClear">×</button></div>
              <div class="sale-search-results hidden" id="saleProductResults"></div>
              <small class="field-help">Con un lector de código de barras, cada escaneo suma el producto al carrito.</small><button type="button" class="btn" id="saleScanCam" style="margin-top:6px">📷 Escanear con la cámara</button>
              <div class="sale-model-filter"><label>Filtrar por modelo de celular</label><input class="input" id="saleModelFilter" list="saleModelList" autocomplete="off" placeholder="Opcional. Ej. iPhone 15"><datalist id="saleModelList">${knownModels().map(k=>`<option value="${esc(k.label)}">`).join("")}</datalist></div>
            </div>
            <div class="field sale-selected-field">
              <label>Producto seleccionado</label>
              <div class="sale-selected-product empty" id="saleSelectedProduct"><span>Elegí un producto de la búsqueda</span></div>
            </div>
          </div>
          <select class="select hidden" id="saleProduct" aria-hidden="true"></select>
          <div class="sale-product-fields">
            <div class="field hidden" id="saleVariantWrap"><label>Variante</label><select class="select" id="saleVariant"></select></div>
            <div class="field"><label id="salePriceLabel">Precio unitario</label><div class="price-input-wrap"><span id="salePricePre">$</span><input class="input" id="salePrice" type="number" min="0" step="0.01" value="0"></div><small class="field-help">Podés modificarlo solo para esta venta.</small></div>
            <div class="field"><label>Cantidad</label><input class="input" id="saleQty" type="number" min="1" value="1"><small class="field-help" id="saleStockHelp">Stock disponible: —</small></div>
            <button type="button" class="btn dark sale-add-btn" id="addSaleItem"><span>+</span> Agregar al carrito</button>
          </div>
        </div>
        <div id="saleCart" class="sale-cart"></div>
      </section>
      <section class="sale-section sale-section-payment">
        <div class="sale-section-title"><span class="sale-section-number">2</span><div><strong>Cobro</strong><small>Completá los datos de la operación</small></div></div>
        <div class="sale-payment-grid sale-payment-grid-pro">
          <div class="field"><label>Medio de pago</label><select class="select" name="payment"><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option><option>Mercado Pago</option><option>Otro</option><option>Fiado</option></select></div>
          <div class="field sale-client-field"><label>Cliente</label><div class="client-picker"><select class="select" name="clientId" id="saleClient"><option value="">Consumidor final</option>${clients.map(c=>`<option value="${c.id}">${esc(c.name)}${c.phone?` · ${esc(c.phone)}`:''}</option>`).join('')}</select><button type="button" class="btn" id="newClientFromSale">+ Nuevo</button></div><small class="field-help">Opcional. Asociá un cliente si necesitás historial o dejar saldo pendiente.</small><div class="quick-client-panel hidden" id="quickClientPanel"><div class="quick-client-title"><strong>Crear cliente</strong><button type="button" class="btn" id="cancelQuickClient">Cancelar</button></div><div class="quick-client-grid"><div class="field"><label>Nombre *</label><input class="input" id="quickClientName"></div><div class="field"><label>Teléfono</label><input class="input" id="quickClientPhone"></div></div><button type="button" class="btn dark" id="saveQuickClient">Crear y seleccionar</button></div></div>
          <div class="field"><label>Descuento</label><div class="discount-grid"><select class="select" id="discountType"><option value="amount">$ Monto</option><option value="percent">% Porcentaje</option></select><input class="input" id="discountValue" type="number" min="0" step="0.01" value="0"></div></div>
          <div class="field"><label>Tipo de venta</label><select class="select" name="saleType"><option value="minorista">Minorista</option><option value="mayorista">Mayorista</option></select><small class="field-help">Queda registrado para separar mayorista y minorista en los reportes.</small></div>
          <div class="field"><label>Fecha</label><input class="input" name="date" type="date" value="${today()}"></div>
          <div class="field"><label>Moneda de la venta</label><select class="select" name="saleCurrency"><option value="ARS">Pesos (ARS)</option><option value="USD">Dólares (USD)</option></select><small class="field-help">En dólares escribís los precios en USD; la caja y los reportes quedan en pesos al dólar de la venta.</small></div>
          <div class="field hidden" id="saleFxField"><label>Dólar de la venta</label><div class="price-input-wrap"><span>$</span><input class="input" id="saleFxRate" name="fxRate" type="number" min="0" step="0.01"></div><small class="field-help" id="saleFxHelp"></small></div>
          <div class="field sale-paid-field"><label>Pago recibido</label><div class="price-input-wrap"><span id="paidPre">$</span><input class="input" id="paidAmount" name="paidAmount" type="number" min="0" step="0.01" value="0"></div><small class="field-help">Se completa automáticamente con el total. Cambialo solo si dejás saldo.</small></div>
          <div class="field full sale-ship-charged"><label class="check-row"><input type="checkbox" id="saleShipChargedOn"> El cliente pagó el envío</label><div class="price-input-wrap hidden" id="saleShipChargedWrap"><span id="shipPre">$</span><input class="input" id="saleShippingCharged" name="shippingCharged" type="number" min="0" step="0.01" value="0" aria-label="Cuánto pagó el cliente de envío"></div><small class="field-help">Si lo marcás, el envío se suma a lo que el cliente tiene que abonar y compensa tu costo de envío en la ganancia.</small></div>
          <div class="field"><label>Costo de envío</label><div class="price-input-wrap"><span>$</span><input class="input" id="saleShippingCost" name="shippingCost" type="number" min="0" step="0.01" value="0"></div><small class="field-help">Costo que pagás vos por esta venta.</small></div>
          <div class="field"><label>+ Otros gastos</label><div class="price-input-wrap"><span>$</span><input class="input" id="saleOtherCost" name="otherCost" type="number" min="0" step="0.01" value="0"></div><small class="field-help">Comisión, embalaje, movilidad u otro gasto.</small></div>
          <div class="field full"><label>Notas</label><textarea class="textarea" name="notes" rows="2" placeholder="Opcional: entrega, pedido, detalle de la venta…"></textarea></div>${SALE_EXTRAS_HTML}
        </div>
      </section>
      <div id="saleFxPanel" class="fx-panel hidden" aria-live="polite"></div>
      <section class="sale-checkout">
        <div class="sale-total-main"><div><span>Total de la venta</span><small id="saleBreakdown">Subtotal $ 0 · Descuento $ 0</small></div><strong id="saleTotal">$ 0</strong></div>
        <div class="sale-balance"><div class="balance-card paid"><span>Recibido</span><strong id="salePaidPreview">$ 0</strong><small>Dinero cobrado</small></div><div class="balance-card pending"><span>Pendiente</span><strong id="saleDebtPreview">$ 0</strong><small>Saldo que queda por cobrar</small></div></div>
      </section>
      ${SALE_ACTIONS_HTML}<div class="modal-actions sale-actions" data-sale-actions><button type="button" class="btn" data-close>Cancelar</button><button type="button" class="btn dark sale-submit" data-confirm-sale >✓ Confirmar venta</button></div>
    </form>
  </div>`);
  const productSelect=$('#saleProduct'),variantWrap=$('#saleVariantWrap'),variantSelect=$('#saleVariant'),qtyInput=$('#saleQty'),priceInput=$('#salePrice'),cartEl=$('#saleCart'),discountType=$('#discountType'),discountValue=$('#discountValue'),paidInput=$('#paidAmount'),shippingInput=$('#saleShippingCost'),otherInput=$('#saleOtherCost'),paymentSelect=document.querySelector('#saleForm select[name="payment"]'),searchInput=$('#saleProductSearch'),resultsEl=$('#saleProductResults'),selectedEl=$('#saleSelectedProduct'),stockHelp=$('#saleStockHelp');
  const cart=[]; let autoPay=true; let X=null;
  // Moneda de la venta: en USD los precios, el descuento y el cobro se escriben en dólares; por dentro todo se guarda en pesos al dólar de la venta.
  const curEl=document.querySelector('#saleForm [name="saleCurrency"]'),rateOf=()=>Math.max(0,Number($('#saleFxRate')?.value)||0),isUsdSale=()=>curEl.value==='USD',toArs=v=>isUsdSale()?(Number(v)||0)*rateOf():(Number(v)||0),fmtS=ars=>isUsdSale()&&rateOf()>0?usd(ars/rateOf()):money(ars);
  // Envío que paga el cliente (en la moneda de la venta): se suma a lo que tiene que abonar.
  const shipCharged=()=>{const on=$('#saleShipChargedOn');return on&&on.checked?toArs(Number($('#saleShippingCharged')?.value)||0):0;};
  const selectedProduct=()=>state.products.find(p=>p.id===productSelect.value),selectedVariant=()=>selectedProduct()?.variants.find(v=>v.id===variantSelect.value),getDefaultPrice=()=>{const x=selectedVariant()||selectedProduct();if(!x)return 0;const ars=x.price??0;if(!isUsdSale())return ars;if(x.priceCurrency==='USD'&&x.priceUsd>0)return x.priceUsd;return rateOf()>0?r2(ars/rateOf()):0;};
  productSelect.innerHTML='<option value="">Seleccioná un producto…</option>'+products.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
  const productSearchText=p=>`${p.name} ${p.sku||''} ${p.barcode||''} ${p.category||''} ${p.brand||''} ${(p.variants||[]).map(v=>`${v.name||''} ${v.sku||''} ${v.barcode||''} ${Object.values(v.attributes||{}).join(' ')}`).join(' ')}`.toLowerCase();
  function showProductResults(q=''){
    const query=q.trim().toLowerCase();
    const matches=products.filter(p=>(!query||productSearchText(p).includes(query))&&v46ModelOk(p)).slice(0,12);
    resultsEl.innerHTML=matches.length?matches.map(p=>`<button type="button" class="sale-result" data-sale-pick="${p.id}"><span class="sale-thumb">${invThumb(p)}</span><span class="sale-result-main"><strong>${esc(p.name)}</strong><small>${esc(p.category||'Sin categoría')}${p.sku?` · SKU ${esc(p.sku)}`:''}</small></span><span class="sale-result-meta"><b>${money(p.price)}</b><small>${p.variants?.length?p.variants.length+' variantes':p.stock+' u.'}</small></span></button>`).join(''):`<div class="sale-result-empty">No encontramos ese producto.</div>`;
    resultsEl.classList.remove('hidden');
  }
  function setSelectedProduct(id){
    productSelect.value=id||''; const p=selectedProduct(); searchInput.value=p?.name||''; $('#saleProductSearchClear').classList.toggle('hidden',!p); resultsEl.classList.add('hidden');
    if(!p){selectedEl.className='sale-selected-product empty';selectedEl.innerHTML='<span>Elegí un producto de la búsqueda</span>';variantWrap.classList.add('hidden');variantSelect.innerHTML='';priceInput.value=0;stockHelp.textContent='Stock disponible: —';return;}
    selectedEl.className='sale-selected-product'; selectedEl.innerHTML=`<span class="sale-thumb">${invThumb(p)}</span><span><strong>${esc(p.name)}</strong><small>${esc(p.category||'')}${p.sku?` · SKU ${esc(p.sku)}`:''}</small></span>`;
    refreshSaleSelector(); qtyInput.focus(); qtyInput.select();
  }
  function refreshSaleSelector(){const p=selectedProduct(),vs=p?.variants||[];if(vs.length){variantWrap.classList.remove('hidden');variantSelect.innerHTML='<option value="">Seleccioná una variante…</option>'+vs.map(v=>`<option value="${v.id}">${esc(v.name)}${v.sku?` · ${esc(v.sku)}`:''} — ${money(v.price)} · ${v.stock} u.</option>`).join('');}else{variantWrap.classList.add('hidden');variantSelect.innerHTML='';}priceInput.value=getDefaultPrice();const available=selectedVariant()?.stock??p?.stock??0;stockHelp.textContent=`Stock disponible: ${available} unidades`;}
  function finalTotal(){const sub=cart.reduce((s,x)=>s+x.qty*x.price,0), raw=Number(discountValue.value)||0, discount=discountType.value==='percent'?sub*Math.min(100,Math.max(0,raw))/100:Math.min(sub,Math.max(0,toArs(raw)));const total=Math.max(0,sub-discount),ship=shipCharged();return {sub,discount,total,ship,full:total+ship,due:Math.max(0,total+ship-prior)};}
  function renderSaleFx(){
    const box=$('#saleFxPanel'); if(!box)return;
    if(!cart.some(x=>x.costCurrencyAtSale==='USD')){box.classList.add('hidden');box.innerHTML='';return;}
    const {total,ship}=finalTotal(),expenses=(Number(shippingInput?.value)||0)+(Number(otherInput?.value)||0)-ship,rate=Number($('#saleFxRate')?.value)||0,a=saleFxAnalysis(cart,total,expenses,rate),allQty=cart.reduce((n,x)=>n+x.qty,0),hasFx=a.without<allQty&&rate>0;
    const verdict=!hasFx?'':a.adjusted<0?(a.nominal>=0?'Ganás en pesos, pero perdés contra el dólar':'Perdés contra el dólar'):'Ganás también contra el dólar';
    const change=hasFx&&a.avgBuyRate>0?(rate/a.avgBuyRate-1)*100:null;
    box.classList.remove('hidden');
    box.innerHTML=`<div class="fx-panel-head"><div><strong>Resultado frente al dólar</strong><small>Qué pasa si tenés que volver a comprar lo que vendés</small></div>${verdict?`<span class="fx-chip ${a.adjusted<0?'bad':'good'}">${verdict}</span>`:''}</div>
      <div class="fx-rows">
        <div><span>Pagaste (costo histórico)</span><strong>${money(a.cost)}</strong>${a.avgBuyRate>0?`<small>dólar promedio al comprar ${fxMoney(a.avgBuyRate)}</small>`:''}</div>
        <div><span>Reponerlo hoy</span><strong>${money(a.repl)}</strong>${rate>0?`<small>dólar de la venta ${fxMoney(rate)}${change!==null?` (${pctFmt(change)} desde la compra)`:''}</small>`:''}</div>
        <div><span>Ganancia en pesos</span><strong>${money(a.nominal)}</strong><small>precio − lo que pagaste − gastos</small></div>
        <div class="${hasFx?(a.adjusted<0?'bad':'good'):''}"><span>Ganancia ajustada al dólar</span><strong>${money(a.adjusted)}</strong>${hasFx?`<small>efecto del dólar ${a.effect<0?'−':'+'}${money(Math.abs(a.effect))}</small>`:''}</div>
        <div><span>Ganancia en dólares</span><strong>${a.usdProfit!==null?usd(a.usdProfit):'—'}</strong></div>
      </div>
      ${rate<=0?'<div class="fx-note">Cargá el dólar de la venta para ver el resultado contra el dólar.</div>':a.without>0?`<div class="fx-note">${a.without} unidad${a.without===1?'':'es'} con costo en pesos (no configurado en dólares): se cuentan sin ajuste.</div>`:''}`;
  }
  // En USD, cada línea guarda su precio en dólares y los pesos se recalculan con el dólar de la venta.
  function recalcCart(){const rate=rateOf();if(!isUsdSale()||!(rate>0))return;cart.forEach(x=>{if(!(Number(x.priceUsd)>0))x.priceUsd=r4(x.price/rate);x.price=r2(x.priceUsd*rate);});}
  function syncSaleFxField(){const need=isUsdSale()||cart.some(x=>x.costCurrencyAtSale==='USD');$('#saleFxField')?.classList.toggle('hidden',!need);}
  function paidArs(){const t=finalTotal().due,p=Math.min(t,Math.max(0,toArs(Number(paidInput.value)||0)));return t-p>0&&t-p<1?t:p;}
  function renderSaleCart(){
    recalcCart();syncSaleFxField();
    const usdMode=isUsdSale(),units=cart.reduce((n,x)=>n+x.qty,0);
    if(!cart.length)cartEl.innerHTML='<div class="empty sale-cart-empty"><div class="sale-empty-icon">+</div><strong>El carrito está vacío</strong><span>Buscá un producto arriba para comenzar.</span></div>';
    else{
      const showCost=cart.some(x=>x.costCurrencyAtSale==='USD');
      cartEl.innerHTML=`<div class="sale-cart-head"><div><strong>Carrito</strong><small>${units} unidad${units===1?'':'es'} · ${cart.length} línea${cart.length===1?'':'s'}</small></div><span>${fmtS(cart.reduce((s,x)=>s+x.qty*x.price,0))}</span></div><div class="table-wrap"><table class="table sale-cart-table"><thead><tr><th>Producto</th><th>Variante</th><th>Cantidad</th><th>Precio unit.</th>${showCost?'<th>Pagaste (costo)</th>':''}<th>Total</th><th></th></tr></thead><tbody>${cart.map((x,i)=>`<tr><td><strong>${esc(x.productName)}</strong><div class="muted">${esc(x.sku||'')}</div></td><td>${esc(x.variantName||'—')}</td><td><span class="qty-pill">${x.qty}</span></td><td>${usdMode?`${usd(x.priceUsd)}<div class="muted">${money(x.price)}</div>`:money(x.price)}</td>${showCost?`<td>${Number(x.costAtSale)>0?money(x.costAtSale):'<span class="muted">—</span>'}${x.costCurrencyAtSale==='USD'&&Number(x.costUsdAtSale)>0?`<div class="muted">${usd(x.costUsdAtSale)}${Number(x.costRateAtSale)>0?` · dólar ${fxMoney(x.costRateAtSale)}`:''}</div>`:''}</td>`:''}<td><strong>${fmtS(x.price*x.qty)}</strong>${usdMode?`<div class="muted">${money(x.price*x.qty)}</div>`:''}</td><td><button type="button" class="btn remove-sale-btn" data-remove-sale-item="${i}">Quitar</button></td></tr>`).join('')}</tbody></table></div>`;
    }
    const {sub,discount,total,ship,due}=finalTotal(),expenses=(Number(shippingInput?.value)||0)+(Number(otherInput?.value)||0);
    if(autoPay)paidInput.value=usdMode?(rateOf()>0?r2(due/rateOf()):0):due;
    $('#saleTotal').textContent=fmtS(due);
    $('#saleBreakdown').textContent=`Subtotal ${fmtS(sub)} · Descuento ${discount?`−${fmtS(discount)}`:fmtS(0)}${ship?` · Envío cobrado ${fmtS(ship)}`:''}${prior?` · Seña ya cobrada −${fmtS(prior)}`:''} · Gastos ${money(expenses)}${usdMode?` · Equivale a ${money(due)}`:''}`;
    const paid=paidArs();$('#salePaidPreview').textContent=fmtS(paid);$('#saleDebtPreview').textContent=fmtS(Math.max(0,due-paid));
    renderSaleFx();X&&X.refresh();
  }
  searchInput?.addEventListener('input',()=>{if(!searchInput.value.trim()){setSelectedProduct('');return;}showProductResults(searchInput.value);});
  searchInput?.addEventListener('focus',()=>showProductResults(searchInput.value));
  resultsEl?.addEventListener('click',e=>{const b=e.target.closest('[data-sale-pick]');if(b)setSelectedProduct(b.dataset.salePick);});
  const saleSearchClear=$('#saleProductSearchClear');
  if(saleSearchClear) saleSearchClear.onclick=()=>{searchInput.value='';setSelectedProduct('');searchInput?.focus();};
  const hideSaleResults=e=>{if(resultsEl && !e.target.closest('.sale-product-search-field'))resultsEl.classList.add('hidden');};document.addEventListener('click',hideSaleResults);onModalClose(()=>document.removeEventListener('click',hideSaleResults));
  if(variantSelect) variantSelect.onchange=()=>{priceInput.value=getDefaultPrice();const p=selectedProduct();stockHelp.textContent=`Stock disponible: ${selectedVariant()?.stock??p?.stock??0} unidades`;};
  [discountType,discountValue,shippingInput,otherInput].forEach(x=>x?.addEventListener('input',renderSaleCart));
  paidInput?.addEventListener('input',()=>{autoPay=false;renderSaleCart();});
  paymentSelect?.addEventListener('change',()=>{if(paymentSelect.value==='Fiado'){autoPay=false;paidInput.value=0;renderSaleCart();}else if(autoPay){renderSaleCart();}});
  const fxRateEl=$('#saleFxRate'),saleDateEl=document.querySelector('#saleForm [name="date"]'),fxHelpEl=$('#saleFxHelp');let fxTouched=false;
  const syncSaleFx=()=>{const r=fxRateOn(saleDateEl?.value||today());if(!fxTouched)fxRateEl.value=r?r.rate:'';fxHelpEl.textContent=r?`${FX_SHORT[state.fx.type]} del ${dayLabel(r.date)}${r.stale?' (último dato conocido)':''}. Podés cambiarlo.`:'No hay cotización guardada: escribila a mano para ver el resultado contra el dólar.';};
  fxRateEl.addEventListener('input',()=>{fxTouched=true;syncSaleFx();renderSaleCart();});
  saleDateEl?.addEventListener('change',()=>{syncSaleFx();renderSaleCart();});
  const onSaleFx=()=>{syncSaleFx();renderSaleCart();};window.addEventListener('ineo-fx',onSaleFx);onModalClose(()=>window.removeEventListener('ineo-fx',onSaleFx));
  const syncCurUi=()=>{const u=isUsdSale();$('#salePricePre').textContent=u?'US$':'$';$('#paidPre').textContent=u?'US$':'$';$('#shipPre').textContent=u?'US$':'$';$('#shipPre').parentElement.classList.toggle('usd',u);$('#salePricePre').parentElement.classList.toggle('usd',u);$('#paidPre').parentElement.classList.toggle('usd',u);$('#salePriceLabel').textContent=u?'Precio unitario (USD)':'Precio unitario';discountType.options[0].textContent=u?'US$ Monto':'$ Monto';};
  curEl.addEventListener('change',()=>{
    const u=isUsdSale(),rate=rateOf();
    if(u&&!(rate>0)){toast('Cargá el dólar de la venta para vender en dólares','error');curEl.value='ARS';return;}
    const conv=v=>u?r2(v/rate):r2(v*rate); // lo ya escrito pasa de una moneda a la otra con el dólar de la venta
    if(discountType.value==='amount'&&Number(discountValue.value)>0)discountValue.value=conv(Number(discountValue.value));
    if(!autoPay&&Number(paidInput.value)>0)paidInput.value=conv(Number(paidInput.value));
    const shipEl=$('#saleShippingCharged');if(shipEl&&Number(shipEl.value)>0)shipEl.value=conv(Number(shipEl.value));
    priceInput.value=getDefaultPrice();syncCurUi();renderSaleCart();markModalDirty();
  });
  syncSaleFx();
  syncCurUi();
  const shipOn=$('#saleShipChargedOn'),shipWrap=$('#saleShipChargedWrap'),shipInput=$('#saleShippingCharged');
  shipOn.addEventListener('change',()=>{shipWrap.classList.toggle('hidden',!shipOn.checked);if(shipOn.checked)shipInput.focus();renderSaleCart();markModalDirty();});
  shipInput.addEventListener('input',()=>renderSaleCart());
  X=saleExtrasInit({cart,finalTotal,paidArs,renderSaleCart,paidInput,paymentSelect,toArs,isUsdSale,rateOf,fmtS,searchInput,setSelectedProduct,variantSelect,qtyInput,discountType,discountValue,curEl,draft,markDirty:markModalDirty,setAutoPay:v=>{autoPay=v;}});
  renderSaleCart();
  const quickClientPanel=$('#quickClientPanel');$('#newClientFromSale').onclick=()=>{quickClientPanel.classList.toggle('hidden');if(!quickClientPanel.classList.contains('hidden'))$('#quickClientName').focus();};$('#cancelQuickClient').onclick=()=>quickClientPanel.classList.add('hidden');$('#saveQuickClient').onclick=async()=>{const name=$('#quickClientName').value.trim(),phone=$('#quickClientPhone').value.trim();if(!name)return toast('Ingresá el nombre del cliente','error');try{const id=await addDocData('clientes',{name,phone,email:'',notes:''});const c={id,name,phone,email:'',notes:''};state.clients.unshift(c);const o=document.createElement('option');o.value=id;o.textContent=`${name}${phone?` · ${phone}`:''}`;$('#saleClient').appendChild(o);$('#saleClient').value=id;$('#quickClientName').value='';$('#quickClientPhone').value='';quickClientPanel.classList.add('hidden');toast('Cliente creado y seleccionado','success');}catch(err){console.error(err);toast('No se pudo crear el cliente','error');}};
  $('#addSaleItem').onclick=()=>{const p=selectedProduct(),v=selectedVariant(),qty=Math.max(1,Number(qtyInput.value)||0),entered=Math.max(0,Number(priceInput.value)||0),price=isUsdSale()?r2(entered*rateOf()):entered,priceUsd=isUsdSale()?entered:0;if(!p)return toast('Buscá y seleccioná un producto','error');if(isUsdSale()&&!(rateOf()>0))return toast('Cargá el dólar de la venta para vender en dólares','error');if(p.variants.length&&!v)return toast('Elegí una variante','error');const available=v?v.stock:p.stock,idx=cart.findIndex(x=>x.productId===p.id&&(x.variantId||'')===(v?.id||'')),already=idx>=0?cart[idx].qty:0;if(already+qty>available)return toast(`Stock insuficiente. Disponible: ${available}; ya agregaste ${already}.`,'error');if(idx>=0){cart[idx].qty+=qty;cart[idx].price=price;cart[idx].priceUsd=priceUsd;}else cart.push({productId:p.id,productName:p.name,variantId:v?.id||'',variantName:v?.name||'',sku:v?.sku||p.sku||'',qty,price,priceUsd,costAtSale:v?.cost??p.cost??0,costCurrencyAtSale:(v||p).costCurrency==='USD'?'USD':'ARS',costUsdAtSale:(v||p).costCurrency==='USD'?((v||p).costUsd||0):0,costRateAtSale:(v||p).costCurrency==='USD'?((v||p).costRate||0):0,costDateAtSale:(v||p).costCurrency==='USD'?((v||p).costDate||''):''});renderSaleCart();qtyInput.value=1;markModalDirty();};
  cartEl.addEventListener('click',e=>{const b=e.target.closest('[data-remove-sale-item]');if(b){cart.splice(Number(b.dataset.removeSaleItem),1);renderSaleCart();markModalDirty();}});
  const submitSale = async e=>{
    e?.preventDefault?.();
    const form = $('#saleForm');
    if (!form) return;
    if (form.dataset.submitting === '1') return; // ya se está guardando: evita registrar la venta dos veces
    if(!cart.length)return toast('Agregá al menos un producto','error');
    if(!ensureOnline())return;
    const usdSale=isUsdSale(),rateS=rateOf();
    if(usdSale&&!(rateS>0))return toast('Cargá el dólar de la venta para vender en dólares','error');
    recalcCart();
    const f=new FormData(form),payment=(X&&X.paymentLabel(f.get('payment')))||f.get('payment'),clientId=f.get('clientId')||'',totalInfo=finalTotal(),paid=paidArs(),debtAmount=Math.max(0,totalInfo.due-paid);
    if(debtAmount>0&&!clientId)return toast('Para dejar saldo pendiente tenés que seleccionar un cliente','error');
    const ex=X.collect(f.get('payment'),paid,totalInfo);if(ex.error)return toast(ex.error,'error');
    const saleGroupId=`sale_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,saleNumber=Math.max(0,...state.sales.map(x=>Number(x.saleNumber)||0))+1;
    try{
      form.dataset.submitting='1';
      const submitBtn=form.querySelector('.sale-submit'); if(submitBtn){submitBtn.disabled=true;submitBtn.textContent='Guardando venta…';}
      await runTransaction(db,async tx=>{
        const byProduct=new Map();cart.forEach(item=>{if(!byProduct.has(item.productId))byProduct.set(item.productId,[]);byProduct.get(item.productId).push(item);});
        const prepared=[];for(const [productId,items] of byProduct){const ref=doc(db,'productos',productId),snap=await tx.get(ref);if(!snap.exists())throw new Error(`El producto ${items[0].productName} ya no existe`);prepared.push({ref,current:normalizeProduct({id:snap.id,...snap.data()}),items});}
        for(const group of prepared){let variants=group.current.variants.map(v=>({...v})),simpleStock=group.current.stock;for(const item of group.items){const cv=variants.find(v=>v.id===item.variantId);const before=cv?cv.stock:simpleStock;const need=item.qty-Math.min(item.qty,Number(item.resQty)||0);if(before<need)throw new Error(`Stock insuficiente para ${item.productName}${cv?` — ${cv.name}`:''}. Disponible: ${before}`);if(cv)cv.stock-=need;else simpleStock-=need;}tx.update(group.ref,group.current.variants.length?{variants,stock:variants.reduce((sum,v)=>sum+v.stock,0),updatedAt:serverTimestamp()}:{stock:simpleStock,updatedAt:serverTimestamp()});for(const item of group.items){const cvBefore=group.current.variants.find(v=>v.id===item.variantId),before=cvBefore?cvBefore.stock:group.current.stock,lineGross=item.price*item.qty,lineDiscount=totalInfo.sub?totalInfo.discount*(lineGross/totalInfo.sub):0,lineTotal=Math.max(0,lineGross-lineDiscount);const sr=doc(collection(db,'ventas'));tx.set(sr,{saleGroupId,saleNumber,productId:item.productId,productName:item.productName,variantId:item.variantId,variantName:item.variantName,sku:item.sku,qty:item.qty,unitPrice:item.price,currency:usdSale?'USD':'ARS',unitPriceUsd:usdSale?Number(item.priceUsd||0):0,totalUsd:usdSale?r2(lineTotal/rateS):0,saleTotalUsd:usdSale?r2(totalInfo.due/rateS):0,paidAmountUsd:usdSale?r2(paid/rateS):0,costAtSale:Number(item.costAtSale||0),costCurrencyAtSale:item.costCurrencyAtSale==='USD'?'USD':'ARS',costUsdAtSale:Number(item.costUsdAtSale||0),costRateAtSale:Number(item.costRateAtSale||0),costDateAtSale:item.costDateAtSale||'',saleType:f.get('saleType')==='mayorista'?'mayorista':'minorista',saleFxRate:Number(f.get('fxRate')||0),fxType:state.fx.type,grossTotal:lineGross,discountAllocated:lineDiscount,total:lineTotal,subtotal:totalInfo.sub,discount:totalInfo.discount,saleTotal:totalInfo.full,shippingCharged:totalInfo.ship,paidAmount:paid+prior,priorPaid:prior,pendingAmount:debtAmount,payment,payments:ex.payments,channel:ex.channel,deliveryType:ex.deliveryType,clientId,date:f.get('date'),notes:f.get('notes'),shippingCost:Number(f.get('shippingCost')||0),otherCost:Number(f.get('otherCost')||0),expenseTotal:Number(f.get('shippingCost')||0)+Number(f.get('otherCost')||0),status:'activa',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});const mr=doc(collection(db,'movimientosStock'));tx.set(mr,{actor:'Administrador',productId:item.productId,productName:item.productName,variantId:item.variantId,variantName:item.variantName,type:'salida',qty:item.qty-Math.min(item.qty,Number(item.resQty)||0),reason:Number(item.resQty)>0?'Venta (reserva ya descontada)':'Venta',date:f.get('date'),beforeStock:before,afterStock:before-(item.qty-Math.min(item.qty,Number(item.resQty)||0)),saleGroupId,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}}
        for(const pm of ex.payList){if(pm.amount>0){const cr=doc(collection(db,'movimientosCaja'));tx.set(cr,{type:'ingreso',amount:pm.amount,currency:usdSale?'USD':'ARS',exchangeRate:usdSale?rateS:0,amountUsd:usdSale?r2(pm.amount/rateS):0,concept:'Venta',reference:saleGroupId,payment:pm.method,date:f.get('date'),saleGroupId,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}}const saleExpense=(Number(f.get('shippingCost')||0)+Number(f.get('otherCost')||0));if(saleExpense>0){const er=doc(collection(db,'movimientosCaja'));tx.set(er,{type:'egreso',amount:saleExpense,concept:'Gastos de venta',payment:'Efectivo',reference:saleGroupId,date:f.get('date'),saleGroupId,saleExpense:true,status:'activo',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}
        if(debtAmount>0){const dr=doc(collection(db,'deudas'));tx.set(dr,{clientId,clientName:state.clients.find(c=>c.id===clientId)?.name||'',amount:debtAmount,status:'pendiente',dueDate:ex.dueDate||'',installments:ex.installments||null,date:f.get('date'),saleId:saleGroupId,detail:`Venta #${String(saleNumber).padStart(4,'0')}`,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}
        const clName=state.clients.find(c=>c.id===clientId)?.name||'';
        if(ex.order)tx.set(doc(db,'pedidos',saleGroupId),{...ex.order,saleGroupId,saleNumber,clientId,clientName:clName,date:f.get('date'),channel:ex.channel,status:'preparando',history:[{status:'preparando',at:new Date().toISOString()}],createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
        if(draft?.quoteId)tx.update(doc(db,'presupuestos',draft.quoteId),{status:'aceptado',saleGroupId,saleNumber,updatedAt:serverTimestamp()});
        if(draft?.reservationId)tx.update(doc(db,'reservas',draft.reservationId),{status:'completada',saleGroupId,saleNumber,completedAt:f.get('date'),updatedAt:serverTimestamp()});
        if(draft?.waitId)tx.update(doc(db,'esperas',draft.waitId),{status:'entregado',saleGroupId,saleNumber,updatedAt:serverTimestamp()});
      });
      toast(`Venta #${String(saleNumber).padStart(4,'0')} registrada`,'success');const wantTicket=X.wantTicket();closeModal();await loadAll(true,['sales','products','debts','cash','stockMoves','orders','reservations','quotes']);if(wantTicket)postSaleModal(saleGroupId);
    }catch(err){console.error(err);form.dataset.submitting='';const submitBtn=form.querySelector('.sale-submit');if(submitBtn){submitBtn.disabled=false;submitBtn.textContent='✓ Confirmar venta';}toast(errMsg(err,'No se pudo registrar la venta.'),'error');}
  };
  // En móvil/Safari ejecutamos la misma función de guardado directamente.
  // Así no dependemos de requestSubmit ni de la validación nativa del navegador.
  const saleFormEl=$('#saleForm');
  if(saleFormEl){
    // Guardamos la función en window para que el botón siga funcionando aunque
    // otro script/extensión del navegador genere un error de eventos.
    // Exponemos un único punto de entrada para confirmar. Esto evita que
    // validaciones nativas, listeners de extensiones o eventos duplicados
    // dejen el botón sin acción en Safari/Chrome móvil.
    window.__ineoConfirmSale = (ev) => submitSale(ev || { preventDefault(){} });
    saleFormEl.onsubmit = (ev) => window.__ineoConfirmSale(ev);
    const saleSubmit=saleFormEl.querySelector('.sale-submit');
    if(saleSubmit){
      saleSubmit.type='button';
      saleSubmit.onclick=(ev)=>{ev.preventDefault();ev.stopPropagation();if(!saleFormEl.dataset.submitting)submitSale({preventDefault(){},currentTarget:saleFormEl});};
    }
  }
}

// Fallback global para Confirmar venta: no depende del submit nativo ni de
// listeners creados antes/después del modal.
function __ineoHandleConfirmPointer(e){
  const btn = e.target?.closest?.('[data-confirm-sale]');
  if(!btn) return;
  const form = btn.closest('#saleForm');
  if(!form || form.dataset.submitting) return;
  e.preventDefault();
  e.stopPropagation();
  if(typeof window.__ineoConfirmSale === 'function') window.__ineoConfirmSale(e);
}
// Captura en fase temprana para mouse, touch y pointer. El onclick del botón
// queda además como último respaldo.
document.addEventListener('click', __ineoHandleConfirmPointer, true);

/* ---------- Gastos y publicidad (v44) ----------
   Los egresos que cargás a mano en Caja tienen una categoría (Publicidad, Alquiler, Sueldos…). Todos se descuentan de la ganancia,
   salvo "Retiro". Las compras, devoluciones, cobros, préstamos y gastos de envío de cada venta NO cuentan acá: ya están en el costo de la mercadería. */
const EXPENSE_CATS = { publicidad: "Publicidad", alquiler: "Alquiler", sueldos: "Sueldos", servicios: "Servicios e impuestos", envios: "Envíos y logística", comisiones: "Comisiones y packaging", otros: "Otros gastos", retiro: "Retiro / no es un gasto" };
const CASH_SYSTEM_CONCEPTS = new Set(["Compra", "Venta", "Anulación de venta", "Devolución", "Pago de préstamo", "Préstamo recibido", "Cobro de deuda", "Gastos de venta", "Seña de reserva", "Devolución de seña"]);
const isManualCash = (x) => !(x.reference || x.saleGroupId || x.purchaseGroupId || x.debtId || x.loanId || x.saleExpense || CASH_SYSTEM_CONCEPTS.has(String(x.concept || "").trim()));
// Categoría de un egreso: la elegida; si es un movimiento viejo sin categoría, se deduce del concepto ("Publicidad Instagram" → Publicidad).
function cashCategory(x) {
  if (x.category && EXPENSE_CATS[x.category]) return x.category;
  const c = String(x.concept || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/publicidad|pauta|anuncio|\bads\b|facebook|instagram|google|tiktok|influenc|campan|promocion|meta\b/.test(c)) return "publicidad";
  if (/alquiler|renta\b/.test(c)) return "alquiler";
  if (/sueldo|salario|empleado|jornal/.test(c)) return "sueldos";
  if (/\bluz\b|internet|\bagua\b|\bgas\b|impuesto|afip|monotributo|contador|servicio/.test(c)) return "servicios";
  if (/envio|correo|\bmoto\b|flete|andreani|logistic/.test(c)) return "envios";
  return "otros";
}
const isOperatingExpense = (x) => x.type === "egreso" && x.status !== "anulado" && isManualCash(x) && cashCategory(x) !== "retiro";
const isAdSpend = (x) => isOperatingExpense(x) && cashCategory(x) === "publicidad";
const cashDay = (x) => String(x.date || dateFmt(x.createdAt)).slice(0, 10);
// Gastos entre dos fechas (inclusive), con el total y el desglose por categoría.
function expenseSummary(start, end) {
  const byCat = {}; let total = 0;
  state.cash.filter(x => isOperatingExpense(x) && cashDay(x) >= start && cashDay(x) <= end).forEach(x => { const c = cashCategory(x), v = Number(x.amount) || 0; byCat[c] = (byCat[c] || 0) + v; total += v; });
  return { total, byCat, ad: byCat.publicidad || 0, other: total - (byCat.publicidad || 0) };
}
const monthRange = (key) => { const [y, m] = key.split("-").map(Number); return [`${key}-01`, `${key}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`]; };
const CAT_LABEL = { publicidad: "Publicidad", alquiler: "Alquiler", sueldos: "Sueldos", servicios: "Servicios", envios: "Envíos", comisiones: "Comisiones", otros: "Otros", retiro: "Retiro" };

// Movimiento de caja: nuevo (sin argumento) o edición de uno cargado a mano.
function cashForm(m) {
  m = m && m.id && m.type ? m : null;
  const edit = !!m, cat0 = m ? cashCategory(m) : (state.lastCashCat || "publicidad"), type0 = m ? m.type : "ingreso";
  openModal(`<h2>${edit ? "Editar movimiento" : "Movimiento de caja"}</h2><div class="modal-sub">${edit ? "Corregí el monto, la categoría o el concepto. Los egresos con categoría se descuentan de la ganancia." : "Para ingresos o egresos que no vienen de una venta, compra o cobro."}</div><form id="cashForm"><div class="form-grid"><div class="field"><label for="cashType">Tipo</label><select class="select" id="cashType" name="type"><option value="ingreso" ${type0 === "ingreso" ? "selected" : ""}>Ingreso</option><option value="egreso" ${type0 === "egreso" ? "selected" : ""}>Egreso</option></select></div>
    <div class="field"><label for="cashAmount">Monto *</label><input class="input" id="cashAmount" name="amount" type="number" inputmode="decimal" min="0.01" step="0.01" required value="${m ? Number(m.amount) : ""}"></div>
    <div class="field full ${type0 === "egreso" ? "" : "hidden"}" id="cashCatField"><label for="cashCategory">Categoría del gasto</label><select class="select" id="cashCategory" name="category">${Object.entries(EXPENSE_CATS).map(([k, n]) => `<option value="${k}" ${k === cat0 ? "selected" : ""}>${n}</option>`).join("")}</select><small class="field-help" id="cashCatHelp"></small></div>
    <div class="field full"><label for="cashConcept">Concepto *</label><input class="input" id="cashConcept" name="concept" required placeholder="Ej. Publicidad Instagram, alquiler del local…" value="${esc(m?.concept || "")}"></div>
    <div class="field"><label for="cashPayment">Medio</label><select class="select" id="cashPayment" name="payment">${["Efectivo", "Transferencia", "Tarjeta", "Mercado Pago"].map(p => `<option ${m?.payment === p ? "selected" : ""}>${p}</option>`).join("")}</select></div><div class="field"><label for="cashDate">Fecha</label><input class="input" id="cashDate" name="date" type="date" value="${esc(m ? cashDay(m) : today())}"></div></div>
    <div class="modal-actions">${edit ? '<button type="button" class="btn" id="cashVoid" style="margin-right:auto">Anular movimiento</button>' : ""}<button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">${edit ? "Guardar cambios" : "Guardar movimiento"}</button></div></form>`);
  const typeEl = $("#cashType"), catEl = $("#cashCategory"), conceptEl = $("#cashConcept");
  const help = () => { $("#cashCatField").classList.toggle("hidden", typeEl.value !== "egreso"); $("#cashCatHelp").textContent = catEl.value === "retiro" ? "No se descuenta de la ganancia del mes." : "Se descuenta de la ganancia del mes y suma al informe de gastos."; };
  let autoConcept = !edit || !conceptEl.value.trim() ? true : conceptEl.value === CAT_LABEL[cat0]; // el concepto se completa solo con la categoría mientras no lo cambies
  if (!edit && typeEl.value === "egreso" && !conceptEl.value) conceptEl.value = CAT_LABEL[catEl.value];
  typeEl.onchange = () => { help(); if (!edit && typeEl.value === "egreso" && autoConcept) conceptEl.value = CAT_LABEL[catEl.value]; };
  catEl.onchange = () => { help(); if (autoConcept) conceptEl.value = CAT_LABEL[catEl.value]; };
  conceptEl.addEventListener("input", () => { autoConcept = false; });
  help();
  if (edit) $("#cashVoid").onclick = async () => {
    if (!(await askConfirm({ title: "¿Anular este movimiento?", message: "Deja de contar en la caja y en los gastos. No se puede deshacer.", confirmText: "Anular", danger: true }))) return;
    if (!ensureOnline()) return;
    try { await updateDocData("movimientosCaja", m.id, { status: "anulado" }); toast("Movimiento anulado", "success"); closeModal(); await loadAll(true, ["cash"]); } catch (err) { console.error(err); toast(errMsg(err, "No se pudo anular el movimiento."), "error"); }
  };
  $("#cashForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), amount = Number(f.get("amount")), concept = String(f.get("concept") || "").trim(), type = f.get("type");
    if (!(amount > 0)) return toast("Ingresá un monto mayor a cero.", "error");
    if (!concept) return toast("Escribí el concepto del movimiento.", "error");
    const data = { type, amount, concept, payment: f.get("payment"), date: f.get("date") || today(), category: type === "egreso" ? (EXPENSE_CATS[f.get("category")] ? f.get("category") : "otros") : "" };
    const release = lockForm(e.target); if (!release) return;
    try {
      if (edit) await updateDocData("movimientosCaja", m.id, data); else await addDocData("movimientosCaja", data);
      if (type === "egreso") state.lastCashCat = data.category;
      toast(edit ? "Movimiento actualizado" : "Movimiento guardado", "success"); closeModal(); await loadAll(true, ["cash"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo guardar el movimiento."), "error"); }
    finally { release(); }
  };
}
document.addEventListener("click", e => {
  const ed = e.target.closest("[data-edit-cash]"); if (ed) { const m = state.cash.find(x => x.id === ed.dataset.editCash); if (m) cashForm(m); return; }
  const f = e.target.closest("[data-cash-filter]"); if (f) { state.cashFilter = f.dataset.cashFilter; render(); }
});
function debtForm() {
  const clients = state.clients.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  if (!clients) { toast("Primero agregá un cliente para poder registrar una deuda."); return; }
  openModal(`<h2>Agregar deuda</h2><div class="modal-sub">Registra un saldo que un cliente te debe, sin pasar por una venta.</div><form id="debtForm"><div class="form-grid"><div class="field full"><label for="debtClient">Cliente *</label><select class="select" id="debtClient" name="clientId" required>${clients}</select></div>
    <div class="field"><label for="debtAmount">Monto *</label><input class="input" id="debtAmount" name="amount" type="number" inputmode="decimal" min="0.01" step="0.01" required></div><div class="field"><label for="debtDate">Fecha</label><input class="input" id="debtDate" name="date" type="date" value="${today()}"></div><div class="field"><label for="debtDue">Vence el</label><input class="input" id="debtDue" name="dueDate" type="date"></div><div class="field"><label for="debtDetail">Detalle</label><input class="input" id="debtDetail" name="detail" placeholder="Opcional"></div></div>
    <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Guardar deuda</button></div></form>`);
  $("#debtForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), c = state.clients.find(x => x.id === f.get("clientId")), amount = Number(f.get("amount"));
    if (!c) return toast("Elegí un cliente.", "error");
    if (!(amount > 0)) return toast("Ingresá un monto mayor a cero.", "error");
    const release = lockForm(e.target); if (!release) return;
    try {
      await addDocData("deudas", { clientId: c.id, clientName: c.name, amount, status: "pendiente", date: f.get("date") || today(), detail: f.get("detail"), dueDate: f.get("dueDate") || "" });
      toast("Deuda agregada", "success"); closeModal(); await loadAll(true, ["debts"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo guardar la deuda."), "error"); }
    finally { release(); }
  };
}

async function payDebt(d) {
  if (!d || d.status === "pagada" || d.status === "anulada") return;
  openModal(`<h2>Cobrar deuda</h2><div class="modal-sub">${esc(d.clientName || "Cliente")} · saldo actual ${money(d.amount)}</div><form id="payDebtForm"><div class="field"><label for="payDebtAmount">Monto a cobrar</label><input class="input" id="payDebtAmount" name="amount" type="number" inputmode="decimal" min="0.01" max="${Number(d.amount) || 0}" step="0.01" value="${payDebtDefault(d)}" required></div><div class="field" style="margin-top:12px"><label for="payDebtMethod">Medio de pago</label><select class="select" id="payDebtMethod" name="payment"><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option><option>Mercado Pago</option><option>Otro</option></select></div><div class="notice" style="margin-top:12px">Podés cobrar todo o solo una parte. El saldo restante queda pendiente.</div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Registrar cobro</button></div></form>`);
  $("#payDebtForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), requested = Math.max(0, Number(f.get("amount")) || 0), payment = f.get("payment");
    if (!requested) return toast("Ingresá un monto mayor a cero.", "error");
    const release = lockForm(e.target); if (!release) return;
    try {
      let remainingAfter = 0;
      // Deuda y movimiento de caja se guardan juntos o no se guarda ninguno. El saldo se lee de nuevo desde Firebase.
      await runTransaction(db, async tx => {
        const ref = doc(db, "deudas", d.id), snap = await tx.get(ref);
        if (!snap.exists()) throw new Error("Esta deuda ya no existe. Actualizá los datos.");
        const cur = snap.data();
        if (cur.status === "pagada" || cur.status === "anulada") throw new Error("Esta deuda ya fue cobrada o anulada. Actualizá los datos para ver su estado actual.");
        const balance = Number(cur.amount) || 0, amount = Math.min(balance, requested);
        if (!(amount > 0)) throw new Error("La deuda no tiene saldo pendiente.");
        const remaining = Math.max(0, balance - amount); remainingAfter = remaining;
        tx.update(ref, { amount: remaining, originalAmount: Number(cur.originalAmount ?? cur.amount ?? 0), paidAmount: Number(cur.paidAmount || 0) + amount, status: remaining <= 0 ? "pagada" : "pendiente", paidAt: remaining <= 0 ? serverTimestamp() : null, ...applyInstallments(cur, amount), updatedAt: serverTimestamp() });
        tx.set(doc(collection(db, "movimientosCaja")), { type: "ingreso", amount, concept: "Cobro de deuda", reference: d.clientName, payment, date: today(), debtId: d.id, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      });
      toast(remainingAfter ? "Cobro registrado" : "Deuda cobrada", "success"); closeModal(); await loadAll(true, ["debts", "cash"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo registrar el cobro."), "error"); }
    finally { release(); }
  };
}


async function bulkDeleteProducts() {
  const ids = [...state.selectedProducts];
  if (!ids.length) return;
  const products = state.products.filter(p => ids.includes(p.id));
  const variantCount = products.reduce((n, p) => n + (p.variants?.length || 0), 0);
  const ok = await askConfirm({
    title: `¿Borrar ${ids.length} producto${ids.length === 1 ? "" : "s"}?`,
    message: `${variantCount ? `Incluye ${variantCount} variantes. ` : ""}El historial de ventas y compras se conserva, pero los productos no se pueden recuperar. Si no tenés un respaldo reciente, exportalo antes.`,
    confirmText: "Borrar productos", danger: true
  });
  if (!ok) return;
  const release = lockOp("bulk-delete"); if (!release) return;
  try {
    for (let i = 0; i < ids.length; i += 200) { // Firestore admite hasta 500 operaciones por lote (acá son 2 por producto: producto y foto)
      const batch = writeBatch(db);
      ids.slice(i, i + 200).forEach(id => { batch.delete(doc(db, "productos", id)); batch.delete(doc(db, "imagenesProducto", id)); });
      await batch.commit();
    }
    state.selectedProducts.clear();
    toast(`${ids.length} producto${ids.length === 1 ? "" : "s"} eliminado${ids.length === 1 ? "" : "s"}`, "success");
    await loadAll(true, ["products"]);
  } catch (err) {
    console.error(err);
    toast(errMsg(err, "No se pudieron borrar los productos seleccionados."), "error");
  } finally { release(); }
}

function saleLineNet(s){return Math.max(0,Number(s.total||0)-Number(s.returnedAmount||0));}
let _groupCache={src:null,val:null},_activeCache={src:null,val:null};
// Se calcula una sola vez por carga de datos (antes se recalculaba en cada fila/tarjeta).
function groupSales() { if(_groupCache.src!==state.sales)_groupCache={src:state.sales,val:buildSaleGroups()}; return _groupCache.val; }
function buildSaleGroups() {
  const groups=new Map();
  state.sales.forEach(s=>{const gid=s.saleGroupId||s.id;if(!groups.has(gid))groups.set(gid,{id:gid,lines:[],date:s.date||dateFmt(s.createdAt),clientId:s.clientId||'',payment:s.payment||'—',status:s.status||'activa',saleTotal:Number(s.saleTotal??s.total??0),paidAmount:Number(s.paidAmount??s.total??0),notes:s.notes||'',saleType:s.saleType||'',saleFxRate:Number(s.saleFxRate||0),currency:s.currency==='USD'?'USD':'ARS',saleTotalUsd:Number(s.saleTotalUsd||0),paidAmountUsd:Number(s.paidAmountUsd||0),shippingCost:Number(s.shippingCost||0),otherCost:Number(s.otherCost||0),shippingCharged:Number(s.shippingCharged||0),channel:s.channel||'',payments:Array.isArray(s.payments)&&s.payments.length?s.payments:null,deliveryType:s.deliveryType||''});const g=groups.get(gid);g.lines.push(s);if(s.status==='anulada')g.status='anulada';g.saleTotal=Math.max(g.saleTotal,Number(s.saleTotal??0));g.paidAmount=Math.max(g.paidAmount,Number(s.paidAmount??s.total??0));g.shippingCost=Math.max(g.shippingCost,Number(s.shippingCost||0));g.otherCost=Math.max(g.otherCost,Number(s.otherCost||0));g.shippingCharged=Math.max(g.shippingCharged,Number(s.shippingCharged||0));});
  return [...groups.values()].map(g=>{g.returnedTotal=g.lines.reduce((n,x)=>n+Number(x.returnedAmount||0),0);g.netTotal=g.lines.reduce((n,x)=>n+saleLineNet(x),0);g.returnedQty=g.lines.reduce((n,x)=>n+Number(x.returnedQty||0),0);g.expenseTotal=g.shippingCost+g.otherCost;g.netExpense=g.expenseTotal-g.shippingCharged;return g;}).sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.id).localeCompare(String(a.id)));
}
function saleClientName(g) { return state.clients.find(c => c.id === g.clientId)?.name || (g.clientId ? "Cliente eliminado" : "Consumidor final"); }
function saleCode(g) { return String(g.lines?.[0]?.saleNumber || String(g.id).replace('sale_','').slice(-6)).padStart(4,'0'); }
function activeSales() { if(_activeCache.src!==state.sales)_activeCache={src:state.sales,val:state.sales.filter(s => s.status !== "anulada")}; return _activeCache.val; }
function salesRevenue() { return activeSales().reduce((sum,s)=>sum+saleLineNet(s),0); }
function salesCost() {
  const productCost=activeSales().reduce((sum,s)=>sum+Number(s.costAtSale ?? s.cost ?? 0)*Math.max(0,Number(s.qty||0)-Number(s.returnedQty||0)),0);
  return productCost+groupSales().filter(g=>g.status!=='anulada').reduce((sum,g)=>sum+g.netExpense,0);
}
function debts() {
  const pending=state.debts.filter(d=>d.status!=='pagada'&&d.status!=='anulada');
  const paid=state.debts.filter(d=>d.status==='pagada');
  const row=d=>`<tr><td>${esc(d.date||dateFmt(d.createdAt))}</td><td><strong>${esc(d.clientName||"—")}</strong></td><td>${esc(d.detail||"—")}</td><td>${money(d.status==='pagada'?(d.originalAmount??d.paidAmount??d.amount):d.amount)}</td><td><span class="badge">${d.status==='pagada'?'Pagada':d.status==='anulada'?'Anulada':'Pendiente'}</span></td><td class="actions">${d.status!=='pagada'&&d.status!=='anulada'?`<button class="btn dark" data-pay-debt="${d.id}">Cobrar</button>`:""}</td></tr>`;
  return `${pageHeader("Fiados / Deudas", "Las deudas pendientes aparecen acá; las cobradas quedan guardadas en el historial.", "+ Nueva deuda")}<div class="grid stats"><div class="card stat-card"><div class="stat-head"><span>Total pendiente</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-cash"/></svg></span></div><div class="stat-value">${money(pending.reduce((s,d)=>s+Number(d.amount||0),0))}</div><div class="stat-foot">Saldo de todas las cuentas</div></div><div class="card stat-card"><div class="stat-head"><span>Deudas pendientes</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-hash"/></svg></span></div><div class="stat-value">${pending.length}</div><div class="stat-foot">Cuentas abiertas</div></div></div><div class="section-head"><h3>Deudas pendientes</h3><button type="button" class="btn" id="togglePaidDebts">Deudas anteriores (${paid.length})</button></div><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Cliente</th><th>Detalle</th><th>Saldo</th><th>Estado</th><th></th></tr></thead><tbody>${pending.length?pending.map(row).join(''):`<tr><td colspan="6" class="empty">No hay deudas pendientes.</td></tr>`}</tbody></table></div><div id="paidDebtsPanel" class="history-archive hidden"><h3>Deudas anteriores · pagadas</h3><p class="muted">Se conservan los registros para consultar el historial.</p><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Cliente</th><th>Detalle</th><th>Monto registrado</th><th>Estado</th><th></th></tr></thead><tbody>${paid.length?paid.map(row).join(''):`<tr><td colspan="6" class="empty">Todavía no hay deudas pagadas.</td></tr>`}</tbody></table></div></div>`;
}
// ---- Resultado de una venta frente al dólar (v40) ----
function saleLineFxCell(s) {
  const L = saleLineFx(s);
  if (!L.has) return '<span class="muted">—</span>';
  const ch = L.buyRate > 0 ? (L.rate / L.buyRate - 1) * 100 : null;
  return `${L.buyRate > 0 ? fxMoney(L.buyRate) + " → " : ""}${fxMoney(L.rate)}<div class="muted">${usd(Number(s.costUsdAtSale))} c/u${ch !== null ? ` · ${pctFmt(ch)}` : ""}${L.buyDate ? ` · compra ${esc(dayLabel(L.buyDate))}` : ""}</div>`;
}
function saleGroupUsdProfit(g) {
  if (g.status === "anulada") return null;
  const L = g.lines.map(saleLineFx).filter(x => x.q > 0 && x.revenue > 0);
  if (!L.length || L.some(x => !x.has)) return null;
  return L.reduce((n, x) => n + x.revenue / x.rate - x.costUsd, 0);
}

function saleDetail(gid) {
  const g=groupSales().find(x=>x.id===gid); if(!g)return;
  const client=state.clients.find(c=>c.id===g.clientId), returned=g.lines.reduce((s,x)=>s+Number(x.returnedQty||0),0);
  openModal(`<div class="sale-detail"><div class="sale-detail-head"><div><div class="eyebrow">VENTA</div><h2>#${esc(saleCode(g))}</h2><div class="muted">${esc(g.date)} · ${esc(saleClientName(g))}</div></div><span><span class="badge ${g.saleType==='mayorista'?'wholesale':''}">${esc(saleTypeLabel(g.saleType))}</span>${g.currency==='USD'?' <span class="badge usd">USD</span>':''} <span class="badge ${g.status==='anulada'?'low':''}">${g.status==='anulada'?'Anulada':'Activa'}</span></span></div><div class="table-wrap"><table class="table"><thead><tr><th>Producto</th><th>Variante</th><th>Cant.</th><th>Precio</th><th>Costo histórico</th>${g.lines.some(l=>saleLineFx(l).has)?'<th>Dólar compra → venta</th>':''}<th>Total</th><th></th></tr></thead><tbody>${g.lines.map(s=>{const available=Number(s.qty||0)-Number(s.returnedQty||0);return `<tr><td><strong>${esc(s.productName)}</strong></td><td>${esc(s.variantName||'—')}</td><td>${s.qty}${s.returnedQty?` <span class="muted">(${s.returnedQty} dev.)</span>`:''}</td><td>${money(s.unitPrice)}</td><td>${money(s.costAtSale ?? s.cost ?? 0)}</td>${g.lines.some(l=>saleLineFx(l).has)?`<td>${saleLineFxCell(s)}</td>`:''}<td><strong>${money(s.total)}</strong></td><td>${g.status!=='anulada'&&available>0?`<button class="btn" data-return-sale="${s.id}">Devolver</button>`:''}</td></tr>`}).join('')}</tbody></table></div><div class="sale-detail-summary"><div><span>Total neto</span><strong>${money(g.netTotal)}</strong></div><div><span>Pagado</span><strong>${money(g.paidAmount)}</strong></div><div><span>Medio de cobro</span><strong>${esc(paymentText(g))}</strong></div>${g.channel?`<div><span>Canal</span><strong>${esc(g.channel)}</strong></div>`:''}<div><span>Pendiente</span><strong>${money(Math.max(0,g.saleTotal-g.paidAmount))}</strong></div>${g.shippingCharged>0?`<div><span>Envío cobrado al cliente</span><strong>${money(g.shippingCharged)}</strong></div>`:''}<div><span>Gastos</span><strong>${money(g.expenseTotal)}</strong></div><div><span>Ganancia estimada</span><strong>${money(g.status==='anulada'?0:g.netTotal-g.lines.reduce((n,x)=>n+Number(x.costAtSale??x.cost??0)*Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0)-g.netExpense)}</strong></div>${(()=>{const p=saleGroupProfit(g),u=saleGroupUsdProfit(g);return (p.has?`<div class="${p.adjusted<0?'fx-bad':'fx-good'}"><span>Ganancia ajustada al dólar</span><strong>${money(p.adjusted)}</strong></div>`:'')+(u!==null?`<div><span>Ganancia en dólares</span><strong>${usd(u)}</strong></div>`:'');})()}${g.currency==='USD'?`<div><span>Cobrado en dólares</span><strong>${usd(g.saleTotalUsd)}</strong></div><div><span>Dólar de la venta</span><strong>${fxMoney(g.saleFxRate)}</strong></div>`:''}</div><div class="modal-actions"><button class="btn" data-close>Cerrar</button>${g.status!=='anulada'?`<button class="btn" data-edit-sale="${esc(g.id)}">Editar venta</button><button class="btn danger-action" data-void-sale="${esc(g.id)}">Anular venta</button>`:''}<button class="btn" data-v45-wa-sale="${esc(g.id)}">WhatsApp</button><button class="btn dark" data-print-sale="${esc(g.id)}">Imprimir comprobante</button></div></div>`);
}
function saleEditForm(gid){
  const g=groupSales().find(x=>x.id===gid); if(!g||g.status==='anulada') return;
  const clients=state.clients;
  openModal(`<div class="sale-edit-modal"><div class="eyebrow">EDITAR VENTA #${esc(saleCode(g))}</div><h2>Modificar operación</h2><div class="modal-sub">Los cambios actualizan stock, caja/deuda y rentabilidad de forma consistente.</div>${g.currency==='USD'?`<div class="notice">Esta venta se cobró en dólares (${usd(g.saleTotalUsd)} al dólar ${fxMoney(g.saleFxRate)}). Acá los montos se editan en pesos y los dólares se recalculan con ese dólar.</div>`:''}<form id="saleEditForm">
    <div class="form-grid"><div class="field"><label>Fecha</label><input class="input" name="date" type="date" value="${esc(g.date||today())}"></div><div class="field"><label>Cliente</label><select class="select" name="clientId"><option value="">Consumidor final</option>${clients.map(c=>`<option value="${c.id}" ${c.id===g.clientId?'selected':''}>${esc(c.name)}${c.phone?` · ${esc(c.phone)}`:''}</option>`).join('')}</select></div><div class="field"><label>Medio de pago</label><select class="select" name="payment">${['Efectivo','Transferencia','Tarjeta','Mercado Pago','Otro','Fiado'].map(x=>`<option ${x===g.payment?'selected':''}>${x}</option>`).join('')}</select></div><div class="field"><label>Tipo de venta</label><select class="select" name="saleType">${g.saleType?'':'<option value="" selected>Sin clasificar</option>'}<option value="minorista" ${g.saleType==='minorista'?'selected':''}>Minorista</option><option value="mayorista" ${g.saleType==='mayorista'?'selected':''}>Mayorista</option></select></div><div class="field"><label>Dólar de la venta</label><input class="input" name="fxRate" type="number" min="0" step="0.01" value="${Number(g.saleFxRate||0)||''}"></div><div class="field"><label>Pago recibido</label><input class="input" name="paidAmount" type="number" min="0" step="0.01" value="${Number(g.paidAmount||0)}"></div><div class="field"><label>Envío cobrado al cliente</label><input class="input" name="shippingCharged" type="number" min="0" step="0.01" value="${Number(g.shippingCharged||0)}"></div><div class="field"><label>Costo de envío</label><input class="input" name="shippingCost" type="number" min="0" step="0.01" value="${Number(g.shippingCost||0)}"></div><div class="field"><label>+ Otros gastos</label><input class="input" name="otherCost" type="number" min="0" step="0.01" value="${Number(g.otherCost||0)}"></div><div class="field full"><label>Notas</label><textarea class="textarea" name="notes" rows="2">${esc(g.notes||'')}</textarea></div><div class="field"><label>Canal de venta</label><select class="select" name="channel"><option value="">Sin especificar</option>${CHANNELS.map(c=>`<option ${c===g.channel?'selected':''}>${c}</option>`).join('')}</select></div><div class="field full"><label class="check-row"><input type="checkbox" id="editSplitOn"> Cobro dividido en varios medios</label><div class="split-box hidden" id="editSplitBox"></div></div></div>
    <div class="sale-edit-lines"><div class="section-head"><div><strong>Productos</strong><div class="muted">Podés cambiar cantidad y precio. No se permite bajar una cantidad por debajo de lo ya devuelto.</div></div></div><div class="table-wrap"><table class="table sale-edit-table"><thead><tr><th>Producto</th><th>Variante</th><th>Cantidad</th><th>Precio unit.</th><th>Total</th></tr></thead><tbody>${g.lines.map((x,i)=>`<tr><td><strong>${esc(x.productName)}</strong><input type="hidden" name="lineId" value="${esc(x.id)}"></td><td>${esc(x.variantName||'—')}</td><td><input class="input" name="qty_${x.id}" type="number" min="${Number(x.returnedQty||0)}" step="1" value="${Number(x.qty||0)}"></td><td><input class="input" name="price_${x.id}" type="number" min="0" step="0.01" value="${Number(x.unitPrice||0)}"></td><td class="edit-line-total" data-line-total="${x.id}">${money(Number(x.qty||0)*Number(x.unitPrice||0))}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="sale-edit-live"><span>Total venta</span><strong id="saleEditTotal">${money(g.saleTotal)}</strong><small id="saleEditExpenses">Gastos: ${money(g.expenseTotal)}</small></div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">✓ Guardar cambios</button></div></form></div>`);
  const form=$('#saleEditForm');editSplitInit(g,form);
  const refresh=()=>{let sub=0;g.lines.forEach(x=>{const q=Math.max(0,Number(form.elements[`qty_${x.id}`]?.value)||0),p=Math.max(0,Number(form.elements[`price_${x.id}`]?.value)||0);sub+=q*p;const cell=document.querySelector(`[data-line-total="${CSS.escape(x.id)}"]`);if(cell)cell.textContent=money(q*p);});document.querySelector('#saleEditTotal').textContent=money(sub+(Number(form.elements.shippingCharged?.value)||0));document.querySelector('#saleEditExpenses').textContent=`Gastos: ${money((Number(form.elements.shippingCost.value)||0)+(Number(form.elements.otherCost.value)||0))}`;};
  form.addEventListener('input',e=>{if(e.target.name?.startsWith('qty_')||e.target.name?.startsWith('price_')||e.target.name==='shippingCost'||e.target.name==='shippingCharged'||e.target.name==='otherCost')refresh();});
  form.onsubmit=async e=>{e.preventDefault();const f=new FormData(form);editSplitApply(form,f);const release=lockForm(form);if(!release)return;try{await updateSaleOperation(g,f);toast('Venta actualizada','success');closeModal();await loadAll(true,['sales','products','debts','cash','stockMoves']);}catch(err){console.error(err);toast(errMsg(err,'No se pudo actualizar la venta.'),'error');}finally{release();}};
}

async function updateSaleOperation(g,f){
  const lines=g.lines.map(x=>{const qty=Math.max(Number(x.returnedQty||0),Math.floor(Number(f.get(`qty_${x.id}`))||0)),price=Math.max(0,Number(f.get(`price_${x.id}`))||0);return {...x,newQty:qty,newPrice:price};});
  const saleSubtotal=lines.reduce((n,x)=>n+x.newQty*x.newPrice,0),oldSubtotal=g.lines.reduce((n,x)=>n+Number(x.qty||0)*Number(x.unitPrice||0),0);
  const shipCharged=Math.max(0,Number(f.get('shippingCharged'))||0); // envío que pagó el cliente: se suma a lo que debe abonar
  const oldDiscount=Math.max(0,oldSubtotal-(Number(g.saleTotal||oldSubtotal)-Number(g.shippingCharged||0))),discount=Math.min(saleSubtotal,oldDiscount),saleTotal=Math.max(0,saleSubtotal-discount)+shipCharged;
  if(saleSubtotal<0)throw new Error('Total inválido');
  const paid=Math.min(saleTotal,Math.max(0,Number(f.get('paidAmount'))||0)),pending=Math.max(0,saleTotal-paid),clientId=f.get('clientId')||'';
  if(pending>0&&!clientId)throw new Error('Para dejar saldo pendiente tenés que seleccionar un cliente');
  const shipping=Math.max(0,Number(f.get('shippingCost'))||0),other=Math.max(0,Number(f.get('otherCost'))||0),payment=f.get('payment');
  const splitRaw=f.get('splitJson'),split=splitRaw&&splitRaw!=='null'?JSON.parse(splitRaw):null,prior=Math.max(0,Number(g.lines[0]?.priorPaid)||0),payList=split&&split.length?split:[{method:payment,amount:Math.max(0,paid-prior)}];
  await runTransaction(db,async tx=>{
    const productIds=[...new Set(lines.map(x=>x.productId))],prepared=[];
    for(const id of productIds){const ref=doc(db,'productos',id),snap=await tx.get(ref);if(!snap.exists())throw new Error(`No existe el producto de la venta: ${id}`);prepared.push({ref,current:normalizeProduct({id:snap.id,...snap.data()})});}
    for(const group of prepared){let variants=group.current.variants.map(v=>({...v})),simpleStock=group.current.stock;for(const line of lines.filter(x=>x.productId===group.ref.id)){const delta=line.newQty-Number(line.qty||0);if(!delta)continue;const cv=variants.find(v=>v.id===line.variantId);if(line.variantId&&!cv)throw new Error(`No se encontró la variante ${line.variantName||line.variantId} de ${line.productName}`);if(cv){const before=Number(cv.stock||0),after=before-delta;if(after<0)throw new Error(`Stock insuficiente para ${line.productName}. Disponible: ${before}`);cv.stock=after;const mr=doc(collection(db,'movimientosStock'));tx.set(mr,{actor:'Administrador',productId:group.ref.id,productName:line.productName,variantId:line.variantId||'',variantName:line.variantName||'',type:delta>0?'salida':'entrada',qty:Math.abs(delta),reason:'Edición de venta',date:f.get('date'),beforeStock:before,afterStock:after,saleGroupId:g.id,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}else{const before=Number(simpleStock||0),after=before-delta;if(after<0)throw new Error(`Stock insuficiente para ${line.productName}. Disponible: ${before}`);simpleStock=after;const mr=doc(collection(db,'movimientosStock'));tx.set(mr,{actor:'Administrador',productId:group.ref.id,productName:line.productName,type:delta>0?'salida':'entrada',qty:Math.abs(delta),reason:'Edición de venta',date:f.get('date'),beforeStock:before,afterStock:after,saleGroupId:g.id,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}}
      tx.update(group.ref,group.current.variants.length?{variants,stock:variants.reduce((n,v)=>n+Number(v.stock||0),0),updatedAt:serverTimestamp()}:{stock:simpleStock,updatedAt:serverTimestamp()});
    }
    for(const line of lines){const gross=line.newQty*line.newPrice;const discountAllocated=0;tx.update(doc(db,'ventas',line.id),{qty:line.newQty,unitPrice:line.newPrice,grossTotal:gross,discountAllocated:saleSubtotal?discount*(gross/saleSubtotal):0,total:Math.max(0,gross-(saleSubtotal?discount*(gross/saleSubtotal):0)),subtotal:saleSubtotal,discount,saleTotal,paidAmount:paid,pendingAmount:pending,payment,clientId,date:f.get('date'),notes:f.get('notes'),shippingCost:shipping,shippingCharged:shipCharged,otherCost:other,expenseTotal:shipping+other,...(f.get('channel')!=null?{channel:f.get('channel')}:{}),...(splitRaw!=null?{payments:split&&split.length>1?split:null}:{}),saleType:f.get('saleType')==='mayorista'||f.get('saleType')==='minorista'?f.get('saleType'):(line.saleType||''),saleFxRate:Number(f.get('fxRate'))>0?Number(f.get('fxRate')):Number(line.saleFxRate||0),...(g.currency==='USD'&&(Number(f.get('fxRate'))>0||Number(g.saleFxRate)>0)?(()=>{const rt=Number(f.get('fxRate'))>0?Number(f.get('fxRate')):Number(g.saleFxRate);return {unitPriceUsd:r2(line.newPrice/rt),totalUsd:r2(Math.max(0,gross-(saleSubtotal?discount*(gross/saleSubtotal):0))/rt),saleTotalUsd:r2(saleTotal/rt),paidAmountUsd:r2(paid/rt)};})():{}),updatedAt:serverTimestamp()});}
    syncSaleIncome(tx,g,f.get('date'),payList);
    const expenseCash=state.cash.filter(x=>x.saleGroupId===g.id&&x.saleExpense===true&&x.status!=='anulado');const expense=shipping+other;if(expenseCash.length){tx.update(doc(db,'movimientosCaja',expenseCash[0].id),{type:'egreso',amount:expense,concept:'Gastos de venta',payment:'Efectivo',date:f.get('date'),saleGroupId:g.id,saleExpense:true,status:expense?'activo':'anulado',updatedAt:serverTimestamp()});}else if(expense>0){const cr=doc(collection(db,'movimientosCaja'));tx.set(cr,{type:'egreso',amount:expense,concept:'Gastos de venta',payment:'Efectivo',date:f.get('date'),saleGroupId:g.id,saleExpense:true,status:'activo',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}
    const debts=state.debts.filter(d=>d.saleId===g.id&&d.status!=='anulada');if(debts.length){tx.update(doc(db,'deudas',debts[0].id),{clientId,clientName:state.clients.find(c=>c.id===clientId)?.name||'',...(Math.abs(Number(debts[0].amount||0)-pending)>0.5?{installments:null}:{}),amount:pending,status:pending?'pendiente':'pagada',date:f.get('date'),detail:`Venta #${saleCode(g)}`,updatedAt:serverTimestamp()});for(const d of debts.slice(1))tx.update(doc(db,'deudas',d.id),{status:'anulada',updatedAt:serverTimestamp()});}else if(pending){const dr=doc(collection(db,'deudas'));tx.set(dr,{clientId,clientName:state.clients.find(c=>c.id===clientId)?.name||'',amount:pending,status:'pendiente',date:f.get('date'),saleId:g.id,detail:`Venta #${saleCode(g)}`,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}
  });
}

function salesHistory() {
  const groups=groupSales(), showFx=groups.some(g=>g.status!=='anulada'&&saleGroupProfit(g).has);
  const dates=groups.map(g=>String(g.date||'')).filter(Boolean).sort();
  return `${pageHeader("Historial de ventas", "Filtrá operaciones por cliente, fecha, monto, artículo y estado.")}<div class="history-filters card"><div class="history-search-row"><div class="field"><label>Buscar clientes, artículos o venta</label><input class="input" id="salesHistorySearch" placeholder="Nombre, producto o número…"></div><button type="button" class="btn" id="toggleSalesFiltersBtn" aria-expanded="false">Filtros</button></div><div class="history-filter-panel hidden" id="salesHistoryFilterPanel"><div class="history-filter-grid"><div class="field"><label>Estado</label><select class="select" id="salesHistoryStatus"><option value="">Todas</option><option value="activa">Activas</option><option value="anulada">Anuladas</option></select></div><div class="field"><label>Desde</label><input class="input" id="salesHistoryFrom" type="date"></div><div class="field"><label>Hasta</label><input class="input" id="salesHistoryTo" type="date"></div><div class="field"><label>Monto mínimo</label><input class="input" id="salesHistoryMin" type="number" min="0" placeholder="$ 0"></div><div class="field"><label>Monto máximo</label><input class="input" id="salesHistoryMax" type="number" min="0" placeholder="Sin límite"></div></div><div class="history-filter-actions"><button type="button" class="btn" id="clearSalesHistoryFilters">Limpiar filtros</button><button type="button" class="btn dark" id="exportSalesHistoryBtn">↓ Exportar CSV</button></div></div><div class="history-filter-status"><small class="muted" id="salesHistoryCount">${groups.length} ventas</small></div></div><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Venta</th><th>Cliente</th><th>Productos</th><th>Tipo</th><th>Pago</th><th>Total</th><th>Ganancia</th>${showFx?'<th>Ganancia vs dólar</th>':''}<th>Estado</th><th></th></tr></thead><tbody>${groups.length?groups.map(g=>{const search=`${g.id} ${saleCode(g)} ${saleClientName(g)} ${g.lines.map(x=>x.productName+' '+(x.variantName||'')).join(' ')} ${g.payment} ${saleTypeLabel(g.saleType)}`.toLowerCase();return `<tr data-sale-search="${esc(search)}" data-sale-status="${g.status}" data-sale-date="${esc(String(g.date||'').slice(0,10))}" data-sale-total="${Number(g.netTotal)||0}"><td>${esc(g.date)}</td><td><strong>#${esc(saleCode(g))}</strong></td><td>${esc(saleClientName(g))}</td><td>${g.lines.reduce((n,x)=>n+Number(x.qty||0),0)} u. · ${g.lines.length} línea${g.lines.length===1?'':'s'}</td><td><span class="badge ${g.saleType==='mayorista'?'wholesale':''}">${esc(saleTypeLabel(g.saleType))}</span></td><td><span class="badge">${esc(g.payment)}</span></td><td><strong>${money(g.netTotal)}</strong>${g.shippingCharged>0?`<div class="muted">+ envío ${money(g.shippingCharged)}</div>`:''}${g.currency==='USD'&&g.saleTotalUsd?`<div class="muted">${usd(g.saleTotalUsd)}</div>`:''}</td><td><strong>${money(saleGroupProfit(g).nominal)}</strong></td>${showFx?`<td>${(()=>{const p=saleGroupProfit(g);return p.has?`<strong class="fx-val ${p.adjusted<0?'bad':'good'}">${money(p.adjusted)}</strong>`:'<span class="muted">—</span>';})()}</td>`:''}<td><span class="badge ${g.status==='anulada'?'low':''}">${g.status==='anulada'?'Anulada':'Activa'}</span></td><td class="actions"><button class="btn" data-view-sale="${esc(g.id)}">Ver detalle</button></td></tr>`}).join(''):`<tr><td colspan="${showFx?11:10}" class="empty">No hay ventas.</td></tr>`}</tbody></table></div>`;
}
function loanForm() {
  openModal(`<h2>Registrar préstamo</h2><div class="notice" style="margin-bottom:12px">El dinero recibido aumenta la caja, pero no es una ganancia. La deuda queda registrada por separado.</div><form id="loanForm"><div class="form-grid"><div class="field full"><label for="loanLender">Entidad o persona que presta *</label><input class="input" id="loanLender" name="lender" placeholder="Banco, financiera, familiar…" required></div><div class="field"><label for="loanReceived">Dinero recibido *</label><input class="input" id="loanReceived" name="received" type="number" inputmode="decimal" min="1" step="0.01" required></div><div class="field"><label for="loanTotal">Total que vas a devolver *</label><input class="input" id="loanTotal" name="total" type="number" inputmode="decimal" min="1" step="0.01" required></div><div class="field"><label for="loanDate">Fecha</label><input class="input" id="loanDate" name="date" type="date" value="${today()}"></div><div class="field"><label for="loanInstallments">Cuotas (opcional)</label><input class="input" id="loanInstallments" name="installments" type="number" min="1" placeholder="Ej. 12"></div><div class="field full"><label for="loanDetail">Detalle</label><input class="input" id="loanDetail" name="detail" placeholder="Vencimientos, interés, etc."></div></div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Guardar préstamo</button></div></form>`);
  $("#loanForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), received = Number(f.get("received")), total = Number(f.get("total"));
    if (!(received > 0) || total < received) return toast("El total a devolver debe ser igual o mayor al dinero recibido.", "error");
    const release = lockForm(e.target); if (!release) return;
    try {
      // Préstamo e ingreso de caja en una sola operación atómica.
      const loanRef = doc(collection(db, "prestamos")), batch = writeBatch(db), date = f.get("date") || today();
      batch.set(loanRef, { lender: String(f.get("lender")).trim(), receivedAmount: received, totalAmount: total, balance: total, installments: Number(f.get("installments") || 0), date, detail: String(f.get("detail") || ""), status: "pendiente", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      batch.set(doc(collection(db, "movimientosCaja")), { type: "ingreso", amount: received, concept: "Préstamo recibido", reference: loanRef.id, payment: "Préstamo", date, loanId: loanRef.id, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      await batch.commit();
      toast("Préstamo registrado; la caja se actualizó.", "success"); closeModal(); await loadAll(true, ["loans", "cash"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo registrar el préstamo."), "error"); }
    finally { release(); }
  };
}
async function payLoan(id) {
  const loan = state.loans.find(x => x.id === id); if (!loan || loan.status === "pagado") return;
  openModal(`<h2>Pagar préstamo</h2><div class="modal-sub">${esc(loan.lender)} · saldo pendiente ${money(loan.balance)}</div><form id="payLoanForm"><div class="field"><label for="payLoanAmount">Monto a pagar *</label><input class="input" id="payLoanAmount" name="amount" type="number" inputmode="decimal" min="0.01" max="${Number(loan.balance) || 0}" step="0.01" value="${Number(loan.balance) || 0}" required></div><div class="field" style="margin-top:12px"><label for="payLoanDate">Fecha</label><input class="input" id="payLoanDate" name="date" type="date" value="${today()}"></div><div class="field" style="margin-top:12px"><label for="payLoanMethod">Medio de pago</label><select class="select" id="payLoanMethod" name="payment"><option>Efectivo</option><option>Transferencia</option><option>Mercado Pago</option><option>Débito automático</option><option>Otro</option></select></div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Registrar pago</button></div></form>`);
  $("#payLoanForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), amount = Number(f.get("amount"));
    if (!(amount > 0)) return toast("Revisá el monto del pago.", "error");
    const release = lockForm(e.target); if (!release) return;
    try {
      await runTransaction(db, async tx => {
        const ref = doc(db, "prestamos", loan.id), snap = await tx.get(ref);
        if (!snap.exists()) throw new Error("Este préstamo ya no existe. Actualizá los datos.");
        const cur = snap.data(), current = Number(cur.balance) || 0;
        if (cur.status === "pagado" || current <= 0) throw new Error("Este préstamo ya está pagado. Actualizá los datos.");
        if (amount > current) throw new Error(`El pago supera el saldo pendiente (${money(current)}).`);
        const balance = Math.max(0, current - amount);
        tx.update(ref, { balance, status: balance <= 0 ? "pagado" : "pendiente", updatedAt: serverTimestamp() });
        tx.set(doc(collection(db, "movimientosCaja")), { type: "egreso", amount, concept: "Pago de préstamo", reference: loan.lender, payment: f.get("payment"), date: f.get("date") || today(), loanId: loan.id, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      });
      toast("Pago registrado", "success"); closeModal(); await loadAll(true, ["loans", "cash"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo registrar el pago."), "error"); }
    finally { release(); }
  };
}
function loans(){const active=state.loans.filter(x=>x.status!=='anulado'&&x.status!=='pagado'),paid=state.loans.filter(x=>x.status==='pagado'),all=state.loans.filter(x=>x.status!=='anulado');const row=x=>`<tr><td>${esc(x.date||dateFmt(x.createdAt))}</td><td><strong>${esc(x.lender||'—')}</strong>${x.detail?`<div class="muted">${esc(x.detail)}</div>`:''}</td><td>${money(x.receivedAmount)}</td><td>${money(x.totalAmount)}</td><td><strong>${money(x.balance)}</strong></td><td><span class="badge">${x.status==='pagado'?'Pagado':'Pendiente'}</span></td><td>${x.status!=='pagado'?`<button class="btn" data-pay-loan="${x.id}">Pagar</button>`:'—'}</td></tr>`;return `${pageHeader('Préstamos','Los préstamos pendientes quedan activos; los cancelados se guardan en el historial.','+ Nuevo préstamo')}<div class="grid stats"><div class="card stat-card"><div class="muted">Total recibido</div><div class="kpi-big">${money(all.reduce((n,x)=>n+Number(x.receivedAmount||0),0))}</div></div><div class="card stat-card"><div class="muted">Deuda pendiente</div><div class="kpi-big">${money(active.reduce((n,x)=>n+Number(x.balance||0),0))}</div></div><div class="card stat-card"><div class="muted">Préstamos activos</div><div class="kpi-big">${active.length}</div></div></div><div class="notice" style="margin-bottom:16px">Importante: recibir un préstamo aumenta caja y deuda, pero no aumenta la ganancia. Los pagos reducen caja y deuda.</div><div class="section-head"><h3>Préstamos pendientes</h3><button type="button" class="btn" id="togglePaidLoans">Préstamos anteriores (${paid.length})</button></div><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Prestamista</th><th>Recibido</th><th>Total a devolver</th><th>Saldo pendiente</th><th>Estado</th><th></th></tr></thead><tbody>${active.length?active.map(row).join(''):`<tr><td colspan="7" class="empty">No hay préstamos pendientes.</td></tr>`}</tbody></table></div><div id="paidLoansPanel" class="history-archive hidden"><h3>Préstamos anteriores · pagados</h3><p class="muted">Se conservan el importe recibido, total y detalles del préstamo.</p><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Prestamista</th><th>Recibido</th><th>Total devuelto</th><th>Saldo</th><th>Estado</th><th></th></tr></thead><tbody>${paid.length?paid.map(row).join(''):`<tr><td colspan="7" class="empty">Todavía no hay préstamos pagados.</td></tr>`}</tbody></table></div></div>`;}

function cash() {
  const active = state.cash.filter(x => x.status !== "anulado");
  const income = active.filter(x => x.type === "ingreso").reduce((n, x) => n + Number(x.amount || 0), 0), out = active.filter(x => x.type === "egreso").reduce((n, x) => n + Number(x.amount || 0), 0);
  const cancelled = state.cash.filter(x => x.status === "anulado").length;
  const mk = today().slice(0, 7), [m0, m1] = monthRange(mk), exp = expenseSummary(m0, m1);
  const monthRevenue = activeSales().filter(sl => String(sl.date || "").slice(0, 7) === mk).reduce((n, sl) => n + saleLineNet(sl), 0);
  const [my, mm0] = mk.split("-").map(Number), monthLabel = new Date(my, mm0 - 1, 1).toLocaleDateString("es-AR", { month: "long", year: "numeric" }).replace(/^./, c => c.toUpperCase());
  const filter = state.cashFilter || "all";
  const match = { all: () => true, ingreso: x => x.type === "ingreso", egreso: x => x.type === "egreso", publicidad: x => isAdSpend(x), gastos: x => isOperatingExpense(x) }[filter] || (() => true);
  const rows = active.filter(match);
  const chip = (k, label, n) => `<button type="button" class="${filter === k ? "active" : ""}" data-cash-filter="${k}">${label} <b>${n}</b></button>`;
  const catBadge = (x) => { if (x.type !== "egreso" || !isManualCash(x)) return '<span class="muted">—</span>'; const c = cashCategory(x); return `<span class="badge ${c === "publicidad" ? "ad" : c === "retiro" ? "" : "exp"}">${esc(CAT_LABEL[c])}</span>`; };
  return `${pageHeader("Caja", "Ingresos, egresos y resultado.", "+ Movimiento")}<div class="grid stats"><div class="card stat-card"><div class="muted">Ingresos</div><div class="kpi-big">${money(income)}</div></div><div class="card stat-card"><div class="muted">Egresos</div><div class="kpi-big">${money(out)}</div></div><div class="card stat-card"><div class="muted">Saldo</div><div class="kpi-big">${money(income - out)}</div></div></div>
  <div class="card cash-month"><div class="cash-month-head"><div><strong>Gastos de ${esc(monthLabel)}</strong><small>Los egresos con categoría se descuentan de la ganancia del mes.</small></div><a href="#" data-view-go="reports" class="link">Ver informe de publicidad</a></div>
    <div class="cash-month-grid"><div><span>Publicidad</span><strong>${money(exp.ad)}</strong><small>${monthRevenue > 0 ? `${(exp.ad / monthRevenue * 100).toFixed(1).replace(".", ",")}% de las ventas del mes` : "sin ventas este mes"}</small></div><div><span>Otros gastos</span><strong>${money(exp.other)}</strong><small>${Object.entries(exp.byCat).filter(([k]) => k !== "publicidad").map(([k, v]) => `${CAT_LABEL[k]} ${money(v)}`).join(" · ") || "ninguno cargado"}</small></div><div><span>Gastos del mes</span><strong>${money(exp.total)}</strong><small>descontados de la ganancia</small></div></div></div>
  <div class="inv-seg cash-filter" role="group" aria-label="Filtrar movimientos">${chip("all", "Todos", active.length)}${chip("ingreso", "Ingresos", active.filter(x => x.type === "ingreso").length)}${chip("egreso", "Egresos", active.filter(x => x.type === "egreso").length)}${chip("gastos", "Gastos", active.filter(isOperatingExpense).length)}${chip("publicidad", "Publicidad", active.filter(isAdSpend).length)}</div>
  <div class="card" style="margin-bottom:16px;padding:12px 16px"><span class="muted">${cancelled ? `${cancelled} movimiento${cancelled === 1 ? "" : "s"} anulado${cancelled === 1 ? "" : "s"} no afecta${cancelled === 1 ? "" : "n"} el saldo de caja.` : "Todos los movimientos están activos."}</span></div><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Tipo</th><th>Categoría</th><th>Concepto</th><th>Medio</th><th>Monto</th><th></th></tr></thead><tbody>${rows.length ? rows.map(x => `<tr><td>${esc(x.date || dateFmt(x.createdAt))}</td><td><span class="badge">${x.type === "ingreso" ? "Ingreso" : "Egreso"}</span></td><td>${catBadge(x)}</td><td>${esc(x.concept || "—")}</td><td>${esc(x.payment || "—")}</td><td><strong>${x.type === "egreso" ? "−" : "+"}${money(x.amount)}</strong></td><td class="actions">${isManualCash(x) ? `<button class="btn" data-edit-cash="${esc(x.id)}">Editar</button>` : ""}</td></tr>`).join("") : `<tr><td colspan="7" class="empty">No hay movimientos para mostrar.</td></tr>`}</tbody></table></div>`;
}
function purchaseGroups(includeCancelled = false) {
  const groups = new Map();
  state.purchases.forEach(p => {
    if (!includeCancelled && p.status === 'anulada') return;
    const id = p.purchaseGroupId || p.id;
    if (!groups.has(id)) groups.set(id, { id, date: p.date || dateFmt(p.createdAt), supplierId: p.supplierId || '', currency: p.currency === 'USD' ? 'USD' : 'ARS', exchangeRate: Number(p.exchangeRate || 0), fxType: p.fxType || '', status: p.status || 'activa', extraCostTotal: Number(p.extraCostTotal || 0), travelCost: Number(p.travelCost || 0), shippingCost: Number(p.shippingCost || 0), otherCost: Number(p.otherCost || 0), lines: [] });
    groups.get(id).lines.push(p);
  });
  return [...groups.values()].sort((a,b) => String(b.date).localeCompare(String(a.date)));
}
function purchaseGroupMerchandiseTotal(g) { return g.lines.reduce((n,x)=>n+Number(x.total||0),0); }
function purchaseGroupTotal(g) { return purchaseGroupMerchandiseTotal(g) + Number(g.extraCostTotal || 0); }
function purchaseGroupUnits(g) { return g.lines.reduce((n,x)=>n+Number(x.qty||0),0); }
function purchaseCode(g) { return String(g.id || '').replace(/^purchase_/,'').slice(-6).toUpperCase(); }

// ---- Compras en dólares (v40) ----
// Cada compra tiene una moneda (ARS o USD) y un dólar. En USD, el costo que cargás es en dólares y el sistema lo convierte a pesos
// con el dólar de la compra (caja, stock y costos siguen en pesos). En ARS, se calcula el equivalente en USD para poder comparar.
function purchaseFxFields(init = {}) {
  const cur = init.currency === "USD" ? "USD" : "ARS";
  return `<div class="field"><label>Moneda de la compra</label><select class="select" name="currency" id="purchaseCurrency"><option value="ARS" ${cur === "ARS" ? "selected" : ""}>Pesos (ARS)</option><option value="USD" ${cur === "USD" ? "selected" : ""}>Dólares (USD)</option></select><small class="field-help">Si tu proveedor te factura en dólares, elegí USD y cargá el costo en dólares.</small></div>
    <div class="field" id="purchaseFxField"><label>Dólar de la compra</label><div class="price-input-wrap"><span>$</span><input class="input" id="purchaseFxRate" name="exchangeRate" type="number" min="0" step="0.01" value="${Number(init.rate) > 0 ? Number(init.rate) : ""}"></div><small class="field-help" id="purchaseFxHelp"></small></div>`;
}
function bindPurchaseFx({ cart, dateEl, labelEl, render, fillCost }) {
  const curEl = $("#purchaseCurrency"), rateEl = $("#purchaseFxRate"), help = $("#purchaseFxHelp");
  let touched = Number(rateEl.value) > 0; // si ya viene con un dólar guardado (editar compra) no se pisa solo
  const ctl = {
    currency: () => (curEl.value === "USD" ? "USD" : "ARS"),
    rate: () => Math.max(0, Number(rateEl.value) || 0),
    // Recalcula el lado derivado de cada línea: en USD la fuente es el costo en dólares; en ARS, el costo en pesos.
    recalc() {
      const rate = ctl.rate(), usdMode = ctl.currency() === "USD";
      cart.forEach(x => {
        if (usdMode) { if (rate > 0) { if (!(Number(x.unitCostUsd) > 0)) x.unitCostUsd = r4(x.unitCost / rate); x.unitCost = r2(Number(x.unitCostUsd || 0) * rate); } }
        else x.unitCostUsd = 0; // en pesos no se calcula nada en dólares
      });
    },
    paintHelp() {
      const r = fxRateOn(dateEl.value || today());
      if (labelEl) labelEl.textContent = ctl.currency() === "USD" ? "Costo unitario (USD)" : "Costo unitario";
      $("#purchaseFxField")?.classList.toggle("hidden", ctl.currency() !== "USD"); // el dólar solo importa si la compra es en USD
      help.textContent = touched && Number(rateEl.value) > 0 && r && Math.abs(r.rate - ctl.rate()) > 0.005 ? `Escribiste un dólar distinto al de ${dayLabel(r.date)} (${fxMoney(r.rate)}).` : r ? `${FX_SHORT[state.fx.type]} del ${dayLabel(r.date)}${r.stale ? " (último dato conocido)" : ""}. Podés cambiarlo.` : "No hay cotización guardada para esta fecha: escribila a mano.";
    }
  };
  const auto = () => { if (!touched) { const r = fxRateOn(dateEl.value || today()); rateEl.value = r ? r.rate : ""; } };
  rateEl.addEventListener("input", () => { touched = true; ctl.recalc(); ctl.paintHelp(); render(); });
  curEl.addEventListener("change", () => { ctl.recalc(); ctl.paintHelp(); fillCost(); render(); });
  dateEl.addEventListener("change", () => { auto(); ctl.recalc(); ctl.paintHelp(); render(); });
  const onFx = () => { if (!touched) { auto(); ctl.recalc(); ctl.paintHelp(); render(); } };
  window.addEventListener("ineo-fx", onFx); onModalClose(() => window.removeEventListener("ineo-fx", onFx));
  auto(); ctl.recalc(); ctl.paintHelp();
  return ctl;
}
// Costo sugerido al elegir un producto: el último costo, en la moneda de la compra.
function purchaseCostDefault(p, v, fx) {
  if (!p) return 0;
  const x = v || p, cost = Number(x.cost ?? p.cost ?? 0), cUsd = x.costCurrency === "USD" ? Number(x.costUsd) || 0 : 0;
  if (fx.currency() !== "USD") return cost;
  if (cUsd > 0) return cUsd;
  const rate = fx.rate(); return rate > 0 && cost > 0 ? r2(cost / rate) : 0;
}
const purchaseCostCell = (x, usdMode) => usdMode ? `${usd(x.unitCostUsd)}<div class="muted">${money(x.unitCost)}</div>` : money(x.unitCost);
function purchaseAddItem({ cart, p, v, qi, ci, fx, render }) {
  const qty = Math.max(1, Number(qi.value) || 0), entered = Math.max(0, Number(ci.value) || 0);
  if (!p) return toast("Elegí un producto", "error");
  const usdMode = fx.currency() === "USD", rate = fx.rate();
  if (usdMode && !(rate > 0)) return toast("Cargá el dólar de la compra para poder usar costos en USD.", "error");
  const unitCost = usdMode ? r2(entered * rate) : entered, unitCostUsd = usdMode ? entered : 0;
  const idx = cart.findIndex(x => x.productId === p.id && (x.variantId || "") === (v?.id || ""));
  if (idx >= 0) { cart[idx].qty += qty; cart[idx].unitCost = unitCost; cart[idx].unitCostUsd = unitCostUsd; }
  else cart.push({ productId: p.id, productName: p.name, variantId: v?.id || "", variantName: v?.name || "", qty, unitCost, unitCostUsd, previousCost: Number(v?.cost ?? p.cost ?? 0), previousCostCurrency: v?.costCurrency ?? p.costCurrency ?? "ARS", previousCostUsd: Number(v?.costUsd ?? p.costUsd ?? 0), previousCostRate: Number(v?.costRate ?? p.costRate ?? 0), previousCostDate: v?.costDate ?? p.costDate ?? "" });
  render(); qi.value = 1; markModalDirty();
}

function purchaseForm(initialCart = []) {
  const products = state.products;
  const suppliers = `<option value="">Sin proveedor</option>` + state.suppliers.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('');
  openModal(`<div class="purchase-modal purchase-modal-v2"><div class="sale-modal-top"><div><div class="eyebrow">COMPRAS</div><h2>Nueva compra</h2><div class="modal-sub">Agregá productos, cantidades y costos. El stock se actualiza al registrar.</div></div><button type="button" class="btn" id="newProductFromPurchase">+ Nuevo producto</button></div>
    <form id="purchaseForm"><div class="purchase-picker purchase-picker-v2" data-no-dirty>
      <div class="field purchase-product-field"><label>Producto</label><select class="select" id="purchaseProduct"></select></div>
      <div class="field hidden" id="purchaseVariantWrap"><label>Variante</label><select class="select" id="purchaseVariant"></select></div>
      <button type="button" class="btn purchase-create-variant-btn" id="createVariantFromPurchase">+ Crear variante</button>
      <div class="field"><label>Cantidad</label><input class="input" id="purchaseQty" type="number" min="1" value="1"></div>
      <div class="field"><label id="purchaseCostLabel">Costo unitario</label><input class="input" id="purchaseUnitCost" type="number" min="0" step="0.01"></div>
      <button type="button" class="btn dark" id="addPurchaseItem">+ Agregar</button>
    </div><div id="purchaseCart" class="sale-cart"></div>
    <div class="form-grid purchase-meta"><div class="field"><label>Proveedor</label><select class="select" name="supplierId">${suppliers}</select></div><div class="field"><label>Fecha</label><input class="input" name="date" type="date" value="${today()}"></div>${purchaseFxFields()}</div>
    <div class="purchase-extra-costs"><div class="purchase-extra-head"><div><strong>Gastos adicionales</strong><small>Viaje, envío u otros gastos para traer la mercadería.</small></div><span id="purchaseExtraTotal">$ 0</span></div><div class="form-grid purchase-extra-grid"><div class="field"><label>Viaje / traslado</label><input class="input" id="purchaseTravelCost" name="travelCost" type="number" min="0" step="0.01" value="0" placeholder="0"></div><div class="field"><label>Envío / flete</label><input class="input" id="purchaseShippingCost" name="shippingCost" type="number" min="0" step="0.01" value="0" placeholder="0"></div><div class="field"><label>+ Otros gastos</label><input class="input" id="purchaseOtherCost" name="otherCost" type="number" min="0" step="0.01" value="0" placeholder="0"></div></div><div class="purchase-extra-note">Estos gastos se suman al total de la compra y se distribuyen proporcionalmente para calcular el costo real de la mercadería.</div></div>
    <div class="sale-summary"><div><span>Total de compra</span><small id="purchaseLineCount">0 unidades</small></div><strong id="purchaseTotal">${money(0)}</strong></div>
    <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">✓ Registrar compra</button></div></form></div>`);
  const ps=$('#purchaseProduct'), vw=$('#purchaseVariantWrap'), vs=$('#purchaseVariant'), qi=$('#purchaseQty'), ci=$('#purchaseUnitCost'), cartEl=$('#purchaseCart'), travelEl=$('#purchaseTravelCost'), shippingEl=$('#purchaseShippingCost'), otherEl=$('#purchaseOtherCost'), createVariantBtn=$('#createVariantFromPurchase');
  const cart = initialCart.map(x=>({...x}));
  ps.innerHTML='<option value="">Seleccioná un producto…</option>'+products.map(p=>`<option value="${p.id}">${esc(p.name)}${p.sku?` · ${esc(p.sku)}`:''}</option>`).join('');
  const selected=()=>state.products.find(p=>p.id===ps.value), selectedV=()=>selected()?.variants.find(v=>v.id===vs.value);
  let fxc; const fillCost=()=>{ci.value=purchaseCostDefault(selected(),selectedV(),fxc);};
  const refresh=()=>{const p=selected();if(p?.variants?.length){vw.classList.remove('hidden');vs.innerHTML=p.variants.map(v=>`<option value="${v.id}">${esc(v.name)} · ${v.stock} u.</option>`).join('');fillCost();createVariantBtn.disabled=false;}else{vw.classList.add('hidden');vs.innerHTML='';fillCost();createVariantBtn.disabled=!p;}};
  const render=()=>{const merchandise=cart.reduce((s,x)=>s+x.qty*x.unitCost,0), extras=(Number(travelEl?.value)||0)+(Number(shippingEl?.value)||0)+(Number(otherEl?.value)||0), grand=merchandise+extras;cartEl.innerHTML=cart.length?`<div class="sale-cart-head"><div><strong>Detalle de compra</strong><small>${cart.reduce((n,x)=>n+x.qty,0)} unidades · ${cart.length} líneas</small></div><strong>${money(cart.reduce((s,x)=>s+x.qty*x.unitCost,0))}</strong></div><div class="table-wrap"><table class="table sale-cart-table"><thead><tr><th>Producto</th><th>Variante</th><th>Cantidad</th><th>Costo unit.</th><th>Total</th><th></th></tr></thead><tbody>${cart.map((x,i)=>`<tr><td><strong>${esc(x.productName)}</strong></td><td>${esc(x.variantName||'—')}</td><td>${x.qty}</td><td>${purchaseCostCell(x,fxc&&fxc.currency()==='USD')}</td><td><strong>${money(x.qty*x.unitCost)}</strong>${fxc&&fxc.currency()==='USD'?`<div class="muted">${usd(x.qty*(x.unitCostUsd||0))}</div>`:''}</td><td><button type="button" class="btn" data-remove-purchase="${i}">Quitar</button></td></tr>`).join('')}</tbody></table></div>`:`<div class="empty sale-cart-empty"><strong>La compra está vacía</strong><span>Agregá los productos que ingresaron.</span></div>`;$('#purchaseTotal').textContent=money(grand);$('#purchaseExtraTotal').textContent=money(extras);$('#purchaseLineCount').textContent=`${cart.reduce((s,x)=>s+x.qty,0)} unidades · Mercadería ${money(merchandise)}${fxc&&fxc.currency()==='USD'?` (${usd(cart.reduce((s,x)=>s+x.qty*(x.unitCostUsd||0),0))})`:''}`;};
  ps.onchange=refresh; vs.onchange=fillCost; createVariantBtn.onclick=()=>{const p=selected();if(!p)return toast('Primero elegí un producto','error');const baseVariants=p.variants?.length?[...p.variants]:[{name:'General',sku:'',price:Number(p.price||0),cost:Number(p.cost||0),stock:Number(p.stock||0),minStock:Number(p.minStock||0),attributes:{},barcode:''}];baseVariants.push(normalizeVariant({name:'Nueva variante',price:Number(p.price||0),cost:Number(p.cost||0),stock:0,minStock:Number(p.minStock||2)},baseVariants.length));productForm({...p,variants:baseVariants},{onSaved:async()=>{await loadAll(true,['products']);purchaseForm(cart);toast('Variante creada. Seleccionala para ingresar el stock.','success');}});}; [travelEl,shippingEl,otherEl].forEach(el=>el?.addEventListener('input',render));
  $('#addPurchaseItem').onclick=()=>purchaseAddItem({cart,p:selected(),v:selectedV(),qi,ci,fx:fxc,render});
  cartEl.onclick=e=>{const b=e.target.closest('[data-remove-purchase]');if(b){cart.splice(Number(b.dataset.removePurchase),1);render();markModalDirty();}};
  $('#newProductFromPurchase').onclick=()=>{ productForm({}, { onSaved: async saved => { await loadAll(true, ["products"]); purchaseForm([...cart, {productId:saved.id, productName:saved.name, variantId:saved.variants?.[0]?.id||'', variantName:saved.variants?.[0]?.name||'', qty:1, unitCost:saved.variants?.[0]?.cost??saved.cost??0 }]); } }); };
  fxc=bindPurchaseFx({cart,dateEl:document.querySelector('#purchaseForm [name="date"]'),labelEl:$('#purchaseCostLabel'),render,fillCost});
  refresh();render();
  $('#purchaseForm').onsubmit=async e=>{
    e.preventDefault(); if(!cart.length)return toast('Agregá al menos un producto','error');
    const f=new FormData(e.target),groupId=`purchase_${Date.now()}_${Math.random().toString(36).slice(2,8)}`,total=cart.reduce((sum,x)=>sum+x.qty*x.unitCost,0);
    const release=lockForm(e.target);if(!release)return;
    try{await savePurchaseOperation({cart,supplierId:f.get('supplierId'),date:f.get('date'),groupId,mode:'create',fx:{currency:fxc.currency(),rate:fxc.rate(),type:state.fx.type},extraCosts:{travel:Number(f.get('travelCost')||0),shipping:Number(f.get('shippingCost')||0),other:Number(f.get('otherCost')||0)}});toast('Compra registrada','success');closeModal();await loadAll(true,['purchases','products','cash','stockMoves']);}catch(err){console.error(err);toast(errMsg(err,'No se pudo registrar la compra.'),'error');}finally{release();}
  };
}

async function savePurchaseOperation({cart,supplierId,date,groupId,mode='create',oldGroup=null,extraCosts={},fx={}}) {
  if (!Array.isArray(cart) || !cart.length) throw new Error('La compra necesita al menos un producto');
  // Moneda y dólar de la compra. En USD el costo en dólares manda y los pesos se calculan con el dólar de la compra.
  const fxCurrency = fx.currency === 'USD' ? 'USD' : 'ARS', fxRate = Math.max(0, Number(fx.rate) || 0), fxType = fx.type || state.fx.type || '';
  if (fxCurrency === 'USD' && !(fxRate > 0)) throw new Error('Cargá el dólar de la compra para registrar costos en USD.');
  cart = cart.map(x => {
    const unitCost = fxCurrency === 'USD' ? r2(Number(x.unitCostUsd || 0) * fxRate) : Number(x.unitCost || 0);
    return { ...x, unitCost, unitCostUsd: fxCurrency === 'USD' ? Number(x.unitCostUsd || 0) : 0 };
  });
  for (const item of cart) {
    if (!item.productId) throw new Error('Hay una línea sin producto seleccionado');
    if (Number(item.qty||0) <= 0) throw new Error('Las cantidades deben ser mayores a cero');
    if (Number(item.unitCost||0) < 0) throw new Error('El costo no puede ser negativo');
  }

  const oldLines = oldGroup?.lines || [];
  const travel = Math.max(0, Number(extraCosts.travel || 0));
  const shipping = Math.max(0, Number(extraCosts.shipping || 0));
  const other = Math.max(0, Number(extraCosts.other || 0));
  const extraTotal = travel + shipping + other;
  const merchandiseTotal = cart.reduce((sum,x)=>sum + Number(x.qty||0)*Number(x.unitCost||0),0);
  const total = merchandiseTotal + extraTotal;

  // El gasto adicional se reparte proporcionalmente entre las líneas.
  const effectiveUnitCost = item => {
    const qty = Number(item.qty || 0);
    const lineBase = qty * Number(item.unitCost || 0);
    const allocated = merchandiseTotal > 0 ? extraTotal * (lineBase / merchandiseTotal) : 0;
    return qty > 0 ? Math.round((Number(item.unitCost || 0) + allocated / qty) * 100) / 100 : Math.round(Number(item.unitCost || 0) * 100) / 100;
  };
  // Mismo costo real (con los gastos repartidos) expresado en dólares al dólar de esta compra.
  const effectiveUnitCostUsd = item => fxCurrency === 'USD' && fxRate > 0 ? r4(effectiveUnitCost(item) / fxRate) : 0;

  const byKey = lines => {
    const map = new Map();
    for (const x of lines) {
      const key = `${x.productId}|${x.variantId || ''}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(x);
    }
    return map;
  };

  const oldByKey = byKey(oldLines);
  const newByKey = byKey(cart);
  const affectedIds = [...new Set([...oldLines.map(x=>x.productId), ...cart.map(x=>x.productId)].filter(Boolean))];

  await runTransaction(db, async tx => {
    // TODAS las lecturas primero. Después hacemos las escrituras.
    const prepared = [];
    for (const productId of affectedIds) {
      const ref = doc(db, 'productos', productId);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error(`No existe el producto ${productId}`);
      prepared.push({ ref, current: normalizeProduct({ id: snap.id, ...snap.data() }) });
    }

    for (const group of prepared) {
      const current = group.current;
      const variants = current.variants.map(v => ({ ...v }));
      const productOld = oldLines.filter(x => x.productId === group.ref.id);
      const productNew = cart.filter(x => x.productId === group.ref.id);

      if (variants.length) {
        const keys = [...new Set([...productOld.map(x=>x.variantId||''), ...productNew.map(x=>x.variantId||'')])];
        for (const key of keys) {
          const oldItems = oldByKey.get(`${group.ref.id}|${key}`) || [];
          const newItems = newByKey.get(`${group.ref.id}|${key}`) || [];
          const oldQty = oldItems.reduce((n,x)=>n+Number(x.qty||0),0);
          const newQty = newItems.reduce((n,x)=>n+Number(x.qty||0),0);
          if (!key && (oldQty || newQty)) throw new Error(`La compra de ${current.name} necesita una variante válida`);

          // Primero ID exacto; después SKU/nombre para soportar variantes antiguas que no tenían ID estable.
          let v = variants.find(x => x.id === key);
          if (!v && newItems.length) {
            const candidate = newItems[0];
            v = variants.find(x => candidate.variantId && x.sku && x.sku === candidate.variantId)
              || variants.find(x => candidate.variantName && x.name === candidate.variantName)
              || (variants.length === 1 ? variants[0] : null);
          }
          if (!v) throw new Error(`No se encontró la variante de ${current.name}. Seleccionala nuevamente antes de guardar.`);

          const delta = newQty - oldQty;
          const before = Number(v.stock || 0);
          const after = before + delta;
          if (after < 0) throw new Error(`No hay stock suficiente de ${current.name} / ${v.name} para hacer este cambio.`);
          v.stock = after;

          if (newItems.length) {
            const incomingQty = newItems.reduce((n,x)=>n+Number(x.qty||0),0);
            const incomingCost = newItems.reduce((n,x)=>n + Number(x.qty||0) * effectiveUnitCost(x),0);
            const incomingCostUsd = newItems.reduce((n,x)=>n + Number(x.qty||0) * effectiveUnitCostUsd(x),0);
            if (incomingQty > 0) {
              v.cost = Math.round((incomingCost / incomingQty) * 100) / 100;
              // costo en dólares y dólar de esta compra (sin dólar conocido queda "sin dato")
              v.costCurrency = fxCurrency; v.costUsd = fxCurrency === 'USD' ? r4(incomingCostUsd / incomingQty) : 0; v.costRate = fxCurrency === 'USD' ? fxRate : 0; v.costDate = fxCurrency === 'USD' ? date : '';
            }
          }

          if (delta !== 0) {
            const mr = doc(collection(db,'movimientosStock'));
            tx.set(mr, {
              purchaseGroupId: groupId,
              productId: group.ref.id,
              productName: current.name,
              variantId: v.id,
              variantName: v.name,
              type: delta > 0 ? 'entrada' : 'salida',
              qty: Math.abs(delta),
              reason: mode === 'edit' ? 'Edición de compra' : 'Compra',
              date,
              actor: 'Administrador',
              beforeStock: before,
              afterStock: after,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
          }
        }

        tx.update(group.ref, {
          variants,
          stock: variants.reduce((n,v)=>n+Number(v.stock||0),0),
          minStock: variants.reduce((n,v)=>n+Number(v.minStock||0),0),
          // El costo general es solo un resumen; el costo real de cada variante vive en la variante.
          cost: variants[0]?.cost ?? current.cost,
          costCurrency: variants[0]?.costCurrency ?? 'ARS', costUsd: variants[0]?.costUsd ?? 0, costRate: variants[0]?.costRate ?? 0, costDate: variants[0]?.costDate ?? '',
          updatedAt: serverTimestamp()
        });
      } else {
        const oldQty = productOld.reduce((n,x)=>n+Number(x.qty||0),0);
        const newQty = productNew.reduce((n,x)=>n+Number(x.qty||0),0);
        const delta = newQty - oldQty;
        const before = Number(current.stock || 0);
        const after = before + delta;
        if (after < 0) throw new Error(`No hay stock suficiente de ${current.name} para hacer este cambio.`);

        let newCost = current.cost, newFx = { costCurrency: current.costCurrency || 'ARS', costUsd: current.costUsd || 0, costRate: current.costRate || 0, costDate: current.costDate || '' };
        if (productNew.length) {
          const incomingQty = productNew.reduce((n,x)=>n+Number(x.qty||0),0);
          const incomingCost = productNew.reduce((n,x)=>n+Number(x.qty||0)*effectiveUnitCost(x),0);
          const incomingCostUsd = productNew.reduce((n,x)=>n+Number(x.qty||0)*effectiveUnitCostUsd(x),0);
          if (incomingQty > 0) {
            newCost = Math.round((incomingCost / incomingQty) * 100) / 100;
            newFx = fxCurrency === 'USD' ? { costCurrency: 'USD', costUsd: r4(incomingCostUsd / incomingQty), costRate: fxRate, costDate: date } : { costCurrency: 'ARS', costUsd: 0, costRate: 0, costDate: '' };
          }
        }

        if (delta !== 0) {
          const mr = doc(collection(db,'movimientosStock'));
          tx.set(mr, {
            purchaseGroupId: groupId,
            productId: group.ref.id,
            productName: current.name,
            type: delta > 0 ? 'entrada' : 'salida',
            qty: Math.abs(delta),
            reason: mode === 'edit' ? 'Edición de compra' : 'Compra',
            date,
            actor: 'Administrador',
            beforeStock: before,
            afterStock: after,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }
        tx.update(group.ref, { stock: after, cost: newCost, ...newFx, updatedAt: serverTimestamp() });
      }
    }

    // En una edición reemplazamos las líneas, pero conservamos el mismo purchaseGroupId.
    if (mode === 'edit') {
      for (const old of oldLines) tx.delete(doc(db,'compras',old.id));
    }

    for (const item of cart) {
      const realUnitCost = effectiveUnitCost(item);
      const pr = doc(collection(db,'compras'));
      tx.set(pr, {
        purchaseGroupId: groupId,
        productId: item.productId,
        productName: item.productName,
        variantId: item.variantId || '',
        variantName: item.variantName || '',
        qty: Number(item.qty || 0),
        unitCost: Number(item.unitCost || 0),
        realUnitCost,
        currency: fxCurrency, exchangeRate: fxCurrency === 'USD' ? fxRate : 0, fxType,
        unitCostUsd: Number(item.unitCostUsd || 0), realUnitCostUsd: effectiveUnitCostUsd(item),
        totalUsd: r2(Number(item.qty || 0) * Number(item.unitCostUsd || 0)),
        previousCost: item.previousCost ?? null,
        previousCostCurrency: item.previousCostCurrency ?? null,
        previousCostUsd: item.previousCostUsd ?? null, previousCostRate: item.previousCostRate ?? null, previousCostDate: item.previousCostDate ?? null,
        total: Number(item.qty || 0) * Number(item.unitCost || 0),
        extraCostTotal: extraTotal,
        travelCost: travel,
        shippingCost: shipping,
        otherCost: other,
        supplierId: supplierId || '',
        date,
        status: 'activa',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    // La caja se actualiza dentro de la MISMA transacción que stock y compra.
    // Así nunca queda una compra guardada sin su egreso correspondiente.
    const cashCandidates = state.cash.filter(x => x.purchaseGroupId === groupId && x.status !== 'anulado');
    if (cashCandidates.length) {
      for (const c of cashCandidates.slice(1)) tx.update(doc(db,'movimientosCaja',c.id), { status:'anulado', updatedAt:serverTimestamp() });
      tx.update(doc(db,'movimientosCaja',cashCandidates[0].id), {
        type:'egreso', amount:total, concept:'Compra', payment:'Efectivo', date,
        currency:fxCurrency, exchangeRate:fxCurrency==='USD'?fxRate:0, amountUsd:fxCurrency==='USD'&&fxRate>0?r2(total/fxRate):0,
        purchaseGroupId:groupId, extraCostTotal:extraTotal, travelCost:travel,
        shippingCost:shipping, otherCost:other, status:'activo', updatedAt:serverTimestamp()
      });
    } else {
      const cr = doc(collection(db,'movimientosCaja'));
      tx.set(cr, {
        type:'egreso', amount:total, concept:'Compra', payment:'Efectivo', date,
        currency:fxCurrency, exchangeRate:fxCurrency==='USD'?fxRate:0, amountUsd:fxCurrency==='USD'&&fxRate>0?r2(total/fxRate):0,
        purchaseGroupId:groupId, extraCostTotal:extraTotal, travelCost:travel,
        shippingCost:shipping, otherCost:other, status:'activo', createdAt:serverTimestamp(), updatedAt:serverTimestamp()
      });
    }
  });
}


function purchaseEditor(g){
  const products=state.products,suppliers=`<option value="">Sin proveedor</option>`+state.suppliers.map(s=>`<option value="${s.id}" ${s.id===g.supplierId?'selected':''}>${esc(s.name)}</option>`).join('');
  openModal(`<div class="purchase-modal purchase-modal-v2"><div class="sale-modal-top"><div><div class="eyebrow">EDITAR COMPRA #${esc(purchaseCode(g))}</div><h2>Editar compra</h2><div class="modal-sub">Podés cambiar productos, cantidades, costos, proveedor y fecha.</div></div></div><form id="purchaseEditForm"><div class="purchase-picker purchase-picker-v2" data-no-dirty><div class="field purchase-product-field"><label>Producto</label><select class="select" id="purchaseProduct"></select></div><div class="field hidden" id="purchaseVariantWrap"><label>Variante</label><select class="select" id="purchaseVariant"></select></div><div class="field"><label>Cantidad</label><input class="input" id="purchaseQty" type="number" min="1" value="1"></div><div class="field"><label id="purchaseCostLabel">Costo unitario</label><input class="input" id="purchaseUnitCost" type="number" min="0" step="0.01"></div><button type="button" class="btn dark" id="addPurchaseItem">+ Agregar</button></div><div id="purchaseCart" class="sale-cart"></div><div class="form-grid purchase-meta"><div class="field"><label>Proveedor</label><select class="select" name="supplierId">${suppliers}</select></div><div class="field"><label>Fecha</label><input class="input" name="date" type="date" value="${esc(g.date||today())}"></div>${purchaseFxFields({currency:g.currency,rate:g.exchangeRate})}</div><div class="purchase-extra-costs"><div class="purchase-extra-head"><div><strong>Gastos adicionales</strong><small>Se incorporan al costo real de esta compra.</small></div><span id="purchaseExtraTotal">$ 0</span></div><div class="form-grid purchase-extra-grid"><div class="field"><label>Viaje / traslado</label><input class="input" id="purchaseTravelCost" name="travelCost" type="number" min="0" step="0.01" value="${Number(g.travelCost||0)}"></div><div class="field"><label>Envío / flete</label><input class="input" id="purchaseShippingCost" name="shippingCost" type="number" min="0" step="0.01" value="${Number(g.shippingCost||0)}"></div><div class="field"><label>+ Otros gastos</label><input class="input" id="purchaseOtherCost" name="otherCost" type="number" min="0" step="0.01" value="${Number(g.otherCost||0)}"></div></div><div class="purchase-extra-note">Estos gastos se suman al total y se distribuyen entre los productos para calcular su costo real.</div></div><div class="sale-summary"><div><span>Total de compra</span><small id="purchaseLineCount">0 unidades</small></div><strong id="purchaseTotal">$ 0</strong></div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">✓ Guardar cambios</button></div></form></div>`);
  const ps=$('#purchaseProduct'),vw=$('#purchaseVariantWrap'),vs=$('#purchaseVariant'),qi=$('#purchaseQty'),ci=$('#purchaseUnitCost'),cartEl=$('#purchaseCart'),travelEl=$('#purchaseTravelCost'),shippingEl=$('#purchaseShippingCost'),otherEl=$('#purchaseOtherCost'),cart=g.lines.map(x=>({productId:x.productId,productName:x.productName,variantId:x.variantId||'',variantName:x.variantName||'',qty:Number(x.qty||0),unitCost:Number(x.unitCost||0),unitCostUsd:Number(x.unitCostUsd||0),previousCost:x.previousCost ?? null,previousCostCurrency:x.previousCostCurrency ?? null,previousCostUsd:x.previousCostUsd ?? null,previousCostRate:x.previousCostRate ?? null,previousCostDate:x.previousCostDate ?? null}));
  ps.innerHTML='<option value="">Seleccioná un producto…</option>'+products.map(p=>`<option value="${p.id}">${esc(p.name)}${p.sku?` · ${esc(p.sku)}`:''}</option>`).join('');
  const selected=()=>state.products.find(p=>p.id===ps.value),selectedV=()=>selected()?.variants.find(v=>v.id===vs.value);
  let fxc; const fillCost=()=>{ci.value=purchaseCostDefault(selected(),selectedV(),fxc);};
  const refresh=()=>{const p=selected();if(p?.variants?.length){vw.classList.remove('hidden');vs.innerHTML=p.variants.map(v=>`<option value="${v.id}">${esc(v.name)} · ${v.stock} u.</option>`).join('');fillCost();}else{vw.classList.add('hidden');vs.innerHTML='';fillCost();}};
  const render=()=>{const merchandise=cart.reduce((s,x)=>s+x.qty*x.unitCost,0),extras=(Number(travelEl?.value)||0)+(Number(shippingEl?.value)||0)+(Number(otherEl?.value)||0),grand=merchandise+extras;cartEl.innerHTML=`<div class="sale-cart-head"><div><strong>Detalle de compra</strong><small>${cart.reduce((n,x)=>n+x.qty,0)} unidades · ${cart.length} líneas</small></div><strong>${money(grand)}</strong></div><div class="table-wrap"><table class="table sale-cart-table"><thead><tr><th>Producto</th><th>Variante</th><th>Cantidad</th><th>Costo</th><th>Total</th><th></th></tr></thead><tbody>${cart.map((x,i)=>`<tr><td><strong>${esc(x.productName)}</strong></td><td>${esc(x.variantName||'—')}</td><td>${x.qty}</td><td>${purchaseCostCell(x,fxc&&fxc.currency()==='USD')}</td><td><strong>${money(x.qty*x.unitCost)}</strong>${fxc&&fxc.currency()==='USD'?`<div class="muted">${usd(x.qty*(x.unitCostUsd||0))}</div>`:''}</td><td><button type="button" class="btn" data-remove-purchase="${i}">Quitar</button></td></tr>`).join('')}</tbody></table></div>`;$('#purchaseTotal').textContent=money(grand);$('#purchaseExtraTotal').textContent=money(extras);$('#purchaseLineCount').textContent=`${cart.reduce((s,x)=>s+x.qty,0)} unidades · Mercadería ${money(merchandise)}${fxc&&fxc.currency()==='USD'?` (${usd(cart.reduce((s,x)=>s+x.qty*(x.unitCostUsd||0),0))})`:''}`;};
  ps.onchange=refresh;vs.onchange=fillCost; [travelEl,shippingEl,otherEl].forEach(el=>el?.addEventListener('input',render));$('#addPurchaseItem').onclick=()=>purchaseAddItem({cart,p:selected(),v:selectedV(),qi,ci,fx:fxc,render});cartEl.onclick=e=>{const b=e.target.closest('[data-remove-purchase]');if(b){cart.splice(Number(b.dataset.removePurchase),1);render();markModalDirty();}};
  fxc=bindPurchaseFx({cart,dateEl:document.querySelector('#purchaseEditForm [name="date"]'),labelEl:$('#purchaseCostLabel'),render,fillCost});
  render();
  $('#purchaseEditForm').onsubmit=async e=>{e.preventDefault();if(!cart.length)return toast('La compra necesita al menos un producto','error');const f=new FormData(e.target);const release=lockForm(e.target);if(!release)return;try{await savePurchaseOperation({cart,supplierId:f.get('supplierId'),date:f.get('date'),groupId:g.id,mode:'edit',oldGroup:g,fx:{currency:fxc.currency(),rate:fxc.rate(),type:state.fx.type},extraCosts:{travel:Number(f.get('travelCost')||0),shipping:Number(f.get('shippingCost')||0),other:Number(f.get('otherCost')||0)}});toast('Compra actualizada','success');closeModal();await loadAll(true,['purchases','products','cash','stockMoves']);}catch(err){console.error(err);toast(errMsg(err,'No se pudo editar la compra.'),'error');}finally{release();}};
}

async function repairPurchaseStock(gid){
  const g=purchaseGroups().find(x=>x.id===gid); if(!g)return;
  const moves=state.stockMoves.filter(m=>m.purchaseGroupId===gid);
  const netByKey=new Map();
  for(const m of moves){const key=`${m.productId}|${m.variantId||''}`;const sign=m.type==='entrada'?1:-1;netByKey.set(key,(netByKey.get(key)||0)+sign*Number(m.qty||0));}
  const missing=g.lines.map(line=>{const key=`${line.productId}|${line.variantId||''}`;const expected=Number(line.qty||0);const applied=netByKey.get(key)||0;return {...line,key,missing:Math.max(0,expected-applied)};}).filter(x=>x.missing>0);
  if(!missing.length)return toast('No hay stock pendiente de aplicar para esta compra. No se modificó nada.','info');
  const totalMissing=missing.reduce((n,x)=>n+x.missing,0);
  if(!(await askConfirm({title:'Aplicar stock pendiente',message:`Detecté ${totalMissing} unidad${totalMissing===1?'':'es'} de esta compra que no quedaron aplicadas al stock. ¿Querés corregirlas ahora?`,confirmText:'Aplicar stock'})))return;
  const release=lockOp(`repair:${gid}`);if(!release)return;
  try{
    await runTransaction(db,async tx=>{
      const ids=[...new Set(missing.map(x=>x.productId).filter(Boolean))],prepared=[];
      for(const id of ids){const ref=doc(db,'productos',id),snap=await tx.get(ref);if(!snap.exists())throw new Error(`No existe el producto ${id}`);prepared.push({ref,current:normalizeProduct({id:snap.id,...snap.data()})});}
      for(const group of prepared){
        const lines=missing.filter(x=>x.productId===group.ref.id),variants=group.current.variants.map(v=>({...v}));
        if(variants.length){
          for(const line of lines){let v=variants.find(x=>x.id===(line.variantId||''));if(!v&&line.variantName)v=variants.find(x=>x.name===line.variantName);if(!v&&line.sku)v=variants.find(x=>x.sku===line.sku);if(!v&&variants.length===1)v=variants[0];if(!v)throw new Error(`No se encontró la variante ${line.variantName||line.variantId||''} de ${group.current.name}.`);const qty=line.missing,before=Number(v.stock||0),after=before+qty;v.stock=after;if(line.realUnitCost!==undefined){v.cost=Number(line.realUnitCost)||Number(line.unitCost||v.cost||0);if(Number(line.realUnitCostUsd)>0&&line.currency==='USD'){v.costCurrency='USD';v.costUsd=Number(line.realUnitCostUsd);v.costRate=Number(line.exchangeRate||0);v.costDate=g.date||'';}}const mr=doc(collection(db,'movimientosStock'));tx.set(mr,{purchaseGroupId:gid,productId:group.ref.id,productName:group.current.name,variantId:v.id,variantName:v.name,type:'entrada',qty,reason:'Reparación de compra',date:g.date||today(),actor:'Administrador',beforeStock:before,afterStock:after,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});}
          tx.update(group.ref,{variants,stock:variants.reduce((n,v)=>n+Number(v.stock||0),0),cost:variants[0]?.cost??group.current.cost,costCurrency:variants[0]?.costCurrency??'ARS',costUsd:variants[0]?.costUsd??0,costRate:variants[0]?.costRate??0,costDate:variants[0]?.costDate??'',updatedAt:serverTimestamp()});
        }else{
          const qty=lines.reduce((n,x)=>n+x.missing,0),before=Number(group.current.stock||0),after=before+qty,avgCost=lines.reduce((n,x)=>n+Number(x.missing||0)*Number(x.realUnitCost??x.unitCost??0),0)/Math.max(1,qty);const mr=doc(collection(db,'movimientosStock'));tx.set(mr,{purchaseGroupId:gid,productId:group.ref.id,productName:group.current.name,type:'entrada',qty,reason:'Reparación de compra',date:g.date||today(),actor:'Administrador',beforeStock:before,afterStock:after,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});const avgUsd=lines.reduce((n,x)=>n+Number(x.missing||0)*Number(x.realUnitCostUsd||0),0)/Math.max(1,qty);tx.update(group.ref,{stock:after,cost:Math.round(avgCost*100)/100,...(avgUsd>0&&lines[0]?.currency==='USD'?{costCurrency:'USD',costUsd:r4(avgUsd),costRate:Number(lines[0]?.exchangeRate||0),costDate:g.date||''}:{}),updatedAt:serverTimestamp()});
        }
      }
    });
    toast(`Stock corregido: +${totalMissing} unidades`,'success');closeModal();await loadAll(true,['products','stockMoves']);
  }catch(err){console.error(err);toast(errMsg(err,'No se pudo corregir el stock.'),'error');}finally{release();}
}

async function deletePurchase(gid){
  const g=purchaseGroups().find(x=>x.id===gid); if(!g)return;
  if(!(await askConfirm({title:`¿Eliminar la compra #${purchaseCode(g)}?`,message:'Se revertirá el stock y se anulará el egreso de caja. La compra quedará registrada como anulada.',confirmText:'Eliminar compra',danger:true})))return;
  const release=lockOp(`delpurchase:${gid}`);if(!release)return;
  try{
    await runTransaction(db,async tx=>{
      for(const line of g.lines){const ls=await tx.get(doc(db,'compras',line.id));if(!ls.exists()||ls.data().status==='anulada')throw new Error('Esta compra ya fue eliminada. Actualizá los datos para ver su estado actual.');}
      const affected=[...new Set(g.lines.map(x=>x.productId).filter(Boolean))],prepared=[];
      for(const id of affected){
        const ref=doc(db,'productos',id),snap=await tx.get(ref);
        if(!snap.exists())throw new Error(`No existe el producto ${id} de esta compra.`);
        prepared.push({ref,current:normalizeProduct({id:snap.id,...snap.data()})});
      }
      for(const group of prepared){
        const lines=g.lines.filter(x=>x.productId===group.ref.id),variants=group.current.variants.map(v=>({...v}));
        if(variants.length){
          for(const line of lines){
            let v=variants.find(x=>x.id===(line.variantId||''));
            if(!v && line.variantName) v=variants.find(x=>x.name===line.variantName);
            if(!v && line.sku) v=variants.find(x=>x.sku===line.sku);
            if(!v && variants.length===1)v=variants[0];
            if(!v)throw new Error(`No se encontró la variante ${line.variantName||line.variantId||''} de ${group.current.name}. No se eliminó nada.`);
            const qty=Number(line.qty||0),before=Number(v.stock||0),actual=Math.min(qty,before),after=before-actual;
            // Si el stock ya fue consumido o la compra nunca llegó a sumarse, no bloqueamos la anulación.
            // Solo descontamos del inventario lo que realmente queda disponible.
            v.stock=after;
            // Si esta compra era la que había cambiado el costo, restauramos el costo anterior.
            // Solo lo hacemos si la línea guardó previousCost; compras antiguas sin ese dato no se tocan.
            if (line.previousCost !== null && line.previousCost !== undefined) { v.cost = Number(line.previousCost); v.costCurrency = line.previousCostCurrency === 'USD' ? 'USD' : 'ARS'; v.costUsd = v.costCurrency === 'USD' ? Number(line.previousCostUsd) || 0 : 0; v.costRate = Number(line.previousCostRate) || 0; v.costDate = line.previousCostDate || ''; }
            const mr=doc(collection(db,'movimientosStock'));
            if(actual>0) tx.set(mr,{purchaseGroupId:gid,productId:group.ref.id,productName:group.current.name,variantId:v.id,variantName:v.name,type:'salida',qty:actual,reason:actual===qty?'Eliminación de compra':'Eliminación de compra · stock ya consumido',date:today(),actor:'Administrador',beforeStock:before,afterStock:after,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
          }
          tx.update(group.ref,{variants,stock:variants.reduce((s,v)=>s+Number(v.stock||0),0),cost:variants[0]?.cost ?? group.current.cost,costCurrency:variants[0]?.costCurrency ?? 'ARS',costUsd:variants[0]?.costUsd ?? 0,costRate:variants[0]?.costRate ?? 0,costDate:variants[0]?.costDate ?? '',updatedAt:serverTimestamp()});
        }else{
          const qty=lines.reduce((n,x)=>n+Number(x.qty||0),0),before=Number(group.current.stock||0),actual=Math.min(qty,before),after=before-actual;
          const mr=doc(collection(db,'movimientosStock'));
          if(actual>0) tx.set(mr,{purchaseGroupId:gid,productId:group.ref.id,productName:group.current.name,type:'salida',qty:actual,reason:actual===qty?'Eliminación de compra':'Eliminación de compra · stock ya consumido',date:today(),actor:'Administrador',beforeStock:before,afterStock:after,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
          let restoredCost = group.current.cost, restoredFx = { costCurrency: group.current.costCurrency || 'ARS', costUsd: group.current.costUsd || 0, costRate: group.current.costRate || 0, costDate: group.current.costDate || '' };
          if (lines[0]?.previousCost !== null && lines[0]?.previousCost !== undefined) { restoredCost = Number(lines[0].previousCost); restoredFx = { costCurrency: lines[0].previousCostCurrency === 'USD' ? 'USD' : 'ARS', costUsd: lines[0].previousCostCurrency === 'USD' ? Number(lines[0].previousCostUsd) || 0 : 0, costRate: Number(lines[0].previousCostRate) || 0, costDate: lines[0].previousCostDate || '' }; }
          tx.update(group.ref,{stock:after,cost:restoredCost,...restoredFx,updatedAt:serverTimestamp()});
        }
      }
      for(const line of g.lines)tx.update(doc(db,'compras',line.id),{status:'anulada',updatedAt:serverTimestamp()});
      const cashDocs=state.cash.filter(x=>x.purchaseGroupId===gid&&x.status!=='anulado');
      for(const c of cashDocs)tx.update(doc(db,'movimientosCaja',c.id),{status:'anulado',anulacionMotivo:'Eliminación de compra',updatedAt:serverTimestamp()});
    });
    toast('Compra eliminada: stock y caja actualizados','success');closeModal();
    await loadAll(true,['purchases','products','cash','stockMoves']);
  }catch(err){console.error(err);toast(errMsg(err,'No se pudo eliminar la compra.'),'error');}finally{release();}
}
function purchases() {
  const rows=purchaseGroups(); const total=rows.reduce((n,g)=>n+purchaseGroupTotal(g),0),units=rows.reduce((n,g)=>n+purchaseGroupUnits(g),0);
  return `${pageHeader('Compras','Controlá tus ingresos de mercadería, costos y proveedores.','+ Nueva compra')}<div class="grid stats purchase-kpis"><div class="card stat-card"><div class="stat-head"><span>Operaciones</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-hash"/></svg></span></div><div class="stat-value">${rows.length}</div><div class="stat-foot">compras activas</div></div><div class="card stat-card"><div class="stat-head"><span>Unidades</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-box"/></svg></span></div><div class="stat-value">${units}</div><div class="stat-foot">ingresadas</div></div><div class="card stat-card"><div class="stat-head"><span>Total comprado</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-cash"/></svg></span></div><div class="stat-value">${money(total)}</div><div class="stat-foot">según historial</div></div></div><div class="purchase-toolbar"><input class="input search" id="purchaseSearch" placeholder="Buscar por proveedor, producto o número…"><button class="btn" id="newPurchaseTop">+ Nueva compra</button></div><div class="purchase-list-v2">${rows.length?rows.map(g=>{const sup=state.suppliers.find(s=>s.id===g.supplierId);return `<article class="purchase-card-v2"><div class="purchase-card-main"><div class="purchase-date-v2">${esc(g.date)}</div><div class="purchase-card-title"><strong>Compra #${esc(purchaseCode(g))}</strong><span class="badge">${esc(sup?.name||'Sin proveedor')}</span></div><div class="purchase-card-meta"><span>${g.lines.length} línea${g.lines.length===1?'':'s'}</span><span>${purchaseGroupUnits(g)} unidades</span><span>${money(purchaseGroupTotal(g))}</span>${g.currency==='USD'?`<span class="badge">USD · dólar ${fxMoney(g.exchangeRate)}</span>`:''}</div><div class="purchase-card-products">${g.lines.slice(0,3).map(x=>`<span>${esc(x.productName)}${x.variantName?` · ${esc(x.variantName)}`:''} ×${x.qty}</span>`).join('')}${g.lines.length>3?`<span>+${g.lines.length-3} más</span>`:''}</div></div><div class="purchase-card-actions"><button class="btn" data-view-purchase="${esc(g.id)}">Ver detalle</button><button class="btn" data-edit-purchase="${esc(g.id)}">Editar</button><button class="btn danger-bulk" data-delete-purchase="${esc(g.id)}">Eliminar</button></div></article>`;}).join(''):`<div class="card empty">Todavía no hay compras registradas.</div>`}</div>`;
}
function purchaseDetail(gid){const g=purchaseGroups().find(x=>x.id===gid);if(!g)return;const sup=state.suppliers.find(s=>s.id===g.supplierId);const stockMovesForPurchase=state.stockMoves.filter(m=>m.purchaseGroupId===gid);const netByKey=new Map();stockMovesForPurchase.forEach(m=>{const k=`${m.productId}|${m.variantId||''}`;netByKey.set(k,(netByKey.get(k)||0)+(m.type==='entrada'?1:-1)*Number(m.qty||0));});const missingStock=g.lines.reduce((n,x)=>n+Math.max(0,Number(x.qty||0)-(netByKey.get(`${x.productId}|${x.variantId||''}`)||0)),0);const stockApplied=missingStock===0;openModal(`<div class="purchase-detail-v2"><div class="profile-hero"><div class="profile-avatar">$</div><div><div class="eyebrow">COMPRA #${esc(purchaseCode(g))}</div><h2>Detalle de compra</h2><div class="muted">${esc(g.date)} · ${esc(sup?.name||'Sin proveedor')}${g.currency==='USD'?` · Comprado en USD · dólar ${fxMoney(g.exchangeRate)}${g.fxType&&FX_SHORT[g.fxType]?` (${esc(FX_SHORT[g.fxType])})`:''}`:''}</div></div></div>${stockApplied?'<div class="notice" style="margin:14px 0">✓ Stock de esta compra aplicado correctamente.</div>':`<div class="notice" style="margin:14px 0">Faltan ${missingStock} unidades de esta compra en el historial de stock. Podés corregirlo con <b>Aplicar stock pendiente</b>.</div>`}<div class="grid profile-stats"><div class="profile-stat"><span>Productos</span><strong>${g.lines.length}</strong></div><div class="profile-stat"><span>Unidades</span><strong>${purchaseGroupUnits(g)}</strong></div><div class="profile-stat"><span>Total</span><strong>${money(purchaseGroupTotal(g))}</strong></div></div><div class="profile-section"><div class="section-head"><div><h3>Productos comprados</h3><div class="muted">Costo registrado en cada línea.</div></div></div><div class="table-wrap"><table class="table"><thead><tr><th>Producto</th><th>Variante</th><th>Cantidad</th><th>Costo unit.</th><th>Total</th></tr></thead><tbody>${g.lines.map(x=>`<tr><td><strong>${esc(x.productName)}</strong></td><td>${esc(x.variantName||'—')}</td><td>${x.qty}</td><td>${x.currency==='USD'?`${usd(x.unitCostUsd)}<div class="muted">${money(x.unitCost)}</div>`:money(x.unitCost)}</td><td><strong>${money(x.total)}</strong>${x.currency==='USD'&&Number(x.totalUsd)>0?`<div class="muted">${usd(x.totalUsd)}</div>`:''}</td></tr>`).join('')}</tbody></table></div></div><div class="purchase-cost-breakdown"><div><span>Mercadería</span><strong>${money(purchaseGroupMerchandiseTotal(g))}</strong></div><div><span>Viaje</span><strong>${money(g.travelCost||0)}</strong></div><div><span>Envío</span><strong>${money(g.shippingCost||0)}</strong></div><div><span>+ Otros</span><strong>${money(g.otherCost||0)}</strong></div><div class="total"><span>Total real de compra</span><strong>${money(purchaseGroupTotal(g))}</strong></div></div><div class="modal-actions"><button class="btn" data-close>Cerrar</button>${!stockApplied?`<button class="btn dark" data-repair-purchase-stock="${esc(g.id)}">Aplicar stock pendiente</button>`:""}<button class="btn" data-edit-purchase="${esc(g.id)}">Editar compra</button><button class="btn danger-bulk" data-delete-purchase="${esc(g.id)}">Eliminar</button></div></div>`);}
function stockHistory() { return `${pageHeader('Historial de stock', 'Entradas, salidas, devoluciones y ajustes. Nada desaparece del historial.')}<div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Producto</th><th>Variante</th><th>Tipo</th><th>Cantidad</th><th>Motivo</th><th>Antes</th><th>Después</th><th>Usuario</th></tr></thead><tbody>${state.stockMoves.length?state.stockMoves.map(m=>`<tr><td>${esc(m.date||dateFmt(m.createdAt))}</td><td>${esc(m.productName||'—')}</td><td>${esc(m.variantName||'—')}</td><td><span class="badge">${esc(m.type||'—')}</span></td><td>${m.qty||0}</td><td>${esc(m.reason||'—')}</td><td>${m.beforeStock??'—'}</td><td>${m.afterStock??'—'}</td><td>${esc(m.actor||'Administrador')}</td></tr>`).join(''):`<tr><td colspan="9" class="empty">No hay movimientos.</td></tr>`}</tbody></table></div>`; }


async function sincronizarFotosDesdeTiendaNube() {
  const btn = $("#tnSyncPhotosBtn");
  const status = $("#tnSyncPhotosStatus");
  if (!btn) return;
  btn.disabled = true;
  const originalText = btn.textContent;
  btn.textContent = "Consultando catálogo…";
  if (status) status.textContent = "Conectando con Tienda Nube…";
  try {
    const response = await fetch("/api/tiendanube-products", { headers: { Accept: "application/json" } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Error HTTP ${response.status}`);
    const remoteProducts = Array.isArray(payload.products) ? payload.products : [];
    if (!remoteProducts.length) throw new Error("Tienda Nube no devolvió productos.");
    const norm = v => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
    const matches = [], pending = [], ambiguous = [];
    for (const remote of remoteProducts) {
      const urls = (remote.images || []).map(x => typeof x === "string" ? x : x.src).filter(x => typeof x === "string" && /^https:\/\//i.test(x));
      if (!urls.length) { pending.push({name: remote.name || "Producto sin nombre", reason: "Sin fotos en Tienda Nube"}); continue; }
      const rid = String(remote.id ?? "");
      const handle = norm(remote.handle);
      const name = norm(remote.name);
      const candidates = state.products.filter(p => {
        const ids = [p.tiendaNubeId, p.externalId, p.tiendaNubeProductId].filter(v => v !== undefined && v !== null).map(String);
        const handles = [p.tiendaNubeHandle, p.handle, p.slug, p.externalId].filter(Boolean).map(norm);
        return (rid && ids.includes(rid)) || (handle && handles.includes(handle));
      });
      let product = candidates.length === 1 ? candidates[0] : null;
      if (candidates.length > 1) { ambiguous.push({name: remote.name, reason: "Identificador vinculado a más de un producto"}); continue; }
      if (!product && name) {
        const sameName = state.products.filter(p => norm(p.name) === name);
        if (sameName.length === 1) product = sameName[0];
        else if (sameName.length > 1) { ambiguous.push({name: remote.name, reason: "Hay varios productos con el mismo nombre"}); continue; }
      }
      if (product) matches.push({remote, product, urls});
      else pending.push({name: remote.name || "Producto sin nombre", reason: "Sin coincidencia segura en iNeo Gestión"});
    }
    const preview = matches.slice(0, 15).map(m => `• ${m.remote.name} → ${m.urls.length} foto(s)`).join("\n");
    const summary = `Productos de Tienda Nube: ${remoteProducts.length}\nCoincidencias seguras con fotos: ${matches.length}\nPendientes: ${pending.length}\nCoincidencias ambiguas omitidas: ${ambiguous.length}\n\n${preview || "No hay coincidencias para actualizar."}\n\n¿Guardar estas fotos en iNeo Gestión?\nSolo se modifican imageUrl, images y photoUpdatedAt.`;
    const proceed = matches.length ? await askConfirm({ title: "Sincronizar fotos de Tienda Nube", message: summary, confirmText: "Guardar fotos" }) : false;
    if (!proceed) {
      if (status) status.textContent = `Sin cambios. Coincidencias: ${matches.length}; pendientes: ${pending.length}; ambiguas: ${ambiguous.length}.`;
      if (pending.length || ambiguous.length) console.table([...pending, ...ambiguous]);
      return;
    }
    let updated = 0, errors = 0;
    for (const match of matches) {
      try {
        await updateDoc(doc(db, "productos", match.product.id), {
          imageUrl: match.urls[0],
          images: match.urls,
          photoUpdatedAt: serverTimestamp()
        });
        match.product.imageUrl = match.urls[0];
        match.product.images = match.urls;
        updated++;
      } catch (error) {
        errors++;
        console.error("No se pudieron guardar fotos para", match.remote.name, error);
      }
    }
    if (status) status.textContent = `Finalizado: ${updated} actualizados; ${errors} errores; ${pending.length} pendientes; ${ambiguous.length} ambiguos.`;
    toast(`Fotos sincronizadas: ${updated} productos`, errors ? "error" : "success");
    if (pending.length || ambiguous.length) console.table([...pending, ...ambiguous]);
  } catch (error) {
    console.error("Error sincronizando fotos desde Tienda Nube", error);
    if (status) status.textContent = error.message || "No se pudo sincronizar.";
    toast(error.message || "No se pudo sincronizar con Tienda Nube", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

function stockCompare() {
  const tn=state.tiendaNubeProducts||[];
  const linked = p => tn.find(t=>t.externalId===(p.tiendaNubeId||p.externalId));
  const internalLinked=new Set(state.products.map(p=>linked(p)?.id).filter(Boolean));
  const totalInternal=state.products.reduce((a,p)=>a+Number(p.stock||0),0), totalTn=tn.reduce((a,p)=>a+Number(p.stock||0),0);
  const missingTn=state.products.filter(p=>!linked(p)), missingInternal=tn.filter(t=>!state.products.some(p=>(p.tiendaNubeId||p.externalId)===t.externalId));
  const mismatch=state.products.filter(p=>{const t=linked(p);return t&&Number(p.stock||0)!==Number(t.stock||0)});
  return `${pageHeader('Comparar stock con Tienda Nube','Subí una exportación CSV reciente para detectar diferencias y enlazar productos de forma permanente.')}
  <div class="grid stats">
   <div class="card stat-card"><div class="stat-head"><span>Productos en Gestión</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-box"/></svg></span></div><div class="stat-value">${state.products.length}</div><div class="stat-foot">${totalInternal} unidades disponibles</div></div>
   <div class="card stat-card"><div class="stat-head"><span>Productos en Tienda Nube</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-bag"/></svg></span></div><div class="stat-value">${tn.length}</div><div class="stat-foot">${totalTn} unidades en el último CSV</div></div>
   <div class="card stat-card"><div class="stat-head"><span>Sin enlazar</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-compare"/></svg></span></div><div class="stat-value">${missingTn.length+missingInternal.length}</div><div class="stat-foot">Productos pendientes de correspondencia</div></div>
   <div class="card stat-card"><div class="stat-head"><span>Diferencias de stock</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-alert"/></svg></span></div><div class="stat-value">${mismatch.length}</div><div class="stat-foot">Entre productos enlazados</div></div>
  </div>
  <div class="card" style="margin:16px 0"><div class="section-head"><div><h2>1. Actualizar datos de Tienda Nube</h2><div class="muted">Usá el CSV exportado desde Productos en Tienda Nube. Se reemplaza la comparación anterior, no tu inventario de Gestión.</div></div></div><div class="toolbar"><input class="input" style="max-width:430px" id="tnCompareFile" type="file" accept=".csv,text/csv"><button class="btn dark" id="tnCompareUpload">Analizar CSV</button></div><div class="notice">La comparación usa identificador de URL/handle y SKU cuando está disponible. No modifica cantidades automáticamente.</div></div>
  <div class="card" style="margin:16px 0"><div class="section-head"><div><h2>Fotos desde Tienda Nube</h2><div class="muted">Trae las imágenes originales de tu catálogo y las guarda en los productos correspondientes de iNeo Gestión.</div></div><button class="btn dark" id="tnSyncPhotosBtn">Sincronizar fotos</button></div><div class="notice">Solo actualiza los campos de imágenes. No cambia stock, costos, precios, variantes, ventas ni compras. Requiere configurar el acceso privado de Tienda Nube en el hosting.</div><div id="tnSyncPhotosStatus" class="muted" style="margin-top:10px"></div></div>
  <div class="card" style="margin-bottom:16px"><div class="section-head"><div><h2>2. Comparación producto por producto</h2><div class="muted">Enlazá una vez y Gestión recordará la relación para las próximas comparaciones.</div></div><input class="input search" id="tnCompareSearch" placeholder="Buscar producto…"></div>
  ${tn.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Producto de Gestión</th><th>Stock Gestión</th><th>Producto Tienda Nube</th><th>Stock TN</th><th>Diferencia</th><th>Estado</th><th></th></tr></thead><tbody id="tnCompareRows">${state.products.map(p=>{const t=linked(p),diff=t?Number(p.stock||0)-Number(t.stock||0):null;return `<tr data-compare-row="${esc((p.name||'').toLowerCase())}"><td><strong>${esc(p.name)}</strong><small style="display:block;color:#888">${esc(p.sku||'Sin SKU')}</small></td><td>${p.stock}</td><td>${t?esc(t.name):`<select class="select" data-link-tn="${esc(p.id)}"><option value="">— Elegir producto Tienda Nube —</option>${tn.filter(x=>!state.products.some(q=>q.id!==p.id&&(q.tiendaNubeId||q.externalId)===x.externalId)).map(x=>`<option value="${esc(x.externalId)}">${esc(x.name)} · ${x.stock} u.</option>`).join('')}</select>`}</td><td>${t?t.stock:'—'}</td><td>${t?(diff>0?'+':'')+diff:'—'}</td><td>${!t?'<span class="badge">Sin enlazar</span>':diff===0?'<span class="badge">Coincide</span>':'<span class="badge">Diferencia</span>'}</td><td>${t?`<button class="btn" data-unlink-tn="${esc(p.id)}">Desenlazar</button>`:`<button class="btn dark" data-save-link-tn="${esc(p.id)}">Guardar enlace</button>`}</td></tr>`;}).join('')}</tbody></table></div>`:'<div class="empty">Todavía no cargaste un CSV de Tienda Nube. Subilo arriba para iniciar la comparación.</div>'}
  </div>
  <div class="grid two-col"><div class="card"><div class="section-head"><div><h2>En Tienda Nube, no en Gestión</h2><div class="muted">Productos del CSV sin producto interno enlazado</div></div><strong>${missingInternal.length}</strong></div><div class="mini-list">${missingInternal.slice(0,30).map(t=>`<div class="mini-row"><span>${esc(t.name)}</span><strong>${t.stock} u.</strong></div>`).join('')||'<div class="empty">No hay productos pendientes.</div>'}</div></div>
  <div class="card"><div class="section-head"><div><h2>En Gestión, no en Tienda Nube</h2><div class="muted">Productos internos sin correspondencia</div></div><strong>${missingTn.length}</strong></div><div class="mini-list">${missingTn.slice(0,30).map(p=>`<div class="mini-row"><span>${esc(p.name)}</span><strong>${p.stock} u.</strong></div>`).join('')||'<div class="empty">Todos los productos están enlazados.</div>'}</div></div></div>`;
}

async function uploadTiendaNubeSnapshot(file) {
  const rows=parseCSV(await readCsvFile(file)), parsed=productImportPreview(rows);
  if(!parsed.length) throw new Error('El CSV no contiene productos reconocibles.');
  const existing=await getDocs(collection(db,'tiendaNubeSnapshot'));
  const batch=writeBatch(db); existing.docs.forEach(d=>batch.delete(d.ref)); await batch.commit();
  for(const p of parsed) {
    const safeId=String(p.externalId||'').replace(/[\/.#$[\]]/g,'_').slice(0,140)||crypto.randomUUID();
    await setDoc(doc(db,'tiendaNubeSnapshot',safeId),{...p,id:safeId,externalId:p.externalId,importedAt:serverTimestamp()});
  }
  await loadCollection('tiendaNubeSnapshot','tiendaNubeProducts');
  toast(`Comparación actualizada: ${parsed.length} productos de Tienda Nube`,'success'); render();
}

function topProducts() { const m={};activeSales().forEach(s=>{const key=`${s.productId}|${s.variantId||''}`;m[key]=m[key]||{name:`${s.productName||'Producto'}${s.variantName?` — ${s.variantName}`:''}`,qty:0};m[key].qty+=Math.max(0,Number(s.qty||0)-Number(s.returnedQty||0));});return Object.values(m).sort((a,b)=>b.qty-a.qty).slice(0,7); }
function settings() { return `<div class="card" style="max-width:900px">${pageHeader("Configuración", "Datos básicos y herramientas de respaldo.")}<form id="settingsForm"><div class="form-grid"><div class="field"><label>Nombre del negocio</label><input class="input" name="name" value="${esc(state.business.name||"Mi negocio")}" required></div><div class="field"><label>Moneda</label><select class="select" name="currency"><option value="ARS">ARS — Peso argentino</option></select></div></div><div style="height:18px"></div><div class="notice">Esta versión no usa login. Firebase almacena tus datos. Hacé copias de respaldo regularmente.</div><div class="modal-actions"><button class="btn dark">Guardar configuración</button></div></form><hr class="sep"><div class="section-head"><div><h2>Dólar</h2><div class="muted">${(()=>{const r=fxRateOn(today());return r?`${esc(FX_TYPES[state.fx.type])}: ${fxMoney(r.rate)} (venta) · se actualiza solo todos los días`:'Todavía no hay cotización guardada.';})()}</div></div><button type="button" class="btn" id="fxOpenBtn">Ver cotización</button></div><hr class="sep"><div class="section-head"><div><h2>Importación</h2><div class="muted">Importá productos desde Tienda Nube / CSV.</div></div><button type="button" class="btn" id="settingsImport">Importar CSV</button></div><div class="section-head"><div><h2>Respaldo</h2><div class="muted">Descargá un JSON con tus datos actuales.</div></div><button type="button" class="btn" id="settingsExport">Exportar respaldo</button></div></div>`; }

async function backfillHistoricalSaleCosts(){
  const missing=state.sales.filter(s=>s.status!=='anulada'&&(s.costAtSale===undefined||s.costAtSale===null));
  if(!missing.length)return;
  let changed=0;
  for(const sale of missing){const p=state.products.find(x=>x.id===sale.productId),v=p?.variants.find(x=>x.id===sale.variantId),cost=Number(v?.cost??p?.cost??0);try{await updateDoc(doc(db,'ventas',sale.id),{costAtSale:cost,updatedAt:serverTimestamp()});sale.costAtSale=cost;changed++;}catch(e){console.warn('No se pudo completar costo histórico',sale.id,e);}}
  if(changed)console.info(`Costos históricos completados: ${changed}`);
}

// Acciones avanzadas de ventas
async function voidSale(gid) {
  const g = groupSales().find(x => x.id === gid); if (!g || g.status === "anulada") return;
  const ok = await askConfirm({ title: `¿Anular la venta #${saleCode(g)}?`, message: "Se devuelve el stock y se revierte el dinero y la deuda de la operación. Esta acción no se puede deshacer.", confirmText: "Anular venta", danger: true });
  if (!ok) return;
  const release = lockOp(`void:${gid}`); if (!release) return;
  try {
    await runTransaction(db, async tx => {
      // Se verifica en Firebase que la venta siga activa: así una anulación repetida nunca devuelve el stock dos veces.
      for (const line of g.lines) {
        const ls = await tx.get(doc(db, "ventas", line.id));
        if (!ls.exists() || ls.data().status === "anulada") throw new Error("Esta venta ya fue anulada. Actualizá los datos para ver su estado actual.");
      }
      const byProduct = new Map(); g.lines.forEach(line => { if (!byProduct.has(line.productId)) byProduct.set(line.productId, []); byProduct.get(line.productId).push(line); });
      const prepared = [];
      for (const [productId, lines] of byProduct) { const ref = doc(db, "productos", productId), snap = await tx.get(ref); if (!snap.exists()) throw new Error(`No existe ${lines[0].productName}`); prepared.push({ ref, current: normalizeProduct({ id: snap.id, ...snap.data() }), lines }); }
      for (const group of prepared) {
        const variants = group.current.variants.map(v => ({ ...v })); let simpleStock = group.current.stock;
        for (const line of group.lines) {
          const cv = variants.find(v => v.id === line.variantId), before = cv ? cv.stock : simpleStock;
          if (cv) cv.stock += Number(line.qty || 0); else simpleStock += Number(line.qty || 0);
          const after = before + Number(line.qty || 0);
          tx.set(doc(collection(db, "movimientosStock")), { actor: "Administrador", productId: group.ref.id, productName: line.productName, variantId: line.variantId || "", variantName: line.variantName || "", type: "devolucion", qty: Number(line.qty || 0), reason: "Anulación de venta", date: today(), beforeStock: before, afterStock: after, saleGroupId: gid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        }
        tx.update(group.ref, group.current.variants.length ? { variants, stock: variants.reduce((sum, v) => sum + v.stock, 0), updatedAt: serverTimestamp() } : { stock: simpleStock, updatedAt: serverTimestamp() });
      }
      g.lines.forEach(line => tx.update(doc(db, "ventas", line.id), { status: "anulada", voidedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
      for (const pm of reverseList(g)) tx.set(doc(collection(db, "movimientosCaja")), { type: "egreso", amount: pm.amount, concept: "Anulación de venta", reference: gid, payment: pm.method, date: today(), saleGroupId: gid, status: "reverso", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      if (state.orders.some(o => o.saleGroupId === gid)) tx.update(doc(db, "pedidos", gid), { status: "cancelado", updatedAt: serverTimestamp() });
      const debt = state.debts.find(d => d.saleId === gid && d.status !== "anulada");
      if (debt) tx.update(doc(db, "deudas", debt.id), { status: "anulada", amount: 0, updatedAt: serverTimestamp() });
    });
    toast("Venta anulada y stock restaurado", "success"); closeModal(); await loadAll(true, ["sales", "products", "cash", "debts", "stockMoves"]);
  } catch (err) { console.error(err); toast(errMsg(err, "No se pudo anular la venta."), "error"); }
  finally { release(); }
}
async function returnSaleLine(saleId) {
  const sale = state.sales.find(x => x.id === saleId); if (!sale || sale.status === "anulada") return;
  const max = Number(sale.qty || 0) - Number(sale.returnedQty || 0);
  if (max <= 0) return toast("No quedan unidades para devolver", "error");
  openModal(`<h2>Devolver producto</h2><div class="modal-sub">${esc(sale.productName)}${sale.variantName ? ` — ${esc(sale.variantName)}` : ""}</div><form id="returnForm"><div class="field"><label for="returnQty">Cantidad a devolver (máx. ${max})</label><input class="input" id="returnQty" name="qty" type="number" inputmode="numeric" min="1" max="${max}" value="1" required></div><div class="notice" style="margin-top:12px">Se reintegra el stock y se ajusta caja/deuda según cómo se pagó la venta.</div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Confirmar devolución</button></div></form>`);
  $("#returnForm").onsubmit = async e => {
    e.preventDefault();
    const qty = Math.floor(Number(new FormData(e.target).get("qty")) || 0);
    if (qty < 1) return toast("Ingresá una cantidad válida.", "error");
    const release = lockForm(e.target); if (!release) return;
    try {
      await runTransaction(db, async tx => {
        // Lecturas (venta, producto y deuda) con datos frescos de Firebase; después las escrituras.
        const sref = doc(db, "ventas", sale.id), ssnap = await tx.get(sref);
        if (!ssnap.exists()) throw new Error("La venta ya no existe. Actualizá los datos.");
        const fresh = ssnap.data();
        if (fresh.status === "anulada") throw new Error("La venta fue anulada. Actualizá los datos.");
        const freshMax = Number(fresh.qty || 0) - Number(fresh.returnedQty || 0);
        if (qty > freshMax) throw new Error(`Solo quedan ${Math.max(0, freshMax)} unidad(es) para devolver. Actualizá los datos e intentá de nuevo.`);
        const pref = doc(db, "productos", sale.productId), psnap = await tx.get(pref);
        if (!psnap.exists()) throw new Error("Producto no encontrado");
        const debtDoc = state.debts.find(d => d.saleId === sale.saleGroupId && d.status !== "anulada" && d.status !== "pagada");
        const dsnap = debtDoc ? await tx.get(doc(db, "deudas", debtDoc.id)) : null;

        const effectiveUnit = Number(fresh.qty || 0) > 0 ? Number(fresh.total || 0) / Number(fresh.qty) : Number(fresh.unitPrice || 0), refund = qty * effectiveUnit;
        const current = normalizeProduct({ id: psnap.id, ...psnap.data() }), cv = current.variants.find(v => v.id === sale.variantId);
        const before = cv ? cv.stock : current.stock;
        let update;
        if (cv) { const variants = current.variants.map(v => v.id === cv.id ? { ...v, stock: v.stock + qty } : v); update = { variants, stock: variants.reduce((s, v) => s + v.stock, 0), updatedAt: serverTimestamp() }; }
        else update = { stock: current.stock + qty, updatedAt: serverTimestamp() };
        tx.update(pref, update);
        tx.update(sref, { returnedQty: Number(fresh.returnedQty || 0) + qty, returnedAmount: Number(fresh.returnedAmount || 0) + refund, updatedAt: serverTimestamp() });
        tx.set(doc(collection(db, "movimientosStock")), { actor: "Administrador", productId: sale.productId, productName: sale.productName, variantId: sale.variantId || "", variantName: sale.variantName || "", type: "devolucion", qty, reason: "Devolución de cliente", date: today(), beforeStock: before, afterStock: before + qty, saleGroupId: sale.saleGroupId, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        const paid = Number(fresh.paidAmount ?? fresh.total ?? 0), ratio = Number(fresh.total || 0) > 0 ? Math.min(1, paid / Number(fresh.total)) : 1, cashRefund = refund * ratio, debtRefund = refund - cashRefund;
        if (cashRefund > 0) tx.set(doc(collection(db, "movimientosCaja")), { type: "egreso", amount: cashRefund, concept: "Devolución", reference: sale.saleGroupId, payment: (fresh.payments && fresh.payments.length > 1 ? fresh.payments[0].method : fresh.payment), date: today(), saleGroupId: sale.saleGroupId, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        if (debtRefund > 0 && dsnap?.exists()) { const amount = Math.max(0, Number(dsnap.data().amount || 0) - debtRefund); tx.update(dsnap.ref, { amount, status: amount <= 0 ? "pagada" : "pendiente", updatedAt: serverTimestamp() }); }
      });
      toast("Devolución registrada", "success"); closeModal(); await loadAll(true, ["sales", "products", "cash", "debts", "stockMoves"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo registrar la devolución."), "error"); }
    finally { release(); }
  };
}
function printSale(gid){const g=groupSales().find(x=>x.id===gid);if(!g)return;const html=`<html><head><title>Comprobante</title><style>body{font-family:Arial,sans-serif;padding:30px;max-width:420px;margin:auto}h1{font-size:22px}small{color:#777}.row{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #eee}.total{font-size:20px;font-weight:800;margin-top:15px}</style></head><body><h1>${esc(state.business.name)}</h1><small>Comprobante de venta #${esc(saleCode(g))}</small><p>${esc(g.date)} · ${esc(saleClientName(g))}</p>${g.lines.map(x=>`<div class="row"><span>${esc(x.productName)}${x.variantName?` — ${esc(x.variantName)}`:''} × ${x.qty}</span><strong>${money(x.total)}</strong></div>`).join('')}${g.shippingCharged>0?`<div class="row"><span>Envío</span><strong>${money(g.shippingCharged)}</strong></div>`:''}<div class="total">Total ${money(g.netTotal+(g.shippingCharged||0))}</div><p>Pago: ${esc(paymentText(g))}</p></body></html>`;const w=window.open('','_blank','width=520,height=700');if(!w)return toast('El navegador bloqueó la ventana de impresión','error');w.document.write(html);w.document.close();w.focus();setTimeout(()=>w.print(),200);}
// ---------------- Importador CSV / Tienda Nube ----------------
function normalizeHeader(v) { return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function parseCSV(text) {
  const first = text.split(/\r?\n/, 1)[0] || "";
  const commas = (first.match(/,/g) || []).length, semis = (first.match(/;/g) || []).length, tabs = (first.match(/\t/g) || []).length;
  const delimiter = tabs > commas && tabs > semis ? "\t" : semis > commas ? ";" : ",";
  const rows = []; let row = [], cell = "", quote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quote && text[i + 1] === '"') { cell += '"'; i++; } else quote = !quote; }
    else if (c === delimiter && !quote) { row.push(cell); cell = ""; }
    else if ((c === "\n" || c === "\r") && !quote) { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); if (row.some(x => x.trim())) rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell.length || row.length) { row.push(cell); if (row.some(x => x.trim())) rows.push(row); }
  if (!rows.length) return [];
  const headers = rows.shift().map(normalizeHeader);
  return rows.map(r => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])));
}
function findField(row, aliases) {
  for (const alias of aliases) { const key = normalizeHeader(alias); if (row[key] !== undefined && row[key] !== "") return row[key]; }
  return "";
}
function parseNum(v) {
  if (v === undefined || v === null || v === "") return 0;
  let s = String(v).trim().replace(/[^0-9,.-]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = s.replace(",", ".");
  return Number(s) || 0;
}
async function readCsvFile(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let text = new TextDecoder("utf-8").decode(bytes);
  if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(bytes);
  return text.replace(/^\uFEFF/, "");
}

function productImportPreview(rows) {
  const grouped = new Map();
  rows.forEach((r, rowIndex) => {
    const externalId = findField(r, ["Identificador de URL", "URL", "Handle", "Slug"]) || `fila-${rowIndex + 1}`;
    const name = findField(r, ["Nombre", "Producto", "Título", "Title", "Product name"]);
    const current = grouped.get(externalId) || {
      externalId, name: name || "", sku: "", category: "", brand: "", description: "",
      price: 0, cost: 0, stock: 0, minStock: 2, variants: []
    };
    if (name) current.name = current.name || name;
    current.category ||= findField(r, ["Categorías", "Categoría", "Category"]);
    current.brand ||= findField(r, ["Marca", "Brand"]);
    current.description ||= findField(r, ["Descripción", "Description"]);

    const price = parseNum(findField(r, ["Precio", "Price", "Precio de venta"]));
    const cost = parseNum(findField(r, ["Costo", "Cost"]));
    const stock = parseNum(findField(r, ["Stock", "Inventario", "Cantidad"]));
    const sku = findField(r, ["SKU", "Código de variante", "Código", "Variant SKU"]);
    if (!current.sku && sku) current.sku = sku;

    const attributes = {};
    for (let i = 1; i <= 3; i++) {
      const propName = findField(r, [`Nombre de propiedad ${i}`, `Property name ${i}`, `Option name ${i}`]);
      const propValue = findField(r, [`Valor de propiedad ${i}`, `Property value ${i}`, `Option value ${i}`]);
      if (propName && propValue) attributes[propName] = propValue;
    }

    // Tienda Nube exporta una fila por combinación. Si hay propiedades o más de una fila
    // para el mismo Identificador de URL, cada fila es una variante independiente.
    const siblingRows = rows.filter(x => (findField(x, ["Identificador de URL", "URL", "Handle", "Slug"]) || "") === externalId);
    const isVariant = Object.keys(attributes).length > 0 || siblingRows.length > 1 || !!sku;

    if (isVariant) {
      const attrText = Object.entries(attributes).map(([k, v]) => `${k}: ${v}`).join(" · ");
      current.variants.push(normalizeVariant({
        name: attrText || (sku ? `SKU ${sku}` : `Variante ${current.variants.length + 1}`),
        sku, price, cost, stock, minStock: 2, attributes
      }, current.variants.length));
    } else {
      current.price = price; current.cost = cost; current.stock = stock;
    }
    grouped.set(externalId, current);
  });

  return [...grouped.values()].filter(p => p.name).map(p => {
    if (p.variants.length) {
      p.price = p.variants[0].price;
      p.cost = p.variants[0].cost;
      p.stock = p.variants.reduce((s, v) => s + v.stock, 0);
      p.minStock = p.variants.reduce((s, v) => s + v.minStock, 0);
    }
    return p;
  });
}

// Lo que viene del CSV está en pesos. Si el producto ya estaba configurado en dólares se respeta (no se pisa con los pesos del archivo).
function importMoney(item, old, keepNum) {
  const price = old.priceCurrency === "USD" ? { priceCurrency: "USD", priceUsd: old.priceUsd, price: old.price } : { priceCurrency: "ARS", priceUsd: 0, price: Number(item.price) || 0 };
  const cost = old.costCurrency === "USD" ? { costCurrency: "USD", cost: old.cost, costUsd: old.costUsd, costRate: old.costRate, costDate: old.costDate } : costFromInput("ARS", keepNum(item.cost, old.cost));
  return { ...price, ...cost };
}
function mergeImportedProduct(item, ex) {
  const keepNum = (n, old) => (Number(n) > 0 ? Number(n) : Number(old) || 0);
  const exVariants = ex?.variants || [], used = new Set();
  const variants = item.variants.map(v => {
    const old = exVariants.find(x => x.id === v.id && !used.has(x.id)) || (v.sku ? exVariants.find(x => x.sku === v.sku && !used.has(x.id)) : null);
    if (!old) return { ...v, ...importMoney(v, {}, keepNum) };
    used.add(old.id);
    return { ...v, id: old.id, ...importMoney(v, old, keepNum), barcode: v.barcode || old.barcode || "", minStock: old.minStock ?? v.minStock };
  });
  return {
    name: item.name, sku: item.sku || ex?.sku || "", category: item.category || ex?.category || "", brand: item.brand || ex?.brand || "",
    description: item.description || ex?.description || "",
    ...(variants.length ? fxFieldsOf(variants[0]) : importMoney(item, ex || {}, keepNum)),
    stock: variants.length ? variants.reduce((s, v) => s + v.stock, 0) : item.stock,
    minStock: variants.length ? variants.reduce((s, v) => s + v.minStock, 0) : (ex?.minStock ?? item.minStock),
    variants, externalId: item.externalId, updatedAt: serverTimestamp()
  };
}

function importModal() {
  openModal(`<h2>Importar desde Tienda Nube o CSV</h2>
    <div class="modal-sub">Agrupa por <strong>Identificador de URL</strong> y detecta automáticamente las variantes de cada producto.</div>
    <div class="notice"><strong>Detecta:</strong> nombre y valor de propiedad (hasta 3), SKU, precio, costo y stock. Al actualizar un producto existente, el costo y el código de barras que el CSV no informe se conservan.</div>
    <div class="field" style="margin-top:15px"><label for="csvFile">Archivo CSV</label><input class="input" id="csvFile" type="file" accept=".csv,text/csv"></div>
    <div id="importPreview" class="import-preview" aria-live="polite"></div>
    <div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button type="button" class="btn dark" id="doImport" disabled>Importar / actualizar</button></div>`);

  $("#csvFile").onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const rows = parseCSV(await readCsvFile(file));
      const preview = productImportPreview(rows);
      state.importPreview = preview;
      const variants = preview.reduce((s, p) => s + p.variants.length, 0);
      $("#importPreview").innerHTML =
        `<div class="notice"><strong>${preview.length}</strong> productos detectados · <strong>${variants}</strong> variantes detectadas.</div>` +
        preview.slice(0, 12).map(p => `<div class="import-row"><span><strong>${esc(p.name)}</strong></span><span>${p.variants.length ? `${p.variants.length} variantes` : "Producto simple"} · ${p.stock} u.</span></div>`).join("") +
        (preview.length > 12 ? `<div class="muted">… y ${preview.length - 12} productos más.</div>` : "");
      $("#doImport").disabled = !preview.length;
    } catch (err) {
      console.error(err); toast("No se pudo leer el CSV. Revisá que sea el archivo exportado desde Tienda Nube.", "error");
    }
  };

  $("#doImport").onclick = async () => {
    const items = state.importPreview || [], btn = $("#doImport");
    if (!items.length || btn.dataset.busy === "1" || !ensureOnline()) return;
    const existingCount = items.filter(i => state.products.some(p => p.externalId === i.externalId)).length;
    const ok = await askConfirm({
      title: "¿Importar productos?",
      message: `Se crearán ${items.length - existingCount} productos nuevos y se actualizarán ${existingCount} existentes (precio, stock y variantes según el CSV). Los costos que el CSV no informe se conservan. Si no tenés un respaldo reciente, exportalo antes.`,
      confirmText: "Importar"
    });
    if (!ok) return;
    btn.dataset.busy = "1"; btn.disabled = true; btn.textContent = "Importando…";
    try {
      let created = 0, updated = 0, batch = writeBatch(db), ops = 0;
      for (const item of items) {
        const existing = state.products.find(p => p.externalId === item.externalId);
        if (existing) { batch.update(doc(db, "productos", existing.id), mergeImportedProduct(item, existing)); updated++; }
        else { batch.set(doc(collection(db, "productos")), { ...mergeImportedProduct(item, null), createdAt: serverTimestamp() }); created++; }
        if (++ops >= 400) { await batch.commit(); batch = writeBatch(db); ops = 0; }
      }
      if (ops) await batch.commit();
      toast(`Importación lista: ${created} nuevos · ${updated} actualizados`, "success");
      closeModal(); await loadAll(true, ["products"]);
    } catch (err) {
      console.error(err); toast(errMsg(err, "No se pudo importar. Algunos productos pueden haberse procesado: revisá el inventario."), "error");
      btn.dataset.busy = ""; btn.disabled = false; btn.textContent = "Importar / actualizar";
    }
  };
}

async function exportBackup() {
  const data = { exportedAt: new Date().toISOString(), business: state.business, productos: state.products, ventas: state.sales, clientes: state.clients, deudas: state.debts, prestamos: state.loans, movimientosCaja: state.cash, pedidos: state.orders, reservas: state.reservations, presupuestos: state.quotes, compras: state.purchases, proveedores: state.suppliers, movimientosStock: state.stockMoves };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `ineo-backup-${today()}.json`; a.click(); URL.revokeObjectURL(url); toast("Respaldo descargado", "success");
}

const ico = (name, cls = "") => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function pageHeader(title, desc, buttonText) {
  return `<div class="page-head"><p class="page-desc">${desc || ""}</p>${buttonText ? `<button class="btn dark" id="pageAction">${buttonText}</button>` : ""}</div>`;
}

function dashboard() {
  // El Resumen muestra solo el mes en curso. Lo que es "foto de hoy" (deudas abiertas, stock) no se recorta por mes.
  const mk = today().slice(0, 7), inMonth = (d) => String(d || "").slice(0, 7) === mk;
  const [yy, mm] = mk.split("-").map(Number), monthName = (() => { const t = new Date(yy, mm - 1, 1).toLocaleDateString("es-AR", { month: "long", year: "numeric" }); return t.charAt(0).toUpperCase() + t.slice(1); })();
  const monthSales = activeSales().filter(s => inMonth(s.date)), monthGroups = groupSales().filter(g => g.status !== "anulada" && inMonth(g.date));
  const revenue = monthSales.reduce((n, s) => n + saleLineNet(s), 0);
  const goodsCost = monthSales.reduce((n, s) => n + Number(s.costAtSale ?? s.cost ?? 0) * Math.max(0, Number(s.qty || 0) - Number(s.returnedQty || 0)), 0) + monthGroups.reduce((n, g) => n + g.netExpense, 0);
  const [mA, mB] = monthRange(mk), opex = expenseSummary(mA, mB); // gastos cargados en Caja (publicidad, alquiler…)
  const costs = goodsCost + opex.total, gross = revenue - costs;
  const pendingDebts = state.debts.filter(x => x.status !== "pagada" && x.status !== "anulada");
  const debt = pendingDebts.reduce((s, x) => s + Number(x.amount || 0), 0);
  const cashIn = state.cash.filter(x => x.type === "ingreso" && x.status !== "anulado" && inMonth(x.date)).reduce((s, x) => s + Number(x.amount || 0), 0);
  const cashOut = state.cash.filter(x => x.type === "egreso" && x.status !== "anulado" && inMonth(x.date)).reduce((s, x) => s + Number(x.amount || 0), 0);
  const stockValue = state.products.reduce((s, p) => s + (p.variants.length ? p.variants.reduce((ss, v) => ss + v.stock * v.cost, 0) : p.stock * p.cost), 0);
  const lowAll = state.products.filter(p => p.stock <= p.minStock), low = lowAll.slice(0, 6);
  const liveGroups = monthGroups, recent = liveGroups.slice(0, 6);
  const topMap = {}; monthSales.forEach(s => { const key = `${s.productId}|${s.variantId || ""}`; topMap[key] = topMap[key] || { name: `${s.productName || "Producto"}${s.variantName ? ` — ${s.variantName}` : ""}`, qty: 0 }; topMap[key].qty += Math.max(0, Number(s.qty || 0) - Number(s.returnedQty || 0)); });
  const top = Object.values(topMap).sort((a, b) => b.qty - a.qty).slice(0, 7);
  const margin = revenue ? (gross / revenue) * 100 : 0;
  const fxEff = fxEffect(monthSales), fxHas = monthSales.some(x => saleLineFx(x).has);

  const byDay = {};
  monthSales.forEach(s => { const d = String(s.date || "").slice(0, 10); if (d) byDay[d] = (byDay[d] || 0) + saleLineNet(s); });
  const days = [], daysInMonth = new Date(yy, mm, 0).getDate();
  for (let d = 1; d <= daysInMonth; d++) { const key = `${mk}-${String(d).padStart(2, "0")}`; days.push({ key, label: String(d), full: `${d}/${mm}`, value: byDay[key] || 0 }); }
  const maxDay = Math.max(1, ...days.map(d => d.value)), periodTotal = revenue;
  const kpi = (label, value, foot, icon) => `<div class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${ico(icon)}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${foot}</div></div>`;

  return `<div class="page-head"><p class="page-desc">Resumen de <strong>${esc(monthName)}</strong>. Para otros meses o períodos usá <a href="#" data-view-go="reports" class="link">Reportes</a>.</p></div>
  <div class="grid stats dashboard-stats">
    ${kpi("Ventas netas", money(revenue), `${liveGroups.length} operaciones · devoluciones descontadas`, "receipt")}
    ${kpi("Costos", money(costs), opex.total ? `Mercadería ${money(goodsCost)} · Publicidad ${money(opex.ad)}${opex.other ? ` · Otros gastos ${money(opex.other)}` : ""}` : "Mercadería vendida + gastos de venta", "tag")}
    ${kpi("Ganancia neta", money(gross), `${margin.toFixed(1)}% de margen sobre ventas${fxHas ? ` · <span class="nowrap">ajustada al dólar ${money(gross + fxEff)}</span>` : ""}`, "trend")}
    ${kpi("Caja del mes", money(cashIn - cashOut), `<span class="nowrap">+${money(cashIn)} ingresos</span> · <span class="nowrap">−${money(cashOut)} egresos</span>`, "cash")}
    ${kpi("Deudas de clientes", money(debt), `${pendingDebts.length} cuenta${pendingDebts.length === 1 ? "" : "s"} abierta${pendingDebts.length === 1 ? "" : "s"} · total a hoy`, "wallet")}
    ${kpi("Valor del stock", money(stockValue), `A costo actual · ${lowAll.length} para reponer`, "box")}
  </div>
  <div class="grid dashboard-grid">
    <div class="dash-main">
      <div class="card"><div class="section-head"><div><h2>Ventas de ${esc(monthName)}</h2><div class="muted">${money(periodTotal)} netos en el mes</div></div></div>
        <div class="day-bars month" role="img" aria-label="Gráfico de ventas diarias del mes">${days.map(d => `<div class="day-bar-wrap" title="${esc(d.full)}: ${money(d.value)}"><div class="day-bar-value">${d.value ? money(d.value) : ""}</div><div class="day-bar ${d.value ? "" : "zero"}" style="height:${d.value ? Math.max(4, Math.round(d.value / maxDay * 130)) : 2}px"></div><small>${esc(d.label)}</small></div>`).join("")}</div></div>
      <div class="card"><div class="section-head"><div><h2>Últimas ventas</h2><div class="muted">Operaciones recientes de este mes</div></div><button class="btn" data-view-go="sales-history">Ver todo</button></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Venta</th><th>Cliente</th><th>Productos</th><th>Total</th></tr></thead><tbody>${recent.length ? recent.map(g => `<tr><td>${esc(g.date)}</td><td><strong>#${esc(saleCode(g))}</strong></td><td>${esc(saleClientName(g))}</td><td>${g.lines.reduce((n, x) => n + Number(x.qty || 0), 0)} u.</td><td><strong>${money(g.netTotal)}</strong></td></tr>`).join("") : `<tr><td colspan="5" class="empty">Todavía no hay ventas. Registrá la primera con “Nueva venta”.</td></tr>`}</tbody></table></div></div>
    </div>
    <div class="dash-side">
      <div class="card"><div class="section-head"><div><h2>Para reponer</h2><div class="muted">Stock bajo o agotado</div></div><button class="btn" data-view-go="inventory">Inventario</button></div><div class="mini-list">${low.map(x => `<div class="mini-row"><span><strong>${esc(x.name)}</strong><small class="muted">${esc(x.category || "Sin categoría")}</small></span><strong>${x.stock} u.</strong></div>`).join("") || '<div class="empty">Todo en orden.</div>'}</div></div>
      ${dashExtras()}<div class="card"><div class="section-head"><div><h2>Más vendidos</h2><div class="muted">Por unidades este mes</div></div></div><div class="mini-list">${top.map((x, i) => `<div class="mini-row"><span><b class="rank">${i + 1}</b>${esc(x.name)}</span><strong>${x.qty} u.</strong></div>`).join("") || '<div class="empty">Sin ventas todavía.</div>'}</div></div>
      <div class="card"><div class="section-head"><div><h2>Accesos rápidos</h2></div></div><div class="quick-actions"><button class="btn" data-quick="sale">+ Venta</button><button class="btn" data-quick="product">+ Producto</button><button class="btn" data-quick="purchase">+ Compra</button><button class="btn" data-quick="cash">+ Movimiento de caja</button><button class="btn" data-view-go="reports">Ver reportes</button></div></div>
    </div>
  </div>`;
}

function sales() {
  const day = today();
  const todays = groupSales().filter(g => g.status !== "anulada" && String(g.date || "").slice(0, 10) === day);
  const total = todays.reduce((n, g) => n + g.netTotal, 0);
  return `<div class="card sales-page-card"><div class="sales-page-hero"><div><h2>Registrá una nueva venta</h2><p class="muted">Vendé varios productos, aplicá descuentos, cobros parciales y asociá un cliente.</p></div><div class="sales-actions-row"><button class="btn dark sales-big-action" id="pageAction">+ Nueva venta</button><button class="btn sales-big-action" data-v45-scan>⚡ Venta rápida (escáner)</button><button class="btn sales-big-action" data-v46-counter>📱 Modo mostrador</button></div></div></div>
  <div class="card"><div class="section-head"><div><h2>Ventas de hoy</h2><div class="muted">${todays.length} operación${todays.length === 1 ? "" : "es"} · ${money(total)}</div></div><button class="btn" data-view-go="sales-history">Ver historial</button></div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Venta</th><th>Cliente</th><th>Pago</th><th>Total</th><th></th></tr></thead><tbody>${todays.length ? todays.map(g => `<tr><td><strong>#${esc(saleCode(g))}</strong></td><td>${esc(saleClientName(g))}</td><td><span class="badge">${esc(g.payment)}</span></td><td><strong>${money(g.netTotal)}</strong></td><td class="actions"><button class="btn" data-view-sale="${esc(g.id)}">Ver detalle</button></td></tr>`).join("") : `<tr><td colspan="5" class="empty">Todavía no registraste ventas hoy.</td></tr>`}</tbody></table></div></div>`;
}

/* ---- Render, vistas y tablas ---- */
const views = { dashboard, sales, "sales-history": salesHistory, inventory: inventoryPro, clients: clientsV14, debts, cash, loans, reports: reportsV14, "stock-compare": stockCompare, purchases, suppliers: suppliersV14, "stock-history": stockHistory, settings };
const titles = { dashboard: "Resumen", sales: "Ventas", "sales-history": "Historial de ventas", inventory: "Inventario", clients: "Clientes", debts: "Fiados / Deudas", cash: "Caja", loans: "Préstamos", reports: "Reportes", "stock-compare": "Stock vs Tienda Nube", purchases: "Compras", suppliers: "Proveedores", "stock-history": "Historial de stock", settings: "Configuración" };

// Agrega a cada celda el nombre de su columna para que las tablas se conviertan en tarjetas legibles en celulares.
function decorateTables(root = document) {
  root.querySelectorAll(".table-wrap").forEach(wrap => {
    const table = wrap.querySelector("table"); if (!table || table.classList.contains("inventory-table")) return;
    const heads = [...table.querySelectorAll("thead th")].map(th => th.textContent.trim());
    table.querySelectorAll("tbody tr").forEach(tr => [...tr.children].forEach((td, i) => { if (td.colSpan > 1 || td.dataset.label !== undefined) return; if (heads[i]) td.dataset.label = heads[i]; }));
    wrap.classList.add("stack");
  });
}

function render() {
  const view = state.view;
  $("#pageTitle").textContent = titles[view] || "Resumen";
  document.title = `${titles[view] || "Resumen"} · iNeo Gestión`;
  $$(".nav-item[data-view]").forEach(b => { const on = b.dataset.view === view; b.classList.toggle("active", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  const lazy = LAZY_VIEWS[view], content = $("#content");
  if (lazy && !state.loaded.has(lazy)) {
    content.innerHTML = '<div class="loading">Cargando…</div>';
    state.loaded.add(lazy); // se marca antes para no reintentar en bucle si falla
    loadCollection(SOURCES[lazy], lazy).catch(e => { console.error(e); toast(errMsg(e, "No se pudieron cargar los datos de esta sección."), "error"); }).finally(() => { if (state.view === view) render(); });
    return;
  }
  try {
    content.innerHTML = (views[view] || dashboard)();
    decorateTables(content);
    bindPage();
  } catch (err) {
    console.error("Error al dibujar la vista", view, err);
    content.innerHTML = `<div class="card"><div class="empty"><strong>No se pudo mostrar esta sección</strong><div>${esc(err.message || err)}</div><br><button class="btn dark" data-retry>Reintentar</button></div></div>`;
    $("[data-retry]")?.addEventListener("click", () => render());
  }
}

function setView(view) {
  state.view = views[view] ? view : "dashboard";
  render();
  window.scrollTo({ top: 0 });
  if (mqMobile.matches) setDrawer(false);
}


function bindPage() {
  bindInventory();
  $("#pageAction")?.addEventListener("click", () => ({ inventory: productForm, clients: clientForm, suppliers: supplierForm, debts: debtForm, quotes: () => { state.saleDraft = { mode: "quote" }; saleFormV14(); }, reservations: () => { state.saleDraft = { mode: "reserve" }; saleFormV14(); }, sales: saleFormV14, "sales-history": saleFormV14, cash: cashForm, loans: loanForm, purchases: purchaseForm }[state.view]?.()));
  $("#quickSale")?.addEventListener("click", saleFormV14); $("#importBtn")?.addEventListener("click", importModal); $("#settingsImport")?.addEventListener("click", importModal); $("#exportBtn")?.addEventListener("click", exportBackup); $("#settingsExport")?.addEventListener("click", exportBackup);
  $$('[data-quick]').forEach(b => b.onclick = () => ({ sale: saleFormV14, product: productForm, purchase: purchaseForm, cash: cashForm }[b.dataset.quick]?.()));
  $$('[data-view-go]').forEach(b => b.onclick = e => { e?.preventDefault?.(); setView(b.dataset.viewGo); });
  $$('[data-edit-product]').forEach(b => b.onclick = () => productForm(state.products.find(p => p.id === b.dataset.editProduct)));
  $$('[data-edit-client]').forEach(b => b.onclick = () => clientForm(state.clients.find(p => p.id === b.dataset.editClient)));
  $$('[data-delete-client]').forEach(b => b.onclick = async () => {
    const c = state.clients.find(x => x.id === b.dataset.deleteClient); if (!c) return;
    const owed = state.debts.filter(d => d.clientId === c.id && d.status !== "pagada" && d.status !== "anulada").reduce((n, d) => n + Number(d.amount || 0), 0);
    if (owed > 0) return toast(`${c.name} tiene una deuda pendiente de ${money(owed)}. Cobrala o anulala antes de borrar al cliente.`, "error");
    if (!(await askConfirm({ title: `¿Borrar a ${c.name}?`, message: "Sus ventas quedan en el historial como “Cliente eliminado”. Esta acción no se puede deshacer.", confirmText: "Borrar cliente", danger: true }))) return;
    const release = lockOp("del-client:" + c.id); if (!release) return;
    try { await removeDocData("clientes", c.id); } catch (err) { console.error(err); toast(errMsg(err, "No se pudo borrar el cliente."), "error"); } finally { release(); }
  });
  $$('[data-edit-supplier]').forEach(b => b.onclick = () => supplierForm(state.suppliers.find(p => p.id === b.dataset.editSupplier)));
  $$('[data-delete-supplier]').forEach(b => b.onclick = async () => {
    const sp = state.suppliers.find(x => x.id === b.dataset.deleteSupplier); if (!sp) return;
    if (!(await askConfirm({ title: `¿Borrar a ${sp.name}?`, message: "Sus compras quedan en el historial sin proveedor asignado.", confirmText: "Borrar proveedor", danger: true }))) return;
    const release = lockOp("del-supplier:" + sp.id); if (!release) return;
    try { await removeDocData("proveedores", sp.id); } catch (err) { console.error(err); toast(errMsg(err, "No se pudo borrar el proveedor."), "error"); } finally { release(); }
  });
  $$('[data-pay-debt]').forEach(b => b.onclick = () => payDebt(state.debts.find(d => d.id === b.dataset.payDebt)));
  const filterToggle=$('#toggleSalesFiltersBtn'), filterPanel=$('#salesHistoryFilterPanel'); filterToggle?.addEventListener('click',()=>{const opening=filterPanel?.classList.contains('hidden');filterPanel?.classList.toggle('hidden');filterToggle.setAttribute('aria-expanded',String(!!opening));filterToggle.textContent=opening?'Cerrar filtros':'Filtros';}); const sh=$('#salesHistorySearch'), ss=$('#salesHistoryStatus'), sf=$('#salesHistoryFrom'), st=$('#salesHistoryTo'), smin=$('#salesHistoryMin'), smax=$('#salesHistoryMax'); const filterSales=()=>{const q=(sh?.value||'').toLowerCase().trim(),status=ss?.value||'',from=sf?.value||'',to=st?.value||'',min=smin?.value===''||!smin?null:Number(smin.value),max=smax?.value===''||!smax?null:Number(smax.value);let shown=0;$$('[data-sale-search]').forEach(row=>{const date=row.dataset.saleDate||'',total=Number(row.dataset.saleTotal||0),ok=(!q||row.dataset.saleSearch.includes(q))&&(!status||row.dataset.saleStatus===status)&&(!from||date>=from)&&(!to||date<=to)&&(min===null||total>=min)&&(max===null||total<=max);row.style.display=ok?'':'none';if(ok)shown++;});const count=$('#salesHistoryCount');if(count)count.textContent=`${shown} ventas encontradas`;}; [sh,ss,sf,st,smin,smax].forEach(el=>{el?.addEventListener('input',filterSales);el?.addEventListener('change',filterSales);}); $('#clearSalesHistoryFilters')?.addEventListener('click',()=>{[sh,ss,sf,st,smin,smax].forEach(el=>{if(el)el.value='';});filterSales();});
  $('#togglePaidDebts')?.addEventListener('click',()=>{const panel=$('#paidDebtsPanel');panel?.classList.toggle('hidden');const b=$('#togglePaidDebts');if(b&&panel)b.textContent=(panel.classList.contains('hidden')?'Ver':'Ocultar')+` deudas anteriores (${state.debts.filter(d=>d.status==='pagada').length})`;});
  $('#togglePaidLoans')?.addEventListener('click',()=>{const panel=$('#paidLoansPanel');panel?.classList.toggle('hidden');const b=$('#togglePaidLoans');if(b&&panel)b.textContent=(panel.classList.contains('hidden')?'Ver':'Ocultar')+` préstamos anteriores (${state.loans.filter(x=>x.status==='pagado').length})`;}); const exportSalesBtn=$('#exportSalesHistoryBtn'); exportSalesBtn?.addEventListener('click',()=>{const table=$('.history-filters')?.nextElementSibling?.querySelector('table');if(!table){toast('No se encontró la tabla de ventas','error');return;}const csvCell=v=>'"'+String(v??'').replace(/"/g,'""')+'"';const headers=Array.from(table.querySelectorAll('thead th')).slice(0,-1).map(th=>th.textContent.trim());const rows=Array.from(table.querySelectorAll('tbody tr')).filter(row=>row.style.display!=='none'&&!row.querySelector('.empty')).map(row=>Array.from(row.querySelectorAll('td')).slice(0,-1).map(td=>td.textContent.trim()));if(!rows.length){toast('No hay ventas para exportar con estos filtros','error');return;}const csv='\ufeff'+[headers,...rows].map(row=>row.map(csvCell).join(';')).join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='historial-ventas-'+today()+'.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Historial de ventas exportado','success');});
  const cs=$('#clientSearch'); cs?.addEventListener('input',()=>{const q=(cs.value||'').toLowerCase();document.querySelectorAll('#content tbody tr[data-open-client]').forEach(row=>row.style.display=row.textContent.toLowerCase().includes(q)?'':'none');});
  $("#tnCompareUpload")?.addEventListener("click", async () => {
    const file=$("#tnCompareFile")?.files?.[0]; if(!file)return toast("Elegí primero el CSV de Tienda Nube","error");
    const btn=$("#tnCompareUpload"); btn.disabled=true; btn.textContent="Analizando…";
    try { await uploadTiendaNubeSnapshot(file); } catch(err) { console.error(err); toast(err.message||"No se pudo analizar el CSV","error"); }
    finally { if($("#tnCompareUpload")){ $("#tnCompareUpload").disabled=false; $("#tnCompareUpload").textContent="Analizar CSV"; } }
  });
  $("#tnSyncPhotosBtn")?.addEventListener("click", sincronizarFotosDesdeTiendaNube);
  $("#fxOpenBtn")?.addEventListener("click", fxModal);
  $("#tnCompareSearch")?.addEventListener("input",e=>{const q=e.target.value.toLowerCase();$$("[data-compare-row]").forEach(r=>r.style.display=r.dataset.compareRow.includes(q)?"":"none");});
  $("#settingsForm")?.addEventListener("submit", async e => { e.preventDefault(); const f = new FormData(e.target); try { state.business.name = f.get("name"); state.business.currency = f.get("currency"); await setDoc(doc(db, "configuracion", "general"), { ...state.business, updatedAt: serverTimestamp() }, { merge: true }); $("#businessNameSide").textContent = state.business.name; toast("Configuración guardada", "success"); } catch (err) { toast("No se pudo guardar", "error"); } });
}

document.addEventListener('click', async e => {
  const loanPay=e.target.closest('[data-pay-loan]'); if(loanPay){payLoan(loanPay.dataset.payLoan);return;}
  const vp=e.target.closest('[data-view-purchase]'); if(vp){e.preventDefault();purchaseDetail(vp.dataset.viewPurchase);return;}
  const epu=e.target.closest('[data-edit-purchase]'); if(epu){e.preventDefault();closeModal();purchaseEditor(purchaseGroups().find(x=>x.id===epu.dataset.editPurchase));return;}
  const dpu=e.target.closest('[data-delete-purchase]'); if(dpu){e.preventDefault();deletePurchase(dpu.dataset.deletePurchase);return;}
  const rpu=e.target.closest('[data-repair-purchase-stock]'); if(rpu){e.preventDefault();repairPurchaseStock(rpu.dataset.repairPurchaseStock);return;}
  const npt=e.target.closest('#newPurchaseTop'); if(npt){purchaseForm();return;}
  const saleBtn=e.target.closest('[data-view-sale]'); if(saleBtn){e.preventDefault();saleDetail(saleBtn.dataset.viewSale);return;}
  const voidBtn=e.target.closest('[data-void-sale]'); if(voidBtn){voidSale(voidBtn.dataset.voidSale);return;}
  const retBtn=e.target.closest('[data-return-sale]'); if(retBtn){returnSaleLine(retBtn.dataset.returnSale);return;}
  const printBtn=e.target.closest('[data-print-sale]'); if(printBtn){printSale(printBtn.dataset.printSale);return;}
  const saveLink=e.target.closest('[data-save-link-tn]');
  if(saveLink){const pid=saveLink.dataset.saveLinkTn, sel=document.querySelector(`[data-link-tn="${CSS.escape(pid)}"]`), ext=sel?.value;if(!ext)return toast('Elegí un producto de Tienda Nube primero','error');const p=state.products.find(x=>x.id===pid);if(!p)return;updateDocData('productos',pid,{tiendaNubeId:ext}).then(()=>{p.tiendaNubeId=ext;toast('Enlace guardado para futuras comparaciones','success');render();}).catch(err=>toast(err.message||'No se pudo enlazar','error'));return;}
  const unlink=e.target.closest('[data-unlink-tn]');
  if(unlink){const pid=unlink.dataset.unlinkTn;updateDocData('productos',pid,{tiendaNubeId:''}).then(()=>{const p=state.products.find(x=>x.id===pid);if(p)p.tiendaNubeId='';toast('Producto desenlazado');render();}).catch(err=>toast(err.message||'No se pudo desenlazar','error'));return;}
  const rp=e.target.closest('[data-report-period]'); if(rp){state.reportPeriod=rp.dataset.reportPeriod;render();return;}
  const applyReport=e.target.closest('[data-report-apply]'); if(applyReport){const a=$('#reportStart')?.value,b=$('#reportEnd')?.value;if(!a||!b||a>b)return toast('Revisá las fechas del período','error');state.reportStart=a;state.reportEnd=b;state.reportPeriod='custom';render();return;}
  const saveMonth=e.target.closest('[data-report-save-month]'); if(saveMonth){const a=saveMonth.dataset.start,b=saveMonth.dataset.end;if(!a||!b||a>b)return toast('Período inválido','error');if(a.slice(0,7)!==b.slice(0,7))return toast('Para guardar un cierre mensual, elegí fechas del mismo mes.','error');const key=a.slice(0,7),[yy,mm]=key.split('-').map(Number),label=new Date(yy,mm-1,1).toLocaleDateString('es-AR',{month:'long',year:'numeric'}).replace(/^./,c=>c.toUpperCase());const monthSales=activeSales().filter(s=>{const d=String(s.date||dateFmt(s.createdAt)).slice(0,10);return d>=a&&d<=b;});const revenue=monthSales.reduce((n,x)=>n+saleLineNet(x),0),cost=monthSales.reduce((n,x)=>n+Number(x.costAtSale??x.cost??0)*Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0),gids=new Set(monthSales.map(x=>x.saleGroupId||x.id)),ops=groupSales().filter(g=>g.status!=='anulada'&&g.lines.some(x=>monthSales.includes(x))),gross=revenue-cost-ops.reduce((n,g)=>n+Number(g.netExpense||0),0),opexM=expenseSummary(a,b),units=monthSales.reduce((n,x)=>n+Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0);if(!(await askConfirm({title:`Guardar el cierre de ${label}`,message:'Si ya existe, se actualizará. No se borrarán ventas ni se modificará la caja o el stock.',confirmText:'Guardar cierre'})))return;if(!ensureOnline())return;setDoc(doc(db,'reportesMensuales',key),{monthKey:key,label,startDate:a,endDate:b,revenue,gross,expenses:opexM.total,advertising:opexM.ad,net:gross-opexM.total,operations:gids.size,units,savedAt:serverTimestamp(),updatedAt:serverTimestamp()}).then(async()=>{toast(`Cierre de ${label} guardado`,'success');await loadAll(true,['monthlyReports']);}).catch(err=>toast(errMsg(err,'No se pudo guardar el cierre.'),'error'));return;}
});

/* ---- Navegación y menú lateral ---- */
const mqMobile = window.matchMedia("(max-width: 900px)");
const shellEl = document.querySelector(".app-shell"), sidebarEl = $("#sidebar"), overlayEl = $("#drawerOverlay"), menuBtn = $("#mobileMenu"), collapseBtn = $("#sidebarToggle");
function storageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function storageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* navegación privada: no se recuerda el estado */ } }
function setSidebarCollapsed(on) {
  shellEl.classList.toggle("sidebar-collapsed", on);
  collapseBtn?.setAttribute("aria-expanded", String(!on));
  collapseBtn?.setAttribute("aria-label", on ? "Expandir menú" : "Contraer menú");
  storageSet("ineo.sidebarCollapsed", on ? "1" : "0");
}
function setDrawer(open) {
  sidebarEl.classList.toggle("open", open);
  overlayEl?.classList.toggle("show", open);
  document.body.classList.toggle("drawer-open", open);
  menuBtn?.setAttribute("aria-expanded", String(open));
  if (open) sidebarEl.querySelector(".nav-item.active")?.focus({ preventScroll: true }); else if (document.activeElement && sidebarEl.contains(document.activeElement)) menuBtn?.focus({ preventScroll: true });
}
function toggleSidebarFromTop() {
  if (mqMobile.matches) setDrawer(!sidebarEl.classList.contains("open"));
  else setSidebarCollapsed(!shellEl.classList.contains("sidebar-collapsed"));
}
if (storageGet("ineo.sidebarCollapsed") === "1") setSidebarCollapsed(true);
menuBtn?.addEventListener("click", toggleSidebarFromTop);
collapseBtn?.addEventListener("click", toggleSidebarFromTop);
overlayEl?.addEventListener("click", () => setDrawer(false));
mqMobile.addEventListener?.("change", () => setDrawer(false));
document.addEventListener("keydown", e => { if (e.key === "Escape" && sidebarEl.classList.contains("open") && !$("#confirmDialog")?.open && $("#modalBackdrop").classList.contains("hidden")) setDrawer(false); });
$$(".nav-item[data-view]").forEach(btn => btn.addEventListener("click", () => setView(btn.dataset.view)));
$("#clearCacheBtn").onclick = async () => { const ok = await loadAll(); if (ok) toast("Datos actualizados", "success"); };
$("#businessBtn").onclick = () => setView("settings");
$("#searchBtn").onclick = () => { setView("inventory"); setTimeout(() => $("#tableSearch")?.focus(), 100); };
$("#topSale").onclick = () => saleFormV14();
// Tooltips del menú contraído (un solo elemento flotante: no se corta con el scroll del menú).
const tipEl = document.createElement("div"); tipEl.className = "nav-tip"; tipEl.setAttribute("role", "tooltip"); document.body.appendChild(tipEl);
const hideTip = () => tipEl.classList.remove("show");
const showTip = e => {
  if (!shellEl.classList.contains("sidebar-collapsed") || mqMobile.matches) return;
  const t = e.target.closest?.("[data-tip]"); if (!t) return;
  const r = t.getBoundingClientRect();
  tipEl.textContent = t.dataset.tip; tipEl.style.left = `${r.right + 10}px`; tipEl.style.top = `${r.top + r.height / 2}px`; tipEl.classList.add("show");
};
sidebarEl.addEventListener("mouseover", showTip); sidebarEl.addEventListener("focusin", showTip);
sidebarEl.addEventListener("mouseout", hideTip); sidebarEl.addEventListener("focusout", hideTip); $(".nav")?.addEventListener("scroll", hideTip);
// Las tablas que aparecen dentro de ventanas (carrito, detalles…) también se adaptan al celular.
let _decorateFrame = 0;
new MutationObserver(() => { cancelAnimationFrame(_decorateFrame); _decorateFrame = requestAnimationFrame(() => decorateTables($("#modal"))); }).observe($("#modal"), { childList: true, subtree: true });
window.addEventListener("offline", () => setLoading(false, "Sin conexión"));
window.addEventListener("online", () => { setLoading(true, "Conectado"); loadAll(false); });


/* ========================= iNeo Gestión v14 =========================
   Mejoras integradas: código de barras, ficha de producto, mobile, reportes
   visuales, proveedores inteligentes, devoluciones mejoradas, clientes y rendimiento.
======================================================================= */

function marginPct(price, cost) { return Number(price) > 0 ? ((Number(price)-Number(cost||0))/Number(price))*100 : 0; }
function productStock(p) { return p?.variants?.length ? p.variants.reduce((s,v)=>s+Number(v.stock||0),0) : Number(p?.stock||0); }
function productCostValue(p) { return p?.variants?.length ? p.variants.reduce((s,v)=>s+Number(v.stock||0)*Number(v.cost||0),0) : Number(p?.stock||0)*Number(p?.cost||0); }
function productSearchAll(p) { return `${p.name||''} ${p.sku||''} ${p.barcode||''} ${p.category||''} ${p.brand||''} ${(p.variants||[]).map(v=>`${v.name||''} ${v.sku||''} ${v.barcode||''} ${Object.values(v.attributes||{}).join(' ')}`).join(' ')}`.toLowerCase(); }
function makeInternalBarcode(seed='') {
  let h=2166136261; const str=`${seed}|${Date.now()}|${Math.random()}`;
  for(let i=0;i<str.length;i++) h=Math.imul(h^str.charCodeAt(i),16777619);
  return `INEO${(h>>>0).toString(36).toUpperCase().slice(0,9)}`;
}

function ensureBarcodeLib() {
  if (window.JsBarcode) return Promise.resolve(true);
  if (window.__ineoBarcodePromise) return window.__ineoBarcodePromise;
  window.__ineoBarcodePromise = new Promise(resolve=>{
    const sc=document.createElement('script');
    sc.src='https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js';
    sc.onload=()=>resolve(true); sc.onerror=()=>resolve(false); document.head.appendChild(sc);
  });
  return window.__ineoBarcodePromise;
}

async function printBarcodeLabel(productId, variantId='') {
  const p=state.products.find(x=>x.id===productId); if(!p)return;
  const v=p.variants?.find(x=>x.id===variantId), name=p.name+(v?.name?` — ${v.name}`:'');
  let code=v?.barcode||p.barcode||v?.sku||p.sku;
  if(!code){
    code=makeInternalBarcode(p.name+(v?.name||''));
    try{
      if(v){ const variants=p.variants.map(x=>x.id===v.id?{...x,barcode:code}:x); await updateDocData('productos',p.id,{variants}); v.barcode=code; }
      else { await updateDocData('productos',p.id,{barcode:code}); p.barcode=code; }
      toast('Código interno generado y guardado','success');
    }catch(err){ console.warn(err); toast('Se generó el código, pero no se pudo guardar','error'); }
  }
  const ok=await ensureBarcodeLib();
  if(!ok)return toast('No se pudo cargar el generador de código de barras. Revisá tu conexión.','error');
  const w=window.open('','_blank','width=460,height=620'); if(!w)return toast('El navegador bloqueó la impresión','error');
  w.document.write(`<html><head><title>Etiqueta ${esc(name)}</title><style>body{font-family:Arial,sans-serif;margin:0;padding:24px;text-align:center}.label{width:360px;margin:30px auto;padding:24px 18px;border:1px solid #ddd;border-radius:16px}.name{font-weight:800;font-size:18px;margin-bottom:5px}.variant{color:#666;font-size:12px;margin-bottom:14px}.price{font-size:24px;font-weight:900;margin:12px 0}.code{font-size:11px;letter-spacing:1px;color:#666}svg{max-width:100%}@media print{.label{border:0}}</style></head><body><div class="label"><div class="name">${esc(p.name)}</div>${v?.name?`<div class="variant">${esc(v.name)}</div>`:''}<div class="price">${money(v?.price??p.price)}</div><svg id="barcode"></svg><div class="code">${esc(code)}</div></div><script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js"><\/script><script>window.onload=function(){try{JsBarcode('#barcode','${esc(code)}',{format:'CODE128',displayValue:false,height:62,margin:8});}catch(e){}setTimeout(function(){window.print()},250)}<\/script></body></html>`); w.document.close();
}

// Solo para lo configurado en dólares: el monto en USD, lo que gastaste y cuánto costaría hoy ("precio nuevo").
function productCostFxLine(x) {
  if (x.costCurrency !== "USD" || !(Number(x.costUsd) > 0)) return "";
  const r = fxRateOn(today());
  return `<small class="muted">${usd(x.costUsd)} · gastaste ${money(x.cost)}${Number(x.costRate) > 0 ? ` al dólar ${fxMoney(x.costRate)}` : ""}${r ? ` · hoy ${money(x.costUsd * r.rate)}` : ""}</small>`;
}
function productPriceFxLine(x) {
  if (x.priceCurrency !== "USD" || !(Number(x.priceUsd) > 0)) return "";
  const r = fxRateOn(today());
  return `<small class="muted">${usd(x.priceUsd)}${r ? ` · precio nuevo con el dólar de hoy (${fxMoney(r.rate)})` : ""}</small>`;
}

function productDetail(productId) {
  const p=state.products.find(x=>x.id===productId); if(!p)return;
  const variants=p.variants||[];
  const sales=activeSales().filter(s=>s.productId===p.id).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,12);
  const purchases=state.purchases.filter(x=>x.productId===p.id && x.status!=='anulada').sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,12);
  const moves=state.stockMoves.filter(x=>x.productId===p.id).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,12);
  const units=productStock(p), avgPrice=variants.length?variants.reduce((s,v)=>s+v.price,0)/Math.max(1,variants.length):p.price, avgCost=variants.length?variants.reduce((s,v)=>s+v.cost,0)/Math.max(1,variants.length):p.cost;
  openModal(`<div class="product-detail-v14"><div class="product-detail-hero"><div class="product-detail-photo" data-detail-photo="${p.id}" data-photo-drop="${p.id}">${photoOf(p)?`<img src="${esc(photoOf(p))}" alt="">`:`<span>${esc((p.name||'?').slice(0,1).toUpperCase())}</span>`}</div><div class="product-detail-title"><div class="eyebrow">PRODUCTO</div><h2>${esc(p.name)}</h2><div class="muted">${esc(p.category||'Sin categoría')}${p.brand?` · ${esc(p.brand)}`:''}</div><div class="detail-identifiers">${p.sku?`<span>SKU ${esc(p.sku)}</span>`:''}${p.barcode?`<span>Cód. ${esc(p.barcode)}</span>`:''}</div>${compatLine(p)?`<div class="detail-compat"><small class="muted">Compatible con</small> ${compatLine(p)}</div>`:''}${photoActionsHtml(p.id,p)}</div><div class="product-detail-actions"><button class="btn" data-edit-product="${p.id}">Editar</button><button class="btn dark" data-print-barcode="${p.id}">Imprimir código</button></div></div>
  <div class="grid product-detail-kpis"><div><span>Precio</span><strong>${money(avgPrice)}</strong>${variants.length?'':productPriceFxLine(p)}</div><div><span>Costo</span><strong>${money(avgCost)}</strong>${variants.length?'':productCostFxLine(p)}</div><div><span>Ganancia</span><strong>${money(avgPrice-avgCost)}</strong></div><div><span>Margen</span><strong>${marginPct(avgPrice,avgCost).toFixed(1)}%</strong></div><div><span>Stock</span><strong>${units}</strong></div></div>
  ${variants.length?`<div class="detail-section"><div class="section-head"><div><h3>Variantes</h3><div class="muted">Precio, costo, stock y código de cada opción.</div></div><div class="detail-copy"><button class="btn" data-copy-variants="${p.id}" title="Copia una variante por línea: iPhone: 11, iPhone: 11 Pro x2…">Copiar variantes</button><button class="btn" data-copy-variants="${p.id}" data-only-stock="1">Solo con stock</button></div></div><div class="detail-variant-grid">${variants.map(v=>`<div class="detail-variant-card"><div><strong>${esc(v.name)}</strong><small>${v.sku?`SKU ${esc(v.sku)}`:'Sin SKU'}</small>${v.barcode?`<small>Cód. ${esc(v.barcode)}</small>`:''}</div><div class="variant-numbers"><span><small>Precio</small><b>${money(v.price)}</b>${productPriceFxLine(v)}</span><span><small>Costo</small><b>${money(v.cost)}</b>${productCostFxLine(v)}</span><span><small>Stock</small><b>${v.stock}</b></span></div><div class="variant-card-actions"><button class="btn" data-print-barcode="${p.id}" data-print-variant="${v.id}">Etiqueta</button></div></div>`).join('')}</div></div>`:''}
  <div class="grid two-col detail-history-grid"><div class="detail-section"><div class="section-head"><div><h3>Últimas ventas</h3><div class="muted">Movimientos comerciales del producto.</div></div></div><div class="detail-list">${sales.map(s=>`<button class="detail-list-row" data-view-sale="${esc(s.saleGroupId||s.id)}"><span><strong>${esc(s.productName)}${s.variantName?` — ${esc(s.variantName)}`:''}</strong><small>${esc(s.date||dateFmt(s.createdAt))} · ${s.qty} u.</small></span><b>${money(saleLineNet(s))}</b></button>`).join('')||'<div class="empty">Todavía no hay ventas.</div>'}</div></div>
  <div class="detail-section"><div class="section-head"><div><h3>Últimas compras</h3><div class="muted">Entradas de mercadería.</div></div></div><div class="detail-list">${purchases.map(x=>`<div class="detail-list-row static"><span><strong>${esc(x.variantName||x.productName||p.name)}</strong><small>${esc(x.date||dateFmt(x.createdAt))} · ${x.qty} u.</small></span><b>${money(x.total||0)}</b></div>`).join('')||'<div class="empty">Todavía no hay compras.</div>'}</div></div></div>
  <div class="detail-section"><div class="section-head"><div><h3>Historial de stock</h3><div class="muted">Últimos movimientos registrados.</div></div></div><div class="detail-list">${moves.map(m=>`<div class="detail-list-row static"><span><strong>${esc(m.type||'Movimiento')} · ${esc(m.reason||'')}</strong><small>${esc(m.date||dateFmt(m.createdAt))}${m.variantName?` · ${esc(m.variantName)}`:''}</small></span><b>${Number(m.qty||0)>0?'+':''}${Number(m.qty||0)}</b></div>`).join('')||'<div class="empty">Todavía no hay movimientos.</div>'}</div></div>
  <div class="modal-actions"><button class="btn" data-close>Cerrar</button><button class="btn dark" data-edit-product="${p.id}">Editar producto</button></div></div>`);
  productPhotoLarge(p.id).then(d => photoUpgrade(p.id, d));
}

// ---- Reportes: resultado frente al dólar y mayorista vs minorista (v40) ----
function reportFxBlock(sales, groups, gross) {
  const eff = fxEffect(sales), adjusted = gross + eff;
  let usdProfit = 0, buyArs = 0, buyUsd = 0, sellArs = 0, sellUsd = 0, withFx = 0, without = 0;
  sales.forEach(x => { const L = saleLineFx(x); if (L.has) { withFx++; usdProfit += L.revenue / L.rate - L.costUsd; buyArs += L.costNominal; buyUsd += L.costUsd; sellArs += L.revenue; sellUsd += L.revenue / L.rate; } else if (L.costNominal > 0) without++; });
  const avgBuy = buyUsd > 0 ? buyArs / buyUsd : 0, avgSell = sellUsd > 0 ? sellArs / sellUsd : 0;
  const types = { minorista: { ops: 0, units: 0, revenue: 0, profit: 0 }, mayorista: { ops: 0, units: 0, revenue: 0, profit: 0 }, "": { ops: 0, units: 0, revenue: 0, profit: 0 } };
  const keyOf = (t) => t === "mayorista" || t === "minorista" ? t : "";
  sales.forEach(x => { const T = types[keyOf(x.saleType)], L = saleLineFx(x); T.revenue += L.revenue; T.profit += L.revenue - L.costNominal; T.units += L.q; });
  groups.forEach(g => { const T = types[keyOf(g.saleType)]; T.ops++; T.profit -= g.netExpense; });
  const rows = Object.entries(types).filter(([, T]) => T.ops || T.revenue).map(([k, T]) => `<div><span>${esc(saleTypeLabel(k))} · ${T.ops} venta${T.ops === 1 ? "" : "s"} · ${T.units} u.</span><strong>${money(T.revenue)}<small>ganancia ${money(T.profit)} · margen ${(T.revenue ? T.profit / T.revenue * 100 : 0).toFixed(1).replace(".", ",")}%</small></strong></div>`).join("");
  const fxCard = withFx ? `<div class="card"><div class="section-head"><div><h2>Resultado frente al dólar</h2><div class="muted">Si el dólar sube, reponer la mercadería cuesta más</div></div></div><div class="profit-summary-v14">
    <div><span>Ganancia en pesos</span><strong>${money(gross)}</strong></div>
    <div><span>Efecto del dólar desde la compra</span><strong class="fx-val ${eff < 0 ? "bad" : eff > 0 ? "good" : ""}">${eff < 0 ? "−" : eff > 0 ? "+" : ""}${money(Math.abs(eff))}</strong></div>
    <div><span>Ganancia ajustada al dólar</span><strong class="fx-val ${adjusted < 0 ? "bad" : "good"}">${money(adjusted)}</strong></div>
    <div><span>Ganancia en dólares (mercadería)</span><strong>${withFx ? usd(usdProfit) : "—"}</strong></div>
    <div><span>Dólar promedio: compra → venta</span><strong>${avgBuy && avgSell ? `${fxMoney(avgBuy)} → ${fxMoney(avgSell)} <small>${pctFmt((avgSell / avgBuy - 1) * 100)}</small>` : "—"}</strong></div>
  </div>${without ? `<div class="fx-note" style="margin-top:12px">${without} línea${without === 1 ? "" : "s"} de venta con costo en pesos (no configurado en dólares): se cuentan sin ajuste.</div>` : ""}${!withFx && !without ? `<div class="fx-note" style="margin-top:12px">Sin ventas en el período.</div>` : ""}</div>` : "";
  return `<div class="grid${withFx ? " two-col" : ""}">${fxCard}<div class="card"><div class="section-head"><div><h2>Mayorista vs minorista</h2><div class="muted">Ventas y ganancia (con gastos de venta) del período</div></div></div><div class="profit-summary-v14">${rows || '<div class="empty">Sin ventas en el período.</div>'}</div></div></div>`;
}

// ---- Reportes: gastos, ganancia neta y publicidad (v44) ----
function reportExpensesBlock(start, end, revenue, gross, operations) {
  const e = expenseSummary(start, end), net = gross - e.total, cats = Object.entries(e.byCat).sort((a, b) => b[1] - a[1]);
  const pct = (n, d) => (d > 0 ? `${(n / d * 100).toFixed(1).replace(".", ",")}%` : "—");
  const now = new Date(), months = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); }
  const monthName = (k) => { const [y, m] = k.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("es-AR", { month: "short", year: "2-digit" }).replace(/^./, c => c.toUpperCase()); };
  const byMonth = months.map(k => { const [a, b] = monthRange(k), x = expenseSummary(a, b), rev = activeSales().filter(sl => String(sl.date || "").slice(0, 7) === k).reduce((n, sl) => n + saleLineNet(sl), 0); return { k, ad: x.ad, rev }; });
  const maxAd = Math.max(1, ...byMonth.map(m => m.ad));
  return `<div class="grid two-col"><div class="card"><div class="section-head"><div><h2>Gastos y ganancia neta</h2><div class="muted">Lo que cargás como egreso en Caja se descuenta de la ganancia</div></div></div><div class="profit-summary-v14">
      <div><span>Ganancia bruta (ventas − mercadería)</span><strong>${money(gross)}</strong></div>
      <div><span>Publicidad</span><strong>−${money(e.ad)}</strong></div>
      <div><span>Otros gastos</span><strong>−${money(e.other)}</strong></div>
      <div><span>Ganancia neta</span><strong class="${net < 0 ? "fx-val bad" : "fx-val good"}">${money(net)}<small>margen neto ${pct(net, revenue)}</small></strong></div></div>
    ${cats.length ? `<div class="visual-bars" style="margin-top:14px">${cats.map(([k, v]) => `<div class="visual-bar-row"><div class="visual-bar-label"><span>${esc(EXPENSE_CATS[k])}</span><strong>${money(v)}</strong></div><div class="visual-bar-track"><i style="width:${Math.max(3, v / cats[0][1] * 100)}%"></i></div></div>`).join("")}</div>` : `<div class="fx-note" style="margin-top:12px">No hay gastos cargados en este período. Cargalos en <strong>Caja → + Movimiento</strong> eligiendo “Egreso” y su categoría (por ejemplo, Publicidad).</div>`}</div>
    <div class="card"><div class="section-head"><div><h2>Publicidad</h2><div class="muted">Cuánto invertís y qué te devuelve</div></div></div><div class="profit-summary-v14">
      <div><span>Invertido en el período</span><strong>${money(e.ad)}</strong></div>
      <div><span>Porcentaje de las ventas</span><strong>${pct(e.ad, revenue)}</strong></div>
      <div><span>Ventas por cada $1 de publicidad</span><strong>${e.ad > 0 ? `$ ${(revenue / e.ad).toFixed(2).replace(".", ",")}` : "—"}</strong></div>
      <div><span>Publicidad por venta</span><strong>${e.ad > 0 && operations ? money(e.ad / operations) : "—"}</strong></div></div>
    <div class="table-wrap" style="margin-top:14px"><table class="table"><thead><tr><th>Mes</th><th>Publicidad</th><th>Ventas</th><th>% ventas</th></tr></thead><tbody>${byMonth.map(m => `<tr><td><strong>${esc(monthName(m.k))}</strong></td><td>${m.ad ? `<div class="mini-meter"><i style="width:${Math.max(4, m.ad / maxAd * 100)}%"></i></div>` : ""}${money(m.ad)}</td><td>${money(m.rev)}</td><td>${pct(m.ad, m.rev)}</td></tr>`).join("")}</tbody></table></div></div></div>`;
}

function reportsV14() {
  const now=new Date(), isoNow=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  const monthStart=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`;
  const period=state.reportPeriod||'month';
  let start=state.reportStart||monthStart, end=state.reportEnd||isoNow;
  if(period!=='custom'){
    if(period==='month'){start=monthStart;end=isoNow;}
    else {const cutoff=new Date(now);cutoff.setDate(cutoff.getDate()-Number(period));start=`${cutoff.getFullYear()}-${String(cutoff.getMonth()+1).padStart(2,'0')}-${String(cutoff.getDate()).padStart(2,'0')}`;end=isoNow;}
  }
  const sales=activeSales().filter(s=>{const d=String(s.date||dateFmt(s.createdAt)).slice(0,10);return d!=='—'&&d>=start&&d<=end;});
  const revenue=sales.reduce((s,x)=>s+saleLineNet(x),0), productCosts=sales.reduce((s,x)=>s+Number(x.costAtSale??x.cost??0)*Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0), periodGroups=groupSales().filter(g=>g.status!=='anulada'&&g.lines.some(x=>sales.includes(x))), costs=productCosts+periodGroups.reduce((s,g)=>s+g.netExpense,0), gross=revenue-costs, margin=revenue?gross/revenue*100:0;
  const opexR=expenseSummary(start,end), netR=gross-opexR.total;
  const groups=new Set(sales.map(x=>x.saleGroupId||x.id)), units=sales.reduce((s,x)=>s+Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0), ticket=groups.size?revenue/groups.size:0;
  const aggregate=(items,keyFn,valFn)=>{const m={};items.forEach(x=>{const k=keyFn(x)||'Sin dato';m[k]=(m[k]||0)+Number(valFn(x)||0)});return Object.entries(m).sort((a,b)=>b[1]-a[1]);};
  const payments=paymentBreakdown(sales);
  const cats=aggregate(sales,s=>state.products.find(p=>p.id===s.productId)?.category,s=>saleLineNet(s));
  const top=aggregate(sales,s=>`${s.productName||'Producto'}${s.variantName?` — ${s.variantName}`:''}`,s=>Math.max(0,Number(s.qty||0)-Number(s.returnedQty||0))).slice(0,8);
  const daily={}; sales.forEach(s=>{const d=String(s.date||'').slice(0,10)||'Sin fecha';daily[d]=(daily[d]||0)+saleLineNet(s)}); const days=Object.entries(daily).sort((a,b)=>a[0].localeCompare(b[0])).slice(-14); const maxDay=Math.max(1,...days.map(x=>x[1]));
  const stockValue=state.products.reduce((s,p)=>s+productCostValue(p),0), low=state.products.filter(p=>productStock(p)<=Number(p.minStock||0)).sort((a,b)=>productStock(a)-productStock(b)).slice(0,8);
  const bars=(arr,mode='money')=>arr.length?`<div class="visual-bars">${arr.map(([k,v])=>{const max=Math.max(1,...arr.map(x=>x[1]));return `<div class="visual-bar-row"><div class="visual-bar-label"><span>${esc(k)}</span><strong>${mode==='qty'?v+' u.':money(v)}</strong></div><div class="visual-bar-track"><i style="width:${Math.max(3,v/max*100)}%"></i></div></div>`}).join('')}</div>`:'<div class="empty">Sin datos para este período.</div>';
  const monthName=(key)=>{const [y,m]=String(key).split('-').map(Number);return new Date(y,(m||1)-1,1).toLocaleDateString('es-AR',{month:'long',year:'numeric'}).replace(/^./,c=>c.toUpperCase());};
  const archives=[...(state.monthlyReports||[])].sort((a,b)=>String(b.monthKey).localeCompare(String(a.monthKey)));
  return `${pageHeader('Reportes','Analizá cualquier período y guardá cierres mensuales sin borrar el historial.')}<div class="card report-filter-card"><div class="section-head"><div><h2>Período del reporte</h2><div class="muted">El inicio de cada mes muestra solo las operaciones de ese mes; el historial anterior se conserva.</div></div></div><div class="report-periods report-periods-v14"><button class="btn ${period==='7'?'dark':''}" data-report-period="7">7 días</button><button class="btn ${period==='30'?'dark':''}" data-report-period="30">30 días</button><button class="btn ${period==='90'?'dark':''}" data-report-period="90">90 días</button><button class="btn ${period==='365'?'dark':''}" data-report-period="365">1 año</button><button class="btn ${period==='month'?'dark':''}" data-report-period="month">Este mes</button></div><div class="report-date-filter"><label>Desde<input class="input" type="date" id="reportStart" value="${esc(start)}"></label><label>Hasta<input class="input" type="date" id="reportEnd" value="${esc(end)}"></label><button class="btn dark" data-report-apply>Aplicar fechas</button></div><div class="report-month-close"><div><strong>Guardar cierre mensual</strong><small>Guarda una foto de los resultados del mes seleccionado. No borra ventas ni modifica caja o stock.</small></div><button class="btn" data-report-save-month data-start="${esc(start)}" data-end="${esc(end)}">Guardar como mes</button></div></div>
  <div class="grid stats report-kpis-v14"><div class="card stat-card"><div class="stat-head"><span>Ventas</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-cash"/></svg></span></div><div class="stat-value">${money(revenue)}</div><div class="stat-foot">${groups.size} operaciones · ${units} unidades</div></div><div class="card stat-card"><div class="stat-head"><span>Ganancia bruta</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-trend"/></svg></span></div><div class="stat-value">${money(gross)}</div><div class="stat-foot">Margen ${margin.toFixed(1)}%${opexR.total?` · neta ${money(netR)}`:''}</div></div><div class="card stat-card"><div class="stat-head"><span>Ticket promedio</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-hash"/></svg></span></div><div class="stat-value">${money(ticket)}</div><div class="stat-foot">Por operación</div></div><div class="card stat-card"><div class="stat-head"><span>Stock valorizado</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-box"/></svg></span></div><div class="stat-value">${money(stockValue)}</div><div class="stat-foot">A costo actual</div></div></div>
  ${reportExpensesBlock(start,end,revenue,gross,groups.size)}
  ${channelReportBlock(periodGroups)}
  ${reportFxBlock(sales,periodGroups,gross)}
  <div class="grid report-visual-grid"><div class="card report-chart-v14"><div class="section-head"><div><h2>Ventas por día</h2><div class="muted">Dentro del período seleccionado</div></div></div><div class="day-bars">${days.length?days.map(([d,v])=>`<div class="day-bar-wrap"><div class="day-bar-value">${money(v)}</div><div class="day-bar" style="height:${Math.max(8,v/maxDay*150)}px"></div><small>${esc(d.slice(5))}</small></div>`).join(''):'<div class="empty">Sin ventas.</div>'}</div></div><div class="card"><div class="section-head"><div><h2>Medios de pago</h2><div class="muted">Dónde se cobra más</div></div></div>${bars(payments)}</div></div>
  <div class="grid two-col"><div class="card"><div class="section-head"><div><h2>Ventas por categoría</h2><div class="muted">Distribución del período</div></div></div>${bars(cats.slice(0,8))}</div><div class="card"><div class="section-head"><div><h2>Productos más vendidos</h2><div class="muted">Por unidades</div></div></div>${bars(top,'qty')}</div></div>
  <div class="grid two-col"><div class="card"><div class="section-head"><div><h2>Para reponer</h2><div class="muted">Los productos que necesitan atención.</div></div></div><div class="mini-list">${low.map(p=>`<div class="mini-row"><span><strong>${esc(p.name)}</strong><small class="muted">${esc(p.category||'Sin categoría')}</small></span><strong>${productStock(p)} u.</strong></div>`).join('')||'<div class="empty">Todo en orden.</div>'}</div></div><div class="card"><div class="section-head"><div><h2>Rentabilidad</h2><div class="muted">Resumen económico</div></div></div><div class="profit-summary-v14"><div><span>Facturación</span><strong>${money(revenue)}</strong></div><div><span>Costo + gastos de venta</span><strong>${money(costs)}</strong></div><div><span>Gastos (publicidad y otros)</span><strong>${money(opexR.total)}</strong></div><div><span>Ganancia neta</span><strong>${money(netR)}</strong></div></div></div></div>
  <div class="card report-archive-card"><div class="section-head"><div><h2>Historial de cierres mensuales</h2><div class="muted">Los meses guardados quedan disponibles aunque cambie el mes actual.</div></div></div>${archives.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Mes</th><th>Ventas</th><th>Ganancia bruta</th><th>Publicidad</th><th>Ganancia neta</th><th>Operaciones</th><th>Unidades</th></tr></thead><tbody>${archives.map(a=>`<tr><td><strong>${esc(a.label||monthName(a.monthKey))}</strong></td><td>${money(a.revenue)}</td><td>${money(a.gross)}</td><td>${a.net!==undefined?money(a.advertising||0):'<span class="muted">—</span>'}</td><td>${a.net!==undefined?`<strong>${money(a.net)}</strong>`:'<span class="muted">—</span>'}</td><td>${Number(a.operations||0)}</td><td>${Number(a.units||0)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Todavía no guardaste cierres. Podés guardar octubre, noviembre y los meses siguientes desde el botón “Guardar como mes”.</div>'}</div>`;
}
function suppliersV14() {
  const rows=state.suppliers.map(s=>{const buys=state.purchases.filter(p=>p.supplierId===s.id), total=buys.reduce((n,x)=>n+Number(x.total||0),0), units=buys.reduce((n,x)=>n+Number(x.qty||0),0), last=buys.map(x=>x.date).filter(Boolean).sort().at(-1)||'—';return {...s,total,units,last,orders:new Set(buys.map(x=>x.purchaseGroupId||x.id)).size};}).sort((a,b)=>b.total-a.total);
  const total=rows.reduce((n,x)=>n+x.total,0), active=rows.filter(x=>x.orders>0).length;
  return `${pageHeader('Proveedores','Contactos, compras y cuánto gastás con cada proveedor.','+ Nuevo proveedor')}<div class="grid stats supplier-kpis-v14"><div class="card stat-card"><div class="stat-head"><span>Proveedores</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-hash"/></svg></span></div><div class="stat-value">${rows.length}</div><div class="stat-foot">registrados</div></div><div class="card stat-card"><div class="stat-head"><span>Con compras</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-check"/></svg></span></div><div class="stat-value">${active}</div><div class="stat-foot">proveedores activos</div></div><div class="card stat-card"><div class="stat-head"><span>Compras acumuladas</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-cash"/></svg></span></div><div class="stat-value">${money(total)}</div><div class="stat-foot">según historial cargado</div></div></div><div class="supplier-grid-v14">${rows.length?rows.map(s=>`<button class="supplier-card-v14" data-open-supplier="${s.id}"><div class="supplier-avatar-v14">${esc((s.name||'?').slice(0,1).toUpperCase())}</div><div class="supplier-card-copy"><strong>${esc(s.name)}</strong><small>${esc(s.phone||s.email||'Sin contacto')}</small><div class="supplier-tags"><span>${s.orders} compras</span><span>${s.units} u.</span></div></div><b>${money(s.total)}</b></button>`).join(''):'<div class="card empty">No hay proveedores.</div>'}</div>`;
}
function supplierProfile(id) {
  const s=state.suppliers.find(x=>x.id===id); if(!s)return; const buys=state.purchases.filter(x=>x.supplierId===id); const total=buys.reduce((n,x)=>n+Number(x.total||0),0),units=buys.reduce((n,x)=>n+Number(x.qty||0),0),groups=new Map();buys.forEach(x=>{const gid=x.purchaseGroupId||x.id;if(!groups.has(gid))groups.set(gid,{id:gid,date:x.date||dateFmt(x.createdAt),total:0,units:0});const g=groups.get(gid);g.total+=Number(x.total||0);g.units+=Number(x.qty||0)});
  openModal(`<div class="profile-modal-v14"><div class="profile-hero"><div class="profile-avatar">${esc((s.name||'?').slice(0,1).toUpperCase())}</div><div><div class="eyebrow">PROVEEDOR</div><h2>${esc(s.name)}</h2><div class="muted">${esc(s.phone||'Sin teléfono')}${s.email?` · ${esc(s.email)}`:''}</div></div></div><div class="grid profile-stats"><div class="profile-stat"><span>Total comprado</span><strong>${money(total)}</strong></div><div class="profile-stat"><span>Unidades</span><strong>${units}</strong></div><div class="profile-stat"><span>Operaciones</span><strong>${groups.size}</strong></div></div><div class="profile-section"><div class="section-head"><div><h3>Historial de compras</h3><div class="muted">Todas las compras a este proveedor.</div></div></div><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Compra</th><th>Unidades</th><th>Total</th></tr></thead><tbody>${[...groups.values()].sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(g=>`<tr><td>${esc(g.date)}</td><td>#${esc(String(g.id).slice(-6))}</td><td>${g.units}</td><td><strong>${money(g.total)}</strong></td></tr>`).join('')||'<tr><td colspan="4" class="empty">Sin compras.</td></tr>'}</tbody></table></div></div><div class="modal-actions"><button class="btn" data-close>Cerrar</button><button class="btn" data-edit-supplier="${id}">Editar</button></div></div>`);
}

function clientsV14() {
  const rows=state.clients.map(c=>{const ss=activeSales().filter(x=>x.clientId===c.id), groups=groupSales().filter(g=>g.clientId===c.id&&g.status!=='anulada'),total=ss.reduce((n,x)=>n+saleLineNet(x),0),units=ss.reduce((n,x)=>n+Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0),debt=state.debts.filter(d=>d.clientId===c.id&&d.status!=='pagada'&&d.status!=='anulada').reduce((n,d)=>n+Number(d.amount||0),0),last=groups.map(g=>g.date).sort().at(-1)||'—',avg=groups.length?total/groups.length:0;return {...c,total,units,debt,last,avg,orders:groups.length};}).sort((a,b)=>b.total-a.total);
  const total=rows.reduce((n,x)=>n+x.total,0),debt=rows.reduce((n,x)=>n+x.debt,0);
  return `${pageHeader('Clientes','Más información útil para conocer a tus mejores clientes.','+ Nuevo cliente')}<div class="grid stats client-kpis-v14"><div class="card stat-card"><div class="stat-head"><span>Clientes</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-users"/></svg></span></div><div class="stat-value">${rows.length}</div><div class="stat-foot">registrados</div></div><div class="card stat-card"><div class="stat-head"><span>Facturado</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-cash"/></svg></span></div><div class="stat-value">${money(total)}</div><div class="stat-foot">compras de clientes</div></div><div class="card stat-card"><div class="stat-head"><span>Deuda</span><span class="stat-icon"><svg class="ico" aria-hidden="true"><use href="#i-alert"/></svg></span></div><div class="stat-value">${money(debt)}</div><div class="stat-foot">saldo pendiente</div></div></div><div class="client-toolbar"><input class="input search" id="clientSearch" placeholder="Buscar por nombre, teléfono o email…"></div><div class="client-grid-v14">${rows.length?rows.map((c,i)=>`<article class="client-card-v14" data-open-client="${c.id}"><div class="client-avatar-v14">${esc((c.name||'?').slice(0,1).toUpperCase())}</div><div class="client-card-main"><div class="client-card-top"><span><strong>${esc(c.name)}</strong><small>${esc(c.phone||c.email||'Sin contacto')}</small></span><b>${money(c.total)}</b></div><div class="client-card-stats"><span><small>Compras</small><strong>${c.orders}</strong></span><span><small>Ticket</small><strong>${money(c.avg)}</strong></span><span><small>Última</small><strong>${esc(c.last)}</strong></span><span><small>Deuda</small><strong>${money(c.debt)}</strong></span></div><div class="client-card-footer"><span>${c.orders>=5?'Cliente frecuente':'Cliente'} · ${c.units} unidades</span><button type="button" class="btn client-edit-btn" data-edit-client="${c.id}">Editar cliente</button></div></div></article>`).join(''):'<div class="card empty">No hay clientes.</div>'}</div>`;
}

function clientProfileV14(c) {
  if(!c)return; const ss=activeSales().filter(x=>x.clientId===c.id),groups=groupSales().filter(g=>g.clientId===c.id&&g.status!=='anulada'),total=ss.reduce((n,x)=>n+saleLineNet(x),0),units=ss.reduce((n,x)=>n+Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0),debt=state.debts.filter(d=>d.clientId===c.id&&d.status!=='pagada'&&d.status!=='anulada').reduce((n,d)=>n+Number(d.amount||0),0),avg=groups.length?total/groups.length:0;
  const prod={};ss.forEach(x=>{const k=`${x.productName}${x.variantName?' — '+x.variantName:''}`;prod[k]=(prod[k]||0)+Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0));}); const fav=Object.entries(prod).sort((a,b)=>b[1]-a[1]).slice(0,5);
  openModal(`<div class="client-profile client-profile-v14"><div class="profile-hero"><div class="profile-avatar">${esc((c.name||'?').slice(0,1).toUpperCase())}</div><div><div class="eyebrow">CLIENTE</div><h2>${esc(c.name)}</h2><div class="muted">${esc(c.phone||'Sin teléfono')}${c.email?` · ${esc(c.email)}`:''}</div></div></div><div class="grid profile-stats"><div class="profile-stat"><span>Total comprado</span><strong>${money(total)}</strong></div><div class="profile-stat"><span>Ticket promedio</span><strong>${money(avg)}</strong></div><div class="profile-stat"><span>Unidades</span><strong>${units}</strong></div><div class="profile-stat"><span>Deuda</span><strong>${money(debt)}</strong></div></div><div class="grid two-col"><div class="profile-section"><div class="section-head"><div><h3>Productos frecuentes</h3><div class="muted">Lo que más compra este cliente.</div></div></div><div class="mini-list">${fav.map(([k,v],i)=>`<div class="mini-row"><span><b class="rank">${i+1}</b>${esc(k)}</span><strong>${v} u.</strong></div>`).join('')||'<div class="empty">Sin datos.</div>'}</div></div><div class="profile-section"><div class="section-head"><div><h3>Resumen</h3><div class="muted">Actividad comercial.</div></div></div><div class="mini-list"><div class="mini-row"><span>Compras</span><strong>${groups.length}</strong></div><div class="mini-row"><span>Última compra</span><strong>${esc(groups.map(g=>g.date).sort().at(-1)||'—')}</strong></div><div class="mini-row"><span>Estado</span><strong>${groups.length>=5?'Cliente frecuente':'Activo'}</strong></div></div></div></div><div class="profile-section"><div class="section-head"><div><h3>Historial de compras</h3><div class="muted">Últimas operaciones.</div></div></div><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Venta</th><th>Productos</th><th>Total</th><th></th></tr></thead><tbody>${groups.map(g=>`<tr><td>${esc(g.date)}</td><td>#${esc(saleCode(g))}</td><td>${g.lines.reduce((n,x)=>n+Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0)} u.</td><td><strong>${money(g.netTotal)}</strong></td><td><button class="btn" data-view-sale="${esc(g.id)}">Ver</button></td></tr>`).join('')||'<tr><td colspan="5" class="empty">Sin compras.</td></tr>'}</tbody></table></div></div><div class="modal-actions"><button class="btn" data-close>Cerrar</button><button class="btn dark" data-edit-client-modal="${c.id}">Editar cliente</button></div></div>`);
}

function saleFormV14(){
  // Mantiene la lógica robusta de v13, pero convierte el selector en un flujo más directo:
  // buscar -> seleccionar -> variante -> precio -> cantidad -> agregar.
  saleForm();
  const modal=$('#modal'); modal?.classList.add('sale-v14-host');
}


// Delegación adicional para las nuevas fichas y acciones.
document.addEventListener('click', e=>{
  const p=e.target.closest('[data-open-product]'); if(p && !e.target.closest('button,input,select')){productDetail(p.dataset.openProduct);return;}
  const pb=e.target.closest('[data-print-barcode]'); if(pb){printBarcodeLabel(pb.dataset.printBarcode,pb.dataset.printVariant||'');return;}
  const sp=e.target.closest('[data-open-supplier]'); if(sp){supplierProfile(sp.dataset.openSupplier);return;}
  const ec=e.target.closest('[data-open-client]'); if(ec && !e.target.closest('button,input,select')){clientProfileV14(state.clients.find(c=>c.id===ec.dataset.openClient));return;}
  const esale=e.target.closest('[data-edit-sale]'); if(esale){saleEditForm(esale.dataset.editSale);return;}
  const ep=e.target.closest('[data-edit-product]'); if(ep && $('#modal')?.querySelector('.product-detail-v14')){const prod=state.products.find(x=>x.id===ep.dataset.editProduct);closeModal();productForm(prod);return;}
  const es=e.target.closest('[data-edit-supplier]'); if(es && $('#modal')?.querySelector('.profile-modal-v14')){const sup=state.suppliers.find(x=>x.id===es.dataset.editSupplier);closeModal();supplierForm(sup);return;}
});

// Interacción rápida del buscador de clientes en la vista nueva.
document.addEventListener('input',e=>{if(e.target.id==='purchaseSearch'){const q=e.target.value.toLowerCase();document.querySelectorAll('.purchase-card-v2').forEach(r=>r.style.display=r.textContent.toLowerCase().includes(q)?'':'none');} if(e.target.id==='clientSearch'){const q=e.target.value.toLowerCase();document.querySelectorAll('.client-card-v14').forEach(r=>r.style.display=r.textContent.toLowerCase().includes(q)?'':'none');}});

document.addEventListener('click', e => { if (e.target.closest('#fxPill')) fxModal(); });

/* ===================== v45 =====================
   Canal de venta · pedidos y seguimiento · stock inteligente · pago combinado · escáner de códigos
   presupuestos · señas y reservas · WhatsApp · cuotas y vencimientos · cobro con Mercado Pago.
   Colecciones nuevas en Firestore: pedidos, reservas, presupuestos (se crean solas la primera vez). */
Object.assign(SOURCES, { orders: "pedidos", reservations: "reservas", quotes: "presupuestos" });
CORE_KEYS.push("orders", "reservations", "quotes");
Object.assign(state, { orders: [], reservations: [], quotes: [], stockCfg: { lead: 15, cover: 45, loaded: false } });

const CHANNELS = ["Instagram", "WhatsApp", "Tienda Nube", "Local / en persona", "Mercado Libre", "Recomendado", "Otro"];
const PAY_METHODS = ["Efectivo", "Transferencia", "Tarjeta", "Mercado Pago", "Otro"];
const CARRIERS = ["Correo Argentino", "Andreani", "OCA", "Moto / cadete", "Retiro en sucursal", "Otro"];
const pad4 = (n) => String(n).padStart(4, "0");
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const addMonths = (iso, n) => { const d = new Date(iso + "T12:00:00"), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return ymd(d); };
const fmtDay = (iso) => /^\d{4}-\d{2}-\d{2}/.test(String(iso || "")) ? String(iso).slice(0, 10).split("-").reverse().join("/") : (iso || "—");
const nextNum = (arr, key = "number") => Math.max(0, ...arr.map(x => Number(x[key]) || 0)) + 1;
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000);

/* ---------- WhatsApp ---------- */
// Arma el número internacional que pide wa.me a partir de lo que se cargó en el cliente (11 5555-1234, 011 15 5555-1234, +54 9 11 …).
function waPhone(raw) {
  const s = String(raw || ""); let d = s.replace(/\D/g, "");
  if (!d) return "";
  if (/^\s*\+/.test(s) && !/^\s*\+\s*54/.test(s)) return d; // número de otro país: se usa tal cual
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("54")) d = d.slice(2);
  d = d.replace(/^0+/, "");
  if (d.length === 11 && d[0] === "9") d = d.slice(1);
  if (d.length > 10) for (const a of [2, 3, 4]) if (d.slice(a, a + 2) === "15" && d.length - 2 === 10) { d = d.slice(0, a) + d.slice(a + 2); break; }
  if (d.length === 11 && d[0] === "9") d = d.slice(1);
  return d.length >= 8 ? "549" + d : "";
}
const waLink = (phone, text) => { const p = waPhone(phone); return `https://wa.me/${p}?text=${encodeURIComponent(text)}`; };
function waOpen(phone, text) { const w = window.open(waLink(phone, text), "_blank", "noopener"); if (!w) toast("El navegador bloqueó la ventana. Permití las ventanas emergentes para abrir WhatsApp.", "error"); }
const clientPhone = (id) => state.clients.find(c => c.id === id)?.phone || "";
function paymentText(g) { return g.payments && g.payments.length > 1 ? g.payments.map(p => `${p.method} ${money(p.amount)}`).join(" + ") : (g.payment || "—"); }
function saleTicketText(g) {
  const pend = Math.max(0, g.saleTotal - g.paidAmount);
  return [`*${state.business.name || "Mi negocio"}* · Comprobante #${saleCode(g)}`, fmtDay(g.date), "",
    ...g.lines.map(x => `• ${x.productName}${x.variantName ? " — " + x.variantName : ""} × ${x.qty} — ${money(x.total)}`),
    ...(g.shippingCharged > 0 ? [`• Envío — ${money(g.shippingCharged)}`] : []), "",
    `*Total: ${money(g.netTotal + (g.shippingCharged || 0))}*`, `Pagado: ${money(g.paidAmount)} (${paymentText(g)})`,
    ...(pend > 0 ? [`Pendiente: ${money(pend)}`] : []), "", "¡Gracias por tu compra! 🙌"].join("\n");
}
function sendSaleWa(gid) { const g = groupSales().find(x => x.id === gid); if (!g) return; waOpen(clientPhone(g.clientId), saleTicketText(g)); }
function postSaleModal(gid) {
  const g = groupSales().find(x => x.id === gid); if (!g) return;
  const phone = clientPhone(g.clientId);
  openModal(`<div class="notice good" style="text-align:center"><div style="font-size:34px">✓</div><h2>Venta #${esc(saleCode(g))} registrada</h2><div class="modal-sub">${money(g.netTotal + (g.shippingCharged || 0))} · ${esc(saleClientName(g))}${phone ? "" : " · el cliente no tiene teléfono cargado: elegís el contacto en WhatsApp"}</div></div>
    <div class="modal-actions" style="justify-content:center;flex-wrap:wrap"><button class="btn dark" data-v45-wa-sale="${esc(g.id)}">Enviar ticket por WhatsApp</button><button class="btn" data-print-sale="${esc(g.id)}">Imprimir comprobante</button><button class="btn" data-close>Listo</button></div>`);
}

/* ---------- Estructura de extras en el formulario de venta ---------- */
const SALE_EXTRAS_HTML = `
  <div class="field"><label>Canal de venta</label><select class="select" name="channel" id="saleChannel"><option value="">Sin especificar</option>${CHANNELS.map(c => `<option>${c}</option>`).join("")}</select><small class="field-help">¿Por dónde llegó esta venta? Sirve para ver qué canal rinde más.</small></div>
  <div class="field"><label>Entrega</label><select class="select" name="deliveryType" id="saleDelivery"><option value="">Entrega en el momento</option><option value="envio">Envío (con seguimiento del pedido)</option><option value="retiro">Retira después por el local</option></select></div>
  <div class="field full hidden" id="saleDeliveryBox"><div class="form-grid"><div class="field" id="saleCarrierField"><label>Transporte</label><select class="select" id="saleCarrier">${CARRIERS.map(c => `<option>${c}</option>`).join("")}</select></div><div class="field" id="saleTrackingField"><label>N° de seguimiento</label><input class="input" id="saleTracking" placeholder="Opcional: se puede cargar al despachar"></div><div class="field full"><label>Dirección / observaciones de entrega</label><input class="input" id="saleAddress" placeholder="Opcional"></div></div></div>
  <div class="field full sale-split"><label class="check-row"><input type="checkbox" id="saleSplitOn"> Dividir el cobro en varios medios (ej. efectivo + transferencia)</label><div class="split-box hidden" id="saleSplitBox"></div></div>
  <div class="field full hidden" id="saleDueWrap"><div class="notice">Esta venta deja saldo pendiente.</div><div class="form-grid" style="margin-top:10px"><div class="field"><label>El saldo vence el</label><input class="input" type="date" id="saleDueDate"><small class="field-help">Opcional. Te avisa cuando se vence.</small></div><div class="field"><label class="check-row"><input type="checkbox" id="saleCuotasOn"> Pagar el saldo en cuotas</label><div class="hidden" id="saleCuotasBox"><div class="discount-grid"><select class="select" id="saleCuotasN">${[2, 3, 4, 5, 6, 8, 10, 12].map(n => `<option value="${n}" ${n === 3 ? "selected" : ""}>${n} cuotas</option>`).join("")}</select><select class="select" id="saleCuotasKind"><option value="w">Cada semana</option><option value="q">Cada 15 días</option><option value="m" selected>Cada mes</option></select></div><label style="margin-top:8px;display:block">Primera cuota</label><input class="input" type="date" id="saleCuotasFirst"><small class="field-help" id="saleCuotasPreview"></small></div></div></div></div>
  <details class="field full sale-more" data-no-dirty><summary>Si guardás como presupuesto o reserva…</summary><div class="form-grid" style="margin-top:10px"><div class="field"><label>Validez del presupuesto (días)</label><input class="input" type="number" min="1" id="saleQuoteDays" name="quoteDays" value="7"></div>
  <div class="field"><label>La reserva se mantiene (días)</label><input class="input" type="number" min="1" id="saleReserveDays" name="reserveDays" value="15"></div></div></details>
  <div class="field full"><label class="check-row"><input type="checkbox" id="saleTicketOn"> Al terminar, ofrecerme enviar el ticket por WhatsApp</label></div>`;
const SALE_ACTIONS_HTML = `<div class="sale-secondary-actions" data-no-dirty><button type="button" class="btn" id="saleQuoteBtn">📄 Guardar como presupuesto</button><button type="button" class="btn" id="saleReserveBtn">🔖 Reservar con seña</button><button type="button" class="btn" id="saleMpBtn">Mercado Pago: link / QR</button></div><div id="saleMpPanel" class="mp-panel hidden"></div>`;

// Busca un producto o variante por código de barras o SKU exacto (lector USB o cámara).
function findByCode(code) {
  const k = String(code || "").trim().toLowerCase(); if (!k) return null;
  const eq = (a) => a && String(a).trim().toLowerCase() === k;
  for (const p of state.products) {
    const v = (p.variants || []).find(v => eq(v.barcode) || eq(v.sku));
    if (v) return { p, v };
    if (eq(p.barcode) || eq(p.sku)) return { p, v: null };
  }
  return null;
}

function saleExtrasInit(c) {
  const form = $("#saleForm"), q = (s) => form.querySelector(s);
  const el = { delivery: q("#saleDelivery"), deliveryBox: q("#saleDeliveryBox"), splitOn: q("#saleSplitOn"), splitBox: q("#saleSplitBox"), cuotasOn: q("#saleCuotasOn"), cuotasBox: q("#saleCuotasBox"), dueWrap: q("#saleDueWrap"), ticket: q("#saleTicketOn") };
  const payField = c.paymentSelect.closest(".field"), paidField = c.paidInput.closest(".field");
  const counterMode = !!state.counterMode; state.counterMode = false;
  let syncing = false;
  let rows = []; // medios del cobro dividido: { method, amount (en la moneda de la venta), manual }
  const fmtS = (ars) => c.fmtS(ars);
  const methodOpts = (sel) => PAY_METHODS.map(m => `<option ${m === sel ? "selected" : ""}>${m}</option>`).join("");
  const rowSum = () => rows.reduce((n, r) => n + (Number(r.amount) || 0), 0);

  /* --- Pago combinado --- */
  function splitInfo() {
    const info = q("#splitInfo"); if (!info) return;
    const due = c.finalTotal().due, sum = c.toArs(rowSum());
    info.className = sum > due + 0.5 ? "split-warn" : "";
    info.textContent = sum > due + 0.5 ? `Supera el total por ${fmtS(sum - due)}` : `Cobrado ${fmtS(sum)} · Falta ${fmtS(Math.max(0, due - sum))}`;
  }
  function renderSplit() {
    el.splitBox.innerHTML = rows.map((r, i) => `<div class="split-row"><select class="select" data-split-m="${i}">${methodOpts(r.method)}</select><div class="price-input-wrap"><span>${c.isUsdSale() ? "US$" : "$"}</span><input class="input" type="number" min="0" step="0.01" data-split-a="${i}" value="${r.amount === "" ? "" : r.amount}" placeholder="0"></div>${rows.length > 1 ? `<button type="button" class="btn" data-split-del="${i}" aria-label="Quitar medio">×</button>` : ""}</div>`).join("") +
      `<div class="split-foot"><button type="button" class="btn" data-split-add>+ Agregar medio</button><span id="splitInfo"></span></div>`;
    splitInfo();
  }
  function syncPaid() { // el pago recibido es la suma de los medios
    c.setAutoPay(false); c.paidInput.value = Math.round(rowSum() * 100) / 100; c.renderSaleCart();
  }
  el.splitOn.addEventListener("change", () => {
    const on = el.splitOn.checked;
    el.splitBox.classList.toggle("hidden", !on); payField.style.display = on ? "none" : ""; paidField.style.display = on ? "none" : ""; c.paidInput.readOnly = on;
    if (on) {
      const m0 = c.paymentSelect.value === "Fiado" ? "Efectivo" : c.paymentSelect.value, due = c.finalTotal().due;
      const dueUnits = c.isUsdSale() && c.rateOf() > 0 ? Math.round(due / c.rateOf() * 100) / 100 : due;
      rows = [{ method: m0, amount: dueUnits }, { method: PAY_METHODS.find(m => m !== m0) || "Transferencia", amount: "" }]; renderSplit(); syncPaid();
    } else { rows = []; c.setAutoPay(true); c.renderSaleCart(); }
    c.markDirty();
  });
  el.splitBox.addEventListener("input", (e) => {
    const a = e.target.dataset.splitA, m = e.target.dataset.splitM;
    if (a !== undefined) {
      const i = Number(a); rows[i].amount = e.target.value === "" ? "" : Number(e.target.value); rows[i].manual = true;
      if (i === 0 && rows.length === 2 && !rows[1].manual) { // 2 medios: el segundo se completa con el resto
        const dueU = c.isUsdSale() && c.rateOf() > 0 ? c.finalTotal().due / c.rateOf() : c.finalTotal().due;
        rows[1].amount = Math.max(0, Math.round((dueU - (Number(rows[0].amount) || 0)) * 100) / 100);
        const inp = el.splitBox.querySelector('[data-split-a="1"]'); if (inp) inp.value = rows[1].amount;
      }
      syncPaid();
    } else if (m !== undefined) rows[Number(m)].method = e.target.value;
  });
  el.splitBox.addEventListener("click", (e) => {
    if (e.target.closest("[data-split-add]")) { rows.push({ method: PAY_METHODS.find(m => !rows.some(r => r.method === m)) || "Otro", amount: "" }); renderSplit(); return; }
    const d = e.target.closest("[data-split-del]"); if (d) { rows.splice(Number(d.dataset.splitDel), 1); renderSplit(); syncPaid(); }
  });
  // Agrupa por medio (dos filas de efectivo se suman) y devuelve la lista en pesos.
  function splitList() {
    const m = new Map(); rows.forEach(r => { const a = Math.round(c.toArs(r.amount) * 100) / 100; if (a > 0) m.set(r.method, (m.get(r.method) || 0) + a); });
    return [...m.entries()].map(([method, amount]) => ({ method, amount }));
  }
  function payInfo(payment, paid, t) {
    if (!el.splitOn.checked) return { payList: [{ method: payment, amount: paid }], payments: null, label: payment };
    const list = splitList(), sum = list.reduce((n, r) => n + r.amount, 0);
    if (sum > t.due + 1) return { error: `Los medios de cobro suman ${money(sum)} y el total a cobrar es ${money(t.due)}.` };
    if (list.length && sum !== paid) list[list.length - 1].amount = Math.round((list[list.length - 1].amount + (paid - sum)) * 100) / 100;
    return { payList: list, payments: list.length > 1 ? list : null, label: list.length > 1 ? "Combinado" : (list[0]?.method || payment) };
  }

  /* --- Entrega / pedido --- */
  el.delivery.addEventListener("change", () => {
    const v = el.delivery.value; el.deliveryBox.classList.toggle("hidden", v !== "envio");
    c.markDirty();
  });

  /* --- Vencimiento y cuotas del saldo --- */
  const firstDefault = () => { const k = q("#saleCuotasKind").value, d = q("[name=date]").value || today(); return k === "w" ? addDays(d, 7) : k === "q" ? addDays(d, 15) : addMonths(d, 1); };
  function buildInstallments(pending) {
    const n = Number(q("#saleCuotasN").value) || 2, kind = q("#saleCuotasKind").value, first = q("#saleCuotasFirst").value || firstDefault();
    const base = Math.floor(pending / n), out = [];
    for (let i = 0; i < n; i++) out.push({ n: i + 1, dueDate: kind === "m" ? addMonths(first, i) : addDays(first, i * (kind === "q" ? 15 : 7)), amount: i === n - 1 ? pending - base * (n - 1) : base, paidAmount: 0 });
    return out;
  }
  function pendingNow() { const t = c.finalTotal(); return Math.max(0, t.due - c.paidArs()); }
  function cuotasPreview() {
    const box = q("#saleCuotasPreview"), p = pendingNow(); if (!box) return;
    if (!el.cuotasOn.checked || p <= 0) { box.textContent = ""; return; }
    const ins = buildInstallments(p); box.textContent = `${ins.length} cuotas de ${money(ins[0].amount)}${ins[0].amount !== ins[ins.length - 1].amount ? ` (la última ${money(ins[ins.length - 1].amount)})` : ""} · ${ins.map(i => fmtDay(i.dueDate).slice(0, 5)).join(", ")}`;
  }
  el.cuotasOn.addEventListener("change", () => { el.cuotasBox.classList.toggle("hidden", !el.cuotasOn.checked); if (el.cuotasOn.checked && !q("#saleCuotasFirst").value) q("#saleCuotasFirst").value = firstDefault(); cuotasPreview(); c.markDirty(); });
  ["#saleCuotasN", "#saleCuotasKind", "#saleCuotasFirst"].forEach(s => q(s).addEventListener("input", () => { if (s === "#saleCuotasKind" && !q("#saleCuotasFirst").dataset.touched) q("#saleCuotasFirst").value = firstDefault(); if (s === "#saleCuotasFirst") q(s).dataset.touched = "1"; cuotasPreview(); }));

  /* --- Ticket por WhatsApp --- */
  try { el.ticket.checked = localStorage.getItem("ineoTicketWa") === "1"; } catch {}
  el.ticket.addEventListener("change", () => { try { localStorage.setItem("ineoTicketWa", el.ticket.checked ? "1" : "0"); } catch {} });

  /* --- Escáner: lector USB (escribe el código + Enter) y cámara --- */
  function scanAdd(code) {
    const m = findByCode(code);
    if (!m) { toast(`No encontré ningún producto con el código ${code}`, "error"); return { ok: false, msg: `Código ${code} no encontrado` }; }
    const { p, v } = m, label = `${p.name}${v ? " — " + v.name : ""}`;
    if (p.variants.length && !v) { c.setSelectedProduct(p.id); toast(`${p.name}: elegí la variante`); return { ok: false, msg: `${p.name}: elegí la variante en pantalla` }; }
    if ((v ? v.stock : p.stock) <= 0) { toast(`${label} no tiene stock`, "error"); return { ok: false, msg: `${label}: sin stock` }; }
    c.setSelectedProduct(p.id);
    if (v) { c.variantSelect.value = v.id; c.variantSelect.dispatchEvent(new Event("change")); }
    c.qtyInput.value = 1;
    const before = c.cart.reduce((n, x) => n + x.qty, 0);
    q("#addSaleItem").click();
    const added = c.cart.reduce((n, x) => n + x.qty, 0) > before;
    c.setSelectedProduct(""); c.searchInput.value = ""; c.searchInput.focus();
    if (added) toast(`+1 ${label}`, "success");
    return { ok: added, msg: added ? `+1 ${label}` : `${label}: no se pudo agregar` };
  }
  c.searchInput.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return; const val = c.searchInput.value.trim(); if (!val) return;
    if (findByCode(val)) { e.preventDefault(); scanAdd(val); }
    else if (/^[A-Za-z0-9\-_.]{6,}$/.test(val) && !c.searchInput.dataset.hasMatches) { /* texto normal: la búsqueda ya filtra */ }
  });
  // Si el foco se perdió (se tocó fuera de un campo), lo que "escribe" el lector se manda al buscador.
  const wedge = (e) => {
    const t = e.target, editable = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (editable || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || !$("#saleForm")) return;
    (counterMode ? $("#ctrScan") : c.searchInput)?.focus();
  };
  document.addEventListener("keydown", wedge, true); onModalClose(() => document.removeEventListener("keydown", wedge, true));
  let camStop = null;
  function openCam() {
    camStop?.();
    const ov = openCamOverlay({ hint: "Apuntá al código de barras", onCode: (code) => scanAdd(code) });
    camStop = ov.close;
  }
  q("#saleScanCam")?.addEventListener("click", openCam);
  onModalClose(() => camStop?.());

  /* --- Presupuesto, reserva y Mercado Pago --- */
  const cartItems = () => c.cart.map(x => ({ productId: x.productId, productName: x.productName, variantId: x.variantId || "", variantName: x.variantName || "", sku: x.sku || "", qty: x.qty, price: x.price }));
  async function saveQuote() {
    if (!c.cart.length) return toast("Agregá al menos un producto al carrito.", "error");
    if (!ensureOnline()) return;
    const f = new FormData(form), t = c.finalTotal(), clientId = f.get("clientId") || "", cl = state.clients.find(x => x.id === clientId), date = f.get("date") || today();
    const days = Math.max(1, Number(f.get("quoteDays")) || 7), btn = q("#saleQuoteBtn"); btn.disabled = true;
    try {
      const data = { number: nextNum(state.quotes), date, validUntil: addDays(date, days), clientId, clientName: cl?.name || "", clientPhone: cl?.phone || "", items: cartItems(), subtotal: t.sub, discount: t.discount, shippingCharged: t.ship, total: t.full, status: "pendiente", channel: f.get("channel") || "", notes: f.get("notes") || "" };
      const id = await addDocData("presupuestos", data);
      await loadAll(true, ["quotes"]); closeModal(); toast(`Presupuesto #${pad4(data.number)} guardado`, "success"); quoteShareModal(id);
    } catch (err) { console.error(err); btn.disabled = false; toast(errMsg(err, "No se pudo guardar el presupuesto."), "error"); }
  }
  async function reserve() {
    if (form.dataset.submitting === "1") return;
    if (!c.cart.length) return toast("Agregá al menos un producto al carrito.", "error");
    if (c.isUsdSale()) return toast("Las reservas se hacen en pesos.", "error");
    if (!ensureOnline()) return;
    const f = new FormData(form), clientId = f.get("clientId") || "", cl = state.clients.find(x => x.id === clientId);
    if (!clientId) return toast("Elegí el cliente: la reserva queda a su nombre.", "error");
    const t = c.finalTotal(), paid = c.paidArs();
    if (!(paid > 0)) return toast("Cargá la seña en “Pago recibido” (o en el cobro dividido).", "error");
    if (paid >= t.due) return toast("La seña cubre todo el total: registrá una venta normal.", "error");
    const pi = payInfo(f.get("payment"), paid, t); if (pi.error) return toast(pi.error, "error");
    const date = f.get("date") || today(), days = Math.max(1, Number(f.get("reserveDays")) || 15), number = nextNum(state.reservations), resRef = doc(collection(db, "reservas"));
    form.dataset.submitting = "1"; const btn = q("#saleReserveBtn"); btn.disabled = true;
    try {
      await runTransaction(db, async tx => {
        const byProduct = new Map(); c.cart.forEach(it => { if (!byProduct.has(it.productId)) byProduct.set(it.productId, []); byProduct.get(it.productId).push(it); });
        const prepared = []; for (const [pid, items] of byProduct) { const ref = doc(db, "productos", pid), snap = await tx.get(ref); if (!snap.exists()) throw new Error(`El producto ${items[0].productName} ya no existe`); prepared.push({ ref, cur: normalizeProduct({ id: snap.id, ...snap.data() }), items }); }
        for (const g of prepared) {
          const variants = g.cur.variants.map(v => ({ ...v })); let simple = g.cur.stock;
          for (const it of g.items) {
            const cv = variants.find(v => v.id === it.variantId), before = cv ? cv.stock : simple;
            if (before < it.qty) throw new Error(`Stock insuficiente para ${it.productName}${cv ? " — " + cv.name : ""}. Disponible: ${before}`);
            if (cv) cv.stock -= it.qty; else simple -= it.qty;
            tx.set(doc(collection(db, "movimientosStock")), { actor: "Administrador", productId: it.productId, productName: it.productName, variantId: it.variantId || "", variantName: it.variantName || "", type: "salida", qty: it.qty, reason: `Reserva #${pad4(number)}`, date, beforeStock: before, afterStock: before - it.qty, reservationId: resRef.id, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          }
          tx.update(g.ref, g.cur.variants.length ? { variants, stock: variants.reduce((n, v) => n + v.stock, 0), updatedAt: serverTimestamp() } : { stock: simple, updatedAt: serverTimestamp() });
        }
        pi.payList.forEach(pm => { if (pm.amount > 0) tx.set(doc(collection(db, "movimientosCaja")), { type: "ingreso", amount: pm.amount, concept: "Seña de reserva", reference: resRef.id, reservationId: resRef.id, payment: pm.method, date, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }); });
        tx.set(resRef, { number, date, expiresAt: addDays(date, days), clientId, clientName: cl?.name || "", clientPhone: cl?.phone || "", items: cartItems(), subtotal: t.sub, discount: t.discount, shippingCharged: t.ship, total: t.due, deposits: pi.payList.map(p => ({ date, amount: p.amount, method: p.method })), paid, status: "activa", channel: f.get("channel") || "", notes: f.get("notes") || "", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      });
      closeModal(); toast(`Reserva #${pad4(number)} guardada: stock descontado y seña en caja`, "success"); await loadAll(true, ["reservations", "products", "cash", "stockMoves"]);
    } catch (err) { console.error(err); form.dataset.submitting = ""; btn.disabled = false; toast(errMsg(err, "No se pudo guardar la reserva."), "error"); }
  }
  async function mpPay() {
    const t = c.finalTotal(), panel = q("#saleMpPanel"), amount = Math.round(t.due);
    if (!(amount > 0)) return toast("Primero agregá productos: no hay nada para cobrar.", "error");
    panel.classList.remove("hidden"); panel.innerHTML = '<div class="muted">Generando link de pago…</div>';
    const markPaid = `<button type="button" class="btn" data-mp-paid>Ya me pagó: marcar como cobrado por Mercado Pago</button>`;
    try {
      const r = await fetch("/api/mp-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: `${state.business.name || "Compra"} · ${c.cart.reduce((n, x) => n + x.qty, 0)} producto(s)`, amount, reference: "venta-" + Date.now() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.link) throw Object.assign(new Error(j.error || "sin_link"), { notConfigured: r.status === 501 || r.status === 404 });
      const phone = clientPhone(q("#saleClient").value), msg = `Hola! Te paso el link para pagar ${money(amount)} con Mercado Pago:\n${j.link}`;
      panel.innerHTML = `<div class="mp-grid"><img alt="QR de pago" width="170" height="170" src="https://api.qrserver.com/v1/create-qr-code/?size=170x170&data=${encodeURIComponent(j.link)}"><div><strong>${money(amount)}</strong><div class="muted">El cliente escanea el QR o abre el link y paga con Mercado Pago.</div><input class="input" readonly value="${esc(j.link)}" onclick="this.select()"><div class="mp-btns"><button type="button" class="btn" data-mp-copy="${esc(j.link)}">Copiar link</button><a class="btn" target="_blank" rel="noopener" href="${esc(waLink(phone, msg))}">Enviar por WhatsApp</a></div>${markPaid}</div></div>`;
    } catch (err) {
      const alias = state.business.mpAlias || "";
      panel.innerHTML = `<div class="notice">${err.notConfigured ? "El link con monto exacto todavía no está activado (hace falta cargar el token de Mercado Pago en el hosting: mirá CONFIGURAR-MERCADOPAGO.md)." : "No pude generar el link ahora (sin conexión o Mercado Pago no respondió)."} Mientras tanto, el cliente puede transferirte <strong>${money(amount)}</strong> a tu alias.</div><div class="mp-alias"><label>Tu alias o CVU de Mercado Pago</label><div class="discount-grid"><input class="input" id="mpAliasInput" value="${esc(alias)}" placeholder="ej. ineo.cases.mp"><button type="button" class="btn" data-mp-alias-save>Guardar</button></div></div>${alias ? `<div class="mp-grid"><img alt="QR del alias" width="150" height="150" src="https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(alias)}"><div><strong>${esc(alias)}</strong><div class="muted">Monto a transferir: ${money(amount)}</div><div class="mp-btns"><button type="button" class="btn" data-mp-copy="${esc(alias)}">Copiar alias</button></div></div></div>` : ""}${markPaid}`;
    }
  }
  panelEvents();
  function panelEvents() {
    q("#saleMpPanel").addEventListener("click", async (e) => {
      const cp = e.target.closest("[data-mp-copy]"); if (cp) { try { await navigator.clipboard.writeText(cp.dataset.mpCopy); toast("Copiado", "success"); } catch { toast("No pude copiar: seleccionalo y copialo a mano", "error"); } return; }
      if (e.target.closest("[data-mp-paid]")) { if (el.splitOn.checked) { el.splitOn.checked = false; el.splitOn.dispatchEvent(new Event("change")); } c.paymentSelect.value = "Mercado Pago"; c.paymentSelect.dispatchEvent(new Event("change")); c.setAutoPay(true); c.renderSaleCart(); toast("Listo: el cobro quedó como Mercado Pago. Confirmá la venta.", "success"); return; }
      if (e.target.closest("[data-mp-alias-save]")) { const v = q("#mpAliasInput").value.trim(); try { await setDoc(doc(db, "configuracion", "general"), { mpAlias: v }, { merge: true }); state.business.mpAlias = v; toast("Alias guardado", "success"); mpPay(); } catch (err) { toast(errMsg(err, "No se pudo guardar el alias."), "error"); } }
    });
  }
  q("#saleQuoteBtn").addEventListener("click", saveQuote); q("#saleReserveBtn").addEventListener("click", reserve); q("#saleMpBtn").addEventListener("click", mpPay);

  /* --- Datos precargados (presupuesto, reserva o modo escáner) --- */
  const banner = q("#saleDraftBanner");
  if (c.draft) {
    const d = c.draft; banner.classList.remove("hidden");
    banner.innerHTML = d.waitId ? `Vendiendo lo que esperaba <strong>${esc(state.waitlist.find(w => w.id === d.waitId)?.clientName || "el cliente")}</strong>. Al confirmar, sale de la lista de espera.` : d.mode === "compat" ? "Agregué el producto al carrito. Revisá la cantidad y completá el cobro." : d.reservationId ? `Completando la <strong>reserva #${pad4(d.number)}</strong>. Ya se cobró una seña de <strong>${money(d.priorPaid)}</strong>: acá se cobra el saldo. El stock ya estaba descontado.` : d.quoteId ? `Convirtiendo el <strong>presupuesto #${pad4(d.number)}</strong> en venta con los precios pactados.` : d.mode === "reserve" ? `Armá el carrito, elegí el cliente, cargá la seña en <strong>Pago recibido</strong> y tocá <strong>Reservar con seña</strong>. Los productos salen del stock disponible.` : `Armá el carrito y tocá <strong>Guardar como presupuesto</strong>. No toca el stock ni la caja.`;
    if (d.clientId) q("#saleClient").value = d.clientId;
    if (d.channel) q("#saleChannel").value = d.channel;
    if (d.notes) q("[name=notes]").value = d.notes;
    const skipped = [];
    (d.items || []).forEach(it => {
      const p = state.products.find(x => x.id === it.productId), v = p?.variants.find(x => x.id === it.variantId), src = v || p, res = Number(it.resQty) || 0;
      if (!p || (Number(src.stock) || 0) + res < it.qty) { skipped.push(`${it.productName}${it.variantName ? " — " + it.variantName : ""}`); return; }
      c.cart.push({ productId: p.id, productName: p.name, variantId: v?.id || "", variantName: v?.name || "", sku: v?.sku || p.sku || "", qty: it.qty, price: it.price, priceUsd: 0, costAtSale: src.cost ?? 0, costCurrencyAtSale: src.costCurrency === "USD" ? "USD" : "ARS", costUsdAtSale: src.costCurrency === "USD" ? (src.costUsd || 0) : 0, costRateAtSale: src.costCurrency === "USD" ? (src.costRate || 0) : 0, costDateAtSale: src.costCurrency === "USD" ? (src.costDate || "") : "", resQty: res });
    });
    if (d.discount > 0) { c.discountType.value = "amount"; c.discountValue.value = d.discount; }
    if (d.shippingCharged > 0) { const on = q("#saleShipChargedOn"); on.checked = true; on.dispatchEvent(new Event("change")); q("#saleShippingCharged").value = d.shippingCharged; }
    if (d.reservationId || d.quoteId) { c.curEl.value = "ARS"; c.curEl.closest(".field").style.display = "none"; }
    if (d.reservationId || d.quoteId) { q("#saleQuoteBtn").style.display = "none"; q("#saleReserveBtn").style.display = "none"; }
    if (skipped.length) toast(`Sin stock suficiente, no se agregó: ${skipped.join(", ")}`, "error");
    c.renderSaleCart();
  } else if (state.quickScan) { banner.classList.remove("hidden"); banner.innerHTML = "<strong>Modo escáner:</strong> pasá cada producto por el lector (o tocá “Escanear con la cámara”) y se suma solo al carrito."; setTimeout(() => c.searchInput.focus(), 80); }
  state.quickScan = false;

  const CT = counterMode ? counterInit(c, { form, q }) : null;
  return {
    refresh() {
      CT?.refresh();
      el.dueWrap.classList.toggle("hidden", pendingNow() <= 0);
      if (el.splitOn.checked) {
        if (rows.length === 2 && !rows[1].manual && !syncing) { // con 2 medios, el segundo sigue al total (descuento, envío, etc.)
          const dueU = c.isUsdSale() && c.rateOf() > 0 ? c.finalTotal().due / c.rateOf() : c.finalTotal().due, want = Math.max(0, Math.round((dueU - (Number(rows[0].amount) || 0)) * 100) / 100);
          if (want !== (Number(rows[1].amount) || 0)) { syncing = true; rows[1].amount = want; const inp = el.splitBox.querySelector('[data-split-a="1"]'); if (inp) inp.value = want; syncPaid(); syncing = false; return; }
        }
        splitInfo();
      }
      cuotasPreview();
    },
    wantTicket: () => el.ticket.checked,
    paymentLabel: (payment) => { if (!el.splitOn.checked) return null; const l = splitList(); return l.length > 1 ? "Combinado" : (l[0]?.method || payment); },
    collect(payment, paid, t) {
      const pi = payInfo(payment, paid, t); if (pi.error) return { error: pi.error };
      const out = { payList: pi.payList, payments: pi.payments, channel: q("#saleChannel").value || "", deliveryType: el.delivery.value || "", order: null, dueDate: "", installments: null };
      if (out.deliveryType) out.order = { type: out.deliveryType, carrier: out.deliveryType === "envio" ? q("#saleCarrier").value : "", tracking: out.deliveryType === "envio" ? q("#saleTracking").value.trim() : "", address: out.deliveryType === "envio" ? q("#saleAddress").value.trim() : "" };
      const pending = Math.max(0, t.due - paid);
      if (pending > 0) {
        if (el.cuotasOn.checked) { const first = q("#saleCuotasFirst").value || firstDefault(); if (!/^\d{4}-\d{2}-\d{2}$/.test(first)) return { error: "Elegí la fecha de la primera cuota." }; q("#saleCuotasFirst").value = first; out.installments = buildInstallments(Math.round(pending)); out.dueDate = out.installments[0].dueDate; }
        else out.dueDate = q("#saleDueDate").value || "";
      }
      return out;
    }
  };
}

/* ---------- Presupuestos: compartir, link público e impresión ---------- */
const quoteUrl = (id) => new URL("presupuesto.html?id=" + encodeURIComponent(id), location.href).href;
function quoteText(qt) {
  return [`*${state.business.name || "Presupuesto"}* · Presupuesto #${pad4(qt.number)}`, `Válido hasta el ${fmtDay(qt.validUntil)}`, "",
    ...qt.items.map(x => `• ${x.productName}${x.variantName ? " — " + x.variantName : ""} × ${x.qty} — ${money(x.qty * x.price)}`),
    ...(qt.discount > 0 ? [`Descuento: −${money(qt.discount)}`] : []), ...(qt.shippingCharged > 0 ? [`Envío: ${money(qt.shippingCharged)}`] : []), "", `*Total: ${money(qt.total)}*`, "", `Ver el detalle: ${quoteUrl(qt.id)}`].join("\n");
}
function quoteShareModal(id) {
  const qt = state.quotes.find(x => x.id === id); if (!qt) return;
  openModal(`<div class="notice good" style="text-align:center"><h2>Presupuesto #${pad4(qt.number)} listo</h2><div class="modal-sub">${money(qt.total)} · válido hasta el ${fmtDay(qt.validUntil)}. No tocó stock ni caja.</div></div><div class="field" style="margin-top:12px"><label>Link para el cliente</label><input class="input" readonly value="${esc(quoteUrl(qt.id))}" onclick="this.select()"></div>
    <div class="modal-actions" style="flex-wrap:wrap"><button class="btn" data-v45-quote-copy="${esc(qt.id)}">Copiar link</button><button class="btn dark" data-v45-quote-wa="${esc(qt.id)}">Enviar por WhatsApp</button><button class="btn" data-v45-quote-print="${esc(qt.id)}">PDF / Imprimir</button><button class="btn" data-close>Cerrar</button></div>`);
}
function printQuote(qt) {
  const html = `<html><head><title>Presupuesto ${pad4(qt.number)}</title><style>body{font-family:Arial,sans-serif;padding:30px;max-width:640px;margin:auto;color:#111}h1{font-size:24px;margin:0}small{color:#777}table{width:100%;border-collapse:collapse;margin-top:18px}td,th{padding:9px 6px;border-bottom:1px solid #eee;text-align:left}th:last-child,td:last-child,th:nth-child(3),td:nth-child(3),th:nth-child(2),td:nth-child(2){text-align:right}.total{font-size:22px;font-weight:800;margin-top:18px;text-align:right}</style></head><body><h1>${esc(state.business.name || "")}</h1><small>Presupuesto #${pad4(qt.number)} · ${esc(fmtDay(qt.date))} · válido hasta el ${esc(fmtDay(qt.validUntil))}</small>${qt.clientName ? `<p>Para: <strong>${esc(qt.clientName)}</strong></p>` : ""}<table><thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th><th>Total</th></tr></thead><tbody>${qt.items.map(x => `<tr><td>${esc(x.productName)}${x.variantName ? " — " + esc(x.variantName) : ""}</td><td>${x.qty}</td><td>${money(x.price)}</td><td>${money(x.qty * x.price)}</td></tr>`).join("")}</tbody></table>${qt.discount > 0 ? `<div style="text-align:right;margin-top:10px">Descuento −${money(qt.discount)}</div>` : ""}${qt.shippingCharged > 0 ? `<div style="text-align:right">Envío ${money(qt.shippingCharged)}</div>` : ""}<div class="total">Total ${money(qt.total)}</div>${qt.notes ? `<p><small>${esc(qt.notes)}</small></p>` : ""}</body></html>`;
  const w = window.open("", "_blank", "width=720,height=800"); if (!w) return toast("El navegador bloqueó la ventana de impresión", "error");
  w.document.write(html); w.document.close(); w.focus(); setTimeout(() => w.print(), 250);
}

/* ---------- Caja de una venta: soporta cobro dividido en varios medios ---------- */
function syncSaleIncome(tx, g, date, list) {
  const docs = state.cash.filter(x => x.saleGroupId === g.id && x.status !== "anulado" && x.type === "ingreso" && x.concept === "Venta");
  const want = list.filter(p => p.amount > 0);
  want.forEach((p, i) => {
    const base = { type: "ingreso", amount: p.amount, concept: "Venta", reference: g.id, payment: p.method, date, saleGroupId: g.id, status: "activo", updatedAt: serverTimestamp() };
    if (docs[i]) tx.update(doc(db, "movimientosCaja", docs[i].id), base); else tx.set(doc(collection(db, "movimientosCaja")), { ...base, createdAt: serverTimestamp() });
  });
  docs.slice(want.length).forEach(x => tx.update(doc(db, "movimientosCaja", x.id), { status: "anulado", updatedAt: serverTimestamp() }));
}
// Qué devolver a la caja al anular una venta: cada medio con lo que se cobró y, si hubo seña previa, esa parte aparte.
function reverseList(g) {
  const list = (g.payments && g.payments.length > 1 ? g.payments : [{ method: g.payment, amount: g.paidAmount }]).map(p => ({ ...p }));
  const sum = list.reduce((n, p) => n + p.amount, 0), prior = Number(g.lines[0]?.priorPaid) || 0;
  if (g.payments && g.payments.length > 1) { const rest = g.paidAmount - sum; if (rest > 0.5) list.push({ method: "Seña de reserva", amount: rest }); }
  else if (prior > 0) { list[0].amount = Math.max(0, g.paidAmount - prior); list.push({ method: "Seña de reserva", amount: prior }); }
  return list.filter(p => p.amount > 0);
}
// Datos del formulario de edición de una venta tal como están hoy (para cambiar solo un dato, p. ej. el costo real del envío).
function saleEditFD(g, over = {}) {
  const f = new FormData();
  g.lines.forEach(x => { f.set(`qty_${x.id}`, x.qty); f.set(`price_${x.id}`, x.unitPrice); });
  const base = { date: g.date, clientId: g.clientId || "", payment: g.payment, saleType: g.saleType || "", fxRate: g.saleFxRate || "", paidAmount: g.paidAmount, shippingCost: g.shippingCost, shippingCharged: g.shippingCharged, otherCost: g.otherCost, notes: g.notes || "" };
  Object.entries({ ...base, ...over }).forEach(([k, v]) => f.set(k, v));
  if (g.payments?.length > 1 && !("splitJson" in over)) f.set("splitJson", JSON.stringify(g.payments));
  return f;
}
// Edición de una venta: canal y cobro dividido.
function editSplitInit(g, form) {
  const on = form.querySelector("#editSplitOn"), box = form.querySelector("#editSplitBox"); if (!on) return;
  const prior = Math.max(0, Number(g.lines[0]?.priorPaid) || 0), opts = (s) => PAY_METHODS.map(m => `<option ${m === s ? "selected" : ""}>${m}</option>`).join("");
  let rows = g.payments?.length > 1 ? g.payments.map(p => ({ method: p.method, amount: p.amount })) : [{ method: PAY_METHODS.includes(g.payment) ? g.payment : "Efectivo", amount: Math.max(0, g.paidAmount - prior) }, { method: "Transferencia", amount: "" }];
  const sync = () => { form.elements.paidAmount.value = rows.reduce((n, r) => n + (Number(r.amount) || 0), 0) + prior; };
  const draw = () => { box.innerHTML = rows.map((r, i) => `<div class="split-row"><select class="select" data-es-m="${i}">${opts(r.method)}</select><div class="price-input-wrap"><span>$</span><input class="input" type="number" min="0" step="0.01" data-es-a="${i}" value="${r.amount}"></div>${rows.length > 1 ? `<button type="button" class="btn" data-es-del="${i}">×</button>` : ""}</div>`).join("") + `<div class="split-foot"><button type="button" class="btn" data-es-add>+ Agregar medio</button></div>`; };
  on.checked = g.payments?.length > 1; box.classList.toggle("hidden", !on.checked); if (on.checked) draw();
  on.onchange = () => { box.classList.toggle("hidden", !on.checked); if (on.checked) { draw(); sync(); } };
  box.addEventListener("input", (e) => { const a = e.target.dataset.esA, m = e.target.dataset.esM; if (a !== undefined) { rows[+a].amount = e.target.value === "" ? "" : Number(e.target.value); sync(); } else if (m !== undefined) rows[+m].method = e.target.value; });
  box.addEventListener("click", (e) => { if (e.target.closest("[data-es-add]")) { rows.push({ method: PAY_METHODS.find(m => !rows.some(r => r.method === m)) || "Otro", amount: "" }); draw(); return; } const d = e.target.closest("[data-es-del]"); if (d) { rows.splice(+d.dataset.esDel, 1); draw(); sync(); } });
  form._getSplit = () => on.checked ? rows.filter(r => Number(r.amount) > 0).map(r => ({ method: r.method, amount: Number(r.amount) })) : null;
}
function editSplitApply(form, f) {
  if (!form._getSplit) return; const list = form._getSplit();
  if (list === null) { f.set("splitJson", "null"); return; }
  const m = new Map(); list.forEach(r => m.set(r.method, (m.get(r.method) || 0) + r.amount));
  const grouped = [...m.entries()].map(([method, amount]) => ({ method, amount }));
  f.set("splitJson", JSON.stringify(grouped)); f.set("payment", grouped.length > 1 ? "Combinado" : (grouped[0]?.method || f.get("payment")));
}

/* ---------- Cuotas y vencimientos de deudas ---------- */
function applyInstallments(cur, amount) {
  if (!Array.isArray(cur.installments) || !cur.installments.length) return {};
  let left = amount; const ins = cur.installments.map(i => ({ ...i }));
  for (const i of ins) { if (left <= 0) break; const need = i.amount - (i.paidAmount || 0); if (need <= 0.5) continue; const take = Math.min(need, left); i.paidAmount = (i.paidAmount || 0) + take; left -= take; }
  const next = ins.find(i => (i.paidAmount || 0) < i.amount - 0.5);
  return { installments: ins, dueDate: next ? next.dueDate : "" };
}
function payDebtDefault(d) {
  const next = Array.isArray(d.installments) ? d.installments.find(i => (i.paidAmount || 0) < i.amount - 0.5) : null;
  return next ? Math.min(Number(d.amount) || 0, Math.round(next.amount - (next.paidAmount || 0))) : (Number(d.amount) || 0);
}
function debtWaText(d) {
  const sale = d.saleId ? groupSales().find(x => x.id === d.saleId) : null, first = String(d.clientName || "").split(" ")[0], next = Array.isArray(d.installments) ? d.installments.find(i => (i.paidAmount || 0) < i.amount - 0.5) : null;
  const when = sale ? ` de tu compra del ${fmtDay(sale.date)} (#${saleCode(sale)})` : (d.detail ? ` (${d.detail})` : "");
  return `Hola${first ? " " + first : ""}! Te escribo de ${state.business.name || "la tienda"}. Te quedan ${money(d.amount)} pendientes${when}.${next ? ` La próxima cuota (${money(next.amount - (next.paidAmount || 0))}) vence el ${fmtDay(next.dueDate)}.` : d.dueDate ? ` Vence el ${fmtDay(d.dueDate)}.` : ""} ¿Cuándo podés abonar? Gracias! 🙌`;
}
function dueChip(d) {
  if (!d.dueDate) return '<span class="muted">—</span>';
  const n = daysBetween(today(), d.dueDate), cls = n < 0 ? "chip-red" : n <= 7 ? "chip-amber" : "chip-gray";
  return `${fmtDay(d.dueDate)}<br><span class="chip ${cls}">${n < 0 ? `Vencida hace ${-n} d` : n === 0 ? "Vence hoy" : `en ${n} d`}</span>`;
}
function debtsV45() {
  const pending = state.debts.filter(d => d.status !== "pagada" && d.status !== "anulada").sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
  const paid = state.debts.filter(d => d.status === "pagada"), t0 = today(), overdue = pending.filter(d => d.dueDate && d.dueDate < t0);
  const inst = (d) => { if (!Array.isArray(d.installments) || !d.installments.length) return ""; const done = d.installments.filter(i => (i.paidAmount || 0) >= i.amount - 0.5).length; return `<div class="muted">Cuota ${Math.min(done + 1, d.installments.length)} de ${d.installments.length}</div>`; };
  const row = (d) => `<tr><td>${esc(d.date || dateFmt(d.createdAt))}</td><td><strong>${esc(d.clientName || "—")}</strong></td><td>${esc(d.detail || "—")}${inst(d)}</td><td>${money(d.amount)}</td><td>${dueChip(d)}</td><td class="actions"><button class="btn dark" data-pay-debt="${d.id}">Cobrar</button> <button class="btn" data-debt-wa="${d.id}">Recordar</button> <button class="btn" data-debt-due="${d.id}">Vencimiento</button></td></tr>`;
  const stat = (label, val, foot, ic) => `<div class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${ico(ic)}</span></div><div class="stat-value">${val}</div><div class="stat-foot">${foot}</div></div>`;
  return `${pageHeader("Fiados / Deudas", "Las deudas pendientes aparecen acá con su vencimiento; las cobradas quedan guardadas en el historial.", "+ Nueva deuda")}<div class="grid stats">${stat("Total pendiente", money(pending.reduce((s, d) => s + Number(d.amount || 0), 0)), "Saldo de todas las cuentas", "cash")}${stat("Deudas pendientes", pending.length, "Cuentas abiertas", "hash")}${stat("Vencidas", overdue.length, overdue.length ? money(overdue.reduce((s, d) => s + Number(d.amount || 0), 0)) + " para reclamar" : "Todo al día", "alert")}</div>
  <div class="section-head"><h3>Deudas pendientes</h3><button type="button" class="btn" id="togglePaidDebts">Deudas anteriores (${paid.length})</button></div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Cliente</th><th>Detalle</th><th>Saldo</th><th>Vence</th><th></th></tr></thead><tbody>${pending.length ? pending.map(row).join("") : `<tr><td colspan="6" class="empty">No hay deudas pendientes.</td></tr>`}</tbody></table></div>
  <div id="paidDebtsPanel" class="history-archive hidden"><h3>Deudas anteriores · pagadas</h3><p class="muted">Se conservan los registros para consultar el historial.</p><div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Cliente</th><th>Detalle</th><th>Monto</th><th>Estado</th></tr></thead><tbody>${paid.length ? paid.map(d => `<tr><td>${esc(d.date || dateFmt(d.createdAt))}</td><td><strong>${esc(d.clientName || "—")}</strong></td><td>${esc(d.detail || "—")}</td><td>${money(d.originalAmount ?? d.paidAmount ?? d.amount)}</td><td><span class="badge">Pagada</span></td></tr>`).join("") : `<tr><td colspan="5" class="empty">Todavía no hay deudas cobradas.</td></tr>`}</tbody></table></div></div>`;
}
function debtDueModal(id) {
  const d = state.debts.find(x => x.id === id); if (!d) return;
  openModal(`<h2>Vencimiento de la deuda</h2><div class="modal-sub">${esc(d.clientName || "")} · ${money(d.amount)}${d.installments?.length ? " · tiene plan de cuotas: la fecha sigue a la próxima cuota" : ""}</div><form id="debtDueForm"><div class="field"><label>Vence el</label><input class="input" type="date" name="dueDate" value="${esc(d.dueDate || "")}"></div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Guardar</button></div></form>`);
  $("#debtDueForm").onsubmit = async (e) => { e.preventDefault(); const release = lockForm(e.target); if (!release) return; try { await updateDocData("deudas", id, { dueDate: new FormData(e.target).get("dueDate") || "" }); toast("Vencimiento guardado", "success"); closeModal(); await loadAll(true, ["debts"]); } catch (err) { toast(errMsg(err, "No se pudo guardar."), "error"); } finally { release(); } };
}

/* ---------- Pedidos y seguimiento ---------- */
const ORDER_FLOW = { envio: [["preparando", "Preparando"], ["despachado", "Despachado"], ["entregado", "Entregado"]], retiro: [["preparando", "Preparando"], ["despachado", "Listo para retirar"], ["entregado", "Entregado"]] };
const orderLabel = (o, s) => (ORDER_FLOW[o.type] || ORDER_FLOW.envio).find(x => x[0] === s)?.[1] || (s === "cancelado" ? "Cancelado" : s);
const orderChip = (s) => `chip-${s === "preparando" ? "amber" : s === "despachado" ? "blue" : s === "entregado" ? "green" : "gray"}`;
function ordersWithSale() { return state.orders.map(o => ({ o, g: groupSales().find(x => x.id === o.saleGroupId) })).filter(r => r.g); }
const orderDead = (r) => r.g.status === "anulada" || r.o.status === "cancelado";
function orderWaText(o, g) {
  const first = String(saleClientName(g)).split(" ")[0], biz = state.business.name || "la tienda";
  if (o.status === "despachado" && o.type === "retiro") return `Hola ${first}! Tu pedido #${saleCode(g)} de ${biz} ya está listo para retirar. 🙌`;
  if (o.status === "despachado") return `Hola ${first}! Tu pedido #${saleCode(g)} de ${biz} ya fue despachado${o.carrier ? " por " + o.carrier : ""}.${o.tracking ? ` Número de seguimiento: ${o.tracking}.` : ""} Cualquier cosa avisame! 📦`;
  if (o.status === "entregado") return `Hola ${first}! ¿Te llegó bien tu pedido #${saleCode(g)}? Contame cómo te fue! 🙌`;
  return `Hola ${first}! Estamos preparando tu pedido #${saleCode(g)} de ${biz}. Te aviso apenas salga. 🙌`;
}
function ordersView() {
  const f = state.orderFilter || "activos", rows = ordersWithSale();
  const live = rows.filter(r => !orderDead(r)), act = live.filter(r => r.o.status !== "entregado"), mk = today().slice(0, 7);
  const prep = act.filter(r => r.o.status === "preparando"), way = act.filter(r => r.o.status === "despachado");
  const doneMonth = live.filter(r => r.o.status === "entregado" && String(r.o.deliveredAt || r.g.date).slice(0, 7) === mk);
  const ship = live.filter(r => r.o.type === "envio" && String(r.g.date).slice(0, 7) === mk), charged = ship.reduce((n, r) => n + (r.g.shippingCharged || 0), 0), real = ship.reduce((n, r) => n + (r.g.shippingCost || 0), 0);
  const list = rows.filter(r => f === "todos" ? true : f === "activos" ? !orderDead(r) && r.o.status !== "entregado" : f === "cancelado" ? orderDead(r) : !orderDead(r) && r.o.status === f).sort((a, b) => String(b.g.date).localeCompare(String(a.g.date)) || b.g.id.localeCompare(a.g.id));
  const stat = (label, val, foot, ic) => `<div class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${ico(ic)}</span></div><div class="stat-value">${val}</div><div class="stat-foot">${foot}</div></div>`;
  const diff = charged - real, chip = (k, l) => `<button class="btn ${f === k ? "dark" : ""}" data-ord-filter="${k}">${l}</button>`;
  const nextLabel = (r) => r.o.status === "preparando" ? (r.o.type === "retiro" ? "Listo para retirar" : "Despachar") : "Marcar entregado";
  const tr = (r) => { const { o, g } = r, dead = orderDead(r), sh = o.type === "envio" ? `<div>Cobrado ${money(g.shippingCharged || 0)}</div><div class="muted">Costo real ${money(g.shippingCost || 0)}</div><div class="${(g.shippingCharged || 0) - (g.shippingCost || 0) < 0 ? "neg" : "pos"}">${(g.shippingCharged || 0) - (g.shippingCost || 0) >= 0 ? "+" : "−"}${money(Math.abs((g.shippingCharged || 0) - (g.shippingCost || 0)))}</div>` : '<span class="muted">—</span>';
    return `<tr><td><strong>#${esc(saleCode(g))}</strong><div class="muted">${esc(fmtDay(g.date))}</div></td><td>${esc(saleClientName(g))}<div class="muted">${g.lines.map(x => esc(x.productName) + " ×" + x.qty).join(", ").slice(0, 70)}</div></td><td>${o.type === "retiro" ? "Retira en el local" : esc(o.carrier || "Envío")}${o.tracking ? `<div class="muted">Seguimiento: ${esc(o.tracking)}</div>` : ""}${o.address ? `<div class="muted">${esc(o.address)}</div>` : ""}</td><td><span class="chip ${dead ? "chip-gray" : orderChip(o.status)}">${dead ? (g.status === "anulada" ? "Venta anulada" : "Cancelado") : esc(orderLabel(o, o.status))}</span></td><td>${sh}</td><td class="actions">${dead ? "" : `${o.status !== "entregado" ? `<button class="btn dark" data-ord-next="${esc(o.id)}">${nextLabel(r)}</button> ` : ""}<button class="btn" data-ord-edit="${esc(o.id)}">Editar</button> <button class="btn" data-ord-wa="${esc(o.id)}">WhatsApp</button> `}<button class="btn" data-view-sale="${esc(g.id)}">Ver venta</button></td></tr>`; };
  return `${pageHeader("Pedidos", "Seguí cada pedido: preparando, despachado y entregado. Los envíos se crean desde “Nueva venta → Entrega”.")}
  <div class="grid stats">${stat("Para preparar", prep.length, "Todavía no salieron", "box")}${stat(way.some(r => r.o.type === "retiro") ? "Despachados / para retirar" : "Despachados", way.length, "En camino o esperando retiro", "truck")}${stat("Entregados del mes", doneMonth.length, "Pedidos cerrados", "check")}${stat("Envíos del mes", `${diff >= 0 ? "+" : "−"}${money(Math.abs(diff))}`, `Cobrado ${money(charged)} · costo real ${money(real)}`, "cash")}</div>
  <div class="order-filters">${chip("activos", `Activos (${act.length})`)}${chip("preparando", "Preparando")}${chip("despachado", "Despachados")}${chip("entregado", "Entregados")}${chip("cancelado", "Cancelados")}${chip("todos", "Todos")}</div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Venta</th><th>Cliente y productos</th><th>Entrega</th><th>Estado</th><th>Envío</th><th></th></tr></thead><tbody>${list.length ? list.map(tr).join("") : `<tr><td colspan="6" class="empty">No hay pedidos en esta lista.</td></tr>`}</tbody></table></div>`;
}
function orderModal(oid, goStatus) {
  const o = state.orders.find(x => x.id === oid), g = o && groupSales().find(x => x.id === o.saleGroupId); if (!o || !g) return;
  const flow = ORDER_FLOW[o.type] || ORDER_FLOW.envio, st = goStatus || o.status, env = o.type === "envio";
  openModal(`<div class="eyebrow">PEDIDO · VENTA #${esc(saleCode(g))}</div><h2>${esc(saleClientName(g))}</h2><form id="orderForm"><div class="form-grid"><div class="field"><label>Estado</label><select class="select" name="status">${flow.map(([k, l]) => `<option value="${k}" ${k === st ? "selected" : ""}>${l}</option>`).join("")}<option value="cancelado" ${st === "cancelado" ? "selected" : ""}>Cancelado</option></select></div>
    ${env ? `<div class="field"><label>Transporte</label><select class="select" name="carrier">${CARRIERS.map(c => `<option ${c === o.carrier ? "selected" : ""}>${c}</option>`).join("")}</select></div><div class="field"><label>N° de seguimiento</label><input class="input" name="tracking" value="${esc(o.tracking || "")}"></div><div class="field"><label>Costo real del envío</label><div class="price-input-wrap"><span>$</span><input class="input" type="number" min="0" step="0.01" name="realCost" value="${Number(g.shippingCost || 0)}"></div><small class="field-help">Lo que te cobró el correo. El cliente abonó ${money(g.shippingCharged || 0)}. Se corrige en la venta y en la ganancia.</small></div>` : ""}
    <div class="field full"><label>Dirección / observaciones</label><input class="input" name="address" value="${esc(o.address || "")}"></div></div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Guardar</button></div></form>`);
  $("#orderForm").onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target), release = lockForm(e.target); if (!release) return;
    try {
      const status = f.get("status"), patch = { status, carrier: env ? f.get("carrier") : "", tracking: env ? String(f.get("tracking") || "").trim() : "", address: String(f.get("address") || "").trim() };
      if (status !== o.status) { patch.history = [...(o.history || []), { status, at: new Date().toISOString() }]; if (status === "despachado") patch.dispatchedAt = today(); if (status === "entregado") patch.deliveredAt = today(); }
      await updateDocData("pedidos", o.id, patch);
      if (env && f.get("realCost") !== null && Math.abs((Number(f.get("realCost")) || 0) - Number(g.shippingCost || 0)) > 0.5) await updateSaleOperation(g, saleEditFD(g, { shippingCost: Math.max(0, Number(f.get("realCost")) || 0) }));
      toast("Pedido actualizado", "success"); closeModal(); await loadAll(true, ["orders", "sales", "cash", "debts", "products", "stockMoves"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo guardar el pedido."), "error"); } finally { release(); }
  };
}

/* ---------- Presupuestos ---------- */
function quoteStatus(qt) { return qt.status === "pendiente" && qt.validUntil && qt.validUntil < today() ? "vencido" : qt.status; }
function quotesView() {
  const list = [...state.quotes].sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0));
  const open = list.filter(x => quoteStatus(x) === "pendiente"), acc = list.filter(x => x.status === "aceptado");
  const chip = { pendiente: "chip-amber", aceptado: "chip-green", rechazado: "chip-gray", vencido: "chip-red" }, lbl = { pendiente: "Pendiente", aceptado: "Aceptado", rechazado: "Rechazado", vencido: "Vencido" };
  const stat = (label, val, foot, ic) => `<div class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${ico(ic)}</span></div><div class="stat-value">${val}</div><div class="stat-foot">${foot}</div></div>`;
  const tr = (x) => { const s = quoteStatus(x); return `<tr><td><strong>#${pad4(x.number)}</strong><div class="muted">${esc(fmtDay(x.date))}</div></td><td>${esc(x.clientName || "Sin cliente")}</td><td>${x.items.map(i => esc(i.productName) + " ×" + i.qty).join(", ").slice(0, 80)}</td><td><strong>${money(x.total)}</strong></td><td>${esc(fmtDay(x.validUntil))}</td><td><span class="chip ${chip[s]}">${lbl[s]}</span>${x.saleNumber ? `<div class="muted">Venta #${pad4(x.saleNumber)}</div>` : ""}</td><td class="actions">${s !== "aceptado" ? `<button class="btn dark" data-q-convert="${esc(x.id)}">Convertir en venta</button> ` : ""}<button class="btn" data-q-share="${esc(x.id)}">Enviar</button> ${s === "pendiente" ? `<button class="btn" data-q-status="rechazado|${esc(x.id)}">Rechazado</button> ` : ""}${s === "rechazado" || s === "vencido" ? `<button class="btn" data-q-status="pendiente|${esc(x.id)}">Reabrir</button> ` : ""}<button class="btn" data-q-del="${esc(x.id)}" aria-label="Borrar">🗑</button></td></tr>`; };
  return `${pageHeader("Presupuestos", "Armá el carrito, mandalo al cliente (link o PDF) y, si acepta, convertilo en venta con un clic. No toca stock ni caja hasta que se confirma.", "+ Nuevo presupuesto")}
  <div class="grid stats">${stat("Pendientes", open.length, money(open.reduce((n, x) => n + x.total, 0)) + " en juego", "receipt")}${stat("Aceptados", acc.length, money(acc.reduce((n, x) => n + x.total, 0)) + " convertidos en venta", "check")}${stat("Tasa de aceptación", list.length ? Math.round(acc.length / list.length * 100) + "%" : "—", `${list.length} presupuesto${list.length === 1 ? "" : "s"} en total`, "trend")}</div>
  <div class="table-wrap"><table class="table"><thead><tr><th>N°</th><th>Cliente</th><th>Productos</th><th>Total</th><th>Válido hasta</th><th>Estado</th><th></th></tr></thead><tbody>${list.length ? list.map(tr).join("") : `<tr><td colspan="7" class="empty">Todavía no hiciste presupuestos. Tocá “+ Nuevo presupuesto”.</td></tr>`}</tbody></table></div>`;
}
function convertQuote(id) {
  const x = state.quotes.find(q => q.id === id); if (!x) return;
  state.saleDraft = { quoteId: x.id, number: x.number, clientId: x.clientId, channel: x.channel, notes: x.notes, items: x.items, discount: x.discount, shippingCharged: x.shippingCharged };
  saleFormV14();
}

/* ---------- Señas y reservas ---------- */
function reservationStatus(r) { return r.status === "activa" && r.expiresAt && r.expiresAt < today() ? "vencida" : r.status; }
function reservationsView() {
  const list = [...state.reservations].sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0)), act = list.filter(r => r.status === "activa");
  const chip = { activa: "chip-amber", vencida: "chip-red", completada: "chip-green", cancelada: "chip-gray" }, lbl = { activa: "Reservada", vencida: "Vencida", completada: "Completada", cancelada: "Cancelada" };
  const held = act.reduce((n, r) => n + r.items.reduce((m, i) => m + i.qty, 0), 0), owed = act.reduce((n, r) => n + Math.max(0, r.total - r.paid), 0), deps = act.reduce((n, r) => n + r.paid, 0);
  const stat = (label, val, foot, ic) => `<div class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${ico(ic)}</span></div><div class="stat-value">${val}</div><div class="stat-foot">${foot}</div></div>`;
  const tr = (r) => { const s = reservationStatus(r), live = r.status === "activa"; return `<tr><td><strong>#${pad4(r.number)}</strong><div class="muted">${esc(fmtDay(r.date))}</div></td><td>${esc(r.clientName || "—")}</td><td>${r.items.map(i => esc(i.productName) + (i.variantName ? " — " + esc(i.variantName) : "") + " ×" + i.qty).join(", ").slice(0, 80)}</td><td>${money(r.total)}</td><td>${money(r.paid)}</td><td><strong>${money(Math.max(0, r.total - r.paid))}</strong></td><td>${esc(fmtDay(r.expiresAt))}</td><td><span class="chip ${chip[s]}">${lbl[s]}</span></td><td class="actions">${live ? `<button class="btn dark" data-r-complete="${esc(r.id)}">Completar venta</button> <button class="btn" data-r-deposit="${esc(r.id)}">+ Seña</button> <button class="btn" data-r-wa="${esc(r.id)}">WhatsApp</button> <button class="btn" data-r-cancel="${esc(r.id)}">Cancelar</button>` : ""}</td></tr>`; };
  return `${pageHeader("Señas y reservas", "El cliente deja una seña y el producto queda guardado para él: sale del stock disponible, pero la venta se registra recién cuando completa el pago.", "+ Nueva reserva")}
  <div class="grid stats">${stat("Reservas activas", act.length, `${held} unidad${held === 1 ? "" : "es"} guardadas`, "tag")}${stat("Señas cobradas", money(deps), "Ya están en caja", "cash")}${stat("Saldo por cobrar", money(owed), "Cuando retiren", "wallet")}</div>
  <div class="table-wrap"><table class="table"><thead><tr><th>N°</th><th>Cliente</th><th>Productos</th><th>Total</th><th>Seña</th><th>Saldo</th><th>Vence</th><th>Estado</th><th></th></tr></thead><tbody>${list.length ? list.map(tr).join("") : `<tr><td colspan="9" class="empty">Todavía no hay reservas. Tocá “+ Nueva reserva”.</td></tr>`}</tbody></table></div>`;
}
function completeReservation(id) {
  const r = state.reservations.find(x => x.id === id); if (!r || r.status !== "activa") return;
  state.saleDraft = { reservationId: r.id, number: r.number, priorPaid: r.paid, clientId: r.clientId, channel: r.channel, notes: r.notes, items: r.items.map(i => ({ ...i, resQty: i.qty })), discount: r.discount, shippingCharged: r.shippingCharged };
  saleFormV14();
}
function reservationDepositModal(id) {
  const r = state.reservations.find(x => x.id === id); if (!r) return; const left = Math.max(0, r.total - r.paid);
  openModal(`<h2>Agregar seña</h2><div class="modal-sub">Reserva #${pad4(r.number)} · ${esc(r.clientName || "")} · saldo ${money(left)}</div><form id="depForm"><div class="form-grid"><div class="field"><label>Monto</label><input class="input" type="number" name="amount" min="1" max="${left}" step="0.01" value="" required></div><div class="field"><label>Medio</label><select class="select" name="method">${PAY_METHODS.map(m => `<option>${m}</option>`).join("")}</select></div></div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Registrar seña</button></div></form>`);
  $("#depForm").onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target), amount = Math.min(left, Math.max(0, Number(f.get("amount")) || 0)), method = f.get("method"); if (!(amount > 0)) return toast("Ingresá un monto mayor a cero.", "error");
    const release = lockForm(e.target); if (!release) return;
    try {
      await runTransaction(db, async tx => {
        const ref = doc(db, "reservas", r.id), snap = await tx.get(ref); if (!snap.exists() || snap.data().status !== "activa") throw new Error("La reserva ya no está activa. Actualizá los datos.");
        const cur = snap.data(); tx.update(ref, { deposits: [...(cur.deposits || []), { date: today(), amount, method }], paid: Number(cur.paid || 0) + amount, updatedAt: serverTimestamp() });
        tx.set(doc(collection(db, "movimientosCaja")), { type: "ingreso", amount, concept: "Seña de reserva", reference: r.id, reservationId: r.id, payment: method, date: today(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      });
      toast("Seña registrada", "success"); closeModal(); await loadAll(true, ["reservations", "cash"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo registrar la seña."), "error"); } finally { release(); }
  };
}
function reservationCancelModal(id) {
  const r = state.reservations.find(x => x.id === id); if (!r) return;
  openModal(`<h2>Cancelar reserva #${pad4(r.number)}</h2><div class="modal-sub">Los productos vuelven al stock. Ya cobraste ${money(r.paid)} de seña: ¿qué hacés con ese dinero?</div><form id="resCancelForm"><div class="radio-list"><label class="check-row"><input type="radio" name="refund" value="1" checked> Devolver la seña al cliente <small class="muted">(sale de caja como “Devolución de seña”)</small></label><label class="check-row"><input type="radio" name="refund" value="0"> Quedarme con la seña <small class="muted">(queda como ingreso en caja)</small></label></div><div class="modal-actions"><button type="button" class="btn" data-close>Volver</button><button class="btn danger-action">Cancelar reserva</button></div></form>`);
  $("#resCancelForm").onsubmit = async (e) => {
    e.preventDefault(); const refund = new FormData(e.target).get("refund") === "1", release = lockForm(e.target); if (!release) return;
    try {
      await runTransaction(db, async tx => {
        const ref = doc(db, "reservas", r.id), snap = await tx.get(ref); if (!snap.exists() || snap.data().status !== "activa") throw new Error("La reserva ya no está activa. Actualizá los datos.");
        const cur = snap.data(), byProduct = new Map(); cur.items.forEach(it => { if (!byProduct.has(it.productId)) byProduct.set(it.productId, []); byProduct.get(it.productId).push(it); });
        const prepared = []; for (const [pid, items] of byProduct) { const pr = doc(db, "productos", pid), ps = await tx.get(pr); if (ps.exists()) prepared.push({ ref: pr, cur: normalizeProduct({ id: ps.id, ...ps.data() }), items }); }
        for (const g of prepared) {
          const variants = g.cur.variants.map(v => ({ ...v })); let simple = g.cur.stock;
          for (const it of g.items) { const cv = variants.find(v => v.id === it.variantId), before = cv ? cv.stock : simple; if (cv) cv.stock += it.qty; else simple += it.qty; tx.set(doc(collection(db, "movimientosStock")), { actor: "Administrador", productId: it.productId, productName: it.productName, variantId: it.variantId || "", variantName: it.variantName || "", type: "entrada", qty: it.qty, reason: `Reserva #${pad4(r.number)} cancelada`, date: today(), beforeStock: before, afterStock: before + it.qty, reservationId: r.id, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }); }
          tx.update(g.ref, g.cur.variants.length ? { variants, stock: variants.reduce((n, v) => n + v.stock, 0), updatedAt: serverTimestamp() } : { stock: simple, updatedAt: serverTimestamp() });
        }
        if (refund && Number(cur.paid) > 0) tx.set(doc(collection(db, "movimientosCaja")), { type: "egreso", amount: Number(cur.paid), concept: "Devolución de seña", reference: r.id, reservationId: r.id, payment: cur.deposits?.[0]?.method || "Efectivo", date: today(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        tx.update(ref, { status: "cancelada", depositRefunded: refund, cancelledAt: today(), updatedAt: serverTimestamp() });
      });
      toast("Reserva cancelada y stock devuelto", "success"); closeModal(); await loadAll(true, ["reservations", "products", "cash", "stockMoves"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo cancelar la reserva."), "error"); } finally { release(); }
  };
}

/* ---------- Stock inteligente ---------- */
function stockInsights() {
  const cfg = state.stockCfg, lead = Math.max(1, Number(cfg.lead) || 15), cover = Math.max(0, Number(cfg.cover) || 45), t0 = today(), d30 = addDays(t0, -30), d60 = addDays(t0, -60), sold = new Map();
  activeSales().forEach(s => { const k = `${s.productId}|${s.variantId || ""}`, d = String(s.date || "").slice(0, 10), n = Math.max(0, Number(s.qty || 0) - Number(s.returnedQty || 0)), r = sold.get(k) || { u30: 0, u60: 0, last: "" }; if (d >= d60) r.u60 += n; if (d >= d30) r.u30 += n; if (d > r.last) r.last = d; sold.set(k, r); });
  const out = [];
  state.products.forEach(p => {
    const young = p.createdAt?.seconds ? (Date.now() / 1000 - p.createdAt.seconds) < 60 * 86400 : false;
    const items = p.variants?.length ? p.variants.map(v => ({ key: `${p.id}|${v.id}`, name: `${p.name} — ${v.name}`, stock: v.stock, min: v.minStock, cost: v.cost, p })) : [{ key: `${p.id}|`, name: p.name, stock: p.stock, min: p.minStock, cost: p.cost, p }];
    items.forEach(it => {
      const r = sold.get(it.key) || { u30: 0, u60: 0, last: "" }, perDay = r.u30 > 0 ? r.u30 / 30 : (r.u60 > 0 ? r.u60 / 60 : 0), daysLeft = perDay > 0 ? it.stock / perDay : Infinity;
      let level = "ok";
      if (perDay > 0 && it.stock <= 0) level = "agotado"; else if (perDay > 0 && daysLeft <= lead) level = "urgente"; else if (perDay > 0 && daysLeft <= lead + 14) level = "pronto";
      else if (it.min > 0 && it.stock <= it.min) level = "bajo"; else if (perDay === 0 && it.stock > 0 && !young && (!r.last || r.last < d60)) level = "dormido";
      out.push({ ...it, u30: r.u30, perDay, daysLeft, level, last: r.last, suggest: perDay > 0 ? Math.max(0, Math.ceil(perDay * (lead + cover) - it.stock)) : 0 });
    });
  });
  const rank = { agotado: 0, urgente: 1, pronto: 2, bajo: 3, dormido: 4, ok: 5 };
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.daysLeft - b.daysLeft);
}
async function loadStockCfg() {
  const c = state.stockCfg; if (c.loaded || c.loading) return; c.loading = true;
  try { const s = await getDoc(doc(db, "configuracion", "stock")); if (s.exists()) { c.lead = Number(s.data().lead) || 15; c.cover = Number(s.data().cover) || 45; } } catch (e) { console.warn("stock cfg", e); }
  c.loaded = true; c.loading = false; if (state.view === "restock" || state.view === "dashboard") render();
}
const LEVEL = { agotado: ["Agotado", "chip-red"], urgente: ["Pedir ya", "chip-red"], pronto: ["Pedir pronto", "chip-amber"], bajo: ["Stock bajo", "chip-amber"], dormido: ["Sin movimiento", "chip-gray"], ok: ["Bien", "chip-green"] };
function restockView() {
  const all = stockInsights(), cfg = state.stockCfg, filter = state.restockFilter || "pedir";
  const urgent = all.filter(x => x.level === "agotado" || x.level === "urgente"), soon = all.filter(x => x.level === "pronto" || x.level === "bajo"), dormant = all.filter(x => x.level === "dormido");
  const frozen = dormant.reduce((n, x) => n + x.stock * (Number(x.cost) || 0), 0);
  const list = all.filter(x => filter === "todo" ? true : filter === "dormido" ? x.level === "dormido" : x.level !== "ok" && x.level !== "dormido").slice(0, 300);
  const stat = (label, val, foot, ic) => `<div class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${ico(ic)}</span></div><div class="stat-value">${val}</div><div class="stat-foot">${foot}</div></div>`;
  const chip = (k, l) => `<button class="btn ${filter === k ? "dark" : ""}" data-restock-filter="${k}">${l}</button>`;
  const days = (x) => x.perDay > 0 ? (x.stock <= 0 ? "0 días" : x.daysLeft > 365 ? "+1 año" : Math.round(x.daysLeft) + " días") : "—";
  return `${pageHeader("Reposición inteligente", "Mira cuánto vendés por día y cuánto tarda en llegar tu mercadería para avisarte a tiempo, no cuando ya se agotó.")}
  <div class="card restock-cfg"><div class="form-grid"><div class="field"><label>¿Cuántos días tarda en llegarte un pedido?</label><input class="input" type="number" min="1" id="rsLead" value="${Number(cfg.lead) || 15}"><small class="field-help">Con importación, contá el viaje completo.</small></div><div class="field"><label>¿Para cuántos días de venta querés comprar?</label><input class="input" type="number" min="0" id="rsCover" value="${Number(cfg.cover) || 45}"><small class="field-help">Se suma al plazo de entrega.</small></div><div class="field" style="align-self:end"><button class="btn dark" data-restock-save>Guardar</button></div></div></div>
  <div class="grid stats">${stat("Pedir ya", urgent.length, "Se agotan antes de que llegue un pedido", "alert")}${stat("Pedir pronto / bajo", soon.length, "Conviene ir armando la compra", "box")}${stat("Sin movimiento", dormant.length, `${money(frozen)} de mercadería parada (a costo)`, "history")}</div>
  <div class="order-filters">${chip("pedir", "Para reponer")}${chip("dormido", "Sin movimiento")}${chip("todo", "Todo")}<button class="btn" data-restock-copy style="margin-left:auto">Copiar lista para pedir</button></div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Producto</th><th>Stock</th><th>Vendiste (30 d)</th><th>Ritmo</th><th>Te alcanza</th><th>Sugerencia</th><th>Estado</th></tr></thead><tbody>${list.length ? list.map(x => `<tr><td><strong>${esc(x.name)}</strong></td><td>${x.stock} u.</td><td>${x.u30} u.</td><td>${x.perDay > 0 ? (Math.round(x.perDay * 10) / 10).toString().replace(".", ",") + " u/día" : "—"}</td><td>${days(x)}</td><td>${x.suggest > 0 ? `<strong>Pedir ${x.suggest} u.</strong>` : "—"}</td><td><span class="chip ${LEVEL[x.level][1]}">${LEVEL[x.level][0]}</span></td></tr>`).join("") : `<tr><td colspan="7" class="empty">${filter === "pedir" ? "Nada para reponer por ahora." : "No hay productos en esta lista."}</td></tr>`}</tbody></table></div>`;
}
function stockAlertsCard() {
  const items = stockInsights().filter(x => ["agotado", "urgente", "pronto"].includes(x.level)).slice(0, 5);
  if (!items.length) return "";
  return `<div class="card"><div class="section-head"><div><h2>Alertas de stock</h2><div class="muted">Según lo que venís vendiendo</div></div><button class="btn" data-view-go="restock">Ver todo</button></div><div class="mini-list">${items.map(x => `<div class="mini-row"><span><strong>${esc(x.name)}</strong><small class="muted">${x.stock <= 0 ? "Agotado" : "Te alcanza para " + Math.round(x.daysLeft) + " días"}${x.suggest ? " · pedir " + x.suggest : ""}</small></span><span class="chip ${LEVEL[x.level][1]}">${LEVEL[x.level][0]}</span></div>`).join("")}</div></div>`;
}
function dashExtras() {
  const t0 = today(), soon = addDays(t0, 7), cards = [];
  const debtsDue = state.debts.filter(d => d.status !== "pagada" && d.status !== "anulada" && d.dueDate && d.dueDate <= soon).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 5);
  if (debtsDue.length) cards.push(`<div class="card"><div class="section-head"><div><h2>Cobros por vencer</h2><div class="muted">Vencidos y de los próximos 7 días</div></div><button class="btn" data-view-go="debts">Fiados</button></div><div class="mini-list">${debtsDue.map(d => `<div class="mini-row"><span><strong>${esc(d.clientName || "—")}</strong><small class="muted">${money(d.amount)} · ${d.dueDate < t0 ? "vencida el " : "vence el "}${esc(fmtDay(d.dueDate))}</small></span><button class="btn" data-debt-wa="${d.id}">Recordar</button></div>`).join("")}</div></div>`);
  const ords = ordersWithSale().filter(r => !orderDead(r) && r.o.status !== "entregado").slice(0, 5);
  if (ords.length) cards.push(`<div class="card"><div class="section-head"><div><h2>Pedidos en curso</h2><div class="muted">Todavía sin entregar</div></div><button class="btn" data-view-go="orders">Pedidos</button></div><div class="mini-list">${ords.map(r => `<div class="mini-row"><span><strong>#${esc(saleCode(r.g))} · ${esc(saleClientName(r.g))}</strong><small class="muted">${esc(r.o.type === "retiro" ? "Retira en el local" : r.o.carrier || "Envío")}</small></span><span class="chip ${orderChip(r.o.status)}">${esc(orderLabel(r.o, r.o.status))}</span></div>`).join("")}</div></div>`);
  const al = stockAlertsCard(); if (al) cards.push(al);
  return cards.join("");
}

/* ---------- Reportes: canal de venta y medios de pago ---------- */
function channelReportBlock(groups) {
  const m = {}; groups.forEach(g => { const k = g.channel || "Sin especificar", r = m[k] = m[k] || { ops: 0, revenue: 0, profit: 0, units: 0 }; r.ops++; r.revenue += g.netTotal; r.profit += saleGroupProfit(g).nominal; r.units += g.lines.reduce((n, x) => n + Math.max(0, Number(x.qty || 0) - Number(x.returnedQty || 0)), 0); });
  const rows = Object.entries(m).sort((a, b) => b[1].revenue - a[1].revenue), tot = rows.reduce((n, [, r]) => n + r.revenue, 0) || 1, f1 = (n) => n.toFixed(1).replace(".", ",");
  return `<div class="card"><div class="section-head"><div><h2>Ventas por canal</h2><div class="muted">De dónde vienen tus ventas y cuánto dejan (ganancia antes de gastos de Caja)</div></div></div>${rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Canal</th><th>Ventas</th><th>% del total</th><th>Operaciones</th><th>Ticket promedio</th><th>Ganancia</th><th>Margen</th></tr></thead><tbody>${rows.map(([k, r]) => `<tr><td><strong>${esc(k)}</strong></td><td>${money(r.revenue)}</td><td>${f1(r.revenue / tot * 100)}%</td><td>${r.ops}</td><td>${money(r.ops ? r.revenue / r.ops : 0)}</td><td>${money(r.profit)}</td><td>${r.revenue ? f1(r.profit / r.revenue * 100) + "%" : "—"}</td></tr>`).join("")}</tbody></table></div>${rows.length === 1 && rows[0][0] === "Sin especificar" ? '<div class="muted" style="margin-top:8px">Todavía no cargaste el canal en las ventas. Elegilo en “Nueva venta → Canal de venta”.</div>' : ""}` : '<div class="empty">Sin ventas en el período.</div>'}</div>`;
}
function paymentBreakdown(sales) {
  const m = {}, gs = new Map(groupSales().map(g => [g.id, g]));
  sales.forEach(s => { const g = gs.get(s.saleGroupId || s.id), v = saleLineNet(s), pays = g?.payments?.length > 1 ? g.payments : null; if (!pays) { const k = s.payment || "Sin dato"; m[k] = (m[k] || 0) + v; return; } const tot = pays.reduce((n, p) => n + p.amount, 0) || 1; pays.forEach(p => { m[p.method] = (m[p.method] || 0) + v * p.amount / tot; }); });
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}

/* ---------- Avisos en el menú y eventos ---------- */
function v45Badges() {
  const t0 = today(), counts = {
    debts: state.debts.filter(d => d.status !== "pagada" && d.status !== "anulada" && d.dueDate && d.dueDate < t0).length,
    orders: ordersWithSale().filter(r => !orderDead(r) && r.o.status === "preparando").length,
    restock: stockInsights().filter(x => x.level === "agotado" || x.level === "urgente").length,
    reservations: state.reservations.filter(r => reservationStatus(r) === "vencida").length
  };
  $$(".nav-item[data-view]").forEach(b => { let el = b.querySelector(".nav-badge"); const n = counts[b.dataset.view] || 0; if (n) { if (!el) { el = document.createElement("span"); el.className = "nav-badge"; b.appendChild(el); } el.textContent = n; } else if (el) el.remove(); });
}
Object.assign(views, { orders: ordersView, quotes: quotesView, reservations: reservationsView, restock: restockView, debts: debtsV45 });
Object.assign(titles, { orders: "Pedidos", quotes: "Presupuestos", reservations: "Señas y reservas", restock: "Reposición inteligente" });
{ const render0 = render; render = function () { render0(); try { v45Badges(); } catch (e) { console.warn("badges", e); } }; }
function v45Boot() { loadStockCfg(); }

document.addEventListener("click", async (e) => {
  const t = e.target, hit = (s) => t.closest(s);
  let b;
  if ((b = hit("[data-v45-wa-sale]"))) return sendSaleWa(b.dataset.v45WaSale);
  if ((b = hit("[data-v45-quote-copy]"))) { const x = state.quotes.find(q => q.id === b.dataset.v45QuoteCopy); if (x) try { await navigator.clipboard.writeText(quoteUrl(x.id)); toast("Link copiado", "success"); } catch { toast("No pude copiar el link: seleccionalo y copialo a mano", "error"); } return; }
  if ((b = hit("[data-v45-quote-wa]"))) { const x = state.quotes.find(q => q.id === b.dataset.v45QuoteWa); if (x) waOpen(x.clientPhone, quoteText(x)); return; }
  if ((b = hit("[data-v45-quote-print]"))) { const x = state.quotes.find(q => q.id === b.dataset.v45QuotePrint); if (x) printQuote(x); return; }
  if ((b = hit("[data-v45-scan]"))) { state.quickScan = true; saleFormV14(); return; }
  if ((b = hit("[data-ord-filter]"))) { state.orderFilter = b.dataset.ordFilter; return render(); }
  if ((b = hit("[data-ord-next]"))) { const o = state.orders.find(x => x.id === b.dataset.ordNext); if (o) orderModal(o.id, o.status === "preparando" ? "despachado" : "entregado"); return; }
  if ((b = hit("[data-ord-edit]"))) return orderModal(b.dataset.ordEdit);
  if ((b = hit("[data-ord-wa]"))) { const r = ordersWithSale().find(x => x.o.id === b.dataset.ordWa); if (r) waOpen(clientPhone(r.g.clientId), orderWaText(r.o, r.g)); return; }
  if ((b = hit("[data-q-new]"))) { state.saleDraft = { mode: "quote" }; return saleFormV14(); }
  if ((b = hit("[data-q-convert]"))) return convertQuote(b.dataset.qConvert);
  if ((b = hit("[data-q-share]"))) return quoteShareModal(b.dataset.qShare);
  if ((b = hit("[data-q-status]"))) { const [st, id] = b.dataset.qStatus.split("|"); try { await updateDocData("presupuestos", id, { status: st }); await loadAll(true, ["quotes"]); } catch (err) { toast(errMsg(err, "No se pudo actualizar."), "error"); } return; }
  if ((b = hit("[data-q-del]"))) { const x = state.quotes.find(q => q.id === b.dataset.qDel); if (x && await askConfirm({ title: `¿Borrar el presupuesto #${pad4(x.number)}?`, message: "El link que le mandaste al cliente deja de funcionar.", confirmText: "Borrar", danger: true })) { try { await deleteDoc(doc(db, "presupuestos", x.id)); await loadAll(true, ["quotes"]); } catch (err) { toast(errMsg(err, "No se pudo borrar."), "error"); } } return; }
  if ((b = hit("[data-r-new]"))) { state.saleDraft = { mode: "reserve" }; return saleFormV14(); }
  if ((b = hit("[data-r-complete]"))) return completeReservation(b.dataset.rComplete);
  if ((b = hit("[data-r-deposit]"))) return reservationDepositModal(b.dataset.rDeposit);
  if ((b = hit("[data-r-cancel]"))) return reservationCancelModal(b.dataset.rCancel);
  if ((b = hit("[data-r-wa]"))) { const r = state.reservations.find(x => x.id === b.dataset.rWa); if (r) waOpen(r.clientPhone || clientPhone(r.clientId), `Hola ${String(r.clientName || "").split(" ")[0]}! Te escribo de ${state.business.name || "la tienda"}: tu reserva #${pad4(r.number)} está guardada hasta el ${fmtDay(r.expiresAt)}. Quedan ${money(Math.max(0, r.total - r.paid))} para completar. 🙌`); return; }
  if ((b = hit("[data-debt-wa]"))) { const d = state.debts.find(x => x.id === b.dataset.debtWa); if (d) waOpen(clientPhone(d.clientId), debtWaText(d)); return; }
  if ((b = hit("[data-debt-due]"))) return debtDueModal(b.dataset.debtDue);
  if ((b = hit("[data-restock-filter]"))) { state.restockFilter = b.dataset.restockFilter; return render(); }
  if ((b = hit("[data-restock-save]"))) {
    const lead = Math.max(1, Number($("#rsLead")?.value) || 15), cover = Math.max(0, Number($("#rsCover")?.value) || 0);
    try { await setDoc(doc(db, "configuracion", "stock"), { lead, cover }, { merge: true }); Object.assign(state.stockCfg, { lead, cover }); toast("Guardado", "success"); render(); } catch (err) { toast(errMsg(err, "No se pudo guardar."), "error"); } return;
  }
  if ((b = hit("[data-restock-copy]"))) {
    const todo = stockInsights().filter(x => x.suggest > 0 && x.level !== "dormido"); if (!todo.length) return toast("No hay nada para pedir por ahora.");
    const txt = `Lista para pedir (${fmtDay(today())}):\n` + todo.map(x => `• ${x.name}: ${x.suggest} u. (tengo ${x.stock})`).join("\n");
    try { await navigator.clipboard.writeText(txt); toast(`Lista copiada (${todo.length} productos)`, "success"); } catch { toast("No pude copiar la lista", "error"); } return;
  }
});

/* ===================== v46 =====================
   Compatibilidad por modelo · lista de espera · inventario con escáner · modo mostrador
   ayuda "?" en todo · cámara con zoom · formularios sin movimiento lateral en el celular.
   Colecciones nuevas en Firestore: esperas, conteos (se crean solas la primera vez). */
Object.assign(SOURCES, { waitlist: "esperas", counts: "conteos" });
CORE_KEYS.push("waitlist");
LAZY_VIEWS.count = "counts";
Object.assign(state, { waitlist: [], counts: [], compatQ: "", waitFilter: "ready", booted: false });

const v46Num = (n) => new Intl.NumberFormat("es-AR").format(Number(n) || 0);
const v46Sec = (x) => x?.createdAt?.seconds ?? (Date.parse(x?.createdAt || x?.date || "") / 1000 || 0);

/* ---------- Sonido y vibración al escanear ---------- */
let _audioCtx = null;
function scanBeep(ok = true) {
  try {
    if (storageGet("ineo.beep") === "0") return;
    _audioCtx = _audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = _audioCtx.createOscillator(), g = _audioCtx.createGain();
    o.type = "sine"; o.frequency.value = ok ? 1040 : 240; g.gain.value = .08; o.connect(g); g.connect(_audioCtx.destination);
    o.start(); o.stop(_audioCtx.currentTime + (ok ? .09 : .22));
  } catch { /* sin audio */ }
  try { navigator.vibrate?.(ok ? 25 : [70, 40, 70]); } catch { /* sin vibración */ }
}

/* ---------- Cámara para escanear, con zoom ----------
   Zoom real de la cámara cuando el celu lo permite (Chrome en Android) y zoom digital cuando no (iPhone/Safari):
   en ese caso se recorta el centro de la imagen y se lee solo esa parte, así el código chico se lee igual. */
const CAM_FORMATS = ["code_128", "ean_13", "ean_8", "upc_a", "upc_e", "code_39", "itf", "codabar"];
let _zxLib = null;
async function loadZx() { return (_zxLib = _zxLib || await import("https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/+esm")); }

async function camScannerStart(host, { onCode } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) { toast("Este navegador no deja usar la cámara (hace falta abrir la app con https).", "error"); return null; }
  let detector = null, zx = null, zxReader = null;
  if ("BarcodeDetector" in window) {
    try { const sup = (await BarcodeDetector.getSupportedFormats?.()) || null, fm = CAM_FORMATS.filter(f => !sup || sup.includes(f)); detector = new BarcodeDetector(fm.length ? { formats: fm } : undefined); } catch { detector = null; }
  }
  if (!detector) {
    try {
      zx = await loadZx(); const B = zx.BarcodeFormat, hints = new Map();
      hints.set(zx.DecodeHintType.POSSIBLE_FORMATS, [B.CODE_128, B.EAN_13, B.EAN_8, B.UPC_A, B.UPC_E, B.CODE_39, B.ITF, B.CODABAR]);
      hints.set(zx.DecodeHintType.TRY_HARDER, true);
      zxReader = new zx.MultiFormatReader(); zxReader.setHints(hints);
    } catch (e) { console.error(e); toast("Este navegador no puede leer códigos con la cámara. Probá con Chrome en Android o usá un lector USB.", "error"); return null; }
  }
  host.innerHTML = `<div class="cam"><div class="cam-view"><video playsinline muted autoplay></video><div class="scan-aim"></div><div class="cam-tag" aria-hidden="true">1,0×</div></div>
    <div class="cam-zoom" role="group" aria-label="Zoom de la cámara"><button type="button" class="cam-zbtn" data-z="-" aria-label="Alejar">−</button><input type="range" class="cam-range" min="1" max="4" step="0.1" value="1" aria-label="Zoom"><button type="button" class="cam-zbtn" data-z="+" aria-label="Acercar">+</button><span class="cam-chips"></span><span class="hq-slot" data-help="Zoom: acercá la imagen para leer códigos chicos o lejanos. Podés usar los botones − y +, la barra, los atajos 1× 2× 3×, o hacer pinza con dos dedos sobre la cámara. Se acuerda del último zoom que usaste."></span></div></div>`;
  const video = host.querySelector("video"), view = host.querySelector(".cam-view"), tag = host.querySelector(".cam-tag"), range = host.querySelector(".cam-range"), chipsEl = host.querySelector(".cam-chips");
  let stream = null;
  try {
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
    catch (e) { if (e?.name === "NotAllowedError" || e?.name === "SecurityError") throw e; stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
    video.srcObject = stream; await video.play();
  } catch (err) { console.error(err); stream?.getTracks().forEach(t => t.stop()); host.innerHTML = ""; toast("No pude abrir la cámara. Revisá el permiso del navegador.", "error"); return null; }

  const track = stream.getVideoTracks()[0]; let caps = {};
  try { caps = track.getCapabilities?.() || {}; } catch { caps = {}; }
  if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
  const hw = caps.zoom && caps.zoom.max > caps.zoom.min ? { min: caps.zoom.min, max: Math.min(caps.zoom.max, 10) } : null;
  const lo = hw ? hw.min : 1, hi = hw ? hw.max : 4;
  range.min = lo; range.max = hi; range.step = hw && caps.zoom.step ? Math.min(caps.zoom.step, .5) : .1;
  const presets = [1, 2, 3, 5].filter(v => v >= lo && v <= hi);
  chipsEl.innerHTML = presets.map(v => `<button type="button" class="cam-chip" data-zset="${v}">${v}×</button>`).join("");
  let z = lo, stopped = false;
  function setZoom(v, save = true) {
    z = Math.max(lo, Math.min(hi, Math.round((Number(v) || lo) * 100) / 100));
    range.value = z; tag.textContent = z.toFixed(1).replace(".", ",") + "×";
    if (hw) track.applyConstraints({ advanced: [{ zoom: z }] }).catch(() => {}); else video.style.transform = z > 1.001 ? `scale(${z})` : "";
    chipsEl.querySelectorAll("[data-zset]").forEach(b => b.classList.toggle("on", Math.abs(Number(b.dataset.zset) - z) < .05));
    if (save) storageSet("ineo.camZoom", String(z));
  }
  const step = () => Math.max(.1, (hi - lo) / 12);
  host.querySelector('[data-z="-"]').onclick = () => setZoom(z - step());
  host.querySelector('[data-z="+"]').onclick = () => setZoom(z + step());
  range.addEventListener("input", () => setZoom(Number(range.value)));
  chipsEl.addEventListener("click", (e) => { const b = e.target.closest("[data-zset]"); if (b) setZoom(Number(b.dataset.zset)); });
  view.addEventListener("wheel", (e) => { e.preventDefault(); setZoom(z + (e.deltaY < 0 ? 1 : -1) * step()); }, { passive: false });
  // Pinza con dos dedos
  const ptrs = new Map(); let pinch = null;
  view.addEventListener("pointerdown", (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z }; } });
  view.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2 && pinch) { const [a, b] = [...ptrs.values()]; setZoom(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), false); }
  });
  const endPtr = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) { if (pinch) storageSet("ineo.camZoom", String(z)); pinch = null; } };
  view.addEventListener("pointerup", endPtr); view.addEventListener("pointercancel", endPtr); view.addEventListener("pointerleave", endPtr);
  setZoom(Number(storageGet("ineo.camZoom")) || lo, false);

  // Lectura: cada 220 ms mira el cuadro (recortado si el zoom es digital).
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  let busy = false, last = "", lastSeen = 0;
  async function tick() {
    if (busy || stopped || video.readyState < 2 || !video.videoWidth) return; busy = true;
    try {
      const vw = video.videoWidth, vh = video.videoHeight, f = hw ? 1 : z; let src = video;
      if (f > 1.01 || zx) {
        const sw = vw / f, sh = vh / f, k = Math.min(1, 1280 / sw);
        canvas.width = Math.max(1, Math.round(sw * k)); canvas.height = Math.max(1, Math.round(sh * k));
        ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height); src = canvas;
      }
      let code = "";
      if (detector) { const r = await detector.detect(src); code = r[0]?.rawValue || ""; }
      else { try { code = zxReader.decodeWithState(new zx.BinaryBitmap(new zx.HybridBinarizer(new zx.HTMLCanvasElementLuminanceSource(canvas)))).getText(); } catch { code = ""; } }
      if (code) { const now = Date.now(), again = code !== last || now - lastSeen > 700; last = code; lastSeen = now; if (again) onCode?.(code); } // el mismo código se vuelve a contar solo si lo sacaste de cuadro
    } catch { /* cuadro sin código */ } finally { busy = false; }
  }
  const timer = setInterval(tick, 220);
  return {
    hardware: !!hw, setZoom, get zoom() { return z; },
    stop() { if (stopped) return; stopped = true; clearInterval(timer); stream.getTracks().forEach(t => t.stop()); host.innerHTML = ""; }
  };
}

// Pantalla completa de cámara (la usan la venta y el conteo). onCode devuelve { ok, msg } para mostrar el resultado.
function openCamOverlay({ hint = "Apuntá al código de barras", onCode } = {}) {
  const ov = document.createElement("div"); ov.className = "scan-overlay";
  ov.innerHTML = `<div class="scan-wrap"><div class="cam-host"></div></div><div class="scan-status" id="scanStatus">${esc(hint)}</div><div class="scan-actions"><button type="button" class="btn dark" id="scanClose">Listo</button></div>`;
  document.body.appendChild(ov);
  const status = ov.querySelector("#scanStatus"); let ctl = null, closed = false;
  const onKey = (e) => { if (e.key === "Escape") close(); };
  function close() { if (closed) return; closed = true; ctl?.stop(); ov.remove(); document.removeEventListener("keydown", onKey); }
  document.addEventListener("keydown", onKey);
  ov.querySelector("#scanClose").onclick = close;
  camScannerStart(ov.querySelector(".cam-host"), {
    onCode: (code) => { const r = onCode?.(code); if (r) { status.textContent = (r.ok ? "✓ " : "⚠ ") + r.msg; scanBeep(r.ok); } }
  }).then(c => { if (!c) return close(); if (closed) c.stop(); else ctl = c; });
  return { close, setStatus: (t) => { status.textContent = t; } };
}

/* ---------- Compatibilidad por modelo de celular ----------
   Un producto sirve para un modelo si: (1) el modelo está en su lista "Compatible con", (2) una de sus variantes se llama como el modelo
   (ej. "iPhone: 15"), o (3) el nombre del producto lo dice. La comparación es EXACTA: "iPhone 15" no trae "15 Pro", "15 Plus" ni "15 Pro Max". */
const MODEL_DROP = new Set(["apple", "samsung", "motorola", "xiaomi", "huawei", "google", "lg", "oppo", "vivo", "realme", "tcl", "zte", "nokia", "honor", "infinix", "tecno", "galaxy"]);
const MODEL_EXT = new Set(["pro", "max", "plus", "ultra", "mini", "lite", "fe", "se", "edge", "neo", "air", "s", "t"]);

// Parte un texto en "segmentos" (separados por / , ; |) y cada uno en palabras. "iPhone 15 / 15 Pro" → [iphone 15] [iphone 15 pro]
function modelSegs(raw) {
  const s = invNorm(raw).replace(/\+/g, " plus "), segs = []; let lead = [];
  s.split(/[\/,;|·\n]|\s-\s|\s&\s/).forEach(part => {
    let t = part.replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
    if (!t.length) return;
    if (/^\d/.test(t[0]) && lead.length) t = [...lead, ...t]; // "iPhone 15 / 15 Pro": el segundo hereda "iPhone"
    else { const i = t.findIndex(x => /^\d/.test(x)); lead = i > 0 ? t.slice(0, i) : []; }
    t = t.filter(x => !MODEL_DROP.has(x)); if (t.length) segs.push(t);
  });
  return segs;
}
function segHas(seg, q) {
  for (let i = 0; i + q.length <= seg.length; i++) {
    let ok = true; for (let j = 0; j < q.length; j++) if (seg[i + j] !== q[j]) { ok = false; break; }
    if (ok && (i + q.length >= seg.length || !MODEL_EXT.has(seg[i + q.length]))) return true; // "15" no cuenta si sigue "pro", "plus", "max"…
  }
  return false;
}
const modelMatcher = (query) => { const qs = modelSegs(query); return qs.length ? (str) => { const segs = modelSegs(str); return qs.some(q => segs.some(sg => segHas(sg, q))); } : null; };
const variantModelText = (v) => [v.name, ...Object.entries(v.attributes || {}).map(([k, val]) => `${k} ${val}`)].join(" / ");
const parseModelList = (text) => [...new Set(String(text || "").split(/[,\n;]/).map(x => x.trim().replace(/\s+/g, " ")).filter(Boolean))].slice(0, 80);
const compatLabel = (s) => String(s || "").replace(/\s*:\s*/g, " ").replace(/\s+/g, " ").trim();

function compatSearch(query) {
  const match = modelMatcher(query); if (!match) return null;
  const inStock = [], out = [], universal = [];
  state.products.forEach(p => {
    const listHit = (p.compat || []).some(match), nameHit = match(p.name), vHits = (p.variants || []).filter(v => match(variantModelText(v)));
    if (!listHit && !nameHit && !vHits.length) { if (p.compatAll) universal.push({ p, rows: p.variants.length ? p.variants.map(v => ({ v, stock: v.stock })) : [{ v: null, stock: p.stock }] }); return; }
    const rows = (vHits.length ? vHits : p.variants).map(v => ({ v, stock: v.stock }));
    if (!rows.length) rows.push({ v: null, stock: p.stock });
    const e = { p, rows, via: vHits.length ? "variante" : listHit ? "lista" : "nombre" };
    (rows.some(r => r.stock > 0) ? inStock : out).push(e);
  });
  const stockOf = (e) => e.rows.reduce((n, r) => n + r.stock, 0), byName = (a, b) => stockOf(b) - stockOf(a) || a.p.name.localeCompare(b.p.name, "es");
  inStock.sort(byName); out.sort(byName); universal.sort(byName);
  return { inStock, out, universal };
}
function knownModels() {
  const m = new Map();
  const add = (label) => { const c = compatLabel(label); if (!c || c.length > 40 || !/\d/.test(c)) return; const k = modelSegs(c).map(s => s.join(" ")).join("|"); if (!k) return; const r = m.get(k) || { label: c, n: 0 }; r.n++; m.set(k, r); };
  state.products.forEach(p => { (p.compat || []).forEach(add); (p.variants || []).forEach(v => add(v.name)); });
  return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "es"));
}
const hasModelInfo = (p) => p.compatAll || (p.compat || []).length || /\d/.test(p.name || "") || (p.variants || []).some(v => /\d/.test(variantModelText(v)));
const compatLine = (p) => (p.compatAll ? '<span class="chip chip-green">Universal</span> ' : "") + (p.compat || []).slice(0, 12).map(x => `<span class="chip chip-gray">${esc(x)}</span>`).join(" ");

function compatCard(e, q, kind) {
  const { p, rows } = e, stock = rows.reduce((n, r) => n + r.stock, 0), prices = rows.map(r => (r.v || p).price), lo = Math.min(...prices), hi = Math.max(...prices);
  const single = rows.length === 1, r0 = rows[0];
  const btn = (r) => { const lab = r.v ? variantLabel(r.v) : p.name, id = `${p.id}|${r.v?.id || ""}`; return r.stock > 0
    ? `<button type="button" class="compat-var" data-cp-sell="${esc(id)}" title="Agregar a una venta">${esc(lab)} · <b>${r.stock} u.</b></button>`
    : `<button type="button" class="compat-var out" data-wait-new="${esc(id)}|${esc(q)}" title="Sin stock: anotar a un cliente en la lista de espera">${esc(lab)} · agotado ＋espera</button>`; };
  const via = e.via === "variante" ? "Por variante" : e.via === "lista" ? "En su lista de modelos" : e.via === "nombre" ? "Por el nombre" : "Universal";
  return `<div class="compat-card ${kind === "out" ? "out" : ""}">
    <div class="compat-thumb">${invThumb(p)}</div>
    <div class="compat-main"><strong>${esc(p.name)}</strong><small class="muted">${esc(p.category || "Sin categoría")}${p.sku ? ` · SKU ${esc(p.sku)}` : ""} · ${via}</small>
      ${single && !r0.v ? "" : `<div class="compat-vars">${rows.map(btn).join("")}</div>`}</div>
    <div class="compat-side"><b>${lo === hi ? money(lo) : `desde ${money(lo)}`}</b><small class="${stock > 0 ? "muted" : "compat-zero"}">${stock > 0 ? `${stock} u. en stock` : "Agotado"}</small>
      ${single && !r0.v ? (stock > 0 ? `<button type="button" class="btn dark" data-cp-sell="${esc(p.id)}|">Vender</button>` : `<button type="button" class="btn" data-wait-new="${esc(p.id)}||${esc(q)}">Anotar en espera</button>`) : ""}</div></div>`;
}
function compatResultsHtml(q) {
  const res = compatSearch(q);
  if (!res) {
    const known = knownModels().slice(0, 18), noInfo = state.products.filter(p => !hasModelInfo(p));
    return `${known.length ? `<div class="card"><div class="section-head"><div><h2>Modelos que ya tenés cargados</h2><div class="muted">Tocá uno para ver todo lo que le sirve</div></div></div><div class="compat-chips">${known.map(k => `<button type="button" class="compat-chip" data-cp-model="${esc(k.label)}">${esc(k.label)} <small>${k.n}</small></button>`).join("")}</div></div>` : `<div class="card"><div class="empty"><strong>Todavía no cargaste modelos</strong><div>Editá un producto y completá <b>Compatible con</b> (por ejemplo: iPhone 15, iPhone 15 Pro). Si tus variantes se llaman “iPhone: 15”, ya las reconozco solas.</div></div></div>`}
    ${noInfo.length ? `<div class="card"><div class="section-head"><div><h2>Productos sin modelo cargado (${noInfo.length})</h2><div class="muted">No aparecen cuando buscás por modelo. Completales <b>Compatible con</b> o marcalos como universales.</div></div></div><div class="mini-list">${noInfo.slice(0, 25).map(p => `<div class="mini-row"><span><strong>${esc(p.name)}</strong><small class="muted">${esc(p.category || "Sin categoría")}</small></span><button class="btn" data-cp-edit="${esc(p.id)}">Completar</button></div>`).join("")}</div>${noInfo.length > 25 ? `<div class="muted" style="margin-top:8px">…y ${noInfo.length - 25} más.</div>` : ""}</div>` : ""}`;
  }
  const n = res.inStock.length + res.out.length, label = esc(q.trim());
  const section = (title, sub, list, kind) => list.length ? `<div class="card"><div class="section-head"><div><h2>${title} (${list.length})</h2><div class="muted">${sub}</div></div></div><div class="compat-list">${list.map(e => compatCard(e, q, kind)).join("")}</div></div>` : "";
  return `<div class="notice compat-note">Mostrando solo lo que sirve <strong>exactamente</strong> para <strong>${label}</strong> (no mezclo Pro, Plus ni Pro Max). ${n ? `<b>${res.inStock.length}</b> con stock · <b>${res.out.length}</b> agotado${res.out.length === 1 ? "" : "s"}.` : ""}</div>
    ${section("Le sirven y tenés stock", "Listos para vender", res.inStock, "in")}
    ${section("Le sirven pero están agotados", "Podés anotar al cliente en la lista de espera", res.out, "out")}
    ${section("Sirven para cualquier modelo", "Productos universales (cargadores, cables, soportes…)", res.universal, "in")}
    ${!n && !res.universal.length ? `<div class="card"><div class="empty"><strong>No tenés nada cargado para ${label}</strong><div>Puede ser que no lo tengas o que falte cargar el modelo en el producto (campo <b>Compatible con</b>).</div><br><button class="btn dark" data-wait-new="||${esc(q)}">Anotar a un cliente que lo busca</button></div></div>` : ""}`;
}
function compatView() {
  const q = state.compatQ || "", dl = knownModels().map(k => `<option value="${esc(k.label)}">`).join("");
  return `${pageHeader("Compatibilidad por modelo", "Escribí el modelo del celular del cliente y mirá todo lo que le sirve. Así no le vendés algo que no corresponde.")}
  <div class="card compat-search-card"><div class="compat-search"><span class="sale-search-icon">${ico("search")}</span><input class="input" id="compatInput" type="search" list="compatModels" autocomplete="off" autocapitalize="off" placeholder="Ej. iPhone 15, Galaxy A54, Redmi Note 12…" value="${esc(q)}" aria-label="Modelo de celular"><datalist id="compatModels">${dl}</datalist></div>
  <small class="field-help">Distingue entre iPhone 15, 15 Plus, 15 Pro y 15 Pro Max. Podés buscar varios a la vez separados por coma.</small></div>
  <div id="compatResults">${compatResultsHtml(q)}</div>`;
}
function compatSellDraft(id) {
  const [pid, vid] = String(id).split("|"), p = state.products.find(x => x.id === pid), v = p?.variants.find(x => x.id === vid); if (!p) return;
  state.saleDraft = { mode: "compat", items: [{ productId: p.id, productName: p.name, variantId: v?.id || "", variantName: v?.name || "", qty: 1, price: (v || p).price }] };
  saleFormV14();
}

/* ---------- Búsqueda de productos (la usan la espera, el conteo y el mostrador) ---------- */
function v46FindProducts(q, limit = 12) {
  const raw = String(q || "").trim(); if (!raw) return [];
  const words = invNorm(raw).split(/\s+/).filter(Boolean), m = modelMatcher(raw);
  return state.products.filter(p => { const hay = invNorm(productSearchAll(p)); return words.every(w => hay.includes(w)) || (m && (m(p.name) || (p.compat || []).some(m) || p.variants.some(v => m(variantModelText(v))))); }).slice(0, limit);
}
const v46Label = (p, v) => `${p.name}${v ? " — " + variantLabel(v) : ""}`;

/* ---------- Lista de espera ---------- */
const W_STATUS = { esperando: ["Esperando", "chip-amber"], avisado: ["Avisado", "chip-blue"], entregado: ["Ya compró", "chip-green"], cancelado: ["Quitado", "chip-gray"] };
function waitStock(w) {
  const p = state.products.find(x => x.id === w.productId); if (!p) return null;
  if (w.variantId) { const v = p.variants.find(x => x.id === w.variantId); return v ? v.stock : null; }
  return p.variants.length ? productStock(p) : p.stock;
}
// Ordena a la gente por llegada y reparte el stock de a uno: si entran 2 y hay 4 esperando, avisás a los 2 primeros.
function waitState() {
  const act = state.waitlist.filter(w => w.status === "esperando" || w.status === "avisado").slice().sort((a, b) => v46Sec(a) - v46Sec(b)), used = new Map(), out = [];
  act.forEach(w => {
    const stock = waitStock(w), key = `${w.productId || ""}|${w.variantId || ""}`, before = used.get(key) || 0, qty = Math.max(1, Number(w.qty) || 1);
    used.set(key, before + qty);
    out.push({ w, stock, ready: w.status === "esperando" && stock !== null && stock - before >= qty });
  });
  return out;
}
const waitReadyIds = () => new Set(waitState().filter(r => r.ready).map(r => r.w.id));
const waitItemName = (w) => w.productName ? `${w.productName}${w.variantName ? " — " + w.variantName : ""}` : (w.model ? `Algo para ${w.model}` : "Pedido sin producto");
function waitWaText(w) {
  const first = String(w.clientName || "").trim().split(" ")[0];
  return `Hola${first ? " " + first : ""}! Te escribo de ${state.business.name || "la tienda"}: ya entró ${w.productId ? waitItemName(w) : "lo que estabas esperando" + (w.model ? " para tu " + w.model : "")}. ¿Querés que te lo guarde? 🙌`;
}

function waitlistView() {
  const rows = waitState(), ready = rows.filter(r => r.ready), notified = state.waitlist.filter(w => w.status === "avisado"), waiting = rows.filter(r => r.w.status === "esperando" && !r.ready);
  const f = state.waitFilter || "ready";
  const done = state.waitlist.filter(w => w.status === "entregado" || w.status === "cancelado").sort((a, b) => v46Sec(b) - v46Sec(a)).slice(0, 80);
  const list = f === "ready" ? ready : f === "waiting" ? waiting : f === "notified" ? rows.filter(r => r.w.status === "avisado") : f === "done" ? done.map(w => ({ w, stock: null, ready: false, done: true })) : [...ready, ...rows.filter(r => !r.ready)];
  const sorted = f === "all" ? list : list.slice().sort((a, b) => v46Sec(a.w) - v46Sec(b.w));
  const stat = (label, val, foot, ic, help) => `<div class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${ico(ic)}</span></div><div class="stat-value">${val}</div><div class="stat-foot">${foot}</div></div>`;
  const chip = (k, l, n) => `<button class="btn ${f === k ? "dark" : ""}" data-w-filter="${k}">${l}${n !== undefined ? ` (${n})` : ""}</button>`;
  const rowHtml = (r) => {
    const w = r.w, st = W_STATUS[w.status] || W_STATUS.esperando, tel = w.clientPhone || clientPhone(w.clientId);
    const acts = r.done ? `<button class="btn" data-w-reopen="${esc(w.id)}">Reactivar</button><button class="btn" data-w-del="${esc(w.id)}">Borrar</button>`
      : `${r.ready || w.status === "avisado" ? `<button class="btn ${r.ready ? "dark" : ""}" data-w-wa="${esc(w.id)}">${r.ready ? "Avisar por WhatsApp" : "Volver a avisar"}</button>` : ""}${w.productId && r.stock > 0 ? `<button class="btn" data-w-sell="${esc(w.id)}">Vender</button>` : ""}${!w.productId && w.model ? `<button class="btn" data-w-compat="${esc(w.model)}">Ver compatibles</button>` : ""}<button class="btn" data-w-done="${esc(w.id)}">Ya compró</button><button class="btn" data-w-cancel="${esc(w.id)}">Quitar</button>`;
    return `<tr><td><strong>${esc(w.clientName || "—")}</strong>${tel ? `<div class="muted">${esc(tel)}</div>` : '<div class="muted">Sin teléfono</div>'}</td><td><strong>${esc(waitItemName(w))}</strong>${w.model && w.productId ? `<div class="muted">Modelo: ${esc(w.model)}</div>` : ""}${w.note ? `<div class="muted">${esc(w.note)}</div>` : ""}</td><td>${Number(w.qty) || 1}</td><td>${esc(fmtDay(w.date))}</td><td>${r.stock === null ? "—" : `${r.stock} u.`}</td><td><span class="chip ${st[1]}">${st[0]}</span>${r.ready ? ' <span class="chip chip-green">Hay stock</span>' : ""}</td><td class="actions">${acts}</td></tr>`;
  };
  return `${pageHeader("Lista de espera", "Anotá a los clientes que buscan algo agotado. Cuando entra mercadería, acá ves a quién avisarle primero.")}
  <div class="grid stats">${stat("Para avisar ya", ready.length, "Ya hay stock de lo que pidieron", "alert")}${stat("Esperando", waiting.length, "Todavía no entró mercadería", "clock")}${stat("Avisados", notified.length, "Les escribiste y falta que compren", "check")}</div>
  <div class="order-filters">${chip("ready", "Para avisar ya", ready.length)}${chip("waiting", "Esperando", waiting.length)}${chip("notified", "Avisados", notified.length)}${chip("all", "Todos")}${chip("done", "Historial")}<button class="btn dark" data-wait-new style="margin-left:auto">＋ Anotar a alguien</button></div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Cliente</th><th>Pedido</th><th>Cant.</th><th>Desde</th><th>Stock hoy</th><th>Estado</th><th></th></tr></thead><tbody>${sorted.length ? sorted.map(rowHtml).join("") : `<tr><td colspan="7" class="empty">${f === "ready" ? "Nadie para avisar por ahora." : "No hay nadie en esta lista."}</td></tr>`}</tbody></table></div>`;
}

// Formulario para anotar a alguien. pre = { productId, variantId, model, clientId }
function waitForm(pre = {}) {
  let pick = { p: state.products.find(x => x.id === pre.productId) || null };
  openModal(`<h2>Anotar en la lista de espera</h2><div class="modal-sub">Cuando entre mercadería, el sistema te avisa a quién escribirle.</div>
  <form id="waitForm" novalidate><div class="form-grid">
    <div class="field full"><label>Producto que busca</label><div class="sale-search-wrap" data-no-dirty><span class="sale-search-icon">${ico("search")}</span><input class="input" id="waitSearch" autocomplete="off" placeholder="Buscá por nombre, código o modelo…"></div><div class="wait-results hidden" id="waitResults"></div><div class="wait-picked" id="waitPicked"></div><small class="field-help">Si no lo tenés cargado, dejalo vacío y escribí el modelo abajo.</small></div>
    <div class="field hidden" id="waitVariantField"><label>Variante</label><select class="select" id="waitVariant"></select></div>
    <div class="field"><label>Modelo de celular</label><input class="input" id="waitModel" list="compatModels" placeholder="Ej. iPhone 15 Pro" value="${esc(pre.model || "")}"><datalist id="compatModels">${knownModels().map(k => `<option value="${esc(k.label)}">`).join("")}</datalist></div>
    <div class="field"><label>Cantidad</label><input class="input" id="waitQty" type="number" min="1" value="1"></div>
    <div class="field full"><label>Cliente</label><select class="select" id="waitClient"><option value="">Otra persona (cargo nombre y teléfono)</option>${state.clients.map(c => `<option value="${esc(c.id)}" ${c.id === pre.clientId ? "selected" : ""}>${esc(c.name)}${c.phone ? ` · ${esc(c.phone)}` : ""}</option>`).join("")}</select></div>
    <div class="field" id="waitNameField"><label>Nombre *</label><input class="input" id="waitName" autocomplete="off"></div>
    <div class="field" id="waitPhoneField"><label>Teléfono / WhatsApp</label><input class="input" id="waitPhone" type="tel" inputmode="tel" placeholder="11 5555-1234"></div>
    <div class="field full hidden" id="waitSaveClientRow"><label class="check-row"><input type="checkbox" id="waitSaveClient"> Guardar también en Clientes</label></div>
    <div class="field full"><label>Nota</label><input class="input" id="waitNote" placeholder="Color, urgencia, lo que haya pedido…"></div>
  </div><div class="modal-actions"><button type="button" class="btn" data-close>Cancelar</button><button class="btn dark">Anotar</button></div></form>`);
  const $w = (s) => $("#waitForm " + s) || $(s), resEl = $("#waitResults");
  const paintPick = () => {
    const p = pick.p; $("#waitPicked").innerHTML = p ? `<div class="wait-pick"><span class="sale-thumb">${invThumb(p)}</span><span><strong>${esc(p.name)}</strong><small class="muted">${esc(p.category || "")}</small></span><button type="button" class="btn" id="waitUnpick">Cambiar</button></div>` : "";
    const vf = $("#waitVariantField"); vf.classList.toggle("hidden", !p || !p.variants.length);
    if (p?.variants.length) $("#waitVariant").innerHTML = `<option value="">Cualquier variante</option>` + p.variants.map(v => `<option value="${esc(v.id)}" ${v.id === pre.variantId ? "selected" : ""}>${esc(variantLabel(v))} — ${v.stock > 0 ? v.stock + " u." : "agotado"}</option>`).join("");
    $("#waitUnpick")?.addEventListener("click", () => { pick.p = null; pre.variantId = ""; paintPick(); $("#waitSearch").focus(); });
    $("#waitSearch").closest(".sale-search-wrap").classList.toggle("hidden", !!p);
  };
  const syncClient = () => {
    const id = $("#waitClient").value, c = state.clients.find(x => x.id === id), other = !c;
    $("#waitNameField").classList.toggle("hidden", !other); $("#waitPhoneField").classList.toggle("hidden", !other); $("#waitSaveClientRow").classList.toggle("hidden", !other);
  };
  $("#waitSearch").addEventListener("input", () => {
    const list = v46FindProducts($("#waitSearch").value, 8);
    resEl.innerHTML = list.length ? list.map(p => `<button type="button" class="sale-result" data-wf-pick="${esc(p.id)}"><span class="sale-thumb">${invThumb(p)}</span><span class="sale-result-main"><strong>${esc(p.name)}</strong><small>${esc(p.category || "Sin categoría")}</small></span><span class="sale-result-meta"><b>${money(p.price)}</b><small>${productStock(p)} u.</small></span></button>`).join("") : `<div class="sale-result-empty">No lo encontré. Podés anotarlo igual con el modelo.</div>`;
    resEl.classList.toggle("hidden", !$("#waitSearch").value.trim());
  });
  resEl.addEventListener("click", (e) => { const b = e.target.closest("[data-wf-pick]"); if (!b) return; pick.p = state.products.find(x => x.id === b.dataset.wfPick); resEl.classList.add("hidden"); paintPick(); markModalDirty(); });
  $("#waitClient").addEventListener("change", syncClient);
  paintPick(); syncClient();
  $("#waitForm").onsubmit = async (e) => {
    e.preventDefault();
    const p = pick.p, v = p?.variants.find(x => x.id === $("#waitVariant").value) || null, model = $("#waitModel").value.trim(), note = $("#waitNote").value.trim(), qty = Math.max(1, Math.floor(Number($("#waitQty").value) || 1));
    const cl = state.clients.find(x => x.id === $("#waitClient").value); let name = cl?.name || $("#waitName").value.trim(), phone = cl?.phone || $("#waitPhone").value.trim();
    if (!p && !model && !note) return toast("Elegí el producto o escribí el modelo que busca.", "error");
    if (!name) return toast("Escribí el nombre del cliente.", "error");
    const release = lockForm(e.target); if (!release) return;
    try {
      let clientId = cl?.id || "";
      if (!cl && $("#waitSaveClient").checked) { clientId = await addDocData("clientes", { name, phone, email: "", notes: "" }); await loadAll(true, ["clients"]); }
      await addDocData("esperas", { number: nextNum(state.waitlist), productId: p?.id || "", productName: p?.name || "", variantId: v?.id || "", variantName: v ? variantLabel(v) : "", model, qty, note, clientId, clientName: name, clientPhone: phone, status: "esperando", date: today() });
      toast("Anotado en la lista de espera", "success"); closeModal(); await loadAll(true, ["waitlist"]);
    } catch (err) { console.error(err); toast(errMsg(err, "No se pudo anotar."), "error"); } finally { release(); }
  };
}

async function waitUpdate(id, patch, okMsg) {
  const release = lockOp("wait:" + id); if (!release) return;
  try { await updateDocData("esperas", id, patch); if (okMsg) toast(okMsg, "success"); await loadAll(true, ["waitlist"]); }
  catch (err) { console.error(err); toast(errMsg(err, "No se pudo actualizar."), "error"); } finally { release(); }
}
function waitSell(id) {
  const w = state.waitlist.find(x => x.id === id), p = state.products.find(x => x.id === w?.productId), v = p?.variants.find(x => x.id === w.variantId); if (!w || !p) return;
  state.saleDraft = { mode: "waitlist", waitId: w.id, clientId: w.clientId || "", items: [{ productId: p.id, productName: p.name, variantId: v?.id || "", variantName: v?.name || "", qty: Math.max(1, Number(w.qty) || 1), price: (v || p).price }] };
  saleFormV14();
}
function waitArrivalModal(ids) {
  const rows = ids.map(id => state.waitlist.find(w => w.id === id)).filter(Boolean);
  openModal(`<h2>Entró mercadería</h2><div class="modal-sub">Tenés ${rows.length} cliente${rows.length === 1 ? "" : "s"} esperando lo que acaba de llegar. Avisales por WhatsApp:</div>
  <div class="mini-list">${rows.map(w => `<div class="mini-row"><span><strong>${esc(w.clientName || "—")}</strong><small class="muted">${esc(waitItemName(w))} · ${Number(w.qty) || 1} u.</small></span><button class="btn dark" data-w-wa="${esc(w.id)}">Avisar</button></div>`).join("")}</div>
  <div class="modal-actions"><button class="btn" data-close>Después</button><button class="btn dark" data-view-go="waitlist" data-close>Ver lista de espera</button></div>`);
}
function v46AfterLoad(before) {
  const now = waitReadyIds();
  if (!state.booted) { state.booted = true; state.waitPrompted = new Set(now); if (now.size) setTimeout(() => toast(`Tenés ${now.size} cliente${now.size === 1 ? "" : "s"} para avisar: ya hay stock de lo que pidieron.`), 600); return; }
  state.waitPrompted = state.waitPrompted || new Set();
  const fresh = [...now].filter(id => !(before && before.has(id)) && !state.waitPrompted.has(id)); fresh.forEach(id => state.waitPrompted.add(id));
  if (!fresh.length) return;
  if ($("#modalBackdrop").classList.contains("hidden")) waitArrivalModal(fresh); else toast(`Entró mercadería: ${fresh.length} cliente${fresh.length === 1 ? "" : "s"} para avisar (mirá Lista de espera).`, "success");
}
{ const loadAll0 = loadAll; loadAll = async function (showErrors, only) { const before = state.booted ? waitReadyIds() : null, ok = await loadAll0(showErrors, only); try { if (ok) v46AfterLoad(before); } catch (e) { console.warn("espera", e); } return ok; }; }

function v46Badges() {
  const n = waitReadyIds().size, b = document.querySelector('.nav-item[data-view="waitlist"]'); if (!b) return;
  let el = b.querySelector(".nav-badge"); if (n) { if (!el) { el = document.createElement("span"); el.className = "nav-badge"; b.appendChild(el); } el.textContent = n; } else if (el) el.remove();
}
{ const render1 = render; render = function () { render1(); try { v46Badges(); } catch (e) { console.warn("badges46", e); } }; }
{ const dash0 = dashExtras; dashExtras = function () {
  const ready = waitState().filter(r => r.ready).slice(0, 5), base = dash0();
  if (!ready.length) return base;
  return `<div class="card"><div class="section-head"><div><h2>Clientes para avisar</h2><div class="muted">Ya hay stock de lo que pidieron</div></div><button class="btn" data-view-go="waitlist">Lista de espera</button></div><div class="mini-list">${ready.map(r => `<div class="mini-row"><span><strong>${esc(r.w.clientName || "—")}</strong><small class="muted">${esc(waitItemName(r.w))}</small></span><button class="btn dark" data-w-wa="${esc(r.w.id)}">Avisar</button></div>`).join("")}</div></div>` + base;
}; }

/* ---------- Inventario con escáner (conteo físico) ----------
   Se cuenta pasando el lector (o la cámara) por los estantes; cada escaneo suma 1. Al terminar se comparan las cantidades
   contadas con las del sistema. El conteo en curso queda guardado en este dispositivo: podés salir y seguir después. */
const CNT_KEY = "ineo.count.v1";
const cnt = { active: null, diffOpen: false, filter: "diff", unscanned: true, diff: [], last: null, cam: null };
(function cntLoad() { try { const s = JSON.parse(storageGet(CNT_KEY) || "null"); if (s && s.items) cnt.active = s; } catch { /* sin conteo guardado */ } })();
const cntSave = () => { if (cnt.active) storageSet(CNT_KEY, JSON.stringify(cnt.active)); else { try { localStorage.removeItem(CNT_KEY); } catch { /* sin storage */ } } };
const cntKey = (p, v) => `${p.id}|${v?.id || ""}`;
const cntScopeText = (s) => !s || s.type === "all" ? "Todo el inventario" : s.type === "category" ? `Categoría: ${s.category}` : "Solo lo que escanee";
function cntStart(label, type, category) {
  if (type === "category" && !category) return toast("Elegí la categoría que vas a contar.", "error");
  cnt.active = { id: "c" + Date.now(), label: label || `Conteo del ${fmtDay(today())}`, scope: { type, category: category || "" }, items: {}, unknown: {}, startedAt: today() };
  cnt.diffOpen = false; cnt.last = null; cntSave(); render();
  setTimeout(() => $("#cntScan")?.focus(), 80);
}
function cntBump(p, v, n = 1) {
  const a = cnt.active, k = cntKey(p, v), cur = a.items[k] || { q: 0, n: v46Label(p, v) };
  cur.q = Math.max(0, cur.q + n); cur.n = v46Label(p, v); a.items[k] = cur; cnt.last = k; cntSave(); return cur;
}
function cntScan(code) {
  const a = cnt.active; if (!a) return { ok: false, msg: "No hay conteo en curso" };
  const m = findByCode(code);
  if (!m) { a.unknown[code] = (a.unknown[code] || 0) + 1; cntSave(); return { ok: false, msg: `Código ${code} no encontrado` }; }
  if (m.p.variants.length && !m.v) return { ok: false, msg: `${m.p.name}: ese código es del producto, no de una variante. Agregala a mano.` };
  const r = cntBump(m.p, m.v); return { ok: true, msg: `${r.n} · ${r.q}` };
}
function cntCounts() { const a = cnt.active; let units = 0, lines = 0; Object.values(a?.items || {}).forEach(x => { if (x.q > 0) { units += x.q; lines++; } }); return { units, lines }; }

// Arma la comparación: lo contado contra lo que dice el sistema en este momento.
function cntBuildDiff() {
  const a = cnt.active, s = a.scope || { type: "all" }, lines = [], seen = new Set();
  const push = (p, v) => { const k = cntKey(p, v), it = a.items[k], x = v || p; seen.add(k); lines.push({ key: k, pid: p.id, vid: v?.id || "", name: p.name, variant: v ? variantLabel(v) : "", system: Number(x.stock) || 0, counted: it ? it.q : 0, scanned: !!it, cost: Number(x.cost) || 0 }); };
  state.products.forEach(p => {
    const items = p.variants.length ? p.variants.map(v => [p, v]) : [[p, null]];
    items.forEach(([pp, v]) => { const k = cntKey(pp, v), inScope = s.type === "all" || (s.type === "category" && (pp.category || "") === s.category); if (a.items[k] || (inScope && cnt.unscanned)) push(pp, v); });
  });
  Object.entries(a.items).forEach(([k, it]) => { if (!seen.has(k)) lines.push({ key: k, pid: k.split("|")[0], vid: k.split("|")[1] || "", name: it.n, variant: "", system: 0, counted: it.q, scanned: true, cost: 0, gone: true }); });
  lines.forEach(l => { l.diff = l.counted - l.system; });
  return lines.sort((x, y) => Math.abs(y.diff * (y.cost || 1)) - Math.abs(x.diff * (x.cost || 1)) || x.name.localeCompare(y.name, "es"));
}
function cntTotals(lines) {
  const t = { miss: 0, extra: 0, missVal: 0, extraVal: 0, ok: 0, withDiff: 0 };
  lines.forEach(l => { if (l.diff < 0) { t.miss += -l.diff; t.missVal += -l.diff * l.cost; t.withDiff++; } else if (l.diff > 0) { t.extra += l.diff; t.extraVal += l.diff * l.cost; t.withDiff++; } else t.ok++; });
  return t;
}

function cntHistoryHtml() {
  const list = state.counts.slice().sort((a, b) => v46Sec(b) - v46Sec(a)).slice(0, 30);
  return `<div class="card"><div class="section-head"><div><h2>Conteos anteriores</h2><div class="muted">Los últimos conteos que cerraste</div></div></div>${list.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Fecha</th><th>Conteo</th><th>Alcance</th><th>Con diferencia</th><th>Faltaron</th><th>Sobraron</th><th>Estado</th><th></th></tr></thead><tbody>${list.map(c => `<tr><td>${esc(fmtDay(c.date))}</td><td><strong>${esc(c.label || "Conteo")}</strong></td><td>${esc(cntScopeText({ type: c.scopeType, category: c.scopeCategory }))}</td><td>${c.totals?.withDiff ?? 0}</td><td>${c.totals?.miss ?? 0} u. <span class="muted">${money(c.totals?.missVal || 0)}</span></td><td>${c.totals?.extra ?? 0} u.</td><td><span class="chip ${c.applied ? "chip-green" : "chip-gray"}">${c.applied ? "Stock ajustado" : "Sin ajustar"}</span></td><td class="actions"><button class="btn" data-cnt-open="${esc(c.id)}">Ver</button></td></tr>`).join("")}</tbody></table></div>` : '<div class="empty">Todavía no cerraste ningún conteo.</div>'}</div>`;
}
function cntStartHtml() {
  const cats = [...new Set(state.products.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  return `${pageHeader("Inventario con escáner", "Controlá el stock físico pasando el lector por los estantes. Al final ves qué falta y qué sobra contra lo que dice el sistema.")}
  <div class="card"><form id="cntStartForm" novalidate><div class="form-grid">
    <div class="field"><label>Nombre del conteo</label><input class="input" id="cntLabel" placeholder="Ej. Estante A, Vidriera, Todo el local"></div>
    <div class="field"><label>¿Qué vas a contar?</label><select class="select" id="cntScope"><option value="scanned">Solo lo que escanee (conteo parcial)</option><option value="category">Una categoría</option><option value="all">Todo el inventario (lo que no escanee cuenta como 0)</option></select></div>
    <div class="field hidden" id="cntCatField"><label>Categoría</label><select class="select" id="cntCat">${cats.map(c => `<option>${esc(c)}</option>`).join("")}</select></div>
    <div class="field full"><button class="btn dark" id="cntStartBtn" type="button">Empezar a contar</button></div>
  </div></form></div>${cntHistoryHtml()}`;
}
function cntListHtml() {
  const a = cnt.active, ents = Object.entries(a.items).sort((x, y) => (y[0] === cnt.last) - (x[0] === cnt.last) || x[1].n.localeCompare(y[1].n, "es")), unk = Object.entries(a.unknown);
  return `${ents.length ? `<div class="cnt-rows">${ents.map(([k, it]) => `<div class="cnt-row ${k === cnt.last ? "last" : ""}"><span class="cnt-name"><strong>${esc(it.n)}</strong></span><span class="cnt-qty"><button type="button" class="btn" data-cnt-dec="${esc(k)}" aria-label="Restar 1">−</button><input class="input" type="number" min="0" inputmode="numeric" value="${it.q}" data-cnt-set="${esc(k)}" aria-label="Cantidad contada"><button type="button" class="btn" data-cnt-inc="${esc(k)}" aria-label="Sumar 1">＋</button></span><button type="button" class="btn" data-cnt-del="${esc(k)}" aria-label="Quitar de la lista">×</button></div>`).join("")}</div>` : '<div class="empty cnt-empty">Todavía no escaneaste nada. Pasá el lector por un producto.</div>'}
  ${unk.length ? `<div class="cnt-unknown"><strong>Códigos que no encontré (${unk.length})</strong>${unk.map(([c, n]) => `<div class="cnt-row"><span class="cnt-name"><code>${esc(c)}</code>${n > 1 ? ` <small class="muted">×${n}</small>` : ""}</span><span class="cnt-qty"><button type="button" class="btn" data-cnt-newprod="${esc(c)}">Crear producto</button><button type="button" class="btn" data-cnt-ignore="${esc(c)}">Ignorar</button></span></div>`).join("")}</div>` : ""}`;
}
function cntLastHtml() {
  const it = cnt.last && cnt.active.items[cnt.last]; if (!it) return '<span class="muted">El último producto escaneado aparece acá.</span>';
  return `<span class="cnt-last-name">${esc(it.n)}</span><span class="cnt-last-q">${it.q}</span>`;
}
function cntPaint() {
  if (!$("#cntList") || !cnt.active) return;
  const c = cntCounts(); $("#cntList").innerHTML = cntListHtml(); $("#cntLast").innerHTML = cntLastHtml(); $("#cntTotals").innerHTML = `<b>${v46Num(c.units)}</b> unidades · <b>${c.lines}</b> producto${c.lines === 1 ? "" : "s"}`;
}
function cntActiveHtml() {
  const a = cnt.active, c = cntCounts();
  return `<div class="card cnt-bar"><div class="section-head"><div><h2>Contando: ${esc(a.label)}</h2><div class="muted">${esc(cntScopeText(a.scope))} · empezó el ${esc(fmtDay(a.startedAt))}</div></div><div class="cnt-top-actions"><button class="btn dark" data-cnt-diff>Ver diferencias</button><button class="btn" data-cnt-cancel>Cancelar conteo</button></div></div>
    <div class="cnt-scanrow"><input class="input cnt-scan" id="cntScan" inputmode="none" autocomplete="off" autocapitalize="off" placeholder="Escaneá con el lector (o tocá 📷)" aria-label="Código a escanear"><button type="button" class="btn dark" data-cnt-cam>📷 Cámara</button><button type="button" class="btn" data-cnt-kb title="Escribir a mano">⌨</button><button type="button" class="btn" data-cnt-beep title="Sonido al escanear">${storageGet("ineo.beep") === "0" ? "🔇" : "🔊"}</button></div>
    <div class="cnt-last" id="cntLast">${cntLastHtml()}</div><div class="cnt-totals" id="cntTotals"></div><div class="cnt-results hidden" id="cntResults"></div></div>
  <div class="card"><div class="section-head"><div><h2>Lo que fuiste contando</h2><div class="muted">Podés corregir la cantidad de cada uno</div></div></div><div id="cntList">${cntListHtml()}</div></div>`;
}
function cntDiffHtml() {
  const a = cnt.active, all = cnt.diff, t = cntTotals(all), f = cnt.filter, scanned = Object.keys(a.items).length, universe = state.products.reduce((n, p) => n + (p.variants.length || 1), 0);
  const list = all.filter(l => f === "all" ? true : f === "miss" ? l.diff < 0 : f === "extra" ? l.diff > 0 : l.diff !== 0);
  const chip = (k, l, n) => `<button class="btn ${f === k ? "dark" : ""}" data-cnt-filter="${k}">${l} (${n})</button>`;
  const stat = (label, val, foot, ic) => `<div class="card stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${ico(ic)}</span></div><div class="stat-value">${val}</div><div class="stat-foot">${foot}</div></div>`;
  const partial = a.scope.type === "all" && cnt.unscanned && scanned < universe * 0.25;
  return `<div class="card"><div class="section-head"><div><h2>Diferencias: ${esc(a.label)}</h2><div class="muted">${esc(cntScopeText(a.scope))} · contaste ${v46Num(cntCounts().units)} unidades de ${scanned} producto${scanned === 1 ? "" : "s"}</div></div><div class="cnt-top-actions"><button class="btn" data-cnt-back>← Seguir contando</button></div></div>
    ${partial ? '<div class="notice warn-note">Escaneaste pocos productos y lo que no escaneaste figura como <b>0</b>. Si fue un conteo parcial, destildá <b>Contar como 0 lo que no escaneé</b> o empezá otro conteo con alcance “Solo lo que escanee”.</div>' : ""}
    ${a.scope.type !== "scanned" ? `<label class="check-row" style="margin-top:10px"><input type="checkbox" data-cnt-unscanned ${cnt.unscanned ? "checked" : ""}> Contar como 0 lo que no escaneé</label>` : ""}</div>
  <div class="grid stats">${stat("Faltan", `${v46Num(t.miss)} u.`, `${money(t.missVal)} a costo`, "alert")}${stat("Sobran", `${v46Num(t.extra)} u.`, `${money(t.extraVal)} a costo`, "box")}${stat("Sin diferencia", t.ok, `${t.withDiff} con diferencia`, "check")}</div>
  <div class="order-filters">${chip("diff", "Con diferencia", t.withDiff)}${chip("miss", "Faltan", all.filter(l => l.diff < 0).length)}${chip("extra", "Sobran", all.filter(l => l.diff > 0).length)}${chip("all", "Todos", all.length)}<button class="btn" data-cnt-copy style="margin-left:auto">Copiar</button><button class="btn" data-cnt-csv>Descargar CSV</button></div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Producto</th><th>Sistema</th><th>Contado</th><th>Diferencia</th><th>A costo</th></tr></thead><tbody>${list.length ? list.slice(0, 400).map(l => `<tr><td><strong>${esc(l.name)}</strong>${l.variant ? `<div class="muted">${esc(l.variant)}</div>` : ""}${!l.scanned ? '<div class="muted">No escaneado</div>' : ""}</td><td>${l.system}</td><td>${l.counted}</td><td><span class="chip ${l.diff < 0 ? "chip-red" : l.diff > 0 ? "chip-amber" : "chip-green"}">${l.diff > 0 ? "+" : ""}${l.diff}</span></td><td>${l.diff ? money(l.diff * l.cost) : "—"}</td></tr>`).join("") : '<tr><td colspan="5" class="empty">Sin diferencias en esta lista. 🎉</td></tr>'}</tbody></table></div>${list.length > 400 ? `<div class="muted" style="margin:8px 2px">Mostrando 400 de ${list.length}. Descargá el CSV para ver todo.</div>` : ""}
  <div class="card cnt-final"><div><strong>¿Qué hacemos con esto?</strong><div class="muted">Ajustar deja el stock del sistema igual a lo que contaste y anota cada cambio en el Historial de stock (motivo “Conteo físico”).</div></div><div class="cnt-top-actions"><button class="btn" data-cnt-save>Guardar sin ajustar</button><button class="btn dark" data-cnt-apply ${t.withDiff ? "" : "disabled"}>Ajustar el stock a lo contado</button></div></div>`;
}
function countView() { return !cnt.active ? cntStartHtml() : cnt.diffOpen ? cntDiffHtml() : cntActiveHtml(); }

function cntRecord(lines, applied) {
  const a = cnt.active, t = cntTotals(lines);
  return { label: a.label, scopeType: a.scope.type, scopeCategory: a.scope.category || "", startedAt: a.startedAt, date: today(), applied, unscannedAsZero: !!cnt.unscanned, totals: { ...t, units: cntCounts().units }, lines: lines.filter(l => l.diff).slice(0, 1500).map(l => ({ productId: l.pid, variantId: l.vid, name: l.name, variant: l.variant, system: l.system, counted: l.counted, diff: l.diff, cost: l.cost })) };
}
async function cntFinish(apply) {
  const lines = cnt.diff.filter(l => l.diff), release = lockOp("cnt-finish"); if (!release) return;
  try {
    if (apply && lines.length) {
      const byPid = new Map(); lines.forEach(l => { if (!byPid.has(l.pid)) byPid.set(l.pid, []); byPid.get(l.pid).push(l); });
      const rec = cntRecord(cnt.diff, true), label = cnt.active.label;
      await runTransaction(db, async tx => {
        const prep = [];
        for (const [pid, ls] of byPid) { const ref = doc(db, "productos", pid), snap = await tx.get(ref); if (snap.exists()) prep.push({ ref, cur: normalizeProduct({ id: snap.id, ...snap.data() }), ls }); }
        for (const g of prep) {
          const variants = g.cur.variants.map(v => ({ ...v })); let simple = g.cur.stock; const moves = [];
          g.ls.forEach(l => { // se aplica la diferencia sobre el stock actual: si vendiste algo mientras contabas, no se pisa
            const cv = l.vid ? variants.find(v => v.id === l.vid) : null; if (l.vid && !cv) return;
            const before = cv ? cv.stock : simple, after = Math.max(0, before + l.diff);
            if (cv) cv.stock = after; else simple = after;
            if (after !== before) moves.push({ l, before, after });
          });
          tx.update(g.ref, g.cur.variants.length ? { variants, stock: variants.reduce((n, v) => n + v.stock, 0), updatedAt: serverTimestamp() } : { stock: simple, updatedAt: serverTimestamp() });
          moves.forEach(m => tx.set(doc(collection(db, "movimientosStock")), { actor: "Administrador", productId: m.l.pid, productName: m.l.name, variantId: m.l.vid, variantName: m.l.variant, type: m.after > m.before ? "entrada" : "salida", qty: Math.abs(m.after - m.before), reason: `Conteo físico: ${label}`, date: today(), beforeStock: m.before, afterStock: m.after, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
        }
        tx.set(doc(collection(db, "conteos")), { ...rec, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      });
      toast(`Stock ajustado: ${lines.length} producto${lines.length === 1 ? "" : "s"} corregido${lines.length === 1 ? "" : "s"}.`, "success");
    } else { await addDocData("conteos", cntRecord(cnt.diff, false)); toast("Conteo guardado sin tocar el stock.", "success"); }
    cnt.active = null; cnt.diffOpen = false; cnt.last = null; cntSave();
    await loadAll(true, ["products", "stockMoves", "counts"]);
  } catch (err) { console.error(err); toast(errMsg(err, "No se pudo cerrar el conteo. No se cambió nada."), "error"); } finally { release(); }
}
function cntDetail(id) {
  const c = state.counts.find(x => x.id === id); if (!c) return;
  openModal(`<h2>${esc(c.label || "Conteo")}</h2><div class="modal-sub">${esc(fmtDay(c.date))} · ${esc(cntScopeText({ type: c.scopeType, category: c.scopeCategory }))} · ${c.applied ? "Stock ajustado" : "Sin ajustar"}</div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Producto</th><th>Sistema</th><th>Contado</th><th>Diferencia</th></tr></thead><tbody>${(c.lines || []).length ? c.lines.map(l => `<tr><td><strong>${esc(l.name)}</strong>${l.variant ? `<div class="muted">${esc(l.variant)}</div>` : ""}</td><td>${l.system}</td><td>${l.counted}</td><td><span class="chip ${l.diff < 0 ? "chip-red" : "chip-amber"}">${l.diff > 0 ? "+" : ""}${l.diff}</span></td></tr>`).join("") : '<tr><td colspan="4" class="empty">Sin diferencias.</td></tr>'}</tbody></table></div>
  <div class="modal-actions"><button class="btn dark" data-close>Cerrar</button></div>`);
}
function cntText() {
  return `Diferencias de ${cnt.active.label} (${fmtDay(today())}):\n` + cnt.diff.filter(l => l.diff).map(l => `• ${l.name}${l.variant ? " — " + l.variant : ""}: sistema ${l.system}, contado ${l.counted} (${l.diff > 0 ? "+" : ""}${l.diff})`).join("\n");
}
function cntCsv() {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`, rows = [["Producto", "Variante", "Sistema", "Contado", "Diferencia", "Costo unitario", "Valor de la diferencia"], ...cnt.diff.map(l => [q(l.name), q(l.variant), l.system, l.counted, l.diff, l.cost, l.diff * l.cost])];
  const blob = new Blob(["﻿" + rows.map(r => r.join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }), a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `conteo-${today()}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function cntResults(text) {
  const box = $("#cntResults"); if (!box) return;
  const list = v46FindProducts(text, 6); if (!text.trim() || !list.length) { box.classList.add("hidden"); box.innerHTML = ""; if (text.trim()) { box.classList.remove("hidden"); box.innerHTML = '<div class="sale-result-empty">No encontré ese producto.</div>'; } return; }
  box.innerHTML = list.map(p => `<div class="cnt-res"><strong>${esc(p.name)}</strong>${p.variants.length ? p.variants.map(v => `<button type="button" class="compat-var" data-cnt-add="${esc(p.id)}|${esc(v.id)}">${esc(variantLabel(v))} · sistema ${v.stock}</button>`).join("") : `<button type="button" class="compat-var" data-cnt-add="${esc(p.id)}|">Sumar 1 · sistema ${p.stock}</button>`}</div>`).join("");
  box.classList.remove("hidden");
}
function cntCamOpen() {
  cnt.cam?.close();
  cnt.cam = openCamOverlay({ hint: "Escaneá los productos de a uno", onCode: (code) => { const r = cntScan(code); cntPaint(); return r; } });
}
// Si el foco se perdió, lo que "escribe" el lector va al campo de escaneo del conteo.
document.addEventListener("keydown", (e) => {
  if (state.view !== "count" || !cnt.active || cnt.diffOpen || !$("#modalBackdrop").classList.contains("hidden")) return;
  const t = e.target; if ((t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
  $("#cntScan")?.focus();
}, true);

/* ---------- Modo mostrador (celular) ----------
   Una pantalla simplificada para vender con botones grandes y el escáner siempre listo. Usa la misma venta de siempre por dentro
   (mismo stock, caja y reportes): solo cambia lo que se ve. Tras cobrar se abre sola otra venta vacía. */
const COUNTER_PAY = ["Efectivo", "Transferencia", "Tarjeta", "Mercado Pago"];
let ctrKeep = null; // cámara que se mantiene encendida entre una venta y la siguiente: { host, ctl }
function counterOpen() { state.counterMode = true; saleFormV14(); }
const COUNTER_HTML = `<div class="ctr" id="ctr">
  <div class="ctr-head"><div><strong class="ctr-title">Mostrador</strong></div><div class="ctr-head-btns"><button type="button" class="ctr-ghost" id="ctrFull" title="Abre el formulario completo (cliente, envío, cuotas, dólares…). El carrito se mantiene.">Más opciones</button><button type="button" class="ctr-ghost" id="ctrExit">Salir</button></div></div>
  <div class="ctr-camwrap hidden" id="ctrCamWrap"><div id="ctrCam"></div></div>
  <div class="ctr-scanrow"><input class="input ctr-input" id="ctrScan" inputmode="none" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Escaneá o buscá" aria-label="Escanear código o buscar producto"><button type="button" class="ctr-bigbtn" id="ctrCamBtn" aria-label="Cámara" title="Cámara">📷</button><button type="button" class="ctr-bigbtn" id="ctrKb" aria-label="Escribir con el teclado" title="Escribir con el teclado">⌨</button></div>
  <div class="ctr-flash" id="ctrFlash" role="status"></div>
  <div class="ctr-tabs" role="tablist"><button type="button" class="on" data-ctr-tab="search" role="tab">Buscar</button><button type="button" data-ctr-tab="model" role="tab">Por modelo</button></div>
  <div class="ctr-modelrow hidden" id="ctrModelRow"><input class="input ctr-input" id="ctrModel" list="ctrModels" autocomplete="off" placeholder="Modelo del cliente, ej. iPhone 15"><datalist id="ctrModels"></datalist><div class="ctr-chips" id="ctrModelChips"></div></div>
  <div class="ctr-results hidden" id="ctrResults"></div>
  <div class="ctr-cart" id="ctrCart"></div>
  <div class="ctr-pay"><div class="ctr-label">Cómo paga</div><div class="ctr-paygrid">${COUNTER_PAY.map(m => `<button type="button" class="ctr-paybtn" data-ctr-pay="${m}">${m}</button>`).join("")}</div>
    <div class="ctr-cash" id="ctrCash"><div class="ctr-label">Paga con <span class="muted">(opcional, para calcular el vuelto)</span></div><div class="ctr-quick" id="ctrQuick"></div><input class="input ctr-input" id="ctrGiven" type="number" min="0" inputmode="numeric" placeholder="Otro monto"><div class="ctr-change" id="ctrChange"></div></div>
    <div class="ctr-label">Descuento</div><div class="ctr-quick" id="ctrDisc"><button type="button" class="ctr-chip on" data-ctr-disc="0">Ninguno</button><button type="button" class="ctr-chip" data-ctr-disc="5">5%</button><button type="button" class="ctr-chip" data-ctr-disc="10">10%</button><button type="button" class="ctr-chip" data-ctr-disc="15">15%</button><button type="button" class="ctr-chip" data-ctr-disc="x">Otro $</button></div><input class="input ctr-input hidden" id="ctrDiscAmt" type="number" min="0" inputmode="numeric" placeholder="Descuento en $"></div></div>
  <div class="ctr-bar" id="ctrBar"><div class="ctr-total"><span>Total</span><strong id="ctrTotal">$ 0</strong><small id="ctrUnits"></small></div><button type="button" class="ctr-cobrar" id="ctrCobrar" disabled>COBRAR</button></div>`;

function counterInit(c, { form, q }) {
  const modal = $("#modal"), $c = (s) => modal.querySelector(s);
  modal.classList.add("counter-host");
  form.insertAdjacentHTML("afterbegin", COUNTER_HTML);
  c.qtyInput.setAttribute("inputmode", "none"); // al elegir un producto el sistema enfoca la cantidad: en el celu no debe abrir el teclado
  const scan = $c("#ctrScan"), results = $c("#ctrResults"), flashEl = $c("#ctrFlash"); let tab = "search", method = "Efectivo", given = 0, flashT = 0;
  const units = () => c.cart.reduce((n, x) => n + x.qty, 0);
  const keepFocus = () => { if (!modal.classList.contains("counter-full")) scan.focus({ preventScroll: true }); };
  function flash(msg, ok = true) { flashEl.textContent = msg; flashEl.className = "ctr-flash show " + (ok ? "ok" : "bad"); scanBeep(ok); clearTimeout(flashT); flashT = setTimeout(() => { flashEl.className = "ctr-flash"; }, 2600); }

  /* --- Agregar productos --- */
  function add(p, v) {
    const label = v46Label(p, v), avail = v ? v.stock : p.stock;
    if (avail <= 0) { flash(`${label}: sin stock`, false); return false; }
    c.setSelectedProduct(p.id);
    if (v) { c.variantSelect.value = v.id; c.variantSelect.dispatchEvent(new Event("change")); }
    c.qtyInput.value = 1; const before = units(); q("#addSaleItem").click(); const added = units() > before;
    c.setSelectedProduct(""); c.searchInput.value = "";
    flash(added ? `+1 ${label}` : `${label}: no hay más stock`, added); return added;
  }
  function variantSheet(p) {
    results.innerHTML = `<div class="ctr-sheet-title">Elegí la variante de <strong>${esc(p.name)}</strong></div>` + p.variants.map(v => v.stock > 0
      ? `<button type="button" class="ctr-row" data-ctr-add="${esc(p.id)}|${esc(v.id)}"><span class="ctr-row-main"><strong>${esc(variantLabel(v))}</strong><small>${v.stock} u. en stock</small></span><b>${money(v.price)}</b></button>`
      : `<div class="ctr-row out"><span class="ctr-row-main"><strong>${esc(variantLabel(v))}</strong><small>Agotado</small></span><button type="button" class="btn" data-wait-new="${esc(p.id)}|${esc(v.id)}|">＋ Espera</button></div>`).join("");
    results.classList.remove("hidden");
  }
  const rowBtn = (p, v) => { const st = v ? v.stock : p.stock; return st > 0
    ? `<button type="button" class="ctr-row" data-ctr-add="${esc(p.id)}|${esc(v?.id || "")}"><span class="sale-thumb">${invThumb(p)}</span><span class="ctr-row-main"><strong>${esc(v46Label(p, v))}</strong><small>${st} u. en stock</small></span><b>${money((v || p).price)}</b></button>`
    : `<div class="ctr-row out"><span class="sale-thumb">${invThumb(p)}</span><span class="ctr-row-main"><strong>${esc(v46Label(p, v))}</strong><small>Agotado</small></span><button type="button" class="btn" data-wait-new="${esc(p.id)}|${esc(v?.id || "")}|">＋ Espera</button></div>`; };
  function showText(text) {
    const t = text.trim(); if (!t || (/^\d{6,}$/.test(t))) { results.classList.add("hidden"); results.innerHTML = ""; return; }
    const list = v46FindProducts(t, 10);
    results.innerHTML = list.length ? list.map(p => p.variants.length ? `<button type="button" class="ctr-row" data-ctr-pick="${esc(p.id)}"><span class="sale-thumb">${invThumb(p)}</span><span class="ctr-row-main"><strong>${esc(p.name)}</strong><small>${p.variants.length} variantes · ${productStock(p)} u.</small></span><b>${money(p.price)}</b></button>` : rowBtn(p, null)).join("") : '<div class="sale-result-empty">No encontré ese producto.</div>';
    results.classList.remove("hidden");
  }
  function showModel(text) {
    const t = text.trim(), res = t ? compatSearch(t) : null;
    if (!res) { results.classList.add("hidden"); results.innerHTML = ""; return; }
    const rows = [...res.inStock, ...res.out, ...res.universal.map(e => ({ ...e, uni: true }))].flatMap(e => e.rows.map(r => ({ p: e.p, v: r.v, uni: e.uni })));
    results.innerHTML = rows.length ? `<div class="ctr-sheet-title">Le sirven a <strong>${esc(t)}</strong></div>` + rows.slice(0, 40).map(r => rowBtn(r.p, r.v)).join("") : `<div class="sale-result-empty">No tenés nada para ${esc(t)}. <button type="button" class="btn" data-wait-new="||${esc(t)}">Anotar en espera</button></div>`;
    results.classList.remove("hidden");
  }
  function code(val) {
    const m = findByCode(val); results.classList.add("hidden");
    if (!m) { flash(`No encontré el código ${val}`, false); return; }
    if (m.p.variants.length && !m.v) { variantSheet(m.p); return; }
    add(m.p, m.v);
  }
  scan.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return; e.preventDefault(); const val = scan.value.trim(); if (!val) return;
    if (findByCode(val)) { scan.value = ""; code(val); }
    else if (/^[A-Za-z0-9\-_.]{6,}$/.test(val) && !v46FindProducts(val, 1).length) { scan.value = ""; flash(`No encontré el código ${val}`, false); }
    else showText(val);
  });
  scan.addEventListener("input", () => { if (tab === "search") showText(scan.value); });
  scan.addEventListener("blur", () => { setTimeout(() => { const a = document.activeElement; if (!modal.isConnected || modal.classList.contains("counter-full")) return; if (!a || a === document.body) keepFocus(); }, 120); });
  $c("#ctrModel").addEventListener("input", (e) => showModel(e.target.value));
  const fillModels = () => { const known = knownModels(); $c("#ctrModels").innerHTML = known.map(k => `<option value="${esc(k.label)}">`).join(""); $c("#ctrModelChips").innerHTML = known.slice(0, 10).map(k => `<button type="button" class="ctr-chip" data-ctr-model="${esc(k.label)}">${esc(k.label)}</button>`).join(""); }; fillModels();
  $c("#ctrKb").addEventListener("click", () => { const on = scan.inputMode !== "search"; scan.inputMode = on ? "search" : "none"; scan.blur(); scan.focus(); $c("#ctrKb").classList.toggle("on", on); });

  /* --- Cámara siempre lista (se queda encendida de una venta a la siguiente) --- */
  const camWrap = $c("#ctrCamWrap"), camSlot = $c("#ctrCam");
  async function camOn() {
    camWrap.classList.remove("hidden"); $c("#ctrCamBtn").classList.add("on");
    if (ctrKeep) { camSlot.appendChild(ctrKeep.host); ctrKeep.host.querySelector("video")?.play().catch(() => {}); return; }
    const host = document.createElement("div"); camSlot.appendChild(host);
    const ctl = await camScannerStart(host, { onCode: (cd) => { if (modal.isConnected) code(cd); } });
    if (!ctl) { host.remove(); camWrap.classList.add("hidden"); $c("#ctrCamBtn")?.classList.remove("on"); storageSet("ineo.ctrCam", "0"); return; }
    ctrKeep = { host, ctl };
  }
  function camOff() { ctrKeep?.ctl.stop(); ctrKeep?.host.remove(); ctrKeep = null; camWrap.classList.add("hidden"); $c("#ctrCamBtn")?.classList.remove("on"); }
  $c("#ctrCamBtn").addEventListener("click", () => { if (ctrKeep) { camOff(); storageSet("ineo.ctrCam", "0"); } else { storageSet("ineo.ctrCam", "1"); camOn(); } keepFocus(); });
  if (storageGet("ineo.ctrCam") === "1") camOn();
  // Al cerrar: si se está cobrando se deja la cámara encendida para la próxima venta; si no, se apaga.
  onModalClose(() => { if (state.counterAfter && ctrKeep) { ctrKeep.host.remove(); } else { ctrKeep?.ctl.stop(); ctrKeep?.host.remove(); ctrKeep = null; } });

  /* --- Pestañas, pago y descuento --- */
  modal.querySelectorAll("[data-ctr-tab]").forEach(b => b.addEventListener("click", () => {
    tab = b.dataset.ctrTab; modal.querySelectorAll("[data-ctr-tab]").forEach(x => x.classList.toggle("on", x === b));
    $c("#ctrModelRow").classList.toggle("hidden", tab !== "model"); results.classList.add("hidden"); results.innerHTML = "";
    if (tab === "model") $c("#ctrModel").focus(); else keepFocus();
  }));
  $c("#ctrModelChips").addEventListener("click", (e) => { const b = e.target.closest("[data-ctr-model]"); if (!b) return; $c("#ctrModel").value = b.dataset.ctrModel; showModel(b.dataset.ctrModel); });
  results.addEventListener("click", (e) => {
    const a = e.target.closest("[data-ctr-add]"); if (a) { const [pid, vid] = a.dataset.ctrAdd.split("|"), p = state.products.find(x => x.id === pid), v = p?.variants.find(x => x.id === vid); if (p) { add(p, v || null); results.classList.add("hidden"); results.innerHTML = ""; scan.value = ""; keepFocus(); } return; }
    const k = e.target.closest("[data-ctr-pick]"); if (k) { const p = state.products.find(x => x.id === k.dataset.ctrPick); if (p) variantSheet(p); }
  });
  const setMethod = (m) => { method = m; modal.querySelectorAll("[data-ctr-pay]").forEach(b => b.classList.toggle("on", b.dataset.ctrPay === m)); c.paymentSelect.value = m; c.paymentSelect.dispatchEvent(new Event("change")); $c("#ctrCash").classList.toggle("hidden", m !== "Efectivo"); paintCash(); };
  modal.querySelectorAll("[data-ctr-pay]").forEach(b => b.addEventListener("click", () => { setMethod(b.dataset.ctrPay); keepFocus(); }));
  function paintCash() {
    const due = Math.round(c.finalTotal().due), steps = [1000, 2000, 5000, 10000, 20000, 50000, 100000], opts = [...new Set(steps.map(s => Math.ceil(due / s) * s).filter(v => v > due))].slice(0, 3);
    $c("#ctrQuick").innerHTML = due > 0 ? `<button type="button" class="ctr-chip ${given === due ? "on" : ""}" data-ctr-given="${due}">Justo</button>` + opts.map(v => `<button type="button" class="ctr-chip ${given === v ? "on" : ""}" data-ctr-given="${v}">${money(v)}</button>`).join("") : "";
    const ch = given - due; $c("#ctrChange").innerHTML = given > 0 && due > 0 ? (ch >= 0 ? `Vuelto: <strong>${money(ch)}</strong>` : `<span class="bad">Faltan ${money(-ch)}</span>`) : "";
  }
  $c("#ctrQuick").addEventListener("click", (e) => { const b = e.target.closest("[data-ctr-given]"); if (!b) return; given = Number(b.dataset.ctrGiven); $c("#ctrGiven").value = ""; paintCash(); keepFocus(); });
  $c("#ctrGiven").addEventListener("input", (e) => { given = Number(e.target.value) || 0; paintCash(); });
  $c("#ctrDisc").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ctr-disc]"); if (!b) return; const v = b.dataset.ctrDisc; $c("#ctrDisc").querySelectorAll("[data-ctr-disc]").forEach(x => x.classList.toggle("on", x === b));
    const amt = $c("#ctrDiscAmt"); amt.classList.toggle("hidden", v !== "x");
    if (v === "x") { c.discountType.value = "amount"; c.discountValue.value = Number(amt.value) || 0; amt.focus(); } else { c.discountType.value = "percent"; c.discountValue.value = Number(v); if (v === "0") c.discountType.value = "amount"; }
    c.discountValue.dispatchEvent(new Event("input", { bubbles: true })); c.markDirty();
  });
  $c("#ctrDiscAmt").addEventListener("input", (e) => { c.discountType.value = "amount"; c.discountValue.value = Number(e.target.value) || 0; c.discountValue.dispatchEvent(new Event("input", { bubbles: true })); });

  /* --- Carrito grande --- */
  function paintCart() {
    const box = $c("#ctrCart");
    box.innerHTML = c.cart.length ? c.cart.map((x, i) => `<div class="ctr-line"><div class="ctr-line-main"><strong>${esc(x.productName)}</strong>${x.variantName ? `<small>${esc(x.variantName)}</small>` : ""}<small>${money(x.price)} c/u</small></div><div class="ctr-qty"><button type="button" class="ctr-qbtn" data-ctr-minus="${i}" aria-label="Restar 1">−</button><span>${x.qty}</span><button type="button" class="ctr-qbtn" data-ctr-plus="${i}" aria-label="Sumar 1">＋</button></div><b class="ctr-line-total">${money(x.price * x.qty)}</b><button type="button" class="ctr-del" data-ctr-del="${i}" aria-label="Quitar">×</button></div>`).join("") : '<div class="ctr-empty"><strong>Todavía no hay productos</strong><span>Escaneá un código o buscá arriba.</span></div>';
  }
  $c("#ctrCart").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ctr-minus],[data-ctr-plus],[data-ctr-del]"); if (!b) return;
    const i = Number(b.dataset.ctrMinus ?? b.dataset.ctrPlus ?? b.dataset.ctrDel), it = c.cart[i]; if (!it) return;
    if (b.dataset.ctrPlus !== undefined) {
      const p = state.products.find(x => x.id === it.productId), v = p?.variants.find(x => x.id === it.variantId), avail = v ? v.stock : p?.stock || 0;
      if (it.qty + 1 > avail) { flash(`No hay más stock (${avail})`, false); return; } it.qty++;
    } else if (b.dataset.ctrMinus !== undefined && it.qty > 1) it.qty--; else c.cart.splice(i, 1);
    c.renderSaleCart(); c.markDirty(); keepFocus();
  });

  /* --- Cobrar --- */
  const btn = $c("#ctrCobrar");
  btn.addEventListener("click", async () => {
    if (!c.cart.length) return flash("Escaneá al menos un producto", false);
    btn.disabled = true; state.counterAfter = true;
    try { await window.__ineoConfirmSale?.(); } finally { state.counterAfter = false; }
    if (!$("#saleForm")) { state.counterMode = true; saleFormV14(); toast("Listo para la próxima venta", "success"); } else btn.disabled = !c.cart.length;
  });
  $c("#ctrFull").addEventListener("click", () => { modal.classList.add("counter-full"); modal.scrollTop = 0; });
  $c("#ctrExit").addEventListener("click", () => requestCloseModal());
  form.insertAdjacentHTML("afterbegin", `<button type="button" class="btn ctr-back" id="ctrBack">← Volver al mostrador</button>`);
  $c("#ctrBack").addEventListener("click", () => { modal.classList.remove("counter-full"); modal.scrollTop = 0; keepFocus(); });
  $c("#saleDraftBanner")?.classList.add("hidden");
  setMethod("Efectivo");
  setTimeout(keepFocus, 120);
  // Si se usa un lector (USB o bluetooth), todo lo que "escribe" va al campo de escaneo.
  return {
    refresh() {
      paintCart(); paintCash(); const due = c.finalTotal().due;
      $c("#ctrTotal").textContent = money(due); $c("#ctrUnits").textContent = units() ? `${units()} unidad${units() === 1 ? "" : "es"}` : ""; btn.disabled = !c.cart.length;
    }
  };
}

/* ---------- Vistas y eventos de la v46 ---------- */
Object.assign(views, { compat: compatView, waitlist: waitlistView, count: countView });
Object.assign(titles, { compat: "Compatibilidad por modelo", waitlist: "Lista de espera", count: "Inventario con escáner" });

document.addEventListener("click", async (e) => {
  const t = e.target, hit = (s) => t.closest(s); let b;
  if ((b = hit("[data-counter], #counterBtn, [data-v46-counter]"))) { e.preventDefault(); if (mqMobile.matches) setDrawer(false); return counterOpen(); }
  if ((b = hit("#modal [data-view-go]"))) { closeModal(); return setView(b.dataset.viewGo); }
  // Compatibilidad
  if ((b = hit("[data-cp-sell]"))) return compatSellDraft(b.dataset.cpSell);
  if ((b = hit("[data-cp-model]"))) { state.compatQ = b.dataset.cpModel; const i = $("#compatInput"); if (i) i.value = state.compatQ; const r = $("#compatResults"); if (r) r.innerHTML = compatResultsHtml(state.compatQ); return; }
  if ((b = hit("[data-cp-edit]"))) return productForm(state.products.find(p => p.id === b.dataset.cpEdit));
  // Lista de espera
  if ((b = hit("[data-wait-new]"))) { const [pid, vid, model] = String(b.dataset.waitNew || "").split("|"); return waitForm({ productId: pid || "", variantId: vid || "", model: model || "" }); }
  if ((b = hit("[data-w-filter]"))) { state.waitFilter = b.dataset.wFilter; return render(); }
  if ((b = hit("[data-w-wa]"))) { const w = state.waitlist.find(x => x.id === b.dataset.wWa); if (!w) return; waOpen(w.clientPhone || clientPhone(w.clientId), waitWaText(w)); return waitUpdate(w.id, { status: "avisado", notifiedAt: today() }, "Marcado como avisado"); }
  if ((b = hit("[data-w-sell]"))) return waitSell(b.dataset.wSell);
  if ((b = hit("[data-w-done]"))) return waitUpdate(b.dataset.wDone, { status: "entregado" }, "Listo: ya compró");
  if ((b = hit("[data-w-cancel]"))) return waitUpdate(b.dataset.wCancel, { status: "cancelado" }, "Quitado de la lista");
  if ((b = hit("[data-w-reopen]"))) return waitUpdate(b.dataset.wReopen, { status: "esperando" }, "Vuelve a esperar");
  if ((b = hit("[data-w-compat]"))) { state.compatQ = b.dataset.wCompat; return setView("compat"); }
  if ((b = hit("[data-w-del]"))) { if (await askConfirm({ title: "¿Borrar este registro?", confirmText: "Borrar", danger: true })) { try { await deleteDoc(doc(db, "esperas", b.dataset.wDel)); await loadAll(true, ["waitlist"]); } catch (err) { toast(errMsg(err, "No se pudo borrar."), "error"); } } return; }
  // Conteo
  if (hit("#cntStartBtn")) return cntStart($("#cntLabel").value.trim(), $("#cntScope").value, $("#cntCat")?.value);
  if ((b = hit("[data-cnt-open]"))) return cntDetail(b.dataset.cntOpen);
  if (hit("[data-cnt-cam]")) return cntCamOpen();
  if (hit("[data-cnt-kb]")) { const i = $("#cntScan"); i.inputMode = i.inputMode === "search" ? "none" : "search"; i.blur(); i.focus(); return; }
  if (hit("[data-cnt-beep]")) { const off = storageGet("ineo.beep") === "0"; storageSet("ineo.beep", off ? "1" : "0"); hit("[data-cnt-beep]").textContent = off ? "🔊" : "🔇"; return; }
  if ((b = hit("[data-cnt-inc]"))) { const a = cnt.active, it = a.items[b.dataset.cntInc]; if (it) { it.q++; cnt.last = b.dataset.cntInc; cntSave(); cntPaint(); } return; }
  if ((b = hit("[data-cnt-dec]"))) { const a = cnt.active, it = a.items[b.dataset.cntDec]; if (it) { it.q = Math.max(0, it.q - 1); cntSave(); cntPaint(); } return; }
  if ((b = hit("[data-cnt-del]"))) { delete cnt.active.items[b.dataset.cntDel]; if (cnt.last === b.dataset.cntDel) cnt.last = null; cntSave(); return cntPaint(); }
  if ((b = hit("[data-cnt-add]"))) { const [pid, vid] = b.dataset.cntAdd.split("|"), p = state.products.find(x => x.id === pid), v = p?.variants.find(x => x.id === vid); if (p) { cntBump(p, v || null); cntPaint(); $("#cntResults").classList.add("hidden"); const s = $("#cntScan"); s.value = ""; s.focus(); } return; }
  if ((b = hit("[data-cnt-ignore]"))) { delete cnt.active.unknown[b.dataset.cntIgnore]; cntSave(); return cntPaint(); }
  if ((b = hit("[data-cnt-newprod]"))) return productForm({ barcode: b.dataset.cntNewprod });
  if (hit("[data-cnt-diff]")) { cnt.diff = cntBuildDiff(); cnt.diffOpen = true; cnt.filter = "diff"; return render(); }
  if (hit("[data-cnt-back]")) { cnt.diffOpen = false; return render(); }
  if ((b = hit("[data-cnt-filter]"))) { cnt.filter = b.dataset.cntFilter; return render(); }
  if (hit("[data-cnt-copy]")) { try { await navigator.clipboard.writeText(cntText()); toast("Diferencias copiadas", "success"); } catch { toast("No pude copiar", "error"); } return; }
  if (hit("[data-cnt-csv]")) return cntCsv();
  if (hit("[data-cnt-save]")) return cntFinish(false);
  if (hit("[data-cnt-apply]")) { const t = cntTotals(cnt.diff); if (await askConfirm({ title: "¿Ajustar el stock a lo contado?", message: `Se corrigen ${t.withDiff} producto(s): faltan ${t.miss} u. y sobran ${t.extra} u. Queda anotado en el Historial de stock.`, confirmText: "Ajustar stock", danger: true })) cntFinish(true); return; }
  if (hit("[data-cnt-cancel]")) { if (await askConfirm({ title: "¿Cancelar el conteo?", message: "Se pierde lo que contaste hasta ahora.", confirmText: "Cancelar conteo", danger: true })) { cnt.active = null; cnt.diffOpen = false; cntSave(); render(); } return; }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "cntScope") $("#cntCatField")?.classList.toggle("hidden", t.value !== "category");
  if (t.matches?.("[data-cnt-set]")) { const it = cnt.active?.items[t.dataset.cntSet]; if (it) { it.q = Math.max(0, Math.floor(Number(t.value) || 0)); cntSave(); cntPaint(); } }
  if (t.matches?.("[data-cnt-unscanned]")) { cnt.unscanned = t.checked; cnt.diff = cntBuildDiff(); render(); }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "compatInput") { state.compatQ = t.value; const r = $("#compatResults"); if (r) r.innerHTML = compatResultsHtml(t.value); }
  if (t.id === "cntScan") { const v = t.value; if (v.trim().length >= 2 && !/^\d{6,}$/.test(v.trim())) cntResults(v); else $("#cntResults")?.classList.add("hidden"); }
  if (t.id === "saleModelFilter") { const el = $("#saleProductSearch"); el?.dispatchEvent(new Event("focus")); }
});
document.addEventListener("keydown", (e) => {
  if (e.target.id !== "cntScan" || e.key !== "Enter") return; e.preventDefault();
  const i = e.target, val = i.value.trim(); if (!val) return;
  if (findByCode(val)) { i.value = ""; const r = cntScan(val); scanBeep(r.ok); if (!r.ok) toast(r.msg, "error"); cntPaint(); $("#cntResults")?.classList.add("hidden"); }
  else if (/^[A-Za-z0-9\-_.]{6,}$/.test(val) && !v46FindProducts(val, 1).length) { i.value = ""; const r = cntScan(val); scanBeep(false); toast(r.msg, "error"); cntPaint(); }
  else cntResults(val);
});
// Aviso al vender sin stock: botón para anotar en lista de espera dentro de la venta
new MutationObserver(() => {
  const help = $("#saleStockHelp"); if (!help) return; let btn = $("#saleWaitBtn");
  const pid = $("#saleProduct")?.value, p = state.products.find(x => x.id === pid), v = p?.variants.find(x => x.id === $("#saleVariant")?.value), st = v ? v.stock : p && !p.variants.length ? p.stock : null;
  if (!btn) { btn = document.createElement("button"); btn.type = "button"; btn.id = "saleWaitBtn"; btn.className = "btn"; btn.style.marginTop = "6px"; btn.textContent = "Sin stock · Anotar en lista de espera"; help.after(btn); btn.addEventListener("click", () => { const pp = state.products.find(x => x.id === $("#saleProduct").value); const vv = pp?.variants.find(x => x.id === $("#saleVariant").value); waitForm({ productId: pp?.id || "", variantId: vv?.id || "", clientId: $("#saleClient")?.value || "" }); }); }
  btn.classList.toggle("hidden", !(p && st === 0));
}).observe($("#modal"), { childList: true, subtree: true, characterData: true });

/* ---------- Ayuda "?" en todo el sistema ----------
   Cada campo, columna, tarjeta, botón importante y sección del menú muestra un "?" que explica qué es:
   con el mouse alcanza con pasar por arriba; en el celu, tocalo. El botón "?" de arriba los muestra u oculta. */
const HELP = {
  // Menú y secciones
  "resumen": "Foto del mes en curso: ventas, ganancia, caja, deudas y alertas importantes.",
  "ventas": "Registrá una venta nueva y mirá las ventas de hoy.",
  "historial de ventas": "Todas las ventas hechas. Podés buscar, ver el detalle, editar, anular, devolver o imprimir.",
  "pedidos": "Seguimiento de envíos y retiros: preparando, despachado y entregado, con aviso por WhatsApp.",
  "presupuestos": "Cotizaciones para el cliente. No tocan stock ni caja hasta que las convertís en venta.",
  "senas y reservas": "Reservas con seña: la mercadería sale del stock disponible y la seña entra a caja.",
  "inventario": "Todos tus productos con precio, costo, stock y margen. Se edita directo en la tabla.",
  "reposicion": "Te dice qué pedir y cuánto, según lo que vendés por día y lo que tarda en llegar la mercadería.",
  "reposicion inteligente": "Te dice qué pedir y cuánto, según lo que vendés por día y lo que tarda en llegar la mercadería.",
  "clientes": "Tus clientes con teléfono, compras y deuda.",
  "fiados deudas": "Plata que los clientes te deben. Podés cobrar, poner vencimiento y recordar por WhatsApp.",
  "fiados / deudas": "Plata que los clientes te deben. Podés cobrar, poner vencimiento y recordar por WhatsApp.",
  "caja": "Todo lo que entra y sale de plata: ventas, cobros, compras y gastos.",
  "prestamos": "Plata que pediste prestada y cómo la vas devolviendo.",
  "reportes": "Ventas, ganancia, canales, medios de pago y rentabilidad por período.",
  "compras": "Mercadería que le comprás a tus proveedores. Al guardarla suma stock.",
  "proveedores": "A quién le comprás y cuánto le compraste.",
  "historial de stock": "Cada entrada y salida de stock, con fecha y motivo. Nada se borra.",
  "stock vs tienda nube": "Compara tu stock con el de Tienda Nube para detectar diferencias.",
  "comparar stock con tienda nube": "Compara tu stock con el de Tienda Nube para detectar diferencias.",
  "configuracion": "Nombre del negocio, respaldo y datos generales.",
  "compatibilidad por modelo": "Buscá el modelo de celular del cliente y mirá todo lo que le sirve, con stock y precio.",
  "compatibilidad": "Buscá el modelo de celular del cliente y mirá todo lo que le sirve, con stock y precio.",
  "lista de espera": "Clientes que buscan algo agotado. Cuando entra mercadería, te dice a quién avisarle primero.",
  "inventario con escaner": "Contá el stock físico pasando el lector por los estantes y mirá las diferencias contra el sistema.",
  "conteo con escaner": "Contá el stock físico pasando el lector por los estantes y mirá las diferencias contra el sistema.",
  "mas funciones": "Todo lo que no usás todos los días. Elegís cuáles querés ver en el menú.", "modo mostrador": "Pantalla simplificada para vender desde el celular: botones grandes y escáner siempre listo.",
  "mostrador": "Pantalla simplificada para vender desde el celular: botones grandes y escáner siempre listo.",
  // Tarjetas y números
  "ventas netas": "Lo vendido en el mes, descontadas las devoluciones.", "costos": "Lo que te costó la mercadería vendida más los gastos de venta y de Caja.",
  "ganancia neta": "Ventas menos costos y gastos. Lo que realmente te queda.", "caja del mes": "Ingresos menos egresos de plata en el mes.",
  "deudas de clientes": "Total que tus clientes te deben hoy.", "valor del stock": "Cuánto vale tu mercadería guardada, a precio de costo.",
  "para reponer": "Productos con stock bajo o agotado.", "mas vendidos": "Lo que más unidades vendió en el mes.", "accesos rapidos": "Atajos para las tareas más comunes.",
  "alertas de stock": "Productos que se te van a agotar antes de que llegue un pedido.", "cobros por vencer": "Deudas vencidas o que vencen en los próximos 7 días.",
  "pedidos en curso": "Envíos y retiros que todavía no entregaste.", "clientes para avisar": "Clientes en lista de espera por algo que ya tenés en stock.",
  "ventas por canal": "De dónde vienen tus ventas (Instagram, WhatsApp, local…) y cuánto dejan.", "medios de pago": "Cómo te pagaron: efectivo, transferencia, tarjeta, etc.",
  "ventas por categoria": "Cuánto vendiste por cada categoría de producto.", "productos mas vendidos": "Ranking de productos por unidades vendidas.",
  "rentabilidad": "Cuánto ganás sobre lo que vendés.", "ventas por dia": "Evolución diaria de las ventas.", "periodo del reporte": "Elegí desde cuándo hasta cuándo querés ver los números.",
  "resultado frente al dolar": "Compara tu ganancia en pesos con lo que te costaría volver a comprar la mercadería al dólar de hoy.",
  "mayorista vs minorista": "Separa lo que vendiste por mayor de lo que vendiste por menor.", "gastos y ganancia neta": "Resta a la ganancia los gastos cargados en Caja.",
  "publicidad": "Lo que gastaste en publicidad.", "historial de cierres mensuales": "Meses que ya cerraste y guardaste.",
  "pedir ya": "Productos que se agotan antes de que te llegue un pedido nuevo.", "pedir pronto bajo": "Conviene ir armando la compra de estos productos.", "sin movimiento": "Mercadería que no se vende hace mucho: plata parada.",
  "faltan": "Unidades que el sistema dice que hay pero no encontraste.", "sobran": "Unidades que encontraste de más contra el sistema.", "sin diferencia": "Productos donde lo contado coincide con el sistema.",
  "para avisar ya": "Hay stock de lo que pidieron: es momento de escribirles.", "esperando": "Todavía no entró mercadería para estos clientes.", "avisados": "Ya les escribiste; falta que vengan a comprar.",
  "total pendiente": "Suma de todo lo que falta cobrar.", "operaciones": "Cantidad de ventas.", "unidades": "Cantidad de productos vendidos.", "ticket promedio": "Lo que gasta en promedio cada cliente por compra.",
  "ganancia bruta": "Ventas menos costo de la mercadería, antes de gastos.", "stock valorizado": "Valor del stock a precio de costo.", "facturado": "Total que le vendiste.", "deuda": "Lo que debe hoy.",
  // Campos de formularios
  "nombre": "Cómo lo vas a reconocer en listas y búsquedas.", "nombre del producto": "El nombre que ves en ventas e inventario. Ej. Funda MagSafe.",
  "sku": "Código interno tuyo para identificar el producto o la variante.", "sku principal": "Código interno tuyo para identificar el producto.",
  "codigo de barras": "Número del código de barras. Con eso el lector o la cámara reconocen el producto al escanear.",
  "categoria": "Grupo al que pertenece (Fundas, Vidrios, Cargadores…). Sirve para filtrar y para los reportes.", "marca": "Fabricante o marca del producto.",
  "descripcion": "Detalles del producto para vos. No lo ve el cliente.", "foto": "Imagen del producto para reconocerlo rápido.",
  "compatible con": "Modelos de celular a los que les sirve (ej. iPhone 15, iPhone 15 Pro). Con esto aparece al buscar por modelo. Separalos con coma.",
  "sirve para cualquier modelo": "Marcalo en productos universales (cargadores, cables, soportes). Aparecen siempre en la búsqueda por modelo.",
  "sirve para cualquier modelo (universal)": "Marcalo en productos universales (cargadores, cables, soportes). Aparecen siempre en la búsqueda por modelo.",
  "precio": "Lo que cobrás al cliente.", "precio de venta": "Lo que cobrás al cliente.", "precio unitario": "Precio de una unidad en esta venta. Podés cambiarlo solo para esta venta.",
  "costo": "Lo que te costó a vos cada unidad. Con esto se calcula tu ganancia.", "costo unitario": "Lo que pagaste por cada unidad.", "stock": "Unidades que tenés disponibles.",
  "minimo": "Cuando el stock llega a este número, te avisa que hay que reponer.", "stock minimo": "Cuando el stock llega a este número, te avisa que hay que reponer.",
  "nombre opcion": "Nombre de la variante, por ejemplo el modelo o el color. Ej. iPhone 15 o Negro.", "precio en": "Moneda en la que cargás el precio: pesos o dólares.",
  "costo en": "Moneda en la que cargás el costo: pesos o dólares.", "pega una variante por linea": "Una variante por línea. Al final podés poner x2 para indicar el stock.",
  "producto del que copiar las variantes": "Elegí un producto y copiá sus variantes (modelos, colores) al actual.", "copiar tambien el stock": "Si lo marcás, también se copian las cantidades.",
  "variante": "Opción del producto: modelo, color, talle…", "buscar producto": "Escribí el nombre, SKU o código. Con lector, cada escaneo suma el producto.", "producto seleccionado": "El producto que vas a agregar al carrito.",
  "cantidad": "Cuántas unidades.", "medio de pago": "Cómo te paga el cliente. “Fiado” deja la deuda anotada.", "cliente": "A quién se le vende o a quién corresponde. Opcional, salvo para fiado.",
  "descuento": "Rebaja sobre el total, en $ o en %.", "tipo de venta": "Minorista o mayorista, para separarlos en los reportes.", "fecha": "Día de la operación.",
  "moneda de la venta": "Pesos o dólares. En dólares escribís los precios en USD y la caja queda en pesos al dólar de ese día.", "dolar de la venta": "Cotización con la que se pasa de dólares a pesos en esta venta.",
  "pago recibido": "Lo que el cliente pagó ahora. Si es menos que el total, el resto queda como deuda.", "el cliente pago el envio": "Marcalo si le cobraste el envío al cliente. Se suma al total.",
  "costo de envio": "Lo que pagaste vos por el envío.", "otros gastos": "Comisión, embalaje, movilidad u otro gasto de esta venta.", "notas": "Aclaraciones para vos.",
  "canal de venta": "Por dónde llegó la venta: Instagram, WhatsApp, local… Sirve para ver qué canal rinde más.", "entrega": "Si se entrega en el momento, se envía o retira después.",
  "transporte": "Empresa que hace el envío.", "n de seguimiento": "Número para rastrear el envío. Se manda al cliente por WhatsApp.", "direccion observaciones de entrega": "A dónde se entrega o aclaraciones.",
  "dividir el cobro en varios medios": "Cobrar parte en efectivo y parte en transferencia, por ejemplo. Cada medio entra a Caja por separado.", "cobro dividido en varios medios": "Cobrar parte en efectivo y parte en transferencia, por ejemplo.",
  "el saldo vence el": "Fecha límite para que el cliente pague lo que debe. Te avisa cuando se vence.", "pagar el saldo en cuotas": "Divide lo que falta pagar en cuotas con fechas.", "primera cuota": "Fecha de la primera cuota.",
  "validez del presupuesto dias": "Cuántos días vale el precio que cotizaste.", "la reserva se mantiene dias": "Cuántos días guardás la mercadería reservada.",
  "al terminar ofrecerme enviar el ticket por whatsapp": "Al cobrar, te ofrece mandarle el comprobante al cliente por WhatsApp.",
  "tu alias o cvu de mercado pago": "Tu alias para que el cliente te transfiera si no hay link de pago.", "link para el cliente": "Enlace que le mandás al cliente para ver el presupuesto.",
  "costo real del envio": "Lo que realmente te costó el envío. Corrige la ganancia automáticamente.", "tipo": "Si es una entrada o una salida de plata.", "monto": "Cantidad de plata.",
  "categoria del gasto": "Tipo de gasto (publicidad, alquiler…). Se descuenta de la ganancia, salvo Retiro.", "concepto": "Para qué fue este movimiento.", "medio": "Cómo se pagó.",
  "vence el": "Fecha límite de pago.", "detalle": "Descripción de la operación.", "monto a cobrar": "Cuánto se cobra ahora.", "envio cobrado al cliente": "Lo que le cobraste al cliente por el envío.",
  "estado": "Situación actual.", "desde": "Fecha de inicio.", "hasta": "Fecha de fin.", "monto minimo": "Filtra ventas desde este monto.", "monto maximo": "Filtra ventas hasta este monto.",
  "entidad o persona que presta": "Quién te prestó la plata.", "dinero recibido": "Cuánto te prestaron.", "total que vas a devolver": "Cuánto devolvés en total, con intereses.", "cuotas opcional": "En cuántos pagos lo devolvés.",
  "monto a pagar": "Cuánto pagás ahora.", "moneda de la compra": "Pesos o dólares.", "dolar de la compra": "Cotización del día de la compra. Sirve para calcular el costo en pesos.", "producto": "Producto de la operación.",
  "proveedor": "A quién le compraste.", "viaje traslado": "Costo del traslado de la mercadería.", "envio flete": "Costo del flete. Se reparte en el costo de lo comprado.", "nombre del negocio": "Aparece en tickets y mensajes.",
  "moneda": "Moneda principal del sistema.", "entrega ": "Cómo se entrega.", "archivo csv": "Planilla exportada de Tienda Nube o tuya para importar productos.", "telefono": "WhatsApp o teléfono del cliente. Se usa para mandar mensajes.",
  "email": "Correo del cliente (opcional).", "tipo de dolar": "Qué cotización usa el sistema (blue, oficial, MEP…).", "buscar productos": "Filtra por nombre, SKU, código o categoría.", "precio desde": "Precio mínimo.", "precio hasta": "Precio máximo.",
  "costo desde": "Costo mínimo.", "costo hasta": "Costo máximo.", "margen desde": "Margen mínimo de ganancia.", "margen hasta": "Margen máximo de ganancia.", "buscar clientes articulos o venta": "Busca por cliente, producto o número de venta.",
  "producto que busca": "El producto agotado que pidió el cliente.", "modelo de celular": "Modelo del celular del cliente. Sirve para buscar productos compatibles.", "nombre del conteo": "Para reconocerlo después: Estante A, Vidriera, Todo el local…",
  "que vas a contar": "Todo el inventario: lo que no escanees cuenta como 0. Una categoría: solo ese grupo. Solo lo que escanee: para conteos parciales por estante.",
  "contar como 0 lo que no escanee": "Si está marcado, lo que no escaneaste figura como faltante. Destildalo si contaste solo una parte.",
  "cuantos dias tarda en llegarte un pedido": "Días entre que pedís y recibís. Con importación, contá el viaje completo.", "para cuantos dias de venta queres comprar": "Cuántos días de ventas querés cubrir con cada compra.",
  "modelo del cliente": "Modelo de celular de quien está comprando.", "cualquier variante": "Sirve cualquier opción del producto.",
  // Columnas
  "venta": "Número de venta.", "cliente y productos": "Quién compró y qué.", "pago": "Medio con el que se pagó.", "ganancia": "Lo que ganaste después de restar el costo.", "ganancia vs dolar": "Ganancia ajustada por lo que cambió el dólar.",
  "saldo": "Lo que falta cobrar.", "saldo pendiente": "Lo que falta pagar.", "origen": "De dónde viene la deuda.", "costo historico": "Costo de la mercadería al momento de la venta.", "dolar compra venta": "Dólar al comprar y al vender.",
  "productos": "Productos de la operación.", "prestamista": "Quien prestó la plata.", "recibido": "Lo que recibiste.", "total a devolver": "Lo que tenés que devolver en total.", "total devuelto": "Lo que ya devolviste.",
  "motivo": "Por qué cambió el stock.", "antes": "Stock antes del movimiento.", "despues": "Stock después del movimiento.", "usuario": "Quién hizo el movimiento.", "diferencia": "Cuánto difiere entre un valor y otro.",
  "stock tn": "Stock en Tienda Nube.", "stock gestion": "Stock en este sistema.", "mes": "Mes del reporte.", "ventas ": "Total vendido.", "margen": "Porcentaje de lo vendido que es ganancia.", "canal": "Por dónde llegó la venta.",
  "seña": "Plata dejada para reservar.", "sena": "Plata dejada para reservar.", "vendiste 30 d": "Unidades vendidas en los últimos 30 días.", "ritmo": "Unidades que vendés por día.", "te alcanza": "Días de stock que te quedan.",
  "sugerencia": "Cuántas unidades conviene pedir.", "sistema": "Cantidad que dice el sistema.", "contado": "Cantidad que contaste.", "a costo": "Valor de la diferencia a precio de costo.", "stock hoy": "Unidades que hay ahora.",
  "pedido": "Lo que pidió el cliente.", "cant": "Cantidad.", "valido hasta": "Hasta cuándo vale.", "envio": "Costo o cobro del envío.", "n": "Número correlativo.", "compra": "Número de compra.", "total": "Importe final.",
  "conteo": "Nombre del conteo.", "alcance": "Qué productos incluía el conteo.", "con diferencia": "Productos que no coincidían con el sistema.", "faltaron": "Unidades que faltaban.", "sobraron": "Unidades que sobraban.",
  "pagaste costo": "Lo que pagaste por la mercadería.", "precio unit": "Precio de una unidad.", "costo unit": "Costo de una unidad.", "producto de gestion": "Producto en este sistema.", "producto tienda nube": "Producto en Tienda Nube.",
  "1 actualizar datos de tienda nube": "Subí el CSV de productos de Tienda Nube para poder compararlo con tu stock.", "2 comparacion producto por producto": "Muestra cada producto de este sistema junto al de Tienda Nube y la diferencia de stock.",
  "aceptados": "Presupuestos que el cliente aceptó.", "agregar deuda": "Anotá una deuda de un cliente que no viene de una venta.", "compras acumuladas": "Total que le compraste a este proveedor.", "con compras": "Proveedores a los que ya les compraste.",
  "conteos anteriores": "Los conteos de inventario que ya cerraste, con sus diferencias.", "crear venta": "Armá el carrito, elegí cómo paga y confirmá. Descuenta stock y suma a Caja.", "despachados": "Pedidos que ya salieron.", "deudas pendientes": "Deudas que todavía no se cobraron.",
  "diferencias de stock": "Productos donde tu stock y el de Tienda Nube no coinciden.", "dolar": "Cotización del dólar que usa el sistema para convertir precios y costos.", "en gestion no en tienda nube": "Productos que tenés acá y no están en Tienda Nube.", "en tienda nube no en gestion": "Productos de Tienda Nube que no cargaste acá.",
  "entregados del mes": "Pedidos entregados este mes.", "envios del mes": "Envíos hechos este mes.", "filtrar por modelo de celular": "Muestra solo productos que le sirven a ese modelo. Distingue 15 de 15 Pro, Plus y Pro Max.", "importacion": "Cargá productos de una vez desde un archivo CSV o de Tienda Nube.",
  "modelos que ya tenes cargados": "Modelos que el sistema encontró en tus productos. Tocá uno para ver qué le sirve.", "movimiento de caja": "Registrá una entrada o salida de plata que no viene de una venta.", "nueva compra": "Cargá la mercadería que le compraste a un proveedor. Suma al stock.", "nuevo cliente": "Guardá los datos de un cliente.",
  "nuevo producto": "Creá un producto simple o con variantes (modelos, colores) con su precio, costo y stock.", "nuevo proveedor": "Guardá los datos de a quién le comprás.", "para preparar": "Pedidos que hay que armar.", "pendientes": "Cosas que todavía no se resolvieron.", "productos en gestion": "Productos cargados en este sistema.",
  "productos en tienda nube": "Productos del CSV de Tienda Nube.", "registrar prestamo": "Anotá plata que te prestaron.", "reservas activas": "Reservas con seña que siguen vigentes.", "saldo por cobrar": "Lo que falta cobrar de reservas o ventas.", "senas cobradas": "Total de señas recibidas.", "sin enlazar": "Productos que todavía no relacionaste con uno de Tienda Nube.",
  "tasa de aceptacion": "Porcentaje de presupuestos que terminaron en venta.", "total comprado": "Total que te compró este cliente.", "vencidas": "Deudas cuya fecha ya pasó.", "vence": "Fecha límite de pago.", "ultimas ventas": "Las ventas más recientes.",
  "monto registrado": "Monto cargado.", "tipo de venta ": "Minorista o mayorista."
};
// Botones importantes (selector → texto)
const HELP_BTN = {
  "#saleScanCam": "Usa la cámara del celular para escanear códigos de barras. Tiene zoom para códigos chicos.", "#saleQuoteBtn": "Guarda el carrito como presupuesto para pasarle al cliente. No toca stock ni caja.",
  "#saleReserveBtn": "Reserva la mercadería con una seña: sale del stock disponible y la seña entra a caja.", "#saleMpBtn": "Genera un link o QR de Mercado Pago con el monto exacto.",
  "#addSaleItem": "Suma el producto al carrito de la venta.", "#addVariant": "Agrega una variante (modelo, color…) con su propio precio y stock.", "#pasteVariants": "Pegá una lista de variantes, una por línea.",
  "#copyVariants": "Copia las variantes para pegarlas en otro producto.", "#copyFromProduct": "Trae las variantes de otro producto.", "#newClientFromSale": "Crea un cliente sin salir de la venta.",
  "[data-v45-scan]": "Abre la venta lista para escanear: cada pasada del lector suma una unidad.", "[data-restock-copy]": "Copia la lista de lo que hay que pedir para mandarla a tu proveedor.",
  "[data-wait-new]": "Anotá a un cliente que busca algo agotado.", "[data-cnt-diff]": "Compara lo que contaste con el stock del sistema.", "[data-cnt-cam]": "Escanea con la cámara del celular, con zoom.",
  "[data-cnt-apply]": "Deja el stock del sistema igual a lo que contaste y lo anota en el Historial de stock.", "[data-cnt-save]": "Guarda el conteo para consultarlo después, sin cambiar el stock."
};
const helpKey = (s) => invNorm(s).replace(/[*:¿?()]/g, " ").replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
const HELP_N = new Map(Object.entries(HELP).map(([k, v]) => [helpKey(k), v]));
const HELP_RX = [[/^dividir el cobro/, "Cobrar parte en efectivo y parte en transferencia, por ejemplo. Cada medio entra a Caja por separado."], [/^productos sin modelo cargado/, "Productos que no aparecen al buscar por modelo. Completales Compatible con o marcalos como universales."], [/^cantidad a devolver/, "Cuántas unidades te devuelve el cliente. No puede superar lo que compró."], [/^devolver la sena/, "La seña sale de caja como “Devolución de seña”."], [/^quedarme con la sena/, "La seña queda como ingreso en tu caja."], [/^venta #|^#\d/, "Número de venta."], [/^ventas de /, "Ventas del período."], [/^devolver producto/, "Registra que el cliente te devolvió algo: vuelve al stock y se ajusta la caja."], [/^importar desde/, "Carga muchos productos de una vez desde un archivo."], [/^respaldo/, "Descargá una copia de todos tus datos por seguridad."], [/^fotos desde tienda nube/, "Trae las fotos de tus productos desde Tienda Nube."]];
const helpFor = (txt) => { const k = helpKey(txt); if (!k || k.length > 90) return ""; return HELP_N.get(k) || (HELP_RX.find(([r]) => r.test(k)) || [])[1] || ""; };

const HELP_ICON = '<span class="hq" role="button" tabindex="0" aria-label="¿Qué es esto?" data-hq-icon>?</span>';
function helpMark(host, text, where = "end") {
  if (!host || host.dataset.hq || !text) return; host.dataset.hq = "1";
  const el = document.createElement("span"); el.className = "hq"; el.tabIndex = 0; el.setAttribute("role", "button"); el.setAttribute("aria-label", "¿Qué es esto?"); el.dataset.hqText = text; el.textContent = "?";
  if (where === "after") host.after(el); else host.appendChild(el);
}
function helpScan() {
  const roots = [...document.querySelectorAll("#content, #modal, #qe, #sidebar, .topbar, .scan-overlay")];
  roots.forEach(r => {
    r.querySelectorAll("[data-help]:not([data-hq])").forEach(h => helpMark(h, h.dataset.help));
    r.querySelectorAll("label:not([data-hq])").forEach(l => { const c = l.cloneNode(true); c.querySelectorAll("input,select,textarea,.hq,.price-input-wrap,div,small,button").forEach(x => x.remove()); helpMark(l, helpFor(c.textContent)); });
    r.querySelectorAll("thead th:not([data-hq])").forEach(th => helpMark(th, helpFor(th.textContent)));
    r.querySelectorAll(".section-head h2:not([data-hq]), .section-head h3:not([data-hq]), .modal h2:not([data-hq]), .card > h2:not([data-hq])").forEach(h => helpMark(h, helpFor(h.textContent)));
    r.querySelectorAll(".stat-head > span:first-child:not([data-hq])").forEach(s => helpMark(s, helpFor(s.textContent)));
    r.querySelectorAll(".nav-item[data-view]:not([data-hq])").forEach(n => helpMark(n, helpFor(n.querySelector(".nav-text")?.textContent || "")));
    r.querySelectorAll(".nav-item[data-counter]:not([data-hq])").forEach(n => helpMark(n, helpFor("modo mostrador")));
    Object.entries(HELP_BTN).forEach(([sel, txt]) => r.querySelectorAll(sel + ":not([data-hq])").forEach(b => helpMark(b, txt, "after")));
  });
  const pt = $("#pageTitle");
  if (pt) { const txt = helpFor(pt.textContent); pt.querySelector(".hq")?.remove(); if (txt) { const e = document.createElement("span"); e.className = "hq"; e.tabIndex = 0; e.setAttribute("role", "button"); e.setAttribute("aria-label", "¿Qué es esto?"); e.dataset.hqText = txt; e.textContent = "?"; pt.appendChild(e); } }
}
let _helpFrame = 0;
const helpSchedule = () => { cancelAnimationFrame(_helpFrame); _helpFrame = requestAnimationFrame(() => { try { helpScan(); } catch (e) { console.warn("ayuda", e); } }); };
new MutationObserver((recs) => { if (recs.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && !n.classList?.contains("hq") && n.id !== "helpPop"))) helpSchedule(); }).observe(document.body, { childList: true, subtree: true });
helpSchedule();

// Globito de ayuda
const helpPop = document.createElement("div"); helpPop.id = "helpPop"; helpPop.setAttribute("role", "tooltip"); document.body.appendChild(helpPop);
let helpOwner = null, helpShownAt = 0;
function helpShow(el) {
  const txt = el.dataset.hqText || ""; if (!txt) return; helpOwner = el; helpShownAt = Date.now(); helpPop.textContent = txt; helpPop.classList.add("show");
  const r = el.getBoundingClientRect(), w = helpPop.offsetWidth, h = helpPop.offsetHeight, m = 8;
  let x = r.left + r.width / 2 - w / 2; x = Math.max(m, Math.min(window.innerWidth - w - m, x));
  let y = r.bottom + 8; if (y + h > window.innerHeight - m) y = Math.max(m, r.top - h - 8);
  helpPop.style.left = x + "px"; helpPop.style.top = y + "px";
}
function helpHide() { helpPop.classList.remove("show"); helpOwner = null; }
const canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
document.addEventListener("mouseover", (e) => { if (!canHover.matches) return; const q = e.target.closest?.(".hq"); if (q) helpShow(q); });
document.addEventListener("mouseout", (e) => { if (!canHover.matches) return; if (e.target.closest?.(".hq") && !e.relatedTarget?.closest?.(".hq")) helpHide(); });
document.addEventListener("focusin", (e) => { const q = e.target.closest?.(".hq"); if (q && q.matches(":focus-visible")) helpShow(q); });
document.addEventListener("focusout", (e) => { if (e.target.closest?.(".hq")) helpHide(); });
document.addEventListener("click", (e) => {
  const q = e.target.closest?.(".hq");
  if (q) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); if (helpOwner === q && helpPop.classList.contains("show") && !canHover.matches) helpHide(); else helpShow(q); return; }
  if (helpOwner && !e.target.closest("#helpPop")) helpHide();
}, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && helpOwner) helpHide(); if ((e.key === "Enter" || e.key === " ") && e.target.classList?.contains("hq")) { e.preventDefault(); helpShow(e.target); } }, true);
window.addEventListener("scroll", () => { if (Date.now() - helpShownAt > 400) helpHide(); }, true); window.addEventListener("resize", helpHide);
// Interruptor para mostrar u ocultar todos los "?"
function helpSet(on) { document.body.classList.toggle("help-off", !on); $("#helpToggle")?.setAttribute("aria-pressed", String(on)); storageSet("ineo.help", on ? "1" : "0"); if (!on) helpHide(); }
helpSet(storageGet("ineo.help") !== "0");
$("#helpToggle")?.addEventListener("click", () => { const on = document.body.classList.contains("help-off"); helpSet(on); toast(on ? "Ayuda activada: tocá los ? para ver qué es cada cosa" : "Ayuda oculta"); });

/* ---------- Menú a tu medida: "Más funciones" ----------
   Elegís qué funciones se ven en el menú. Las demás siguen a un toque desde "Más funciones". Se guarda en este dispositivo. */
const MENU_OPTS = [
  { key: "orders", view: "orders", name: "Pedidos", ic: "truck", on: true, desc: "Seguimiento de envíos y retiros." },
  { key: "quotes", view: "quotes", name: "Presupuestos", ic: "hash", on: true, desc: "Cotizaciones para pasarle al cliente." },
  { key: "reservations", view: "reservations", name: "Señas y reservas", ic: "tag", on: true, desc: "Reservar mercadería con una seña." },
  { key: "waitlist", view: "waitlist", name: "Lista de espera", ic: "clock", on: false, desc: "Anotá a quien busca algo agotado y avisale cuando entre." },
  { key: "compat", view: "compat", name: "Compatibilidad por modelo", ic: "phone", on: false, desc: "Buscá un modelo de celular y mirá todo lo que le sirve." },
  { key: "count", view: "count", name: "Conteo con escáner", ic: "scan", on: false, desc: "Controlá el stock físico con el lector y mirá las diferencias." },
  { key: "counter", counter: true, name: "Modo mostrador", ic: "store", on: false, desc: "Pantalla simple para vender desde el celular." },
  { key: "restock", view: "restock", name: "Reposición", ic: "alert", on: true, desc: "Qué pedir y cuánto, según lo que vendés." },
  { key: "debts", view: "debts", name: "Fiados / Deudas", ic: "wallet", on: true, desc: "Plata que te deben los clientes." },
  { key: "loans", view: "loans", name: "Préstamos", ic: "bank", on: true, desc: "Plata que pediste prestada." },
  { key: "suppliers", view: "suppliers", name: "Proveedores", ic: "truck", on: true, desc: "A quién le comprás." },
  { key: "stock-history", view: "stock-history", name: "Historial de stock", ic: "history", on: true, desc: "Cada entrada y salida de stock." },
  { key: "stock-compare", view: "stock-compare", name: "Stock vs Tienda Nube", ic: "compare", on: true, desc: "Compará tu stock con el de Tienda Nube." }
];
let menuPins = {}; try { menuPins = JSON.parse(storageGet("ineo.menu") || "{}") || {}; } catch { menuPins = {}; }
const menuOn = (o) => menuPins[o.key] ?? o.on;
function menuApply() {
  MENU_OPTS.forEach(o => { const el = document.querySelector(o.counter ? ".nav-item[data-counter]" : `.nav-item[data-view="${o.view}"]`); el?.classList.toggle("nav-off", !menuOn(o)); });
}
function moreView() {
  const card = (o) => `<div class="more-card"><div class="more-head"><span class="more-ic">${ico(o.ic)}</span><strong>${esc(o.name)}</strong></div><div class="muted">${esc(o.desc)}</div><div class="more-foot"><button type="button" class="btn dark" data-more-open="${o.key}">Abrir</button><label class="more-switch"><input type="checkbox" data-more-pin="${o.key}" ${menuOn(o) ? "checked" : ""}> En el menú</label></div></div>`;
  return `${pageHeader("Más funciones", "Todo lo que no usás todos los días. Tildá “En el menú” en lo que quieras tener a mano; el resto queda siempre acá.")}<div class="more-grid">${MENU_OPTS.map(card).join("")}</div>`;
}
Object.assign(views, { more: moreView }); Object.assign(titles, { more: "Más funciones" });
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-more-open]"); if (!b) return;
  const o = MENU_OPTS.find(x => x.key === b.dataset.moreOpen); if (!o) return;
  if (o.counter) counterOpen(); else setView(o.view);
});
document.addEventListener("change", (e) => {
  const c = e.target.closest?.("[data-more-pin]"); if (!c) return;
  menuPins[c.dataset.morePin] = c.checked; storageSet("ineo.menu", JSON.stringify(menuPins)); menuApply();
});
menuApply();

function v46ModelOk(p) {
  const el = document.getElementById("saleModelFilter"), v = el ? el.value.trim() : ""; if (!v) return true;
  const m = modelMatcher(v); if (!m) return true;
  return p.compatAll || m(p.name) || (p.compat || []).some(m) || (p.variants || []).some(x => m(variantModelText(x)));
}

(async function boot() {
  $("#content").innerHTML = '<div class="loading">Conectando con tus datos…</div>';
  try {
    await ensureSettings(); await fxLoad(); fxPaint(); await loadAll(); await backfillHistoricalSaleCosts(); v45Boot();
    // Dólar: se actualiza solo al abrir la app, al volver a ella, al recuperar internet y cada media hora si queda abierta.
    fxRefresh();
    setInterval(() => { if (document.visibilityState === "visible") fxRefresh(); }, 30 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") fxRefresh(); });
    window.addEventListener("online", () => fxRefresh());
  }
  catch (e) { console.error("Boot error:", e); setLoading(false, "Error"); $("#content").innerHTML = `<div class="card"><div class="empty"><strong>No se pudo conectar con Firebase</strong><div>${esc(e.message || e)}</div><br><button class="btn" data-retry>Reintentar</button></div></div>`; $("[data-retry]")?.addEventListener("click", () => location.reload()); }
})();
