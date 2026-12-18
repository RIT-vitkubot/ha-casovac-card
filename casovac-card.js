/*
 * casovac-card – kompaktní dlaždice "Časovač" pro Home Assistant.
 * Klik otevře okno s otočnými koly (hodiny + minuty), kde se nastaví,
 * za jak dlouho se má entita (switch) zapnout nebo vypnout.
 *
 * Potřebuje helpery: timer.* (odpočet) a input_select.* s volbami
 * "zapnout"/"vypnout" (co se po doběhnutí udělá). Samotné přepnutí dělá
 * automatizace na událost timer.finished – časovač tak běží v HA,
 * ne v prohlížeči, a přežije zavření aplikace i restart HA.
 *
 * type: custom:casovac-card
 * entity: switch.xxx
 * timer: timer.xxx
 * action_entity: input_select.xxx
 * name: Časovač            (volitelné)
 * max_hours: 23            (volitelné)
 * subject: Zásuvka         (volitelné – "Zásuvka se vypne v …")
 * level_entity: input_select.xxx  (volitelné – na jaký stupeň zapnout;
 *                                   volby = stupně, např. "1".."4")
 * default_level: "1"       (volitelné – předvolený stupeň)
 * Entita je "zapnutá", když má stav "on" nebo číslo > 0 (např. stupeň ventilátoru).
 */
const ITEM_H = 44;      // výška jedné položky na kole (px)
const VISIBLE = 5;      // kolik položek je vidět (liché)
const REPEAT = 9;       // kolikrát se čísla opakují – "nekonečné" kolo

class CasovacWheel {
  constructor(count, label, pad = 2) {
    this.count = count;
    this.el = document.createElement("div");
    this.el.className = "wheel";
    this.el.innerHTML = `<div class="wheel-scroll"></div><div class="wheel-label">${label}</div>`;
    this.scroller = this.el.querySelector(".wheel-scroll");
    const half = Math.floor(VISIBLE / 2);
    const frag = document.createDocumentFragment();
    const spacer = () => { const s = document.createElement("div"); s.style.height = `${half * ITEM_H}px`; s.style.flex = "none"; return s; };
    frag.appendChild(spacer());
    this.items = [];
    for (let r = 0; r < REPEAT; r++) {
      for (let i = 0; i < count; i++) {
        const it = document.createElement("div");
        it.className = "wheel-item";
        it.textContent = String(i).padStart(pad, "0");
        it.dataset.idx = r * count + i;
        frag.appendChild(it);
        this.items.push(it);
      }
    }
    frag.appendChild(spacer());
    this.scroller.appendChild(frag);
    this._raf = null;
    this._settle = null;
    this.scroller.addEventListener("scroll", () => this._onScroll(), { passive: true });
    this.scroller.addEventListener("click", (e) => {
      const it = e.target.closest(".wheel-item");
      if (it) this.scroller.scrollTo({ top: Number(it.dataset.idx) * ITEM_H, behavior: "smooth" });
    });
    // kolečko myši: jeden "cvak" = jedna položka
    this.scroller.addEventListener("wheel", (e) => {
      e.preventDefault();
      const cur = Math.round(this.scroller.scrollTop / ITEM_H);
      const step = Math.sign(e.deltaY) || 0;
      this.scroller.scrollTo({ top: (cur + step) * ITEM_H, behavior: "smooth" });
    }, { passive: false });
    this.onChange = null;
  }
  get value() {
    const idx = Math.round(this.scroller.scrollTop / ITEM_H);
    return ((idx % this.count) + this.count) % this.count;
  }
  set value(v) {
    const mid = Math.floor(REPEAT / 2) * this.count;
    this.scroller.scrollTop = (mid + v) * ITEM_H;
    this._render();
  }
  _onScroll() {
    if (!this._raf) this._raf = requestAnimationFrame(() => { this._raf = null; this._render(); });
    clearTimeout(this._settle);
    this._settle = setTimeout(() => this._recenter(), 180);
  }
  _recenter() {
    // po dotočení skoč zpět do prostřední kopie, aby kolo nikdy nedošlo na konec
    const v = this.value;
    const idx = Math.round(this.scroller.scrollTop / ITEM_H);
    const copy = Math.floor(idx / this.count);
    if (copy < 2 || copy > REPEAT - 3) this.value = v;
    if (this.onChange) this.onChange(v);
  }
  _render() {
    const center = this.scroller.scrollTop / ITEM_H;
    const from = Math.max(0, Math.floor(center) - 4), to = Math.min(this.items.length - 1, Math.ceil(center) + 4);
    for (let i = from; i <= to; i++) {
      const d = i - center;                       // vzdálenost od středu v položkách
      const it = this.items[i];
      const ang = Math.max(-80, Math.min(80, d * 22));
      it.style.transform = `rotateX(${-ang}deg) translateZ(0)`;
      it.style.opacity = String(Math.max(0.12, 1 - Math.abs(d) * 0.32));
      it.classList.toggle("sel", Math.abs(d) < 0.5);
    }
    if (this.onChange) this.onChange(this.value);
  }
}

