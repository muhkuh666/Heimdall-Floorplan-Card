/*
 * Heimdall Floorplan Card – interactive floor plans for Home Assistant
 * Place lights, shutters, sensors, switches … on your own SVG floor plan.
 * Rooms light up when their lights are on, tap to toggle, hold for details.
 * MIT © muhkuh666 – https://github.com/muhkuh666/Heimdall-Floorplan-Card
 */
const HEIMDALL_VERSION = "1.4.0";
const HD_EDITING = new Set(); /* cards in move mode survive dashboard reloads */

/* Farbschemata der Kartenfamilie: auto = HA-Theme, sonst fest nur für diese Karte */
const HEIMDALL_FAMILY = {
  gold: ["radial-gradient(120% 70% at 50% 0%,#3a2410 0%,#1d140c 45%,#120d09 100%)", "#1d140c", "#fff4dc", "rgba(255,236,200,.62)", "rgba(255,200,120,.14)", "#2a1d12", "rgba(255,185,56,.18)", true, "--primary-color:#ffb938;--accent-color:#ff7a2f;"],
  aurora: ["radial-gradient(120% 70% at 50% 0%,#0d3433 0%,#0a1a22 50%,#070d14 100%)", "#0a1a22", "#e6fff8", "rgba(200,255,240,.6)", "rgba(120,255,220,.13)", "#10262b", "rgba(62,230,176,.2)", true, "--primary-color:#3ee6b0;--accent-color:#3a8dff;"],
  ember: ["radial-gradient(120% 70% at 50% 0%,#40120b 0%,#1e0b08 48%,#100706 100%)", "#1e0b08", "#ffece4", "rgba(255,220,205,.6)", "rgba(255,120,90,.14)", "#2c120d", "rgba(255,90,54,.2)", true, "--primary-color:#ff5a36;--accent-color:#c2183a;"],
  inferno: ["radial-gradient(120% 70% at 50% 0%,#3d0a18 0%,#1a040b 48%,#100206 100%)", "#1a040b", "#ffe8ee", "rgba(255,210,222,.6)", "rgba(255,90,120,.14)", "#2a0812", "rgba(255,45,85,.2)", true, "--primary-color:#ff2d55;--accent-color:#ff9f0a;"],
  muspel: ["radial-gradient(120% 70% at 50% 0%,#33220a 0%,#170f05 48%,#0b0702 100%)", "#170f05", "#fff4dc", "rgba(255,236,200,.6)", "rgba(255,180,60,.14)", "#261a0b", "rgba(255,122,0,.2)", true, "--primary-color:#ff7a00;--accent-color:#ffd60a;"],
  frost: ["linear-gradient(180deg,#ffffff 0%,#eef5fb 55%,#e3edf6 100%)", "#f4f8fc", "#1b2a38", "rgba(27,42,56,.62)", "rgba(30,80,140,.12)", "#e6eef6", "rgba(47,155,255,.2)", false, "--primary-color:#2f9bff;--accent-color:#6a5cff;"],
  glacier: ["radial-gradient(120% 70% at 50% 0%,#0c2d47 0%,#06192a 48%,#020a12 100%)", "#06192a", "#e6f6ff", "rgba(200,235,255,.6)", "rgba(80,190,255,.14)", "#0c2438", "rgba(79,195,247,.2)", true, "--primary-color:#4fc3f7;--accent-color:#b3e5fc;"],
  midnight: ["#15171c", "#15171c", "#e8eaf0", "rgba(232,234,240,.55)", "rgba(255,255,255,.08)", "#1f2229", "rgba(255,255,255,.06)", true, "--primary-color:#f5c542;--accent-color:#e0a92a;"],
  dark: ["#1c2026", "#1c2026", "#e6e8eb", "#9aa3ad", "rgba(255,255,255,.12)", "#262b33", "rgba(255,255,255,.06)", true, ""],
  light: ["#ffffff", "#ffffff", "#1d2229", "#6b7480", "rgba(0,0,0,.1)", "#eef0f3", "rgba(0,0,0,.08)", false, ""],
};
const HEIMDALL_THEME_OPTS = [
  ["auto", "Automatisch (HA-Theme)", "Automatic (HA theme)"],
  ["light", "Hell", "Light"],
  ["dark", "Dunkel", "Dark"],
  ["gold", "Gold", "Gold"],
  ["aurora", "Nordlicht", "Aurora"],
  ["ember", "Glut", "Ember"],
  ["inferno", "Inferno", "Inferno"],
  ["muspel", "Muspelheim", "Muspelheim"],
  ["frost", "Frost (hell)", "Frost (light)"],
  ["glacier", "Frost (blau)", "Frost (blue)"],
  ["midnight", "Midnight (schlicht)", "Midnight (minimal)"],
];
function heimdallThemeCss(t) {
  const p = HEIMDALL_FAMILY[t];
  if (!p) return "";
  const [bg, card, fg, mut, line, sec, border, dark, acc] = p;
  return `:host{--primary-text-color:${fg};--secondary-text-color:${mut};--card-background-color:${card};--ha-card-background:${card};--divider-color:${line};--secondary-background-color:${sec};${acc}color-scheme:${dark ? "dark" : "light"}}
      ha-card{background:${bg} !important;color:${fg};border:1px solid ${border}}`;
}

/* ---------- helpers ---------- */
const HD_SVG_CACHE = new Map();
function hdLoadSvg(url) {
  if (!url) return Promise.reject(new Error("no image"));
  if (!HD_SVG_CACHE.has(url)) {
    HD_SVG_CACHE.set(url, fetch(url, { credentials: "same-origin", cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return r.text();
    }).catch((e) => { HD_SVG_CACHE.delete(url); throw e; }));
  }
  return HD_SVG_CACHE.get(url);
}
/** parse + sanitize SVG text into an <svg> element */
function hdParseSvg(text) {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) throw new Error("invalid svg");
  svg.querySelectorAll("script,foreignObject").forEach((n) => n.remove());
  svg.querySelectorAll("*").forEach((n) => {
    for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) n.removeAttribute(a.name);
  });
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  return document.importNode(svg, true);
}
const hdEsc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hdDomain = (id) => String(id || "").split(".")[0];
const hdNorm = (s) => String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "");

const HD_TOGGLE = new Set(["light", "switch", "fan", "input_boolean", "siren", "humidifier", "automation"]);
const HD_RUN = new Set(["scene", "script", "button", "input_button"]);
const HD_DOMAIN_ICON = {
  light: "mdi:lightbulb", switch: "mdi:toggle-switch-variant", fan: "mdi:fan", cover: "mdi:window-shutter",
  binary_sensor: "mdi:radiobox-blank", sensor: "mdi:eye", climate: "mdi:thermostat", media_player: "mdi:speaker",
  camera: "mdi:cctv", lock: "mdi:lock", vacuum: "mdi:robot-vacuum", scene: "mdi:palette", script: "mdi:script-text",
  input_boolean: "mdi:toggle-switch-outline", button: "mdi:gesture-tap-button", humidifier: "mdi:air-humidifier",
  person: "mdi:account", device_tracker: "mdi:cellphone", water_heater: "mdi:water-boiler", siren: "mdi:alarm-light",
  alarm_control_panel: "mdi:shield-home", automation: "mdi:robot",
};
const HD_ALERT_CLASSES = new Set(["smoke", "moisture", "gas", "carbon_monoxide", "safety", "problem", "tamper", "heat", "cold"]);
const HD_OPEN_CLASSES = new Set(["door", "window", "opening", "garage_door", "lock"]);
const HD_PRESENCE_CLASSES = new Set(["motion", "occupancy", "presence", "vibration", "sound"]);

const HD_T = {
  noimage: ["Kein Grundriss gesetzt – im Editor unter „Grundriss (SVG)“ den Pfad eintragen, z. B. /local/heimdall/eg.svg", "No floor plan set – enter the path under “Floor plan (SVG)”, e.g. /local/heimdall/eg.svg"],
  loaderr: ["Grundriss konnte nicht geladen werden", "Could not load floor plan"],
  lights: ["an", "on"], open: ["offen", "open"], alarm: ["Alarm", "Alarm"], motion: ["Bewegung", "motion"],
  unavailable: ["nicht verfügbar", "unavailable"],
};

