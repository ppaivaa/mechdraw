// Small DOM helpers: context menus, dialogs, toasts.

export interface MenuItem {
  label?: string;
  key?: string;
  action?: () => void;
  checked?: boolean;
  sub?: MenuItem[];
  sep?: boolean;
  heading?: string;
  /** Inline content (e.g. colour swatches). */
  el?: HTMLElement;
}

let open: HTMLElement | null = null;

export function closeMenu(): void {
  open?.remove();
  open = null;
}

function build(items: MenuItem[]): HTMLElement {
  const m = document.createElement("div");
  m.className = "ctx";
  for (const it of items) {
    if (it.sep) {
      m.appendChild(Object.assign(document.createElement("div"), { className: "sep" }));
      continue;
    }
    if (it.heading) {
      m.appendChild(Object.assign(document.createElement("div"), { className: "label", textContent: it.heading }));
      continue;
    }
    if (it.el) {
      const w = document.createElement("div");
      w.style.padding = "4px 10px";
      w.appendChild(it.el);
      m.appendChild(w);
      continue;
    }
    const d = document.createElement("div");
    d.className = "item" + (it.checked ? " check" : "") + (it.sub ? " sub" : "");
    d.innerHTML = `<span></span><span class="k"></span>`;
    (d.firstChild as HTMLElement).textContent = it.label ?? "";
    (d.lastChild as HTMLElement).textContent = it.sub ? "▸" : it.key ?? "";
    if (it.sub) d.appendChild(build(it.sub));
    else
      d.addEventListener("click", (e) => {
        e.stopPropagation();
        closeMenu();
        it.action?.();
      });
    m.appendChild(d);
  }
  return m;
}

export function showMenu(items: MenuItem[], x: number, y: number): void {
  closeMenu();
  const m = build(items);
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, window.innerWidth - r.width - 8) + "px";
  m.style.top = Math.min(y, window.innerHeight - r.height - 8) + "px";
  open = m;
}

window.addEventListener("pointerdown", (e) => {
  if (open && !open.contains(e.target as Node)) closeMenu();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenu();
});

export function toast(msg: string, ms = 2600): void {
  const t = Object.assign(document.createElement("div"), { className: "toast", textContent: msg });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

/** A modal dialog built from HTML; resolves with the clicked button's value (or null on cancel). */
export function dialog(html: string, setup?: (d: HTMLDialogElement) => void): Promise<string | null> {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.innerHTML = html;
    document.body.appendChild(d);
    setup?.(d);
    d.addEventListener("close", () => {
      resolve(d.returnValue || null);
      d.remove();
    });
    d.querySelectorAll<HTMLButtonElement>("button[value]").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.preventDefault();
        d.close(b.value);
      }),
    );
    d.showModal();
  });
}

export const COLOURS = ["#000000", "#E0201B", "#2340B5", "#2E9E3A", "#E07B00", "#7A1FA0", "#808080", "#C79A00", "#1E9BB8", "#D64B9A"];

export function swatches(onPick: (c: string | undefined) => void, withNone = true, palette?: string[]): HTMLElement {
  const w = document.createElement("div");
  w.className = "swatches";
  if (palette && withNone) {
    const none = document.createElement("button");
    none.className = "swatch none";
    none.textContent = "✕";
    none.title = "None";
    none.addEventListener("click", (e) => {
      e.stopPropagation();
      closeMenu();
      onPick(undefined);
    });
    w.appendChild(none);
  }
  for (const c of palette ?? COLOURS) {
    const b = document.createElement("button");
    b.className = "swatch";
    b.style.background = c;
    b.title = c;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      closeMenu();
      onPick(c === "#000000" && withNone && !palette ? undefined : c);
    });
    w.appendChild(b);
  }
  const custom = document.createElement("input");
  custom.type = "color";
  custom.title = "Other colour";
  custom.style.width = "22px";
  custom.style.height = "20px";
  custom.style.padding = "0";
  custom.addEventListener("change", () => {
    closeMenu();
    onPick(custom.value);
  });
  w.appendChild(custom);
  return w;
}

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