class CasovacCard extends HTMLElement {
  setConfig(config) {
    if (!config.entity || !config.timer || !config.action_entity)
      throw new Error("casovac-card: vyplň entity, timer a action_entity");
    this._config = { name: "Časovač", max_hours: 23, subject: "Zásuvka", ...config };
    this._built = false;
  }
  static getStubConfig() { return { entity: "", timer: "", action_entity: "" }; }
  getCardSize() { return 1; }
  getGridOptions() { return { columns: 12, rows: 1, min_columns: 6, min_rows: 1 }; }

  set hass(hass) {
    this._hass = hass;
    if (!this._built) this._build();
    this._update();
  }

  connectedCallback() {
    clearInterval(this._tick);
    this._tick = setInterval(() => this._update(), 1000);
  }
  disconnectedCallback() { clearInterval(this._tick); }

  _build() {
    this._built = true;
    const root = this.shadowRoot || this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${CasovacCard.styles}</style>
      <ha-card>
        <div class="tile" role="button" tabindex="0">
          <div class="icon"><ha-icon icon="mdi:timer-outline"></ha-icon></div>
          <div class="txt">
            <div class="name"></div>
            <div class="state"></div>
          </div>
          <ha-icon class="chev" icon="mdi:chevron-right"></ha-icon>
        </div>
      </ha-card>
      <dialog>
        <div class="dlg">
          <div class="dlg-head">
            <ha-icon icon="mdi:timer-outline"></ha-icon>
            <span class="dlg-title"></span>
            <button class="x" title="Zavřít"><ha-icon icon="mdi:close"></ha-icon></button>
          </div>
          <div class="running"></div>
          <div class="seg">
            <button data-a="zapnout"><ha-icon icon="mdi:power"></ha-icon>Zapnout</button>
            <button data-a="vypnout"><ha-icon icon="mdi:power-off"></ha-icon>Vypnout</button>
          </div>
          <div class="levels-wrap">
            <div class="sub">na stupeň</div>
            <div class="levels"></div>
          </div>
          <div class="sub">za</div>
          <div class="wheels"><div class="band"></div></div>
          <div class="preview"></div>
          <div class="presets">
            <button data-m="15">15 min</button><button data-m="30">30 min</button>
            <button data-m="60">1 h</button><button data-m="120">2 h</button><button data-m="480">8 h</button>
          </div>
          <div class="btns">
            <button class="cancel">Zrušit časovač</button>
            <button class="start">Spustit</button>
          </div>
        </div>
      </dialog>`;
    this._dlg = root.querySelector("dialog");
    root.querySelector(".tile").addEventListener("click", () => this._open());
    root.querySelector(".tile").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") this._open(); });
    root.querySelector(".x").addEventListener("click", () => this._dlg.close());
    this._dlg.addEventListener("click", (e) => { if (e.target === this._dlg) this._dlg.close(); });
    root.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => this._setAction(b.dataset.a)));
    root.querySelectorAll(".presets button").forEach((b) => b.addEventListener("click", () => {
      const m = Number(b.dataset.m);
      this._wh.value = Math.min(Math.floor(m / 60), this._config.max_hours); this._wm.value = m % 60; this._preview();
    }));
    root.querySelector(".start").addEventListener("click", () => this._start());
    root.querySelector(".cancel").addEventListener("click", () => this._cancel());

    const wheels = root.querySelector(".wheels");
    this._wh = new CasovacWheel(this._config.max_hours + 1, "h", 1);
    this._wm = new CasovacWheel(60, "min", 2);
    wheels.appendChild(this._wh.el);
    wheels.appendChild(this._wm.el);
    this._wh.onChange = this._wm.onChange = () => this._preview();
  }

  _timerInfo() {
    const t = this._hass && this._hass.states[this._config.timer];
    if (!t || t.state === "idle" || t.state === "unavailable") return null;
    let left;
    if (t.state === "active" && t.attributes.finishes_at) left = (new Date(t.attributes.finishes_at) - Date.now()) / 1000;
    else left = CasovacCard._parseDur(t.attributes.remaining);
    const act = this._hass.states[this._config.action_entity]?.state || "vypnout";
    const lvl = this._config.level_entity ? this._hass.states[this._config.level_entity]?.state : null;
    return { left: Math.max(0, left), act, lvl, paused: t.state === "paused", finishes: t.attributes.finishes_at };
  }
  static _parseDur(s) {
    if (!s) return 0;
    const p = String(s).split(":").map(Number);
    return (p[0] || 0) * 3600 + (p[1] || 0) * 60 + (p[2] || 0);
  }
  static _fmtLeft(sec) {
    sec = Math.ceil(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h) return `${h} h ${String(m).padStart(2, "0")} min`;
    if (m) return `${m} min ${String(s).padStart(2, "0")} s`;
    return `${s} s`;
  }
  static _clock(d) { return d.toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" }); }

  _update() {
    if (!this._built || !this._hass) return;
    const root = this.shadowRoot;
    const info = this._timerInfo();
    root.querySelector(".name").textContent = this._config.name;
    const st = root.querySelector(".state");
    const tile = root.querySelector(".tile");
    if (info) {
      const verb = info.act === "zapnout" ? (info.lvl ? `Zapne na ${info.lvl}` : "Zapne") : "Vypne";
      st.textContent = `${verb} za ${CasovacCard._fmtLeft(info.left)}${info.paused ? " (pozastaveno)" : ""}`;
      tile.classList.add("on");
      tile.classList.toggle("act-on", info.act === "zapnout");
    } else {
      st.textContent = "Nenastaveno";
      tile.classList.remove("on", "act-on");
    }
    if (this._dlg && this._dlg.open) this._renderRunning();
  }

  _renderRunning() {
    const root = this.shadowRoot, info = this._timerInfo();
    const r = root.querySelector(".running");
    root.querySelector(".cancel").style.display = info ? "" : "none";
    if (info) {
      const verb = info.act === "zapnout" ? (info.lvl ? `zapne na stupeň ${info.lvl}` : "zapne") : "vypne";
      const at = info.finishes ? ` (v ${CasovacCard._clock(new Date(info.finishes))})` : "";
      r.innerHTML = `<ha-icon icon="mdi:timer-sand"></ha-icon> Běží: ${verb} se za <b>${CasovacCard._fmtLeft(info.left)}</b>${at}`;
      r.style.display = "";
    } else r.style.display = "none";
  }

  _setAction(a) {
    this._action = a;
    this.shadowRoot.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("sel", b.dataset.a === a));
    this.shadowRoot.querySelector(".levels-wrap").style.display = (a === "zapnout" && this._levelOpts().length) ? "" : "none";
    this._preview();
  }

  _levelOpts() {
    const le = this._config.level_entity && this._hass.states[this._config.level_entity];
    return le ? le.attributes.options || [] : [];
  }

  _setLevel(l) {
    this._level = String(l);
    this.shadowRoot.querySelectorAll(".levels button").forEach((b) => b.classList.toggle("sel", b.dataset.l === this._level));
    this._preview();
  }

  _preview() {
    if (!this._wh) return;
    const h = this._wh.value, m = this._wm.value;
    const p = this.shadowRoot.querySelector(".preview");
    const start = this.shadowRoot.querySelector(".start");
    if (!h && !m) { p.textContent = "Nastav čas otočením kol"; start.disabled = true; return; }
    start.disabled = false;
    const at = new Date(Date.now() + (h * 60 + m) * 60000);
    const lv = this._levelOpts().length ? ` na stupeň ${this._level}` : "";
    const verb = this._action === "zapnout" ? `zapne${lv}` : "vypne";
    p.innerHTML = `${this._config.subject} se ${verb} v <b>${CasovacCard._clock(at)}</b>`;
  }

  _open() {
    const root = this.shadowRoot;
    root.querySelector(".dlg-title").textContent = this._config.name;
    const sw = this._hass.states[this._config.entity];
    const info = this._timerInfo();
    const opts = this._levelOpts();
    const lw = root.querySelector(".levels");
    lw.textContent = "";
    for (const o of opts) {
      const b = document.createElement("button");
      b.dataset.l = o; b.textContent = o;
      b.addEventListener("click", () => this._setLevel(o));
      lw.appendChild(b);
    }
    if (opts.length) {
      const def = String(this._config.default_level ?? opts[0]);
      this._setLevel(info && info.act === "zapnout" && info.lvl ? info.lvl : (opts.includes(def) ? def : opts[0]));
    }
    // výchozí akce: opak aktuálního stavu (zapnuto → nabídni vypnutí)
    const isOn = sw && (sw.state === "on" || Number(sw.state) > 0);
    this._setAction(info ? info.act : (isOn ? "vypnout" : "zapnout"));
    this._dlg.showModal();
    const total = info ? Math.round(info.left / 60) : 30;
    this._wh.value = Math.min(Math.floor(total / 60), this._config.max_hours);
    this._wm.value = total % 60;
    this._renderRunning();
    this._preview();
  }

  async _start() {
    const h = this._wh.value, m = this._wm.value;
    if (!h && !m) return;
    const c = this._config;
    try {
      await this._hass.callService("input_select", "select_option", { entity_id: c.action_entity, option: this._action });
      if (c.level_entity && this._level && this._action === "zapnout")
        await this._hass.callService("input_select", "select_option", { entity_id: c.level_entity, option: this._level });
      await this._hass.callService("timer", "start", {
        entity_id: c.timer,
        duration: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`,
      });
      this._dlg.close();
    } catch (e) {
      this.shadowRoot.querySelector(".preview").textContent = `Chyba: ${e.message || e}`;
    }
  }

  async _cancel() {
    await this._hass.callService("timer", "cancel", { entity_id: this._config.timer });
    this._dlg.close();
  }
}