/* ====================================================================== */
class HeimdallFloorplanCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._badges = new Map();
    this._rooms = [];
    this._roomOf = new Map();
    this._svgUrl = null;
  }

  static getConfigElement() { return document.createElement("heimdall-floorplan-card-editor"); }
  static getStubConfig() {
    return { title: "Erdgeschoss", image: "/local/heimdall/eg.svg", show_room_names: true, room_glow: true, items: [] };
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    this._config = {
      show_header: true, show_room_names: true, room_glow: true, icon_size: 34, theme: "auto", room_tap: "none",
      ...config,
      items: Array.isArray(config.items) ? config.items.filter((i) => i && typeof i === "object") : [],
    };
    this._origItems = JSON.stringify(config.items || []);
    this._editKey = `${config.image || ""}|${config.title || ""}`;
    this._editing = HD_EDITING.has(this._editKey);
    this._built = false;
    this._build();
  }

  set hass(h) {
    this._hass = h;
    if (!this._built) this._build();
    this._update();
  }
  get hass() { return this._hass; }

  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, min_columns: 4, rows: "auto" }; }

  _de() { return (this._hass?.locale?.language || this._hass?.language || "de").startsWith("de"); }
  _t(k) { return (HD_T[k] || [k, k])[this._de() ? 0 : 1]; }

  connectedCallback() {
    if (!this._ro && this._plan) this._observe();
  }
  disconnectedCallback() { this._ro?.disconnect(); this._ro = null; }
  _observe() {
    this._ro = new ResizeObserver(() => this._sizeBadges());
    this._ro.observe(this._plan);
  }
  _sizeBadges() {
    if (!this._plan) return;
    const w = this._plan.clientWidth || 400;
    const want = Number(this._config.icon_size) || 34;
    const s = Math.max(18, Math.min(want, w * 0.085));
    this._plan.style.setProperty("--hd-s", `${s.toFixed(1)}px`);
  }

  /* ---------- static DOM ---------- */
  _build() {
    if (!this._config) return;
    const c = this._config;
    const root = this.shadowRoot;
    root.innerHTML = `<style>${HD_CSS}${c.theme && c.theme !== "auto" ? heimdallThemeCss(c.theme) : ""}</style>
      <ha-card>
        ${c.show_header !== false && (c.title || true) ? `<div class="hd-head"><div class="hd-title">${hdEsc(c.title || "")}</div><div class="hd-sum"></div></div>` : ""}
        <div class="hd-plan ${c.show_room_names === false ? "nonames" : ""}${this._editing ? " editing" : ""}"><div class="hd-svg"></div><div class="hd-layer"></div><div class="hd-msg"></div>
          ${c.show_edit_button === false ? "" : `<button class="hd-edit" type="button"><ha-icon icon="${this._editing ? "mdi:check" : "mdi:cursor-move"}"></ha-icon></button>`}
          <div class="hd-toast"></div></div>
      </ha-card>`;
    this._plan = root.querySelector(".hd-plan");
    this._svgBox = root.querySelector(".hd-svg");
    this._layer = root.querySelector(".hd-layer");
    this._msg = root.querySelector(".hd-msg");
    this._sum = root.querySelector(".hd-sum");
    this._toastEl = root.querySelector(".hd-toast");
    this._editBtn = root.querySelector(".hd-edit");
    this._editBtn?.addEventListener("click", () => this._toggleEdit());
    this._badges = new Map();
    this._ro?.disconnect();
    this._observe();
    this._sizeBadges();
    this._built = true;
    this._svgUrl = null;
    this._loadSvg();
    this._buildBadges();
    this._update();
  }

  async _loadSvg() {
    const url = this._config.image;
    if (!url) { this._msg.textContent = this._t("noimage"); this._plan.classList.add("empty"); return; }
    this._svgUrl = url;
    try {
      const txt = await hdLoadSvg(url);
      if (this._svgUrl !== url) return;
      const svg = hdParseSvg(txt);
      this._svgBox.innerHTML = "";
      this._svgBox.appendChild(svg);
      hdApplyRooms(svg, this._config);
      this._svg = svg;
      const vb = svg.viewBox?.baseVal;
      if (vb && vb.width) this._plan.style.aspectRatio = `${vb.width} / ${vb.height}`;
      this._plan.classList.remove("empty");
      this._msg.textContent = "";
      this._indexRooms();
      this._update();
    } catch (e) {
      this._msg.textContent = `${this._t("loaderr")}: ${url}`;
      this._plan.classList.add("empty");
    }
  }

  _indexRooms() {
    const names = this._config.room_names || {}, ov = this._config.rooms || {};
    this._rooms = [...this._svg.querySelectorAll("path[data-room]")].map((p) => {
      const id = p.getAttribute("data-room");
      return { id, el: p, name: names[id] || ov[id]?.name || p.getAttribute("data-name") || id };
    });
    if (this._config.room_tap && this._config.room_tap !== "none") {
      this._rooms.forEach((r) => {
        r.el.classList.add("tap");
        r.el.addEventListener("click", () => this._roomTap(r.id));
      });
    }
    this._roomOf = new Map();
    this._config.items.forEach((it, i) => this._roomOf.set(i, it.room || this._roomAt(it.x, it.y)));
  }

  /** which room contains point (x,y in %) */
  _roomAt(x, y) {
    return hdRoomAt(this._svg, this._rooms, x, y);
  }

  _buildBadges() {
    this._layer.innerHTML = "";
    this._badges = new Map();
    this._config.items.forEach((it, i) => {
      if (!it.entity) return;
      const b = document.createElement("div");
      b.className = "hd-b";
      b.style.left = `${Number(it.x ?? 50)}%`;
      b.style.top = `${Number(it.y ?? 50)}%`;
      b.innerHTML = `<div class="hd-ic"><div class="hd-fill"></div><span class="hd-icw"></span></div><div class="hd-val"></div>`;
      this._layer.appendChild(b);
      this._attachActions(b, it, i);
      this._badges.set(i, { el: b, ic: b.querySelector(".hd-icw"), val: b.querySelector(".hd-val"), fill: b.querySelector(".hd-fill"), iconEl: null, key: "" });
    });
  }

  _attachActions(el, it, idx) {
    let timer = null, held = false, sx = 0, sy = 0, drag = null;
    el.addEventListener("pointerdown", (e) => {
      if (this._editing) {
        e.preventDefault();
        drag = { moved: false };
        el.setPointerCapture(e.pointerId);
        el.classList.add("drag");
        return;
      }
      held = false; sx = e.clientX; sy = e.clientY;
      timer = setTimeout(() => { held = true; this._moreInfo(it.entity); }, 500);
    });
    const cancel = () => { clearTimeout(timer); timer = null; };
    el.addEventListener("pointermove", (e) => {
      if (drag) {
        const p = this._pct(e);
        drag.moved = true; drag.p = p;
        el.style.left = `${p.x}%`;
        el.style.top = `${p.y}%`;
        return;
      }
      if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel();
    });
    el.addEventListener("pointerleave", cancel);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("pointerup", () => {
      if (drag) {
        const d = drag;
        drag = null;
        el.classList.remove("drag");
        if (d.moved && d.p) this._moved(idx, d.p);
        return;
      }
      if (!timer) return;
      cancel();
      if (!held) this._tap(it);
    });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  _pct(e) {
    const r = this._plan.getBoundingClientRect();
    return {
      x: hdR1(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100))),
      y: hdR1(Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100))),
    };
  }

  _toast(msg, err) {
    if (!this._toastEl) return;
    this._toastEl.textContent = msg;
    this._toastEl.classList.toggle("err", !!err);
    this._toastEl.classList.add("show");
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => this._toastEl.classList.remove("show"), err ? 6000 : 2200);
  }

  _toggleEdit() {
    if (this._editing && this._saveT) { clearTimeout(this._saveT); this._save(); }
    this._editing = !this._editing;
    if (this._editing) HD_EDITING.add(this._editKey); else HD_EDITING.delete(this._editKey);
    this._plan.classList.toggle("editing", this._editing);
    this._editBtn?.querySelector("ha-icon")?.setAttribute("icon", this._editing ? "mdi:check" : "mdi:cursor-move");
    this._toast(this._editing ? (this._de() ? "Verschieben aktiv – Symbole ziehen, ✓ zum Beenden" : "Move mode – drag icons, ✓ to finish") : (this._de() ? "Fertig" : "Done"));
  }

  _moved(i, p) {
    const items = this._config.items.slice();
    const n = { ...items[i], x: p.x, y: p.y };
    if (n.room && n.room !== this._roomAt(p.x, p.y)) delete n.room;
    items[i] = n;
    this._config = { ...this._config, items };
    this._roomOf.set(i, n.room || this._roomAt(p.x, p.y));
    this._update();
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this._save(), 700);
  }

  /** write the new positions into the dashboard config (storage-mode dashboards) */
  async _save() {
    this._saveT = null;
    const H = this._hass, de = this._de();
    if (this.closest?.("hui-card-preview, hui-dialog-edit-card") || !H?.callWS) return;
    const seg = decodeURIComponent((location.pathname.split("/")[1] || "lovelace"));
    const url_path = seg === "lovelace" ? null : seg;
    try {
      const conf = await H.callWS({ type: "lovelace/config", url_path });
      const hits = [];
      const walk = (o) => {
        if (!o || typeof o !== "object") return;
        if (Array.isArray(o)) return o.forEach(walk);
        if (o.type === "custom:heimdall-floorplan-card" && (o.image || "") === (this._config.image || "") && (o.title || "") === (this._config.title || "")) hits.push(o);
        for (const v of Object.values(o)) if (v && typeof v === "object") walk(v);
      };
      walk(conf);
      const target = hits.find((h) => JSON.stringify(h.items || []) === this._origItems) || (hits.length === 1 ? hits[0] : null);
      if (!target) throw new Error(de ? "Karte im Dashboard nicht eindeutig gefunden" : "Card not found in dashboard");
      target.items = this._config.items.map((it) => ({ ...it }));
      await H.callWS({ type: "lovelace/config/save", url_path, config: conf });
      this._origItems = JSON.stringify(target.items);
      this._toast(de ? "Position gespeichert" : "Position saved");
    } catch (e) {
      const m = String(e?.message || e?.code || e);
      this._toast((de ? "Speichern nicht möglich: " : "Could not save: ") + (/yaml/i.test(m) ? (de ? "Dashboard im YAML-Modus – Positionen im Editor ändern" : "dashboard in YAML mode") : m), true);
    }
  }

  _tap(it) {
    const id = it.entity, d = hdDomain(id), act = it.tap_action || "auto";
    const st = this._hass?.states[id];
    if (act === "none") return;
    if (act === "more-info") return this._moreInfo(id);
    if (act === "toggle" || (act === "auto" && HD_TOGGLE.has(d))) {
      if (d === "cover") return this._hass.callService("cover", "toggle", { entity_id: id });
      if (d === "lock") return this._hass.callService("lock", st?.state === "locked" ? "unlock" : "lock", { entity_id: id });
      return this._hass.callService("homeassistant", "toggle", { entity_id: id });
    }
    if (act === "auto" && HD_RUN.has(d)) {
      if (d === "scene") return this._hass.callService("scene", "turn_on", { entity_id: id });
      if (d === "script") return this._hass.callService("script", "turn_on", { entity_id: id });
      return this._hass.callService(d, "press", { entity_id: id });
    }
    this._moreInfo(id);
  }

  _roomTap(rid) {
    if (this._editing) return;
    const lights = this._config.items.map((it, i) => ({ it, i })).filter(({ it, i }) => this._roomOf.get(i) === rid && ["light", "switch"].includes(hdDomain(it.entity)) && (hdDomain(it.entity) === "light" || it.room_light));
    if (!lights.length) return;
    const anyOn = lights.some(({ it }) => this._hass.states[it.entity]?.state === "on");
    this._hass.callService("homeassistant", anyOn ? "turn_off" : "turn_on", { entity_id: lights.map(({ it }) => it.entity) });
  }

  _moreInfo(entityId) {
    this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
  }

  /* ---------- live update ---------- */
  _update() {
    if (!this._hass || !this._built) return;
    const H = this._hass;
    const glow = new Map();
    let lightsOn = 0, openCnt = 0, alarms = 0, motion = 0;
    this._config.items.forEach((it, i) => {
      const b = this._badges.get(i);
      if (!b) return;
      const st = H.states[it.entity];
      const v = this._visual(it, st);
      b.el.className = `hd-b ${v.cls}`;
      b.el.style.setProperty("--hd-c", v.color || "");
      b.el.title = `${it.name || st?.attributes?.friendly_name || it.entity}${st ? ` · ${this._fmt(st)}` : ""}`;
      b.fill.style.height = v.fill != null ? `${100 - v.fill}%` : "0";
      this._setIcon(b, it, st);
      const showVal = v.text != null && v.text !== "";
      b.val.textContent = showVal ? v.text : "";
      b.val.style.display = showVal ? "" : "none";
      if (v.cls.includes(" on") && hdDomain(it.entity) === "light") lightsOn++;
      if (v.cls.includes(" open")) openCnt++;
      if (v.cls.includes(" alarm")) alarms++;
      if (v.cls.includes(" presence")) motion++;
      const room = this._roomOf.get(i);
      if (room && v.glow) {
        const g = glow.get(room);
        if (!g || v.glow.a > g.a) glow.set(room, v.glow);
      }
    });
    if (this._config.room_glow !== false) {
      for (const r of this._rooms) {
        const g = glow.get(r.id);
        r.el.style.fill = g ? `rgba(${g.rgb.join(",")},${g.a.toFixed(2)})` : "";
        r.el.classList.toggle("lit", !!g);
      }
    }
    if (this._sum) {
      const chips = [];
      if (lightsOn) chips.push(`<span class="c lt"><ha-icon icon="mdi:lightbulb-on"></ha-icon>${lightsOn} ${this._t("lights")}</span>`);
      if (openCnt) chips.push(`<span class="c op"><ha-icon icon="mdi:window-open-variant"></ha-icon>${openCnt} ${this._t("open")}</span>`);
      if (motion) chips.push(`<span class="c mo"><ha-icon icon="mdi:motion-sensor"></ha-icon>${motion}</span>`);
      if (alarms) chips.push(`<span class="c al"><ha-icon icon="mdi:alert"></ha-icon>${alarms} ${this._t("alarm")}</span>`);
      const html = chips.join("");
      if (html !== this._sumHtml) { this._sum.innerHTML = html; this._sumHtml = html; }
    }
  }

  _fmt(st) {
    try {
      if (this._hass.formatEntityState) return this._hass.formatEntityState(st);
    } catch (e) { /* ignore */ }
    const u = st.attributes?.unit_of_measurement;
    return `${st.state}${u ? ` ${u}` : ""}`;
  }
  _num(st) {
    const n = parseFloat(st?.state);
    return isFinite(n) ? n : null;
  }
  _fmtNum(st) {
    const n = this._num(st);
    if (n == null) return this._fmt(st);
    const u = st.attributes?.unit_of_measurement || "";
    const dec = Math.abs(n) >= 100 || u === "%" || u === "W" || u === "lx" || u === "ppm" ? 0 : 1;
    const loc = this._hass?.locale?.language || this._hass?.language || "de";
    return `${n.toLocaleString(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec })}${u ? (u === "%" ? " %" : ` ${u}`) : ""}`;
  }

  _setIcon(b, it, st) {
    const key = `${it.icon || ""}|${st?.state}|${st?.attributes?.icon || ""}|${st?.attributes?.device_class || ""}`;
    if (b.iconEl && b.key === key && !customElements.get("ha-state-icon")) return;
    if (!it.icon && customElements.get("ha-state-icon")) {
      if (!b.iconEl || b.iconEl.tagName.toLowerCase() !== "ha-state-icon") {
        b.ic.innerHTML = "";
        b.iconEl = document.createElement("ha-state-icon");
        b.ic.appendChild(b.iconEl);
      }
      b.iconEl.hass = this._hass;
      b.iconEl.stateObj = st;
    } else {
      if (!b.iconEl || b.iconEl.tagName.toLowerCase() !== "ha-icon") {
        b.ic.innerHTML = "";
        b.iconEl = document.createElement("ha-icon");
        b.ic.appendChild(b.iconEl);
      }
      b.iconEl.setAttribute("icon", it.icon || st?.attributes?.icon || this._fallbackIcon(it.entity, st));
    }
    b.key = key;
  }

  _fallbackIcon(id, st) {
    const d = hdDomain(id), dc = st?.attributes?.device_class, on = st?.state === "on";
    if (d === "binary_sensor") {
      if (dc === "door") return on ? "mdi:door-open" : "mdi:door-closed";
      if (dc === "window") return on ? "mdi:window-open-variant" : "mdi:window-closed-variant";
      if (HD_PRESENCE_CLASSES.has(dc)) return on ? "mdi:motion-sensor" : "mdi:motion-sensor-off";
      if (dc === "smoke") return "mdi:smoke-detector";
      if (dc === "moisture") return on ? "mdi:water-alert" : "mdi:water-off";
      return on ? "mdi:checkbox-marked-circle" : "mdi:checkbox-blank-circle-outline";
    }
    if (d === "sensor") {
      if (dc === "temperature") return "mdi:thermometer";
      if (dc === "humidity") return "mdi:water-percent";
      if (dc === "power" || dc === "energy") return "mdi:flash";
      if (dc === "illuminance") return "mdi:brightness-5";
      if (dc === "carbon_dioxide") return "mdi:molecule-co2";
    }
    if (d === "light") return on ? "mdi:lightbulb-on" : "mdi:lightbulb-outline";
    if (d === "cover") {
      const p = st?.attributes?.current_position;
      return st?.state === "closed" || p === 0 ? "mdi:window-shutter" : "mdi:window-shutter-open";
    }
    return HD_DOMAIN_ICON[d] || "mdi:help-circle-outline";
  }

  /** visual state of one item: class, colour, text, shutter fill, room glow */
  _visual(it, st) {
    const d = hdDomain(it.entity);
    const disp = it.display || "auto";
    const out = { cls: "", color: "", text: null, fill: null, glow: null };
    const name = it.name || st?.attributes?.friendly_name || it.entity;
    if (!st) { out.cls = "missing"; out.text = disp === "name" ? name : null; return out; }
    if (st.state === "unavailable" || st.state === "unknown") {
      out.cls = "na";
      if (disp === "name") out.text = name;
      return out;
    }
    const dc = st.attributes.device_class;
    const on = st.state === "on";
    let autoText = null;
    switch (d) {
      case "light": {
        if (on) {
          const rgb = st.attributes.rgb_color || this._ctRgb(st.attributes.color_temp_kelvin) || [255, 196, 92];
          const bri = st.attributes.brightness != null ? st.attributes.brightness / 255 : 1;
          out.cls = " on";
          out.color = `rgb(${rgb.join(",")})`;
          out.glow = { rgb, a: 0.1 + 0.32 * bri };
          if (st.attributes.brightness != null) autoText = `${Math.round(bri * 100)} %`;
        }
        break;
      }
      case "switch": case "fan": case "input_boolean": case "siren": case "humidifier": case "automation":
        if (on) {
          out.cls = " on act";
          if (it.room_light) out.glow = { rgb: [255, 196, 92], a: 0.3 };
        }
        break;
      case "cover": {
        const p = st.attributes.current_position;
        const pos = p != null ? Number(p) : st.state === "open" ? 100 : st.state === "closed" ? 0 : null;
        out.fill = pos;
        out.cls = ` cover${pos != null && pos > 0 ? " open" : ""}${st.state === "opening" || st.state === "closing" ? " moving" : ""}`;
        autoText = pos != null ? `${Math.round(pos)} %` : this._fmt(st);
        break;
      }
      case "binary_sensor":
        if (on) {
          if (HD_ALERT_CLASSES.has(dc)) out.cls = " alarm";
          else if (HD_OPEN_CLASSES.has(dc)) out.cls = " open";
          else if (HD_PRESENCE_CLASSES.has(dc)) out.cls = " presence";
          else out.cls = " on act";
        }
        break;
      case "lock":
        out.cls = st.state === "unlocked" || st.state === "open" ? " open" : st.state === "jammed" ? " alarm" : "";
        break;
      case "climate": {
        const cur = st.attributes.current_temperature, tgt = st.attributes.temperature;
        const a = st.attributes.hvac_action;
        out.cls = a === "heating" ? " heat" : a === "cooling" ? " cool" : st.state === "off" ? "" : " act";
        if (cur != null) autoText = `${Number(cur).toLocaleString(this._hass?.language || "de", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u202f°C`;
        else if (tgt != null) autoText = `→ ${tgt}°`;
        break;
      }
      case "sensor": {
        autoText = this._fmtNum(st);
        const n = this._num(st);
        if (dc === "temperature" && n != null) {
          out.cls = " val";
          out.color = n < 17 ? "#4fc3f7" : n < 19 ? "#80cbc4" : n <= 23 ? "#81c784" : n <= 26 ? "#ffb74d" : "#ef5350";
        } else if (dc === "humidity" && n != null) {
          out.cls = " val";
          out.color = n < 35 ? "#ffb74d" : n <= 60 ? "#4fc3f7" : n <= 70 ? "#ffb74d" : "#ef5350";
        } else if (dc === "carbon_dioxide" && n != null) {
          out.cls = " val";
          out.color = n < 800 ? "#81c784" : n < 1200 ? "#ffb74d" : "#ef5350";
        } else out.cls = " val";
        break;
      }
      case "media_player":
        if (st.state === "playing") out.cls = " on act";
        else if (st.state !== "off" && st.state !== "standby") out.cls = " act dim";
        break;
      case "vacuum":
        if (st.state === "cleaning") out.cls = " on act";
        if (st.state === "error") out.cls = " alarm";
        break;
      case "person": case "device_tracker":
        out.cls = st.state === "home" ? " on act" : "";
        break;
      case "alarm_control_panel":
        out.cls = st.state === "triggered" ? " alarm" : st.state.startsWith("armed") ? " act" : "";
        break;
      case "water_heater":
        autoText = st.attributes.current_temperature != null ? `${st.attributes.current_temperature}°` : null;
        out.cls = st.state !== "off" ? " act" : "";
        break;
      default:
        if (on) out.cls = " on act";
    }
    if (disp === "icon") out.text = null;
    else if (disp === "name") out.text = name;
    else if (disp === "value" || disp === "icon_value") out.text = autoText ?? this._fmt(st);
    else out.text = autoText; /* auto */
    if (disp === "value") out.cls += " noicon";
    return out;
  }

  _ctRgb(k) {
    if (!k) return null;
    const t = k / 100;
    let r, g, b;
    if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.12; b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04; }
    else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.12 * Math.pow(t - 60, -0.0755); b = 255; }
    return [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))));
  }
}

/* ---------- room geometry (shared by card + editor) ---------- */
const HD_NS = "http://www.w3.org/2000/svg";
const hdR1 = (v) => Math.round(v * 10) / 10;

/** first ring of a room path as points in % of the plan */
function hdRoomPts(el, vb) {
  const d = el.getAttribute("d") || "";
  let pts = [];
  if (/^[\sMLZmlz0-9.,eE+-]+$/.test(d)) {
    const ring = d.split(/[Zz]/)[0];
    const nums = ring.replace(/[MLml]/g, " ").trim().split(/[\s,]+/).map(Number).filter((n) => isFinite(n));
    const rel = /[ml]/.test(ring);
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    if (rel) pts = [];
  }
  if (pts.length < 3) {
    pts = [];
    try {
      const L = el.getTotalLength();
      for (let i = 0; i < 64; i++) { const p = el.getPointAtLength((L * i) / 64); pts.push([p.x, p.y]); }
    } catch (e) { return []; }
  }
  const out = pts.map(([x, y]) => [((x - vb.x) / vb.width) * 100, ((y - vb.y) / vb.height) * 100]);
  return hdSimplify(out, 0.45).map(([x, y]) => [hdR1(x), hdR1(y)]);
}

