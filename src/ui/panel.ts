// Building blocks of the side panel: compact colour pickers, sliders that act while they move, and its width.

import { swatches } from "../editor/menu";

const NAMES: Record<string, string> = {
  "#000000": "Black", "#e0201b": "Red", "#2340b5": "Blue", "#2e9e3a": "Green", "#e07b00": "Orange", "#7a1fa0": "Purple",
  "#808080": "Grey", "#c79a00": "Ochre", "#1e9bb8": "Teal", "#d64b9a": "Pink", "#ffffff": "White", "#b0b0b0": "Grey", "#7fb2e5": "Blue",
  "#f2a65a": "Orange", "#8fd18b": "Green", "#f08080": "Red", "#c3a3e0": "Purple", "#f5d547": "Yellow", "#ffd500": "Yellow", "#7fd1ff": "Blue",
  "#9be58a": "Green", "#ff9a9a": "Red", "#d3a6ff": "Purple", "#ffb35c": "Orange", "#d9d9d9": "Light grey",
};
export const colourName = (c: string) => NAMES[c.toLowerCase()] ?? c.toUpperCase();

/** The colour all items share, "mixed", or the fallback when none has one. */
export function shared(colours: (string | undefined)[], fallback?: string): string | undefined {
  const s = new Set(colours.map((c) => (c ?? fallback)?.toLowerCase()));
  return s.size > 1 ? "mixed" : colours[0] ?? fallback;
}

/** One line with the current colour; a click opens the palette under it. */
export function colourPick(cur: string | undefined, onPick: (c: string | undefined) => void, palette?: string[]): HTMLElement {
  const b = document.createElement("button");
  b.className = "pick";
  const dot = document.createElement("span");
  dot.className = "dot" + (cur === "mixed" ? " mixed" : cur ? "" : " none");
  if (cur && cur !== "mixed") dot.style.background = cur;
  b.append(dot, cur === "mixed" ? "Mixed" : cur ? colourName(cur) : "None");
  // a caption being typed keeps the focus
  const keep = (e: Event) => { if (!(e.target as HTMLElement).matches("input")) e.preventDefault(); };
  b.addEventListener("mousedown", keep);
  b.addEventListener("click", () => {
    const open = document.querySelector<HTMLElement>(".palette");
    if (open) { const mine = b.classList.contains("open"); open.dispatchEvent(new Event("dismiss")); if (mine) return; }
    const el = document.createElement("div");
    el.className = "palette";
    el.addEventListener("mousedown", keep);
    const close = () => { el.remove(); b.classList.remove("open"); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", key, true); };
    const outside = (e: Event) => { if (!el.contains(e.target as Node) && !b.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    const sw = swatches((c) => { close(); onPick(c); }, true, palette);
    sw.querySelectorAll<HTMLElement>(".swatch").forEach((s) => s.classList.toggle("on", s.title.toLowerCase() === (cur ?? "none").toLowerCase()));
    el.append(sw);
    document.body.appendChild(el);
    b.classList.add("open");
    const r = b.getBoundingClientRect();
    el.style.left = Math.min(r.left, innerWidth - el.offsetWidth - 8) + "px";
    el.style.top = (r.bottom + el.offsetHeight + 8 > innerHeight ? r.top - el.offsetHeight - 4 : r.bottom + 4) + "px";
    el.addEventListener("dismiss", close);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key, true);
  });
  return b;
}

/** Puts a slider beside a number field. The drawing follows the slider while it moves. */
export function sliderize(num: HTMLInputElement, live: { start(): void; end(): void }): void {
  const r = document.createElement("input");
  r.type = "range";
  r.min = num.min || "4";
  r.max = num.dataset.slider || "36";
  r.step = num.step || "0.5";
  r.value = num.value;
  let frame = 0, moving = false;
  const apply = () => { frame = 0; num.dispatchEvent(new Event("change")); };
  r.addEventListener("input", () => {
    num.value = r.value;
    if (!moving) { moving = true; live.start(); }
    frame ||= requestAnimationFrame(apply);
  });
  r.addEventListener("change", () => {
    if (frame) { cancelAnimationFrame(frame); apply(); }
    if (moving) { moving = false; live.end(); }
  });
  num.addEventListener("input", () => (r.value = num.value));
  const wrap = document.createElement("div");
  wrap.className = "slider";
  num.replaceWith(wrap);
  wrap.append(r, num);
}

const KEY = "mechdraw.panel";
const state: { w: number; hidden: boolean } = { w: 268, hidden: false, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
const save = () => localStorage.setItem(KEY, JSON.stringify(state));
export const panelHidden = () => state.hidden;

/** The left edge of the panel: drag to change its width, click the arrow (or drag it shut) to hide it. */
export function panelEdge(panel: HTMLElement): { toggle(): void } {
  const grip = document.createElement("div");
  grip.id = "panel-edge";
  const b = document.createElement("button");
  grip.appendChild(b);
  panel.before(grip);
  const show = () => {
    panel.style.width = state.w + "px";
    panel.hidden = state.hidden;
    grip.classList.toggle("shut", state.hidden);
    b.textContent = state.hidden ? "‹" : "›";
    b.title = state.hidden ? "Show the side panel" : "Hide the side panel";
  };
  const toggle = () => { state.hidden = !state.hidden; save(); show(); };
  b.addEventListener("click", toggle);
  grip.addEventListener("pointerdown", (e) => {
    if (e.target === b) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const right = state.hidden ? innerWidth : panel.getBoundingClientRect().right;
    const move = (m: PointerEvent) => {
      const w = right - m.clientX;
      state.hidden = w < 150;
      if (!state.hidden) state.w = Math.round(Math.min(460, Math.max(236, w)));
      show();
    };
    const up = () => { grip.removeEventListener("pointermove", move); save(); };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up, { once: true });
    grip.addEventListener("pointercancel", up, { once: true });
  });
  show();
  return { toggle };
}