CasovacCard.styles = `
  :host { display: block; height: 100%; }
  ha-card { height: 100%; overflow: hidden; }
  .tile { display: flex; align-items: center; gap: 10px; height: 100%; min-height: 56px; box-sizing: border-box;
    padding: 0 10px; cursor: pointer; user-select: none; }
  .icon { --c: var(--disabled-color, #9e9e9e); width: 36px; height: 36px; border-radius: 50%; flex: none;
    display: flex; align-items: center; justify-content: center; color: var(--c);
    background: color-mix(in srgb, var(--c) 20%, transparent); --mdc-icon-size: 22px; }
  .tile.on .icon { --c: var(--orange-color, #ff9800); }
  .tile.on.act-on .icon { --c: var(--green-color, #4caf50); }
  .txt { flex: 1; min-width: 0; line-height: 1.25; }
  .name { font-weight: 500; font-size: 14px; color: var(--primary-text-color); }
  .state { font-size: 12px; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chev { color: var(--secondary-text-color); --mdc-icon-size: 20px; }

  dialog { border: none; padding: 0; border-radius: 24px; background: var(--card-background-color, #fff);
    color: var(--primary-text-color); width: min(360px, calc(100vw - 24px)); box-shadow: 0 10px 40px rgba(0,0,0,.35); }
  dialog::backdrop { background: rgba(0,0,0,.45); backdrop-filter: blur(2px); }
  .dlg { padding: 18px 18px 16px; display: flex; flex-direction: column; gap: 12px; }
  .dlg-head { display: flex; align-items: center; gap: 8px; font-size: 20px; font-weight: 500; }
  .dlg-head .dlg-title { flex: 1; }
  button { font: inherit; color: inherit; cursor: pointer; border: none; background: none; }
  .x { width: 36px; height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; }
  .x:hover { background: var(--secondary-background-color); }
  .running { display: flex; align-items: center; gap: 6px; font-size: 13px; padding: 8px 10px; border-radius: 12px;
    background: color-mix(in srgb, var(--orange-color, #ff9800) 14%, transparent); --mdc-icon-size: 18px; }
  .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; border-radius: 14px;
    background: var(--secondary-background-color, #eee); }
  .seg button { display: flex; align-items: center; justify-content: center; gap: 6px; padding: 9px; border-radius: 10px;
    font-weight: 500; color: var(--secondary-text-color); --mdc-icon-size: 18px; transition: background .15s; }
  .seg button.sel[data-a=zapnout] { background: var(--green-color, #4caf50); color: #fff; }
  .seg button.sel[data-a=vypnout] { background: var(--red-color, #f44336); color: #fff; }
  .levels-wrap { display: flex; flex-direction: column; gap: 10px; }
  .levels { display: flex; justify-content: center; gap: 8px; }
  .levels button { width: 48px; height: 40px; border-radius: 12px; font-size: 17px; font-weight: 600;
    background: var(--secondary-background-color, #eee); color: var(--secondary-text-color); }
  .levels button.sel { background: var(--cyan-color, #00bcd4); color: #fff; }
  .sub { text-align: center; font-size: 13px; color: var(--secondary-text-color); margin-bottom: -6px; }
  .wheels { position: relative; display: flex; justify-content: center; gap: 18px; height: ${ITEM_H * VISIBLE}px;
    -webkit-mask-image: linear-gradient(transparent, #000 28%, #000 72%, transparent);
    mask-image: linear-gradient(transparent, #000 28%, #000 72%, transparent); }
  .band { position: absolute; left: 8px; right: 8px; top: ${ITEM_H * Math.floor(VISIBLE / 2)}px; height: ${ITEM_H}px;
    border-radius: 12px; background: var(--secondary-background-color, #eee); pointer-events: none; }
  .wheel { position: relative; display: flex; align-items: center; }
  .wheel-scroll { position: relative; width: 74px; height: ${ITEM_H * VISIBLE}px; overflow-y: scroll; scroll-snap-type: y mandatory;
    scrollbar-width: none; perspective: 420px; display: flex; flex-direction: column; touch-action: pan-y;
    overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
  .wheel-scroll::-webkit-scrollbar { display: none; }
  .wheel-item { flex: none; height: ${ITEM_H}px; line-height: ${ITEM_H}px; text-align: center; scroll-snap-align: center;
    font-size: 24px; font-variant-numeric: tabular-nums; color: var(--secondary-text-color); backface-visibility: hidden; }
  .wheel-item.sel { color: var(--primary-text-color); font-weight: 600; font-size: 28px; }
  .wheel-label { position: absolute; right: -14px; top: 50%; transform: translateY(-50%); font-size: 14px;
    color: var(--secondary-text-color); pointer-events: none; }
  .wheel:first-child .wheel-label { right: -4px; }
  .preview { text-align: center; font-size: 14px; color: var(--secondary-text-color); min-height: 20px; }
  .preview b { color: var(--primary-text-color); }
  .presets { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
  .presets button { padding: 5px 11px; border-radius: 999px; font-size: 13px; border: 1px solid var(--divider-color, #ddd); }
  .presets button:hover { background: var(--secondary-background-color); }
  .btns { display: flex; gap: 8px; justify-content: flex-end; margin-top: 2px; }
  .btns button { padding: 10px 18px; border-radius: 999px; font-weight: 500; }
  .cancel { color: var(--red-color, #f44336) !important; margin-right: auto; }
  .start { background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff) !important; }
  .start:disabled { opacity: .4; cursor: default; }
`;

customElements.define("casovac-card", CasovacCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: "casovac-card", name: "Časovač", description: "Za jak dlouho zapnout/vypnout – otočná kola hodin a minut" });