/** Douglas-Peucker for closed rings (tolerance in %) */
function hdSimplify(pts, tol) {
  if (pts.length <= 4) return pts;
  const seg = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const dp = (arr) => {
    if (arr.length < 3) return arr;
    let idx = 0, max = 0;
    for (let i = 1; i < arr.length - 1; i++) { const d = seg(arr[i], arr[0], arr[arr.length - 1]); if (d > max) { max = d; idx = i; } }
    if (max <= tol) return [arr[0], arr[arr.length - 1]];
    return dp(arr.slice(0, idx + 1)).slice(0, -1).concat(dp(arr.slice(idx)));
  };
  /* split ring at the point farthest from the first one */
  let far = 0, fd = 0;
  pts.forEach((p, i) => { const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > fd) { fd = d; far = i; } });
  const a = dp(pts.slice(0, far + 1)), b = dp(pts.slice(far).concat([pts[0]]));
  const r = a.slice(0, -1).concat(b.slice(0, -1));
  return r.length >= 3 ? r : pts;
}

function hdCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length], f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-6) return pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
  return [cx / (3 * a), cy / (3 * a)];
}

/** split a polygon (points in %) by the infinite line a→b; returns [left, right] */
function hdSplitPoly(pts, a, b) {
  const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const clip = (sgn) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], sp = side(p) * sgn, sq = side(q) * sgn;
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    return out.map(([x, y]) => [hdR1(x), hdR1(y)]);
  };
  return [clip(1), clip(-1)];
}
function hdArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; a += x1 * y2 - x2 * y1; }
  return Math.abs(a / 2);
}

/** apply `rooms:` overrides (edited shapes, new rooms, hidden rooms) and `room_names:` to a plan */
function hdApplyRooms(svg, cfg) {
  if (!svg) return;
  const vb = svg.viewBox.baseVal;
  const rooms = cfg?.rooms || {}, names = cfg?.room_names || {};
  const toVb = ([x, y]) => `${(vb.x + (x / 100) * vb.width).toFixed(1)},${(vb.y + (y / 100) * vb.height).toFixed(1)}`;
  let rg = svg.querySelector(".hd-rooms");
  if (!rg) {
    rg = document.createElementNS(HD_NS, "g");
    rg.setAttribute("class", "hd-rooms");
    const first = [...svg.children].find((n) => !["style", "defs"].includes(n.tagName.toLowerCase()));
    svg.insertBefore(rg, first || null);
  }
  let lg = svg.querySelector(".hd-labels");
  if (!lg) { lg = document.createElementNS(HD_NS, "g"); lg.setAttribute("class", "hd-labels"); svg.appendChild(lg); }
  const sel = (tag, id) => [...svg.querySelectorAll(`${tag}[data-room]`)].find((n) => n.getAttribute("data-room") === id);
  for (const [id, o] of Object.entries(rooms)) {
    if (!o || typeof o !== "object") continue;
    let p = sel("path", id), t = sel("text", id);
    if (o.hidden) { p?.remove(); t?.remove(); continue; }
    if (Array.isArray(o.points) && o.points.length >= 3) {
      if (!p) {
        p = document.createElementNS(HD_NS, "path");
        p.setAttribute("class", "hd-room");
        p.setAttribute("data-room", id);
        rg.appendChild(p);
      }
      p.setAttribute("d", `M${o.points.map(toVb).join(" L")}Z`);
      const [cx, cy] = hdCentroid(o.points);
      if (!t) {
        t = document.createElementNS(HD_NS, "text");
        t.setAttribute("class", "hd-label");
        t.setAttribute("data-room", id);
        lg.appendChild(t);
      }
      t.setAttribute("x", (vb.x + (cx / 100) * vb.width).toFixed(1));
      t.setAttribute("y", (vb.y + (cy / 100) * vb.height).toFixed(1));
    }
    if (p && o.name) p.setAttribute("data-name", o.name);
    if (t && !t.textContent) t.textContent = o.name || id;
  }
  /* user-drawn walls */
  svg.querySelector(".hd-uwalls")?.remove();
  const walls = Array.isArray(cfg?.walls) ? cfg.walls.filter((w) => Array.isArray(w) && w.length >= 4 && w.slice(0, 4).every((n) => isFinite(n))) : [];
  if (walls.length) {
    const wg = document.createElementNS(HD_NS, "g");
    wg.setAttribute("class", "hd-uwalls");
    const scale = parseFloat(svg.getAttribute("data-scale")) || vb.width / 10;
    walls.forEach(([x1, y1, x2, y2, t]) => {
      const sw = (isFinite(t) && t > 0 ? t * scale : vb.width * 0.012).toFixed(1);
      const l = document.createElementNS(HD_NS, "line");
      l.setAttribute("x1", (vb.x + (x1 / 100) * vb.width).toFixed(1));
      l.setAttribute("y1", (vb.y + (y1 / 100) * vb.height).toFixed(1));
      l.setAttribute("x2", (vb.x + (x2 / 100) * vb.width).toFixed(1));
      l.setAttribute("y2", (vb.y + (y2 / 100) * vb.height).toFixed(1));
      l.setAttribute("style", `stroke:var(--hd-wall,#2b2f36);stroke-width:${sw};stroke-linecap:square;pointer-events:none`);
      wg.appendChild(l);
    });
    svg.insertBefore(wg, lg);
  }
  /* user-drawn windows & doors */
  svg.querySelector(".hd-uopen")?.remove();
  const ops = Array.isArray(cfg?.openings) ? cfg.openings.filter((o) => o && isFinite(o.x1) && isFinite(o.x2)) : [];
  if (ops.length) {
    const og = document.createElementNS(HD_NS, "g");
    og.setAttribute("class", "hd-uopen");
    const V = (x, y) => [vb.x + (x / 100) * vb.width, vb.y + (y / 100) * vb.height];
    const th = vb.width * 0.03; /* opening depth ≈ outer wall */
    const mk = (tag, attrs) => { const e = document.createElementNS(HD_NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); og.appendChild(e); return e; };
    const f = (n) => n.toFixed(1);
    for (const o of ops) {
      const [ax, ay] = V(o.x1, o.y1), [bx, by] = V(o.x2, o.y2);
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux;
      const thO = isFinite(o.t) && o.t > 0 ? (o.t / 100) * vb.width * 1.08 : th;
      const d = o.type === "gap" ? thO * (isFinite(o.t) && o.t > 0 ? 0.56 : 0.62) : thO / 2;
      const quad = [[ax + nx * d, ay + ny * d], [bx + nx * d, by + ny * d], [bx - nx * d, by - ny * d], [ax - nx * d, ay - ny * d]];
      mk("path", { d: `M${quad.map((q) => q.map(f).join(",")).join(" L")}Z`, style: `fill:${o.type === "gap" ? "var(--hd-gap,var(--ha-card-background,var(--card-background-color,#fff)))" : "var(--ha-card-background,var(--card-background-color,#fff))"};stroke:none` });
      if (o.type === "gap") {
        mk("path", { d: `M${quad.map((q) => q.map(f).join(",")).join(" L")}Z`, style: "fill:var(--hd-room,rgba(127,127,127,.06));stroke:none" });
        continue;
      }
      if (o.type === "door") {
        const side = o.flip ? -1 : 1;
        const lx = ax + nx * len * side, ly = ay + ny * len * side;
        const sweep = side > 0 ? 0 : 1;
        mk("path", { d: `M${f(ax)},${f(ay)} L${f(lx)},${f(ly)} A${f(len)},${f(len)} 0 0 ${sweep} ${f(bx)},${f(by)}`, style: "fill:none;stroke:var(--hd-door,rgba(127,127,127,.7));stroke-width:2;pointer-events:none" });
        mk("line", { x1: f(quad[0][0]), y1: f(quad[0][1]), x2: f(quad[3][0]), y2: f(quad[3][1]), style: "stroke:var(--hd-wall,#2b2f36);stroke-width:2" });
        mk("line", { x1: f(quad[1][0]), y1: f(quad[1][1]), x2: f(quad[2][0]), y2: f(quad[2][1]), style: "stroke:var(--hd-wall,#2b2f36);stroke-width:2" });
      } else {
        for (const k of [-0.8, 0, 0.8]) {
          mk("line", { x1: f(ax + nx * d * k), y1: f(ay + ny * d * k), x2: f(bx + nx * d * k), y2: f(by + ny * d * k), style: "stroke:var(--hd-window,#6fb6ff);stroke-width:2.2" });
        }
        for (const [px, py] of [[ax, ay], [bx, by]]) mk("line", { x1: f(px + nx * d), y1: f(py + ny * d), x2: f(px - nx * d), y2: f(py - ny * d), style: "stroke:var(--hd-wall,#2b2f36);stroke-width:2" });
      }
    }
    svg.insertBefore(og, lg);
  }
  hdApplyOps(svg, cfg);
  /* names: room_names wins, then rooms[id].name */
  svg.querySelectorAll("text[data-room]").forEach((t) => {
    const id = t.getAttribute("data-room");
    const n = names[id] || rooms[id]?.name;
    if (n) t.textContent = n;
  });
}

/* ---------- doors & windows from the plan (move / rotate / wall up) ---------- */
function hdGapPts(el) {
  const g = (el.getAttribute("data-gap") || "").trim();
  if (!g) return null;
  const pts = g.split(/\s+/).map((p) => p.split(",").map(Number)).filter((p) => p.length === 2 && p.every(isFinite));
  return pts.length >= 3 ? pts : null;
}
function hdOpCenter(el) {
  const g = hdGapPts(el);
  if (g) return g.reduce((s, p) => [s[0] + p[0] / g.length, s[1] + p[1] / g.length], [0, 0]);
  try { const b = el.getBBox(); return [b.x + b.width / 2, b.y + b.height / 2]; } catch (e) { return [0, 0]; }
}
/** all doors/windows (plan + user-drawn) with their centre in % – for the editor */
function hdOpenings(svg, cfg) {
  const vb = svg.viewBox.baseVal, ov = cfg?.ops || {}, out = [];
  svg.querySelectorAll("[data-op]").forEach((el) => {
    const id = el.getAttribute("data-op"), o = ov[id] || {};
    const [cx, cy] = hdOpCenter(el);
    out.push({ id, orig: true, kind: el.classList.contains("hd-door") ? "door" : "window",
      x: ((cx - vb.x) / vb.width) * 100 + (o.dx || 0), y: ((cy - vb.y) / vb.height) * 100 + (o.dy || 0), hidden: !!o.hidden });
  });
  (Array.isArray(cfg?.openings) ? cfg.openings : []).forEach((o, i) => {
    if (!o || !isFinite(o.x1) || !isFinite(o.x2)) return;
    out.push({ id: `u${i}`, idx: i, orig: false, kind: o.type || "window", x: (o.x1 + o.x2) / 2, y: (o.y1 + o.y2) / 2 });
  });
  return out;
}
function hdApplyOps(svg, cfg) {
  const vb = svg.viewBox.baseVal, ov = cfg?.ops || {};
  svg.querySelectorAll(".hd-opx").forEach((n) => n.remove());
  const els = [...svg.querySelectorAll("[data-op]")];
  if (!els.length) return;
  const px = document.createElementNS(HD_NS, "g");
  px.setAttribute("class", "hd-opx");
  const host = els[0].parentNode;
  host.parentNode.insertBefore(px, host);
  const poly = (pts, fill, tf) => {
    const p = document.createElementNS(HD_NS, "polygon");
    p.setAttribute("points", pts.map((q) => q.join(",")).join(" "));
    p.setAttribute("style", `fill:${fill};stroke:${fill};stroke-width:1.5`);
    if (tf) p.setAttribute("transform", tf);
    px.appendChild(p);
  };
  const WALL = "var(--hd-wall,#2b2f36)", GAP = "var(--hd-gap,var(--ha-card-background,var(--card-background-color,#fff)))";
  els.forEach((el) => {
    el.style.display = "";
    el.removeAttribute("transform");
    const o = ov[el.getAttribute("data-op")];
    if (!o) return;
    const gap = hdGapPts(el);
    if (o.hidden) { el.style.display = "none"; if (gap) poly(gap, WALL); return; }
    const dx = ((o.dx || 0) / 100) * vb.width, dy = ((o.dy || 0) / 100) * vb.height, a = Number(o.a) || 0;
    const [cx, cy] = hdOpCenter(el);
    const tf = `translate(${dx.toFixed(1)},${dy.toFixed(1)}) rotate(${a},${cx.toFixed(1)},${cy.toFixed(1)})`;
    el.setAttribute("transform", tf);
    if (gap) { poly(gap, WALL); poly(gap, GAP, tf); }
  });
}

/** room id at point (x,y in % of the plan) */
function hdRoomAt(svg, rooms, x, y) {
  if (!svg || !rooms?.length || x == null || y == null) return null;
  const vb = svg.viewBox.baseVal;
  const px = vb.x + (Number(x) / 100) * vb.width, py = vb.y + (Number(y) / 100) * vb.height;
  let pt;
  try { pt = new DOMPoint(px, py); } catch (e) { pt = svg.createSVGPoint(); pt.x = px; pt.y = py; }
  for (const r of rooms) {
    try { if (r.el.isPointInFill(pt)) return r.id; } catch (e) { /* ignore */ }
  }
  return null;
}

