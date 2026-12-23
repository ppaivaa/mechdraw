// What differs between the Mac app and the Windows and Linux ones: how shortcuts are written.

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** Shortcut prefixes for menus and hints: ⌘N and ⇧⌘N on a Mac, Ctrl+N and Ctrl+Shift+N elsewhere. */
export const MOD = IS_MAC ? "⌘" : "Ctrl+";
export const SHIFT_MOD = IS_MAC ? "⇧⌘" : "Ctrl+Shift+";