const HD_CSS = `
:host{display:block}
ha-card{overflow:hidden;padding:0 0 10px}
.hd-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 16px 6px}
.hd-title{font-size:1.15rem;font-weight:500;letter-spacing:.01em;flex:1;min-width:0}
.hd-sum{display:flex;gap:6px;flex-wrap:wrap}
.hd-sum .c{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:3px 8px;border-radius:999px;background:var(--secondary-background-color,rgba(127,127,127,.12));--mdc-icon-size:15px}
.hd-sum .lt{color:#ffc14d}.hd-sum .op{color:#ffa726}.hd-sum .mo{color:#4fc3f7}.hd-sum .al{color:#ef5350;animation:hdblink 1s infinite}
.hd-plan{position:relative;margin:4px 10px 0;aspect-ratio:1/1;--hd-s:34px;
  --hd-wall:color-mix(in srgb,var(--primary-text-color) 82%,transparent);
  --hd-window:color-mix(in srgb,var(--primary-color) 75%,var(--primary-text-color));
  --hd-door:color-mix(in srgb,var(--primary-text-color) 38%,transparent);
  --hd-stair:color-mix(in srgb,var(--primary-text-color) 35%,transparent);
  --hd-fixture:color-mix(in srgb,var(--primary-text-color) 40%,transparent);
  --hd-roof:color-mix(in srgb,var(--primary-text-color) 6%,transparent);
  --hd-roof-line:color-mix(in srgb,var(--primary-text-color) 14%,transparent);
  --hd-room:color-mix(in srgb,var(--primary-text-color) 4%,transparent);
  --hd-label:color-mix(in srgb,var(--primary-text-color) 45%,transparent);--hd-gap:var(--ha-card-background,var(--card-background-color,#1c1c1c))}
.hd-plan.empty{aspect-ratio:auto;min-height:120px}
.hd-svg,.hd-svg svg{position:absolute;inset:0;width:100%;height:100%}
.hd-svg .hd-room{transition:fill .5s ease}
.hd-svg .hd-room.lit{filter:blur(.5px)}
.hd-svg .hd-room.tap{cursor:pointer}
.nonames .hd-svg .hd-labels{display:none}
.hd-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;color:var(--secondary-text-color);font-size:13px;pointer-events:none}
.hd-layer{position:absolute;inset:0;pointer-events:none}
.hd-edit{position:absolute;right:4px;top:4px;z-index:5;width:30px;height:30px;border-radius:50%;border:1px solid color-mix(in srgb,var(--primary-text-color) 20%,transparent);
  background:color-mix(in srgb,var(--card-background-color,#1c1c1c) 85%,transparent);color:var(--secondary-text-color);display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;--mdc-icon-size:18px;opacity:.55;transition:opacity .2s}
.hd-edit:hover,.editing .hd-edit{opacity:1}
.editing .hd-edit{background:var(--primary-color);color:var(--text-primary-color,#fff);border-color:var(--primary-color)}
.editing .hd-b{cursor:grab;touch-action:none}
.editing .hd-b .hd-ic{outline:2px dashed color-mix(in srgb,var(--primary-color) 70%,transparent);outline-offset:2px}
.editing .hd-b.drag{cursor:grabbing;z-index:9}
.editing .hd-b.drag .hd-ic{transform:scale(1.15)}
.editing .hd-svg .hd-room.tap{cursor:default}
.hd-toast{position:absolute;left:50%;bottom:6px;transform:translateX(-50%);z-index:6;font-size:12px;padding:5px 10px;border-radius:999px;background:var(--primary-color);color:var(--text-primary-color,#fff);opacity:0;pointer-events:none;transition:opacity .25s;white-space:nowrap;max-width:94%;overflow:hidden;text-overflow:ellipsis}
.hd-toast.show{opacity:1}.hd-toast.err{background:var(--error-color,#db4437)}
.hd-b{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:auto;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;user-select:none;z-index:1}
.hd-b:hover{z-index:3}
.hd-ic{position:relative;width:var(--hd-s);height:var(--hd-s);border-radius:50%;display:flex;align-items:center;justify-content:center;overflow:hidden;
  background:color-mix(in srgb,var(--card-background-color,#1c1c1c) 82%,transparent);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);
  border:1px solid color-mix(in srgb,var(--primary-text-color) 18%,transparent);color:color-mix(in srgb,var(--primary-text-color) 62%,transparent);
  box-shadow:0 1px 4px rgba(0,0,0,.25);transition:background .3s,color .3s,box-shadow .3s,transform .15s}
.hd-b:active .hd-ic{transform:scale(.92)}
.hd-icw{position:relative;z-index:1;display:flex;--mdc-icon-size:calc(var(--hd-s) * .58)}
.hd-fill{position:absolute;left:0;right:0;top:0;height:0;z-index:0;transition:height .6s ease;
  background:repeating-linear-gradient(180deg,color-mix(in srgb,var(--primary-text-color) 30%,transparent) 0 2px,color-mix(in srgb,var(--primary-text-color) 14%,transparent) 2px 4px)}
.hd-val{font-size:calc(var(--hd-s) * .33);font-weight:600;line-height:1.15;padding:1px 6px;border-radius:999px;white-space:nowrap;
  background:color-mix(in srgb,var(--card-background-color,#1c1c1c) 86%,transparent);color:var(--primary-text-color);box-shadow:0 1px 3px rgba(0,0,0,.2)}
.hd-b.on .hd-ic{color:var(--hd-c,var(--state-active-color,#ffc14d));border-color:color-mix(in srgb,var(--hd-c,#ffc14d) 60%,transparent);
  background:color-mix(in srgb,var(--hd-c,#ffc14d) 20%,var(--card-background-color,#1c1c1c));box-shadow:0 0 calc(var(--hd-s)*.5) color-mix(in srgb,var(--hd-c,#ffc14d) 65%,transparent)}
.hd-b.act:not(.on) .hd-ic,.hd-b.act.on .hd-ic{--hd-c:var(--primary-color)}
.hd-b.act.dim .hd-ic{box-shadow:none}
.hd-b.open .hd-ic{color:#ffa726;border-color:rgba(255,167,38,.6)}
.hd-b.cover .hd-ic{border-radius:22%}
.hd-b.cover.open .hd-ic{color:var(--primary-text-color);border-color:color-mix(in srgb,var(--primary-text-color) 30%,transparent)}
.hd-b.moving .hd-ic{animation:hdpulse 1.2s infinite}
.hd-b.presence .hd-ic{color:#4fc3f7;border-color:rgba(79,195,247,.7);box-shadow:0 0 calc(var(--hd-s)*.45) rgba(79,195,247,.55)}
.hd-b.alarm .hd-ic{color:#fff;background:#e53935;border-color:#e53935;animation:hdblink 1s infinite}
.hd-b.heat .hd-ic{color:#ff7043;border-color:rgba(255,112,67,.6);box-shadow:0 0 calc(var(--hd-s)*.45) rgba(255,112,67,.5)}
.hd-b.cool .hd-ic{color:#4fc3f7;border-color:rgba(79,195,247,.6)}
.hd-b.val .hd-ic{color:var(--hd-c,inherit)}
.hd-b.val .hd-val{color:var(--hd-c,var(--primary-text-color))}
.hd-b.val .hd-val{filter:saturate(1.1)}
.hd-b.noicon .hd-ic{display:none}
.hd-b.noicon .hd-val{font-size:calc(var(--hd-s) * .4);padding:2px 8px;border:1px solid color-mix(in srgb,var(--hd-c,var(--primary-text-color)) 35%,transparent)}
.hd-b.na .hd-ic,.hd-b.missing .hd-ic{opacity:.45;border-style:dashed}
.hd-b.missing .hd-ic{color:#ef5350}
@keyframes hdblink{50%{opacity:.45}}
@keyframes hdpulse{50%{box-shadow:0 0 0 4px color-mix(in srgb,var(--primary-color) 35%,transparent)}}
`;

/* ====================================================================== */
/*                                EDITOR                                  */
/* ====================================================================== */
class HeimdallFloorplanCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config, items: (config.items || []).map((a) => ({ ...a })) };
    if (this._root && this._loadedUrl !== this._config.image) this._loadPlan();
    this._render();
  }
  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (first || !this._root) return this._render();
    /* light update: keep plan, dots and handles untouched (no interrupted drags) */
    this._gform.hass = h;
    this._rform.hass = h;
    (this._panels || []).forEach((p) => (p.form.hass = h));
  }

  _de() { return (this._hass?.locale?.language || this._hass?.language || "de").startsWith("de"); }
  _L(de, en) { return this._de() ? de : en; }
  _fire() {
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._config }, bubbles: true, composed: true }));
  }
  _clean(o) {
    const r = {};
    for (const [k, v] of Object.entries(o)) if (v !== "" && v !== undefined && v !== null) r[k] = v;
    return r;
  }
  _setItems(items, rebuild = true) {
    this._config = { ...this._config, items };
    if (rebuild) this._rebuild = true;
    this._fire();
    this._render();
  }

  _render() {
    if (!this._hass || !this._config) return;
    const de = this._de();
    if (!this._root) {
      this._root = document.createElement("div");
      this._root.innerHTML = `<style>
        .h{font-weight:500;margin:18px 0 6px;display:flex;align-items:center;gap:6px}
        .hint{font-size:12px;color:var(--secondary-text-color);margin:2px 0 8px;line-height:1.4}
        .pe{position:relative;border:1px solid var(--divider-color);border-radius:12px;overflow:hidden;background:var(--secondary-background-color,rgba(127,127,127,.06));aspect-ratio:1/1;touch-action:none;
          --hd-wall:color-mix(in srgb,var(--primary-text-color) 80%,transparent);--hd-window:var(--primary-color);--hd-door:color-mix(in srgb,var(--primary-text-color) 35%,transparent);
          --hd-stair:color-mix(in srgb,var(--primary-text-color) 30%,transparent);--hd-fixture:color-mix(in srgb,var(--primary-text-color) 35%,transparent);
          --hd-roof:color-mix(in srgb,var(--primary-text-color) 6%,transparent);--hd-roof-line:color-mix(in srgb,var(--primary-text-color) 14%,transparent);
          --hd-room:color-mix(in srgb,var(--primary-text-color) 4%,transparent);--hd-label:color-mix(in srgb,var(--primary-text-color) 45%,transparent);
          --hd-gap:var(--secondary-background-color,#262b33)}
        .pe.adding{cursor:crosshair;outline:2px solid var(--primary-color)}
        .pe .sv,.pe .sv svg{position:absolute;inset:0;width:100%;height:100%}
        .pe .sv .hd-room.hl{fill:color-mix(in srgb,var(--primary-color) 22%,transparent) !important}
        .pe .msg{position:absolute;inset:0;pointer-events:none;display:flex;align-items:center;justify-content:center;font-size:13px;color:var(--secondary-text-color);text-align:center;padding:12px}
        .dot{position:absolute;transform:translate(-50%,-50%);width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:grab;
          background:var(--card-background-color);border:2px solid var(--primary-color);color:var(--primary-color);--mdc-icon-size:16px;box-shadow:0 1px 4px rgba(0,0,0,.3);touch-action:none;z-index:1}
        .dot.sel{background:var(--primary-color);color:var(--text-primary-color,#fff);z-index:2;transform:translate(-50%,-50%) scale(1.15)}
        .dot.noent{border-style:dashed;border-color:var(--error-color,#db4437);color:var(--error-color,#db4437)}
        .dot.drag{cursor:grabbing;z-index:3}
        .tb{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
        .tb button,.bar button{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--divider-color);background:transparent;color:var(--primary-text-color);border-radius:8px;padding:6px 10px;cursor:pointer;font:inherit;font-size:13px;--mdc-icon-size:18px}
        .tb button:hover,.bar button:hover{background:color-mix(in srgb,var(--primary-color) 10%,transparent)}
        .tb button.pri{color:var(--primary-color);border-color:var(--primary-color)}
        .tb button.on{background:var(--primary-color);color:var(--text-primary-color,#fff)}
        .items{display:flex;flex-direction:column;gap:8px}
        ha-expansion-panel{--expansion-panel-summary-padding:0 8px}
        .bar{display:flex;gap:4px;justify-content:flex-end;margin:4px 0 8px}
        .bar button.del{color:var(--error-color,#db4437)}
        .ver{font-size:11px;color:var(--secondary-text-color);margin-top:14px;text-align:right}
        .toast{font-size:12px;color:var(--primary-color);min-height:16px}
        .pe .ov{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
        .pe .ov polygon,.pe .ov polyline{fill:color-mix(in srgb,var(--primary-color) 18%,transparent);stroke:var(--primary-color);stroke-width:2;vector-effect:non-scaling-stroke;stroke-linejoin:round}
        .pe .ov polyline{fill:none;stroke-dasharray:6 4}
        .pe .ov line.cut{stroke:var(--primary-color);stroke-width:3;vector-effect:non-scaling-stroke;stroke-dasharray:8 5}
        .pe .ov line.uw{stroke:transparent;stroke-width:16;vector-effect:non-scaling-stroke;pointer-events:stroke;cursor:pointer}
        .pe .ov line.uw.sel{stroke:color-mix(in srgb,var(--primary-color) 45%,transparent)}
        .pe .ov line.prev{stroke:var(--primary-color);stroke-width:3;vector-effect:non-scaling-stroke;stroke-dasharray:6 4;pointer-events:none}
        .pe .ov line.prev.snap{stroke-dasharray:none}
        .mid.mv{width:18px;height:18px;border-radius:5px;cursor:move;font-size:12px}
        .pe.ops .dot{display:none}
        .op{position:absolute;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:7px;display:flex;align-items:center;justify-content:center;touch-action:none;cursor:move;z-index:4;
          background:var(--card-background-color);border:2px solid var(--primary-color);color:var(--primary-color);--mdc-icon-size:16px;box-shadow:0 1px 4px rgba(0,0,0,.3)}
        .op.new{border-style:dashed}
        .op.hid{opacity:.45;border-color:var(--secondary-text-color);color:var(--secondary-text-color)}
        .op.sel{background:var(--primary-color);color:var(--text-primary-color,#fff)}
        .rb label{display:inline-flex;align-items:center;gap:5px;font-size:12.5px}
        .pe.rooms .dot{display:none}
        .pe.rooms .sv .hd-room{cursor:pointer}
        .pe.rooms .sv .hd-room:hover{fill:color-mix(in srgb,var(--primary-color) 12%,transparent) !important}
        .pe.drawing{cursor:crosshair;outline:2px solid var(--primary-color)}
        .vx,.mid{position:absolute;transform:translate(-50%,-50%);border-radius:50%;touch-action:none;z-index:4}
        .vx{width:16px;height:16px;background:var(--card-background-color);border:2px solid var(--primary-color);cursor:move}
        .vx.sel{background:var(--primary-color);box-shadow:0 0 0 4px color-mix(in srgb,var(--primary-color) 30%,transparent)}
        .mid{width:12px;height:12px;background:color-mix(in srgb,var(--primary-color) 35%,var(--card-background-color));border:1px solid var(--primary-color);cursor:copy;opacity:.8;display:flex;align-items:center;justify-content:center;font-size:10px;line-height:1;color:var(--primary-color)}
        .rb{display:none;flex-direction:column;gap:6px;margin:8px 0;padding:8px 10px;border:1px solid var(--primary-color);border-radius:10px;background:color-mix(in srgb,var(--primary-color) 6%,transparent)}
        .rb.show{display:flex}
        .rb .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
        .rb input{flex:1;min-width:120px;padding:7px 9px;border-radius:8px;border:1px solid var(--divider-color);background:var(--card-background-color);color:var(--primary-text-color);font:inherit;font-size:13px}
        .rb button{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--divider-color);background:var(--card-background-color);color:var(--primary-text-color);border-radius:8px;padding:5px 9px;cursor:pointer;font:inherit;font-size:12.5px;--mdc-icon-size:16px}
        .rb button.del{color:var(--error-color,#db4437)}
        .rb button.pri{color:var(--primary-color);border-color:var(--primary-color)}
        .rb button:disabled{opacity:.4;cursor:default}
        .rb .info{font-size:12px;color:var(--secondary-text-color);line-height:1.4}
        .rb .chip{font-size:12px;padding:3px 8px;border-radius:999px;border:1px dashed var(--divider-color);cursor:pointer;background:transparent;color:var(--secondary-text-color)}
      </style>`;
      this._gform = document.createElement("ha-form");
      this._gform.computeLabel = (s) => this._label(s.name);
      this._gform.computeHelper = (s) => this._helper(s.name);
      this._gform.addEventListener("value-changed", (e) => {
        e.stopPropagation();
        const v = this._clean(e.detail.value);
        const imgChanged = v.image !== this._config.image;
        this._config = { ...v, items: this._config.items, ...(this._config.room_names ? { room_names: this._config.room_names } : {}), ...(this._config.rooms ? { rooms: this._config.rooms } : {}), ...(this._config.walls ? { walls: this._config.walls } : {}), ...(this._config.openings ? { openings: this._config.openings } : {}), ...(this._config.ops ? { ops: this._config.ops } : {}) };
        this._fire();
        if (imgChanged) this._loadPlan();
      });
      const h1 = document.createElement("div");
      h1.className = "h";
      h1.innerHTML = `<ha-icon icon="mdi:floor-plan"></ha-icon>${this._L("Grundriss & Platzierung", "Floor plan & placement")}`;
      const hint = document.createElement("div");
      hint.className = "hint";
      hint.textContent = this._L(
        "„Element setzen“ und dann auf den Grundriss tippen. Punkte lassen sich verschieben; ein Tipp auf einen Punkt öffnet seine Einstellungen. Der Raum wird automatisch erkannt.",
        "Use “Place item”, then tap the plan. Drag dots to move them; tap a dot to open its settings. The room is detected automatically.");
      this._tb = document.createElement("div");
      this._tb.className = "tb";
      this._pe = document.createElement("div");
      this._pe.className = "pe";
      this._pe.innerHTML = `<div class="sv"></div><svg class="ov" viewBox="0 0 100 100" preserveAspectRatio="none"></svg><div class="dots"></div><div class="hdl"></div><div class="msg"></div>`;
      this._rb = document.createElement("div");
      this._rb.className = "rb";
      this._toast = document.createElement("div");
      this._toast.className = "toast";
      const h2 = document.createElement("div");
      h2.className = "h";
      h2.innerHTML = `<ha-icon icon="mdi:devices"></ha-icon>${this._L("Elemente", "Items")}`;
      this._list = document.createElement("div");
      this._list.className = "items";
      const h3 = document.createElement("div");
      h3.className = "h";
      h3.innerHTML = `<ha-icon icon="mdi:rename-outline"></ha-icon>${this._L("Raumnamen", "Room names")}`;
      this._rform = document.createElement("ha-form");
      this._rform.addEventListener("value-changed", (e) => {
        e.stopPropagation();
        const rn = this._clean(e.detail.value);
        this._config = { ...this._config, room_names: rn };
        if (!Object.keys(rn).length) delete this._config.room_names;
        this._fire();
      });
      this._ver = document.createElement("div");
      this._ver.className = "ver";
      this._ver.textContent = `Heimdall Floorplan Card v${HEIMDALL_VERSION}`;
      this._root.append(this._gform, h1, hint, this._tb, this._rb, this._pe, this._toast, h2, this._list, h3, this._rform, this._ver);
      this.appendChild(this._root);
      this._panels = [];
      this._open = this._open || new Set();
      this._buildToolbar();
      this._bindPlan();
      this._loadPlan();
    }
    this._gform.hass = this._hass;
    this._gform.data = (({ items, room_names, rooms, walls, openings, ops, ...g }) => g)(this._config);
    this._gform.schema = this._globalSchema();
    this._rform.hass = this._hass;
    this._rform.data = this._config.room_names || {};
    this._rform.schema = (this._rooms || []).map((r) => ({ name: r.id, selector: { text: {} } }));
    this._rform.computeLabel = (s) => (this._rooms || []).find((r) => r.id === s.name)?.orig || s.name;
    if (this._rebuild || this._panels.length !== this._config.items.length) this._buildPanels();
    this._config.items.forEach((it, i) => {
      const p = this._panels[i];
      if (!p) return;
      const st = this._hass.states[it.entity];
      const room = it.room || this._roomAt(it.x, it.y);
      const rn = room ? this._roomName(room) : "";
      p.panel.header = `${it.name || st?.attributes?.friendly_name || it.entity || this._L("Neues Element", "New item")}${rn ? `  ·  ${rn}` : ""}`;
      p.icon.setAttribute("icon", it.icon || st?.attributes?.icon || this._iconFor(it.entity));
      p.form.hass = this._hass;
      p.form.data = it;
      p.form.schema = this._itemSchema();
    });
    this._drawDots();
    this._drawRoomUI();
  }

  _label(n) {
    const L = {
      title: ["Titel", "Title"], image: ["Grundriss (SVG)", "Floor plan (SVG)"], theme: ["Farbschema", "Colour scheme"],
      show_header: ["Kopfzeile mit Übersicht", "Header with summary"], show_room_names: ["Raumnamen anzeigen", "Show room names"],
      room_glow: ["Räume leuchten bei Licht an", "Rooms glow when lights are on"], icon_size: ["Symbolgröße (px)", "Icon size (px)"],
      room_tap: ["Tipp auf einen Raum", "Tap on a room"],
      entity: ["Entität", "Entity"], name: ["Name (optional)", "Name (optional)"], icon: ["Symbol (optional)", "Icon (optional)"],
      display: ["Anzeige", "Display"], tap_action: ["Tippen", "Tap"], room: ["Raum", "Room"], x: ["X (%)", "X (%)"], y: ["Y (%)", "Y (%)"],
      room_light: ["Zählt als Raumlicht (Schalter)", "Counts as room light (switch)"],
    }[n];
    return L ? L[this._de() ? 0 : 1] : n;
  }
  _helper(n) {
    if (n === "image") return this._L("SVG-Datei in /config/www/ ablegen, Pfad dann /local/…, z. B. /local/heimdall/eg.svg", "Put the SVG into /config/www/, path is then /local/…, e.g. /local/heimdall/eg.svg");
    return undefined;
  }
  _globalSchema() {
    const de = this._de();
    return [
      { name: "title", selector: { text: {} } },
      { name: "image", selector: { text: {} } },
      { type: "grid", name: "", schema: [
        { name: "theme", selector: { select: { mode: "dropdown", options: HEIMDALL_THEME_OPTS.map(([value, d, e]) => ({ value, label: de ? d : e })) } } },
        { name: "icon_size", selector: { number: { min: 20, max: 60, step: 2, mode: "slider" } } },
      ] },
      { type: "grid", name: "", schema: [
        { name: "show_header", selector: { boolean: {} } },
        { name: "show_room_names", selector: { boolean: {} } },
        { name: "room_glow", selector: { boolean: {} } },
        { name: "room_tap", selector: { select: { mode: "dropdown", options: [
          { value: "none", label: de ? "Nichts" : "Nothing" }, { value: "lights", label: de ? "Raumlichter schalten" : "Toggle room lights" }] } } },
      ] },
    ];
  }
  _itemSchema() {
    const de = this._de();
    const rooms = [{ value: "", label: de ? "Automatisch" : "Automatic" }, ...(this._rooms || []).map((r) => ({ value: r.id, label: this._roomName(r.id) }))];
    return [
      { name: "entity", selector: { entity: {} } },
      { type: "grid", name: "", schema: [
        { name: "name", selector: { text: {} } },
        { name: "icon", selector: { icon: {} } },
        { name: "display", selector: { select: { mode: "dropdown", options: [
          { value: "auto", label: de ? "Automatisch" : "Automatic" }, { value: "icon", label: de ? "Nur Symbol" : "Icon only" },
          { value: "icon_value", label: de ? "Symbol + Wert" : "Icon + value" }, { value: "value", label: de ? "Nur Wert" : "Value only" },
          { value: "name", label: de ? "Symbol + Name" : "Icon + name" }] } } },
        { name: "tap_action", selector: { select: { mode: "dropdown", options: [
          { value: "auto", label: de ? "Automatisch" : "Automatic" }, { value: "toggle", label: de ? "Schalten" : "Toggle" },
          { value: "more-info", label: de ? "Details" : "More info" }, { value: "none", label: de ? "Nichts" : "Nothing" }] } } },
        { name: "room", selector: { select: { mode: "dropdown", options: rooms } } },
        { name: "room_light", selector: { boolean: {} } },
        { name: "x", selector: { number: { min: 0, max: 100, step: 0.1, mode: "box" } } },
        { name: "y", selector: { number: { min: 0, max: 100, step: 0.1, mode: "box" } } },
      ] },
    ];
  }
  _roomName(id) {
    const r = (this._rooms || []).find((q) => q.id === id);
    return this._config.room_names?.[id] || r?.orig || id;
  }
  _iconFor(id) { return id ? HeimdallFloorplanCard.prototype._fallbackIcon.call(null, id, this._hass?.states[id]) : "mdi:map-marker"; }

  _buildToolbar() {
    const mk = (icon, de, en, cls, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      if (cls) b.className = cls;
      b.innerHTML = `<ha-icon icon="${icon}"></ha-icon>${this._L(de, en)}`;
      b.addEventListener("click", fn);
      this._tb.appendChild(b);
      return b;
    };
    this._addBtn = mk("mdi:map-marker-plus", "Element setzen", "Place item", "pri", () => {
      this._adding = !this._adding;
      this._addBtn.classList.toggle("on", this._adding);
      this._pe.classList.toggle("adding", this._adding);
    });
    mk("mdi:home-import-outline", "Aus HA-Bereichen füllen", "Fill from HA areas", "", () => this._autoFill());
    this._opsBtn = mk("mdi:door", "Türen & Fenster", "Doors & windows", "", () => {
      this._opsMode = !this._opsMode;
      this._cut = null; this._drawing = null; this._opSel = null;
      if (this._opsMode) { this._roomMode = false; this._roomBtn.classList.remove("on"); }
      if (this._opsMode && this._adding) { this._adding = false; this._addBtn.classList.remove("on"); this._pe.classList.remove("adding"); }
      this._opsBtn.classList.toggle("on", this._opsMode);
      this._addBtn.disabled = this._opsMode || this._roomMode;
      this._drawDots();
      this._drawRoomUI();
    });
    this._roomBtn = mk("mdi:vector-polygon", "Raumgrenzen bearbeiten", "Edit room borders", "", () => {
      this._roomMode = !this._roomMode;
      if (this._roomMode) { this._opsMode = false; this._opsBtn.classList.remove("on"); }
      this._drawing = null;
      this._vSel = null;
      if (this._roomMode && this._adding) { this._adding = false; this._addBtn.classList.remove("on"); this._pe.classList.remove("adding"); }
      this._roomBtn.classList.toggle("on", this._roomMode);
      this._addBtn.disabled = this._roomMode || this._opsMode;
      this._drawDots();
      this._drawRoomUI();
    });
  }

  async _loadPlan() {
    const url = this._config?.image;
    this._loadedUrl = url;
    const sv = this._pe.querySelector(".sv"), msg = this._pe.querySelector(".msg");
    sv.innerHTML = "";
    this._svg = null;
    this._rooms = [];
    if (!url) { msg.textContent = this._L("Erst oben den Grundriss-Pfad eintragen.", "Enter the floor plan path above first."); return; }
    msg.textContent = "…";
    try {
      const svg = hdParseSvg(await hdLoadSvg(url));
      if (this._loadedUrl !== url) return;
      sv.appendChild(svg);
      this._origRooms = new Set([...svg.querySelectorAll("path[data-room]")].map((p) => p.getAttribute("data-room")));
      this._origNames = Object.fromEntries([...svg.querySelectorAll("path[data-room]")].map((p) => [p.getAttribute("data-room"), p.getAttribute("data-name") || p.getAttribute("data-room")]));
      hdApplyRooms(svg, this._config);
      this._svg = svg;
      const vb = svg.viewBox.baseVal;
      if (vb?.width) this._pe.style.aspectRatio = `${vb.width} / ${vb.height}`;
      this._indexRooms();
      msg.textContent = "";
      this._rebuild = true;
      this._render();
    } catch (e) {
      msg.textContent = `${this._L("Grundriss nicht gefunden", "Floor plan not found")}: ${url}`;
    }
  }
  _roomAt(x, y) { return hdRoomAt(this._svg, this._rooms, x, y); }

  _pct(e) {
    const r = this._pe.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }

  _bindPlan() {
    this._pe.addEventListener("pointermove", (e) => { if (this._cut) this._preview(e); });
    this._pe.addEventListener("click", (e) => {
      if (this._opsMode) return this._opsClick(e);
      if (this._roomMode) return this._roomClick(e);
      if (!this._adding || e.target.closest(".dot")) return;
      const { x, y } = this._pct(e);
      const items = [...this._config.items, { entity: "", x, y }];
      this._adding = false;
      this._addBtn.classList.remove("on");
      this._pe.classList.remove("adding");
      this._sel = items.length - 1;
      this._open = new Set([this._sel]);
      this._setItems(items);
      this._flash(this._L("Element gesetzt – jetzt unten die Entität wählen.", "Item placed – now pick the entity below."));
    });
  }

  _drawDots() {
    const box = this._pe.querySelector(".dots");
    box.innerHTML = "";
    this._rooms.forEach((r) => r.el.classList.remove("hl"));
    this._config.items.forEach((it, i) => {
      const d = document.createElement("div");
      d.className = `dot${i === this._sel ? " sel" : ""}${it.entity ? "" : " noent"}`;
      d.style.left = `${Number(it.x ?? 50)}%`;
      d.style.top = `${Number(it.y ?? 50)}%`;
      const st = this._hass.states[it.entity];
      d.title = it.name || st?.attributes?.friendly_name || it.entity || "?";
      d.innerHTML = `<ha-icon icon="${hdEsc(it.icon || st?.attributes?.icon || this._iconFor(it.entity))}"></ha-icon>`;
      let start = null, moved = false;
      d.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        start = { cx: e.clientX, cy: e.clientY };
        moved = false;
        d.setPointerCapture(e.pointerId);
      });
      d.addEventListener("pointermove", (e) => {
        if (!start) return;
        if (!moved && Math.hypot(e.clientX - start.cx, e.clientY - start.cy) < 4) return;
        moved = true;
        d.classList.add("drag");
        const p = this._pct(e);
        d.style.left = `${p.x}%`;
        d.style.top = `${p.y}%`;
        const room = this._roomAt(p.x, p.y);
        this._rooms.forEach((r) => r.el.classList.toggle("hl", r.id === room));
      });
      d.addEventListener("pointerup", (e) => {
        if (!start) return;
        start = null;
        d.classList.remove("drag");
        if (moved) {
          const p = this._pct(e);
          const items = this._config.items.slice();
          const n = { ...items[i], x: p.x, y: p.y };
          if (n.room && n.room !== this._roomAt(p.x, p.y)) delete n.room; /* re-detect */
          items[i] = n;
          this._sel = i;
          this._setItems(items, false);
        } else {
          this._sel = i;
          this._open = new Set([i]);
          this._rebuild = true;
          this._render();
          this._panels[i]?.panel.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
        }
      });
      box.appendChild(d);
    });
    if (this._sel != null) {
      const it = this._config.items[this._sel];
      const room = it && (it.room || this._roomAt(it.x, it.y));
      this._rooms.forEach((r) => r.el.classList.toggle("hl", r.id === room));
    }
  }

  _indexRooms() {
    this._rooms = [...this._svg.querySelectorAll("path[data-room]")].map((p) => {
      const id = p.getAttribute("data-room");
      return { id, el: p, orig: this._origNames?.[id] || this._config.rooms?.[id]?.name || id };
    });
  }

  /* ---------- room border editor ---------- */
  _setRooms(rooms, reload) {
    const r = { ...rooms };
    for (const k of Object.keys(r)) if (!r[k] || !Object.keys(r[k]).length) delete r[k];
    this._config = { ...this._config, rooms: r };
    if (!Object.keys(r).length) delete this._config.rooms;
    this._fire();
    if (reload) { this._loadPlan(); return; }
    hdApplyRooms(this._svg, this._config);
    this._indexRooms();
    this._drawRoomUI();
  }
  _roomPts(id) {
    const o = this._config.rooms?.[id];
    if (o?.points?.length >= 3) return o.points.map((p) => [...p]);
    const r = this._rooms.find((q) => q.id === id);
    return r ? hdRoomPts(r.el, this._svg.viewBox.baseVal) : [];
  }
  /* ---------- snapping for two-point tools and wall editing ---------- */
  _snap(p, from, skipWall) {
    let x = p.x, y = p.y, snapped = false;
    /* endpoints of walls / openings */
    const cands = [];
    (this._config.walls || []).forEach((w, i) => { if (i !== skipWall) cands.push([w[0], w[1]], [w[2], w[3]]); });
    (this._config.openings || []).forEach((o) => cands.push([o.x1, o.y1], [o.x2, o.y2]));
    let best = null, bd = 1.3;
    for (const c of cands) { const d = Math.hypot(c[0] - x, c[1] - y); if (d < bd) { bd = d; best = c; } }
    if (best) return { x: best[0], y: best[1], snapped: true };
    if (from && this._straight !== false) {
      const vb = this._svg?.viewBox.baseVal, k = vb ? vb.height / vb.width : 1;
      const dx = x - from[0], dy = (y - from[1]) * k;
      const ang = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
      if (ang < 12 || ang > 168) { y = from[1]; snapped = true; }
      else if (Math.abs(ang - 90) < 12) { x = from[0]; snapped = true; }
    }
    return { x: hdR1(x), y: hdR1(y), snapped };
  }
  /* ---------- wall model: wall faces as segments in "metric %" (x in % of width, y scaled to the same unit) ---------- */
  _wallModel() {
    if (!this._svg) return null;
    const key = JSON.stringify(this._config.walls || []);
    if (this._wm && this._wm.svg === this._svg && this._wm.key === key) return this._wm;
    const vb = this._svg.viewBox.baseVal, k = vb.height / vb.width;
    const toM = (x, y) => [((x - vb.x) / vb.width) * 100, ((y - vb.y) / vb.height) * 100 * k];
    const segs = [];
    const addPath = (d) => {
      if (!d || !/^[\sMLZ0-9.,eE+-]+$/.test(d)) return;
      d.split("M").filter((t) => t.trim()).forEach((sub) => {
        const closed = /Z/.test(sub);
        const nums = sub.replace(/[LZ]/g, " ").trim().split(/[\s,]+/).map(Number).filter((n) => isFinite(n));
        const pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push(toM(nums[i], nums[i + 1]));
        const n = pts.length;
        for (let i = 0; i < (closed ? n : n - 1); i++) {
          const a = pts[i], b = pts[(i + 1) % n];
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 1.5) segs.push({ a, b });
        }
      });
    };
    this._svg.querySelectorAll(".hd-wall,.hd-wl").forEach((el) => addPath(el.getAttribute("d")));
    const sc = parseFloat(this._svg.getAttribute("data-scale")) || vb.width / 10;
    (this._config.walls || []).forEach((w) => {
      const t = Number(w[4]) > 0 ? Number(w[4]) : (vb.width * 0.012) / sc;
      segs.push({ a: [w[0], w[1] * k], b: [w[2], w[3] * k], center: true, t: ((t * sc) / vb.width) * 100 });
    });
    this._wm = { svg: this._svg, key, segs, k };
    return this._wm;
  }
  /** nearest wall: centre point (in %), direction (metric unit vector) and wall thickness (% of width) */
  _wallAt(p, maxDist = 3.5) {
    const wm = this._wallModel();
    if (!wm || this._wallSnap === false) return null;
    const P = [p.x, p.y * wm.k];
    const proj = (sg, q) => {
      const dx = sg.b[0] - sg.a[0], dy = sg.b[1] - sg.a[1], l = Math.hypot(dx, dy), u = [dx / l, dy / l];
      const t = (q[0] - sg.a[0]) * u[0] + (q[1] - sg.a[1]) * u[1];
      const f = [sg.a[0] + u[0] * t, sg.a[1] + u[1] * t];
      return { u, t, l, f, d: Math.hypot(q[0] - f[0], q[1] - f[1]) };
    };
    let best = null;
    for (const sg of wm.segs) {
      const r = proj(sg, P);
      if (r.t < -0.5 || r.t > r.l + 0.5) continue;
      if (r.d < maxDist && (!best || r.d < best.r.d)) best = { sg, r };
    }
    if (!best) return null;
    let { u, f } = best.r, thick = 3;
    if (best.sg.center) thick = best.sg.t;
    else {
      /* partner face: parallel segment on the other side of the wall */
      let pb = null;
      for (const sg of wm.segs) {
        if (sg === best.sg || sg.center) continue;
        const dx = sg.b[0] - sg.a[0], dy = sg.b[1] - sg.a[1], l = Math.hypot(dx, dy);
        if (Math.abs((dx / l) * u[1] - (dy / l) * u[0]) > 0.05) continue;
        const r = proj(sg, f);
        if (r.t < -0.3 || r.t > r.l + 0.3 || r.d < 0.5 || r.d > 5.5) continue;
        if (!pb || r.d < pb.d) pb = r;
      }
      if (pb) { thick = pb.d; f = [(f[0] + pb.f[0]) / 2, (f[1] + pb.f[1]) / 2]; }
    }
    return { x: f[0], y: f[1] / wm.k, u, k: wm.k, thick };
  }
  _isOpening(mode) { return mode === "door" || mode === "window" || mode === "gap"; }
  /** candidate point for a two-point tool (with wall / straight snapping) */
  _cutCand(raw) {
    const c = this._cut, pts = c.pts;
    if (this._isOpening(c.mode)) {
      if (!pts.length) {
        const w = this._wallAt(raw);
        return w ? { x: hdR1(w.x), y: hdR1(w.y), snapped: true, ws: w } : { x: raw.x, y: raw.y, snapped: false };
      }
      if (c.ws) {
        const k = c.ws.k, a = pts[0], u = c.ws.u;
        const t = (raw.x - a[0]) * u[0] + (raw.y - a[1]) * k * u[1];
        return { x: hdR1(a[0] + u[0] * t), y: hdR1(a[1] + (u[1] * t) / k), snapped: true };
      }
    }
    return this._snap(raw, pts.length ? pts[0] : null);
  }
  _cutPoint(e) {
    const q = this._cutCand(this._pct(e));
    if (q.ws) this._cut.ws = q.ws;
    return [q.x, q.y];
  }
  _preview(e) {
    if (!this._cut || this._cut.pts.length !== 1) { this._pe.querySelector(".ov line.prev")?.remove(); return; }
    const ov = this._pe.querySelector(".ov");
    let l = ov.querySelector("line.prev");
    if (!l) { l = document.createElementNS(HD_NS, "line"); l.setAttribute("class", "prev"); ov.appendChild(l); }
    const a = this._cut.pts[0], q = this._cutCand(this._pct(e));
    l.setAttribute("x1", a[0]); l.setAttribute("y1", a[1]); l.setAttribute("x2", q.x); l.setAttribute("y2", q.y);
    l.classList.toggle("snap", q.snapped);
  }

  _roomClick(e) {
    if (e.target.closest(".vx,.mid")) return;
    const p = this._pct(e);
    if (this._cut) {
      this._cut.pts.push(this._cutPoint(e));
      if (this._cut.pts.length === 2) return this._finishCut();
      return this._drawRoomUI();
    }
    if (this._drawing) {
      this._drawing.push([p.x, p.y]);
      this._drawRoomUI();
      return;
    }
    /* walls first: tap near a user wall selects it */
    const vb = this._svg?.viewBox.baseVal, k = vb ? vb.height / vb.width : 1;
    let wBest = null, wd = 1.6;
    (this._config.walls || []).forEach((w, i) => {
      const ax = w[0], ay = w[1] * k, bx = w[2], by = w[3] * k, px = p.x, py = p.y * k;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
      const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
      if (d < wd) { wd = d; wBest = i; }
    });
    if (wBest != null) {
      this._wSel = wBest;
      this._roomSel = null;
      this._vSel = null;
      return this._drawRoomUI();
    }
    const id = this._roomAt(p.x, p.y);
    this._roomSel = id;
    this._wSel = null;
    this._vSel = null;
    this._drawRoomUI();
  }

  /* ---------- doors & windows editor ---------- */
  _setOps(ops) {
    const o = { ...ops };
    for (const k of Object.keys(o)) if (!o[k] || !Object.keys(o[k]).length) delete o[k];
    this._config = { ...this._config, ops: o };
    if (!Object.keys(o).length) delete this._config.ops;
    this._fire();
    if (this._svg) hdApplyRooms(this._svg, this._config);
    this._drawRoomUI();
  }
  _setUserOps(arr) {
    this._config = { ...this._config, openings: arr };
    if (!arr.length) delete this._config.openings;
    this._fire();
    if (this._svg) hdApplyRooms(this._svg, this._config);
    this._drawRoomUI();
  }
  _opsClick(e) {
    if (e.target.closest(".op")) return;
    if (this._cut) {
      this._cut.pts.push(this._cutPoint(e));
      if (this._cut.pts.length === 2) {
        const n = (this._config.openings || []).length;
        this._finishCut();
        if ((this._config.openings || []).length > n) this._opSel = `u${n}`;
        return this._drawRoomUI();
      }
      return this._drawRoomUI();
    }
    this._opSel = null;
    this._drawRoomUI();
  }
  /** original orientation (deg, viewBox space) of a plan door/window */
  _opAngle(el) {
    const g = hdGapPts(el);
    if (g) {
      let best = 0, bl = 0;
      for (let i = 0; i < g.length; i++) {
        const a = g[i], b = g[(i + 1) % g.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l > bl) { bl = l; best = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI; }
      }
      return best;
    }
    try { const b = el.getBBox(); return b.width >= b.height ? 0 : 90; } catch (e) { return 0; }
  }
  _drawOpsUI() {
    const ov = this._pe.querySelector(".ov"), hdl = this._pe.querySelector(".hdl");
    ov.innerHTML = ""; hdl.innerHTML = "";
    this._pe.classList.remove("rooms");
    this._pe.classList.add("ops");
    this._pe.classList.toggle("drawing", !!this._cut);
    this._rb.classList.add("show");
    this._rb.innerHTML = "";
    (this._rooms || []).forEach((r) => r.el.classList.remove("hl"));
    if (!this._svg) return;
    const de = this._de(), L = (a, b) => (de ? a : b);
    const all = hdOpenings(this._svg, this._config), cur = this._config.ops || {}, user = (this._config.openings || []).slice();
    const sel = all.find((q) => q.id === this._opSel);
    const row = (cls) => { const d = document.createElement("div"); d.className = cls || "row"; this._rb.appendChild(d); return d; };
    const btn = (parent, icon, text, fn, cls, dis) => {
      const b = document.createElement("button"); b.type = "button"; if (cls) b.className = cls; b.disabled = !!dis;
      b.innerHTML = `<ha-icon icon="${icon}"></ha-icon>${text}`; b.addEventListener("click", fn); parent.appendChild(b); return b;
    };
    const rotUser = (i, deg) => {
      const o = user[i], cx = (o.x1 + o.x2) / 2, cy = (o.y1 + o.y2) / 2;
      /* rotate in metric space: % of width vs % of height differ */
      const vb = this._svg.viewBox.baseVal, k = vb.height / vb.width, r = (deg * Math.PI) / 180;
      const rp = (x, y) => { const dx = x - cx, dy = (y - cy) * k; return [hdR1(cx + dx * Math.cos(r) - dy * Math.sin(r)), hdR1(cy + (dx * Math.sin(r) + dy * Math.cos(r)) / k)]; };
      const [x1, y1] = rp(o.x1, o.y1), [x2, y2] = rp(o.x2, o.y2);
      user[i] = { ...o, x1, y1, x2, y2 };
      this._setUserOps(user);
    };
    if (this._cut) {
      const m = this._cut.mode;
      row("info").textContent = m === "door" ? L(`Tür: Anfang (Scharnier) und Ende der Öffnung an der Wand antippen (${this._cut.pts.length}/2).`, `Door: tap hinge and end of the opening on the wall (${this._cut.pts.length}/2).`)
        : m === "gap" ? L(`Wand entfernen: Anfang und Ende antippen (${this._cut.pts.length}/2).`, `Remove wall: tap start and end (${this._cut.pts.length}/2).`)
        : L(`Fenster: Anfang und Ende an der Wand antippen (${this._cut.pts.length}/2).`, `Window: tap start and end on the wall (${this._cut.pts.length}/2).`);
      { const r = row(); const st = document.createElement("label"); st.innerHTML = `<input type="checkbox" ${this._straight !== false ? "checked" : ""} style="flex:none;min-width:0">${L("gerade (0°/90°)", "straight (0°/90°)")}`; st.querySelector("input").addEventListener("change", (ev) => (this._straight = ev.target.checked)); r.appendChild(st); btn(r, "mdi:close", L("Abbrechen", "Cancel"), () => { this._cut = null; this._drawRoomUI(); }); }
    } else if (sel) {
      row("info").textContent = `${sel.kind === "door" ? L("Tür", "Door") : sel.kind === "gap" ? L("Entferntes Wandstück", "Removed wall piece") : L("Fenster", "Window")}${sel.orig ? "" : L(" (selbst gesetzt)", " (added)")} – ${L("Symbol ziehen zum Verschieben.", "drag the symbol to move it.")}`;
      const r1 = row();
      if (sel.orig) {
        const o = cur[sel.id] || {};
        const rot = (d) => this._setOps({ ...cur, [sel.id]: { ...o, a: ((((Number(o.a) || 0) + d) % 360) + 360) % 360 } });
        btn(r1, "mdi:rotate-left", "15°", () => rot(-15));
        btn(r1, "mdi:rotate-right", "15°", () => rot(15));
        btn(r1, "mdi:rotate-right-variant", "90°", () => rot(90));
        const r2 = row();
        btn(r2, sel.hidden ? "mdi:eye-outline" : "mdi:wall", sel.hidden ? L("Wieder einsetzen", "Restore") : L("Entfernen (zumauern)", "Remove (wall up)"), () => this._setOps({ ...cur, [sel.id]: { ...o, hidden: !sel.hidden } }), sel.hidden ? "" : "del");
        btn(r2, "mdi:restore", L("Original", "Reset"), () => { const n = { ...cur }; delete n[sel.id]; this._setOps(n); }, "", !cur[sel.id]);
      } else {
        const i = sel.idx, o = user[i];
        btn(r1, "mdi:rotate-left", "15°", () => rotUser(i, -15));
        btn(r1, "mdi:rotate-right", "15°", () => rotUser(i, 15));
        btn(r1, "mdi:rotate-right-variant", "90°", () => rotUser(i, 90));
        const r2 = row();
        if (o.type === "door") {
          btn(r2, "mdi:swap-vertical", L("Aufschlag umdrehen", "Flip swing"), () => { user[i] = { ...o, flip: !o.flip }; this._setUserOps(user); });
          btn(r2, "mdi:swap-horizontal", L("Anschlag wechseln", "Swap hinge"), () => { user[i] = { ...o, x1: o.x2, y1: o.y2, x2: o.x1, y2: o.y1, flip: !o.flip }; this._setUserOps(user); });
        }
        btn(r2, "mdi:delete-outline", o.type === "gap" ? L("Wand wiederherstellen", "Restore wall") : L("Löschen", "Delete"), () => { user.splice(i, 1); this._opSel = null; this._setUserOps(user); }, "del");
      }
      btn(row(), "mdi:close", L("Auswahl aufheben", "Deselect"), () => { this._opSel = null; this._drawRoomUI(); });
    } else {
      row("info").textContent = L("Tür oder Fenster antippen zum Drehen/Entfernen, Symbol ziehen zum Verschieben – oder neu setzen.", "Tap a door or window to rotate/remove it, drag its symbol to move it – or add a new one.");
    }
    if (!this._cut) {
      const r3 = row();
      btn(r3, "mdi:door", L("Tür setzen", "Add door"), () => { this._cut = { mode: "door", pts: [] }; this._opSel = null; this._drawRoomUI(); }, "pri");
      { const ws = document.createElement("label"); ws.innerHTML = `<input type="checkbox" ${this._wallSnap !== false ? "checked" : ""} style="flex:none;min-width:0">${L("an Wand ausrichten", "snap into walls")}`; ws.querySelector("input").addEventListener("change", (ev) => (this._wallSnap = ev.target.checked)); r3.appendChild(ws); }
      btn(r3, "mdi:window-closed-variant", L("Fenster setzen", "Add window"), () => { this._cut = { mode: "window", pts: [] }; this._opSel = null; this._drawRoomUI(); }, "pri");
      btn(r3, "mdi:eraser", L("Wand entfernen", "Remove wall"), () => { this._cut = { mode: "gap", pts: [] }; this._opSel = null; this._drawRoomUI(); });
    }
    /* line of the selected user opening */
    if (sel && !sel.orig) {
      const o = user[sel.idx], l = document.createElementNS(HD_NS, "line");
      l.setAttribute("class", "cut");
      l.setAttribute("x1", o.x1); l.setAttribute("y1", o.y1); l.setAttribute("x2", o.x2); l.setAttribute("y2", o.y2);
      ov.appendChild(l);
    }
    if (this._cut) {
      this._cut.pts.forEach((p) => { const v = document.createElement("div"); v.className = "vx sel"; v.style.left = `${p[0]}%`; v.style.top = `${p[1]}%`; hdl.appendChild(v); });
      return;
    }
    all.forEach((q) => {
      const h = document.createElement("div");
      h.className = `op${q.orig ? "" : " new"}${q.hidden ? " hid" : ""}${q.id === this._opSel ? " sel" : ""}`;
      h.style.left = `${q.x}%`; h.style.top = `${q.y}%`;
      h.innerHTML = `<ha-icon icon="${q.kind === "door" ? "mdi:door" : q.kind === "gap" ? "mdi:eraser" : "mdi:window-closed-variant"}"></ha-icon>`;
      let on = false, moved = false, start = null;
      h.addEventListener("pointerdown", (e) => { e.stopPropagation(); on = true; moved = false; start = this._pct(e); h.setPointerCapture(e.pointerId); });
      h.addEventListener("pointermove", (e) => {
        if (!on) return;
        const p = this._pct(e);
        if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < 0.6) return;
        moved = true;
        h.style.left = `${p.x}%`; h.style.top = `${p.y}%`;
      });
      h.addEventListener("pointerup", (e) => {
        e.stopPropagation();
        if (!on) return;
        on = false;
        this._opSel = q.id;
        if (!moved) return this._drawRoomUI();
        const raw = this._pct(e), w = this._wallAt(raw);
        const p = w ? { x: w.x, y: w.y } : raw, dx = p.x - q.x, dy = p.y - q.y;
        const wallDeg = w ? (Math.atan2(w.u[1], w.u[0]) * 180) / Math.PI : null;
        const norm = (a) => { let v = ((a % 180) + 180) % 180; if (v > 90) v -= 180; return v; };
        if (q.orig) {
          const o = cur[q.id] || {}, n = { ...o, dx: hdR1((o.dx || 0) + dx), dy: hdR1((o.dy || 0) + dy) };
          if (w) {
            const el = [...this._svg.querySelectorAll("[data-op]")].find((x) => x.getAttribute("data-op") === q.id);
            const base = el ? this._opAngle(el) : 0;
            n.a = Math.round(norm(wallDeg - base) * 10) / 10;
            if (!n.a) delete n.a;
          }
          this._setOps({ ...cur, [q.id]: n });
        } else {
          const o = user[q.idx];
          if (w) {
            const k = w.k, L = Math.hypot(o.x2 - o.x1, (o.y2 - o.y1) * k) / 2;
            let u = w.u;
            if ((o.x2 - o.x1) * u[0] + (o.y2 - o.y1) * k * u[1] < 0) u = [-u[0], -u[1]];
            user[q.idx] = { ...o, x1: hdR1(p.x - u[0] * L), y1: hdR1(p.y - (u[1] * L) / k), x2: hdR1(p.x + u[0] * L), y2: hdR1(p.y + (u[1] * L) / k), t: hdR1(w.thick) };
          } else user[q.idx] = { ...o, x1: hdR1(o.x1 + dx), y1: hdR1(o.y1 + dy), x2: hdR1(o.x2 + dx), y2: hdR1(o.y2 + dy) };
          this._setUserOps(user);
        }
      });
      h.addEventListener("click", (e) => e.stopPropagation());
      hdl.appendChild(h);
    });
  }

  _drawRoomUI() {
    if (!this._pe) return;
    if (this._opsMode) return this._drawOpsUI();
    this._pe.classList.remove("ops");
    const ov = this._pe.querySelector(".ov"), hdl = this._pe.querySelector(".hdl");
    ov.innerHTML = "";
    hdl.innerHTML = "";
    this._pe.classList.toggle("rooms", !!this._roomMode);
    this._pe.classList.toggle("drawing", !!this._drawing);
    this._rb.classList.toggle("show", !!this._roomMode);
    if (!this._roomMode) return;
    (this._rooms || []).forEach((r) => r.el.classList.toggle("hl", r.id === this._roomSel));
    const de = this._de(), L = (a, b) => (de ? a : b);
    const rooms = this._config.rooms || {};
    const hidden = Object.entries(rooms).filter(([, o]) => o?.hidden).map(([id]) => id);
    const sel = this._roomSel && this._rooms.some((r) => r.id === this._roomSel) ? this._roomSel : null;

    /* toolbar */
    this._rb.innerHTML = "";
    const row = (cls) => { const d = document.createElement("div"); d.className = cls || "row"; this._rb.appendChild(d); return d; };
    const btn = (parent, icon, text, fn, cls, dis) => {
      const b = document.createElement("button"); b.type = "button"; if (cls) b.className = cls; b.disabled = !!dis;
      b.innerHTML = `<ha-icon icon="${icon}"></ha-icon>${text}`; b.addEventListener("click", fn); parent.appendChild(b); return b;
    };
    if (this._cut) {
      const c = this._cut;
      row("info").textContent = c.mode === "split"
        ? L(`Raum teilen: Linie quer durch den Raum ziehen – Anfang und Ende antippen (${c.pts.length}/2).`, `Split room: tap start and end of a line across the room (${c.pts.length}/2).`)
        : c.mode === "window" ? L(`Fenster setzen: Anfang und Ende auf der Wand antippen (${c.pts.length}/2).`, `Add window: tap start and end on the wall (${c.pts.length}/2).`)
        : c.mode === "gap" ? L(`Wand entfernen: Anfang und Ende des Wandstücks antippen (${c.pts.length}/2).`, `Remove wall: tap start and end of the wall piece (${c.pts.length}/2).`)
        : c.mode === "door" ? L(`Tür setzen: zuerst die Anschlagseite (Scharnier), dann das andere Ende antippen (${c.pts.length}/2).`, `Add door: tap the hinge side first, then the other end (${c.pts.length}/2).`)
        : L(`Wand ziehen: Anfang und Ende antippen (${c.pts.length}/2).`, `Draw wall: tap start and end (${c.pts.length}/2).`);
      const r = row();
      if (c.mode === "split") {
        const inp = document.createElement("input");
        inp.placeholder = L("Name des neuen Raums", "Name of the new room");
        inp.value = c.name || "";
        inp.addEventListener("input", () => (c.name = inp.value));
        r.appendChild(inp);
        const lab = document.createElement("label");
        lab.innerHTML = `<input type="checkbox" ${c.wall ? "checked" : ""} style="flex:none;min-width:0">${L("als Wand einzeichnen", "draw as wall")}`;
        lab.querySelector("input").addEventListener("change", (e) => (c.wall = e.target.checked));
        r.appendChild(lab);
      }
      { const st = document.createElement("label"); st.innerHTML = `<input type="checkbox" ${this._straight !== false ? "checked" : ""} style="flex:none;min-width:0">${L("gerade (0°/90°)", "straight (0°/90°)")}`; st.querySelector("input").addEventListener("change", (ev) => (this._straight = ev.target.checked)); r.appendChild(st); }
      if (c.mode === "wall") {
        const tk = document.createElement("label");
        tk.innerHTML = `<input type="checkbox" ${this._thick ? "checked" : ""} style="flex:none;min-width:0">${L("Außenwand (dick)", "outer wall (thick)")}`;
        tk.querySelector("input").addEventListener("change", (ev) => (this._thick = ev.target.checked));
        r.appendChild(tk);
      }
      btn(r, "mdi:close", L("Abbrechen", "Cancel"), () => { this._cut = null; this._drawRoomUI(); });
    } else if (this._drawing) {
      row("info").textContent = L(`Neuer Raum: Ecken der Reihe nach antippen (${this._drawing.length} gesetzt), dann „Fertig“.`, `New room: tap the corners in order (${this._drawing.length} set), then “Done”.`);
      const r = row();
      const inp = document.createElement("input");
      inp.placeholder = L("Name des Raums", "Room name");
      inp.value = this._drawName || "";
      inp.addEventListener("input", () => (this._drawName = inp.value));
      r.appendChild(inp);
      btn(r, "mdi:check", L("Fertig", "Done"), () => this._finishDraw(), "pri", this._drawing.length < 3);
      btn(r, "mdi:undo", L("Letzte Ecke", "Undo corner"), () => { this._drawing.pop(); this._drawRoomUI(); }, "", !this._drawing.length);
      btn(r, "mdi:close", L("Abbrechen", "Cancel"), () => { this._drawing = null; this._drawRoomUI(); });
    } else if (sel) {
      row("info").textContent = L("Ecken ziehen · „+“ auf einer Kante fügt eine Ecke ein · Ecke antippen und „Ecke löschen“.", "Drag corners · “+” on an edge adds a corner · tap a corner, then “Delete corner”.");
      const r1 = row();
      const inp = document.createElement("input");
      inp.value = this._config.room_names?.[sel] || rooms[sel]?.name || this._origNames?.[sel] || sel;
      inp.addEventListener("change", () => {
        const rn = { ...(this._config.room_names || {}) };
        if (inp.value.trim()) rn[sel] = inp.value.trim(); else delete rn[sel];
        this._config = { ...this._config, room_names: rn };
        if (!Object.keys(rn).length) delete this._config.room_names;
        this._fire();
        hdApplyRooms(this._svg, this._config);
        this._render();
      });
      r1.appendChild(inp);
      const r2 = row();
      btn(r2, "mdi:vector-line", L("Raum teilen", "Split room"), () => { this._cut = { mode: "split", room: sel, pts: [], wall: true, name: "" }; this._vSel = null; this._drawRoomUI(); }, "pri");
      btn(r2, "mdi:vector-point-minus", L("Ecke löschen", "Delete corner"), () => {
        const pts = this._roomPts(sel);
        if (this._vSel == null || pts.length <= 3) return;
        pts.splice(this._vSel, 1);
        this._vSel = null;
        this._setRooms({ ...rooms, [sel]: { ...(rooms[sel] || {}), points: pts } });
      }, "", this._vSel == null);
      const isOrig = this._origRooms?.has(sel);
      btn(r2, "mdi:restore", L("Original", "Reset"), () => {
        const n = { ...rooms }; delete n[sel];
        this._setRooms(n, true);
      }, "", !isOrig || !rooms[sel]?.points);
      btn(r2, isOrig ? "mdi:eye-off-outline" : "mdi:delete-outline", isOrig ? L("Ausblenden", "Hide") : L("Löschen", "Delete"), () => {
        const n = { ...rooms };
        if (isOrig) n[sel] = { hidden: true }; else delete n[sel];
        this._roomSel = null;
        this._setRooms(n, true);
      }, "del");
      btn(r2, "mdi:close", L("Auswahl aufheben", "Deselect"), () => { this._roomSel = null; this._vSel = null; this._drawRoomUI(); });
    } else {
      row("info").textContent = L("Raum antippen, um seine Grenzen zu bearbeiten – oder einen neuen Raum zeichnen.", "Tap a room to edit its borders – or draw a new room.");
    }
    if (!this._drawing && !this._cut) {
      const r3 = row();
      btn(r3, "mdi:vector-polygon-variant", L("Neuen Raum zeichnen", "Draw new room"), () => { this._drawing = []; this._drawName = ""; this._roomSel = null; this._drawRoomUI(); }, "pri");
      btn(r3, "mdi:wall", L("Wand ziehen", "Draw wall"), () => { this._cut = { mode: "wall", pts: [] }; this._oSel = null; this._drawRoomUI(); });
      btn(r3, "mdi:eraser", L("Wand entfernen", "Remove wall"), () => { this._cut = { mode: "gap", pts: [] }; this._oSel = null; this._drawRoomUI(); });
      btn(r3, "mdi:window-closed-variant", L("Fenster setzen", "Add window"), () => { this._cut = { mode: "window", pts: [] }; this._oSel = null; this._drawRoomUI(); });
      btn(r3, "mdi:door", L("Tür setzen", "Add door"), () => { this._cut = { mode: "door", pts: [] }; this._oSel = null; this._drawRoomUI(); });
      const ops = this._config.openings || [];
      if (this._oSel != null && ops[this._oSel]) {
        const o = ops[this._oSel];
        const r4 = row();
        const info = document.createElement("span");
        info.className = "info";
        info.textContent = o.type === "door" ? L("Tür gewählt:", "Door selected:") : o.type === "gap" ? L("Entferntes Wandstück:", "Removed wall piece:") : L("Fenster gewählt:", "Window selected:");
        r4.appendChild(info);
        const setO = (n) => {
          const arr = ops.slice();
          if (n) arr[this._oSel] = n; else { arr.splice(this._oSel, 1); this._oSel = null; }
          this._config = { ...this._config, openings: arr };
          if (!arr.length) delete this._config.openings;
          this._fire();
          hdApplyRooms(this._svg, this._config);
          this._drawRoomUI();
        };
        if (o.type === "door") {
          btn(r4, "mdi:swap-vertical", L("Aufschlag umdrehen", "Flip swing"), () => setO({ ...o, flip: !o.flip }));
          btn(r4, "mdi:swap-horizontal", L("Anschlag wechseln", "Swap hinge"), () => setO({ ...o, x1: o.x2, y1: o.y2, x2: o.x1, y2: o.y1, flip: !o.flip }));
        }
        btn(r4, o.type === "gap" ? "mdi:wall" : "mdi:delete-outline", o.type === "gap" ? L("Wand wiederherstellen", "Restore wall") : L("Löschen", "Delete"), () => setO(null), "del");
      }
      if (this._wSel != null && (this._config.walls || [])[this._wSel]) {
        const wi = this._wSel, w0 = this._config.walls[wi];
        const r5 = row();
        const inf = document.createElement("span");
        inf.className = "info";
        inf.textContent = L("Wand gewählt – Enden oder Mitte ziehen:", "Wall selected – drag its ends or middle:");
        r5.appendChild(inf);
        btn(r5, "mdi:format-align-middle", L("Begradigen", "Straighten"), () => {
          const vb = this._svg.viewBox.baseVal, k = vb.height / vb.width, n = w0.slice();
          if (Math.abs(n[2] - n[0]) >= Math.abs((n[3] - n[1]) * k)) { const y = hdR1((n[1] + n[3]) / 2); n[1] = y; n[3] = y; }
          else { const x = hdR1((n[0] + n[2]) / 2); n[0] = x; n[2] = x; }
          this._setWall(wi, n);
        });
        const thick = Number(w0[4]) > 0.2;
        btn(r5, "mdi:wall", thick ? L("Außenwand", "Outer wall") : L("Innenwand", "Inner wall"), () => { const n = w0.slice(0, 4); if (!thick) n.push(0.3); this._setWall(wi, n); });
        btn(r5, "mdi:delete-outline", L("Wand löschen", "Delete wall"), () => { this._setWall(wi, null); }, "del");
      }
      hidden.forEach((id) => {
        const c = document.createElement("button");
        c.type = "button"; c.className = "chip";
        c.textContent = `${L("Einblenden", "Show")}: ${this._config.room_names?.[id] || this._origNames?.[id] || id}`;
        c.addEventListener("click", () => { const n = { ...rooms }; delete n[id]; this._setRooms(n, true); });
        r3.appendChild(c);
      });
    }

    /* overlay + handles */
    const NS = HD_NS;
    (this._config.walls || []).forEach((w, i) => {
      const l = document.createElementNS(NS, "line");
      l.setAttribute("class", `uw${i === this._wSel ? " sel" : ""}`);
      l.setAttribute("x1", w[0]); l.setAttribute("y1", w[1]); l.setAttribute("x2", w[2]); l.setAttribute("y2", w[3]);
      l.addEventListener("click", (e) => { if (this._cut || this._drawing) return; e.stopPropagation(); this._wSel = this._wSel === i ? null : i; this._oSel = null; this._drawRoomUI(); });
      ov.appendChild(l);
    });
    (this._config.openings || []).forEach((o, i) => {
      const l = document.createElementNS(NS, "line");
      l.setAttribute("class", `uw${i === this._oSel ? " sel" : ""}`);
      l.setAttribute("x1", o.x1); l.setAttribute("y1", o.y1); l.setAttribute("x2", o.x2); l.setAttribute("y2", o.y2);
      l.addEventListener("click", (e) => { if (this._cut || this._drawing) return; e.stopPropagation(); this._oSel = this._oSel === i ? null : i; this._wSel = null; this._drawRoomUI(); });
      ov.appendChild(l);
    });
    if (this._cut) {
      const c = this._cut;
      if (c.room) {
        const pts = this._roomPts(c.room);
        const poly = document.createElementNS(NS, "polygon");
        poly.setAttribute("points", pts.map((p) => p.join(",")).join(" "));
        ov.appendChild(poly);
      }
      c.pts.forEach((p) => { const v = document.createElement("div"); v.className = "vx sel"; v.style.left = `${p[0]}%`; v.style.top = `${p[1]}%`; hdl.appendChild(v); });
      return;
    }
    if (this._drawing) {
      if (this._drawing.length) {
        const pl = document.createElementNS(NS, "polyline");
        pl.setAttribute("points", this._drawing.map((p) => p.join(",")).join(" "));
        ov.appendChild(pl);
      }
      this._drawing.forEach((p) => { const v = document.createElement("div"); v.className = "vx"; v.style.left = `${p[0]}%`; v.style.top = `${p[1]}%`; hdl.appendChild(v); });
      return;
    }
    const wsel = this._wSel != null ? (this._config.walls || [])[this._wSel] : null;
    if (wsel) {
      const wi = this._wSel, live = wsel.slice();
      const ln = document.createElementNS(NS, "line");
      ln.setAttribute("class", "prev snap");
      const redraw = () => { ln.setAttribute("x1", live[0]); ln.setAttribute("y1", live[1]); ln.setAttribute("x2", live[2]); ln.setAttribute("y2", live[3]); };
      redraw();
      ov.appendChild(ln);
      const handle = (cls, txt, getPos, onMove) => {
        const h = document.createElement("div");
        h.className = cls; if (txt) h.textContent = txt;
        const place = () => { const [x, y] = getPos(); h.style.left = `${x}%`; h.style.top = `${y}%`; };
        place();
        let on = false, moved = false, start = null;
        h.addEventListener("pointerdown", (e) => { e.stopPropagation(); on = true; moved = false; start = this._pct(e); h.setPointerCapture(e.pointerId); });
        h.addEventListener("pointermove", (e) => {
          if (!on) return;
          const p = this._pct(e);
          if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < 0.4) return;
          moved = true;
          onMove(p, start);
          redraw();
          hdl.querySelectorAll(".wh").forEach((n) => n._place());
        });
        h.addEventListener("pointerup", (e) => { e.stopPropagation(); if (!on) return; on = false; if (moved) this._setWall(wi, live.map((v, k) => (k < 4 ? hdR1(v) : v))); });
        h.addEventListener("click", (e) => e.stopPropagation());
        h.classList.add("wh");
        h._place = place;
        hdl.appendChild(h);
      };
      handle("vx sel", "", () => [live[0], live[1]], (p) => { const q = this._snap(p, [live[2], live[3]], wi); live[0] = q.x; live[1] = q.y; });
      handle("vx sel", "", () => [live[2], live[3]], (p) => { const q = this._snap(p, [live[0], live[1]], wi); live[2] = q.x; live[3] = q.y; });
      const base = wsel.slice();
      handle("mid mv", "✥", () => [(live[0] + live[2]) / 2, (live[1] + live[3]) / 2], (p, st) => {
        const dx = p.x - st.x, dy = p.y - st.y;
        live[0] = base[0] + dx; live[1] = base[1] + dy; live[2] = base[2] + dx; live[3] = base[3] + dy;
      });
    }
    if (!sel) return;
    const pts = this._roomPts(sel);
    if (pts.length < 3) return;
    const poly = document.createElementNS(NS, "polygon");
    poly.setAttribute("points", pts.map((p) => p.join(",")).join(" "));
    ov.appendChild(poly);
    const live = pts.map((p) => [...p]);
    const redraw = () => poly.setAttribute("points", live.map((p) => p.join(",")).join(" "));
    const commit = () => this._setRooms({ ...(this._config.rooms || {}), [sel]: { ...((this._config.rooms || {})[sel] || {}), points: live.map(([x, y]) => [hdR1(x), hdR1(y)]) } });
    const dragHandle = (el, idx, startMoved) => {
      let on = false, moved = !!startMoved;
      const move = (e) => {
        if (!on) return;
        moved = true;
        const p = this._pct(e);
        live[idx] = [p.x, p.y];
        el.style.left = `${p.x}%`; el.style.top = `${p.y}%`;
        redraw();
      };
      el.addEventListener("pointerdown", (e) => { e.stopPropagation(); on = true; el.setPointerCapture(e.pointerId); });
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", (e) => {
        e.stopPropagation();
        if (!on) return;
        on = false;
        if (moved) commit();
        else { this._vSel = idx; this._drawRoomUI(); }
      });
      el.addEventListener("click", (e) => e.stopPropagation());
      return { start: (e) => { on = true; el.setPointerCapture(e.pointerId); } };
    };
    live.forEach((p, i) => {
      const v = document.createElement("div");
      v.className = `vx${i === this._vSel ? " sel" : ""}`;
      v.style.left = `${p[0]}%`; v.style.top = `${p[1]}%`;
      hdl.appendChild(v);
      dragHandle(v, i);
    });
    live.forEach((p, i) => {
      const q = live[(i + 1) % live.length];
      const m = document.createElement("div");
      m.className = "mid"; m.textContent = "+";
      m.style.left = `${(p[0] + q[0]) / 2}%`; m.style.top = `${(p[1] + q[1]) / 2}%`;
      m.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        /* insert a corner here and drag it right away */
        live.splice(i + 1, 0, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
        m.className = "vx sel"; m.textContent = "";
        redraw();
        const h = dragHandle(m, i + 1, true);
        h.start(e);
      });
      m.addEventListener("click", (e) => e.stopPropagation());
      hdl.appendChild(m);
    });
  }

  _setWall(i, w) {
    const walls = (this._config.walls || []).slice();
    if (w) walls[i] = w; else { walls.splice(i, 1); this._wSel = null; }
    this._config = { ...this._config, walls };
    if (!walls.length) delete this._config.walls;
    this._fire();
    hdApplyRooms(this._svg, this._config);
    this._drawRoomUI();
  }

  _finishCut() {
    const c = this._cut, [a, b] = c.pts;
    this._cut = null;
    const de = this._de();
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1) { this._flash(de ? "Linie zu kurz." : "Line too short."); return this._drawRoomUI(); }
    if (c.mode === "window" || c.mode === "door" || c.mode === "gap") {
      const ops = (this._config.openings || []).slice();
      ops.push({ type: c.mode, x1: hdR1(a[0]), y1: hdR1(a[1]), x2: hdR1(b[0]), y2: hdR1(b[1]), ...(c.ws ? { t: hdR1(c.ws.thick) } : {}) });
      this._config = { ...this._config, openings: ops };
      this._oSel = ops.length - 1;
      this._fire();
      hdApplyRooms(this._svg, this._config);
      this._flash(c.mode === "door" ? (de ? "Tür gesetzt – Aufschlag/Anschlag bei Bedarf umdrehen." : "Door added – flip swing/hinge if needed.")
        : c.mode === "gap" ? (de ? "Wandstück entfernt – Raumgrenzen ggf. zusammenführen (Ecken ziehen)." : "Wall piece removed – adjust room borders if needed.")
        : (de ? "Fenster gesetzt." : "Window added."));
      return this._drawRoomUI();
    }
    const walls = (this._config.walls || []).slice();
    if (c.mode === "wall" || c.wall) walls.push([hdR1(a[0]), hdR1(a[1]), hdR1(b[0]), hdR1(b[1]), ...(c.mode === "wall" && this._thick ? [0.3] : [])]);
    let rooms = { ...(this._config.rooms || {}) };
    if (c.mode === "split") {
      const pts = this._roomPts(c.room);
      const [p1, p2] = hdSplitPoly(pts, a, b);
      if (p1.length < 3 || p2.length < 3 || hdArea(p1) < 0.3 || hdArea(p2) < 0.3) {
        this._flash(de ? "Die Linie teilt den Raum nicht – bitte quer durch den Raum ziehen." : "The line does not split the room – draw it across the room.");
        return this._drawRoomUI();
      }
      /* bigger part keeps the room, the other becomes the new room */
      const [keep, other] = hdArea(p1) >= hdArea(p2) ? [p1, p2] : [p2, p1];
      const name = (c.name || "").trim() || (de ? "Neuer Raum" : "New room");
      const used = new Set([...(this._rooms || []).map((r) => r.id), ...Object.keys(rooms)]);
      const base = name.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "raum";
      let id = base, n = 2;
      while (used.has(id)) id = `${base}-${n++}`;
      rooms = { ...rooms, [c.room]: { ...(rooms[c.room] || {}), points: keep }, [id]: { name, points: other } };
      this._roomSel = id;
      this._flash(de ? `Raum geteilt – neuer Raum „${name}“.` : `Room split – new room “${name}”.`);
    }
    this._config = { ...this._config, walls };
    if (!walls.length) delete this._config.walls;
    this._setRooms(rooms);
  }

  _finishDraw() {
    const pts = (this._drawing || []).map(([x, y]) => [hdR1(x), hdR1(y)]);
    if (pts.length < 3) return;
    const name = (this._drawName || "").trim() || this._L("Neuer Raum", "New room");
    const used = new Set([...(this._rooms || []).map((r) => r.id), ...Object.keys(this._config.rooms || {})]);
    const base = name.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "raum";
    let id = base, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    this._drawing = null;
    this._roomSel = id;
    this._setRooms({ ...(this._config.rooms || {}), [id]: { name, points: pts } });
  }

  _buildPanels() {
    this._rebuild = false;
    this._list.innerHTML = "";
    this._panels = [];
    const de = this._de();
    this._config.items.forEach((it, i) => {
      const panel = document.createElement("ha-expansion-panel");
      panel.outlined = true;
      panel.expanded = this._open.has(i);
      panel.addEventListener("expanded-changed", (e) => {
        if (e.detail?.expanded) { this._open.add(i); this._sel = i; this._drawDots(); } else this._open.delete(i);
      });
      const icon = document.createElement("ha-icon");
      icon.slot = "icons";
      const bar = document.createElement("div");
      bar.className = "bar";
      const mk = (ic, txt, cls, fn) => {
        const b = document.createElement("button");
        b.type = "button";
        if (cls) b.className = cls;
        b.innerHTML = `<ha-icon icon="${ic}" style="--mdc-icon-size:18px"></ha-icon>${txt}`;
        b.addEventListener("click", fn);
        bar.appendChild(b);
      };
      mk("mdi:content-copy", de ? "Duplizieren" : "Duplicate", "", () => {
        const items = this._config.items.slice();
        items.splice(i + 1, 0, { ...items[i], x: Math.min(100, Number(items[i].x || 50) + 4), entity: items[i].entity });
        this._open = new Set([i + 1]);
        this._sel = i + 1;
        this._setItems(items);
      });
      mk("mdi:delete-outline", de ? "Entfernen" : "Remove", "del", () => {
        const items = this._config.items.slice();
        items.splice(i, 1);
        this._open = new Set([...this._open].filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)));
        this._sel = null;
        this._setItems(items);
      });
      const form = document.createElement("ha-form");
      form.computeLabel = (s) => this._label(s.name);
      form.addEventListener("value-changed", (e) => {
        e.stopPropagation();
        const items = this._config.items.slice();
        const v = this._clean(e.detail.value);
        if (v.display === "auto") delete v.display;
        if (v.tap_action === "auto") delete v.tap_action;
        if (v.room_light === false) delete v.room_light;
        items[i] = v;
        this._setItems(items, false);
      });
      panel.append(icon, form, bar);
      this._list.appendChild(panel);
      this._panels.push({ panel, form, icon });
    });
  }

  _flash(t) {
    this._toast.textContent = t;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => (this._toast.textContent = ""), 5000);
  }

  /** place entities of matching HA areas into the rooms of the plan */
  _autoFill() {
    const H = this._hass;
    if (!this._svg || !this._rooms.length) return this._flash(this._L("Kein Grundriss mit Räumen geladen.", "No floor plan with rooms loaded."));
    const areas = Object.values(H.areas || {});
    if (!areas.length) return this._flash(this._L("Keine HA-Bereiche gefunden.", "No HA areas found."));
    const ents = H.entities || {}, devs = H.devices || {};
    const wanted = (id) => {
      const d = hdDomain(id), st = H.states[id], e = ents[id];
      if (!st || e?.hidden || e?.entity_category) return false;
      const dc = st.attributes.device_class;
      if (["light", "cover", "climate", "media_player", "lock", "vacuum", "fan", "camera"].includes(d)) return true;
      if (d === "binary_sensor") return ["door", "window", "opening", "garage_door", "motion", "occupancy", "presence", "smoke", "moisture"].includes(dc);
      if (d === "sensor") return ["temperature", "humidity", "carbon_dioxide"].includes(dc);
      if (d === "switch") return !/(led|child|kindersich|lock|sperre)/i.test(id);
      return false;
    };
    const areaOf = (id) => ents[id]?.area_id || devs[ents[id]?.device_id]?.area_id;
    const have = new Set(this._config.items.map((i) => i.entity));
    const items = this._config.items.slice();
    let added = 0;
    const vb = this._svg.viewBox.baseVal;
    for (const r of this._rooms) {
      const rn = hdNorm(this._roomName(r.id)), ro = hdNorm(r.orig);
      const area = areas.find((a) => [rn, ro].includes(hdNorm(a.name)) || (a.aliases || []).some((al) => [rn, ro].includes(hdNorm(al))));
      if (!area) continue;
      const list = Object.keys(H.states).filter((id) => areaOf(id) === area.area_id && wanted(id) && !have.has(id));
      if (!list.length) continue;
      /* sort: lights, covers, climate, sensors, binary, rest – keeps it tidy */
      const order = ["light", "cover", "climate", "sensor", "binary_sensor"];
      list.sort((a, b) => ((order.indexOf(hdDomain(a)) + 9) % 9) - ((order.indexOf(hdDomain(b)) + 9) % 9));
      const pts = this._gridIn(r.el, vb, list.length, items);
      list.forEach((id, k) => {
        const p = pts[k];
        if (!p) return;
        items.push({ entity: id, x: p.x, y: p.y, room: r.id });
        have.add(id);
        added++;
      });
    }
    if (!added) return this._flash(this._L("Keine passenden Bereiche/Geräte gefunden – HA-Bereiche müssen wie die Räume heißen (z. B. „Küche“).", "No matching areas/devices – HA area names must match the room names (e.g. “Kitchen”)."));
    this._setItems(items);
    this._flash(this._L(`${added} Elemente platziert – Punkte nach Wunsch verschieben.`, `${added} items placed – drag them where you like.`));
  }

  /** free grid points inside a room path (in %) */
  _gridIn(el, vb, n, items) {
    const bb = el.getBBox();
    const step = Math.max(75, Math.min(bb.width, bb.height) / 4);
    const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
    const cand = [];
    for (let y = bb.y + step / 2; y < bb.y + bb.height; y += step) {
      for (let x = bb.x + step / 2; x < bb.x + bb.width; x += step) {
        let inside = false;
        try { inside = el.isPointInFill(new DOMPoint(x, y)); } catch (e) { /* ignore */ }
        if (inside) cand.push({ x, y, d: Math.hypot(x - cx, y - cy) });
      }
    }
    cand.sort((a, b) => a.d - b.d);
    const toPct = (p) => ({ x: Math.round(((p.x - vb.x) / vb.width) * 1000) / 10, y: Math.round(((p.y - vb.y) / vb.height) * 1000) / 10 });
    const taken = items.map((i) => ({ x: Number(i.x), y: Number(i.y) }));
    const out = [];
    const minPct = (step / vb.width) * 100 * 0.7;
    for (const c of cand) {
      const p = toPct(c);
      if (taken.some((t) => Math.hypot(t.x - p.x, t.y - p.y) < minPct)) continue;
      out.push(p);
      taken.push(p);
      if (out.length >= n) break;
    }
    while (out.length < n) out.push(toPct({ x: cx + (out.length % 3 - 1) * step * 0.6, y: cy + Math.floor(out.length / 3) * step * 0.6 }));
    return out;
  }
}

if (!customElements.get("heimdall-floorplan-card")) customElements.define("heimdall-floorplan-card", HeimdallFloorplanCard);
if (!customElements.get("heimdall-floorplan-card-editor")) customElements.define("heimdall-floorplan-card-editor", HeimdallFloorplanCardEditor);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "heimdall-floorplan-card")) {
  window.customCards.push({
    type: "heimdall-floorplan-card",
    name: "Heimdall Floorplan Card",
    description: "Interactive floor plan: place lights, shutters, sensors & devices on your own SVG plan – rooms glow when lights are on",
    preview: false,
    documentationURL: "https://github.com/muhkuh666/Heimdall-Floorplan-Card",
  });
}
console.info(`%c HEIMDALL-FLOORPLAN-CARD %c v${HEIMDALL_VERSION} `, "color:#0d2230;background:#ffc14d;font-weight:700", "color:#ffc14d;background:#0d2230");
