/**
 * Tabela de teclas (VK Windows + nomes xdotool) e parser de combos.
 * Extraído de systemControlModel.js.
 */

const SHORTCUT_MODS = {
  ctrl: { vk: 17, xdo: 'ctrl' },
  control: { vk: 17, xdo: 'ctrl' },
  alt: { vk: 18, xdo: 'alt' },
  shift: { vk: 16, xdo: 'shift' },
  win: { vk: 91, xdo: 'super' },
  windows: { vk: 91, xdo: 'super' },
  super: { vk: 91, xdo: 'super' },
  meta: { vk: 91, xdo: 'super' },
  cmd: { vk: 91, xdo: 'super' },
  command: { vk: 91, xdo: 'super' }
};

const SHORTCUT_KEYS = {
  esc: { vk: 27, xdo: 'Escape' }, escape: { vk: 27, xdo: 'Escape' },
  enter: { vk: 13, xdo: 'Return' }, return: { vk: 13, xdo: 'Return' },
  tab: { vk: 9, xdo: 'Tab' },
  space: { vk: 32, xdo: 'space' }, espaco: { vk: 32, xdo: 'space' },
  backspace: { vk: 8, xdo: 'BackSpace' }, back: { vk: 8, xdo: 'BackSpace' },
  delete: { vk: 46, xdo: 'Delete' }, del: { vk: 46, xdo: 'Delete' },
  insert: { vk: 45, xdo: 'Insert' }, ins: { vk: 45, xdo: 'Insert' },
  home: { vk: 36, xdo: 'Home' }, end: { vk: 35, xdo: 'End' },
  pageup: { vk: 33, xdo: 'Page_Up' }, pgup: { vk: 33, xdo: 'Page_Up' },
  pagedown: { vk: 34, xdo: 'Page_Down' }, pgdn: { vk: 34, xdo: 'Page_Down' },
  page_up: { vk: 33, xdo: 'Page_Up' }, page_down: { vk: 34, xdo: 'Page_Down' },
  up: { vk: 38, xdo: 'Up' }, down: { vk: 40, xdo: 'Down' },
  left: { vk: 37, xdo: 'Left' }, right: { vk: 39, xdo: 'Right' },
  seta_cima: { vk: 38, xdo: 'Up' }, seta_baixo: { vk: 40, xdo: 'Down' },
  seta_esquerda: { vk: 37, xdo: 'Left' }, seta_direita: { vk: 39, xdo: 'Right' },
  printscreen: { vk: 44, xdo: 'Print' }, prtsc: { vk: 44, xdo: 'Print' },
  pause: { vk: 19, xdo: 'Pause' }, break: { vk: 19, xdo: 'Pause' },
  capslock: { vk: 20, xdo: 'Caps_Lock' },
  numlock: { vk: 144, xdo: 'Num_Lock' }, scrolllock: { vk: 145, xdo: 'Scroll_Lock' },
  menu: { vk: 93, xdo: 'Menu' }, apps: { vk: 93, xdo: 'Menu' },
  ';': { vk: 186, xdo: 'semicolon' }, '=': { vk: 187, xdo: 'equal' },
  ',': { vk: 188, xdo: 'comma' }, '-': { vk: 189, xdo: 'minus' },
  '.': { vk: 190, xdo: 'period' }, '/': { vk: 191, xdo: 'slash' },
  '`': { vk: 192, xdo: 'grave' }, '[': { vk: 219, xdo: 'bracketleft' },
  '\\': { vk: 220, xdo: 'backslash' }, ']': { vk: 221, xdo: 'bracketright' },
  "'": { vk: 222, xdo: 'apostrophe' },
  /* símbolos que exigem Shift */
  '!': { vk: 49, xdo: '1', shift: true }, '@': { vk: 50, xdo: '2', shift: true },
  '#': { vk: 51, xdo: '3', shift: true }, '$': { vk: 52, xdo: '4', shift: true },
  '%': { vk: 53, xdo: '5', shift: true }, '^': { vk: 54, xdo: '6', shift: true },
  '&': { vk: 55, xdo: '7', shift: true }, '*': { vk: 56, xdo: '8', shift: true },
  '(': { vk: 57, xdo: '9', shift: true }, ')': { vk: 48, xdo: '0', shift: true },
  '_': { vk: 189, xdo: 'minus', shift: true }, '+': { vk: 187, xdo: 'equal', shift: true },
  '{': { vk: 219, xdo: 'bracketleft', shift: true }, '}': { vk: 221, xdo: 'bracketright', shift: true },
  '|': { vk: 220, xdo: 'backslash', shift: true }, ':': { vk: 186, xdo: 'semicolon', shift: true },
  '"': { vk: 222, xdo: 'apostrophe', shift: true }, '<': { vk: 188, xdo: 'comma', shift: true },
  '>': { vk: 190, xdo: 'period', shift: true }, '?': { vk: 191, xdo: 'slash', shift: true },
  '~': { vk: 192, xdo: 'grave', shift: true }
};

// Letras, dígitos, F1-F24 e numpad
for (let i = 0; i < 26; i++) {
  const ch = String.fromCharCode(97 + i);
  SHORTCUT_KEYS[ch] = { vk: 65 + i, xdo: ch };
}
for (let i = 0; i < 10; i++) {
  SHORTCUT_KEYS[String(i)] = { vk: 48 + i, xdo: String(i) };
  SHORTCUT_KEYS[`numpad${i}`] = { vk: 96 + i, xdo: `KP_${i}` };
  SHORTCUT_KEYS[`f${i + 1}`] = null; // placeholder removido abaixo
}
for (let i = 1; i <= 24; i++) {
  SHORTCUT_KEYS[`f${i}`] = { vk: 111 + i, xdo: `F${i}` };
}
SHORTCUT_KEYS['numpad+'] = { vk: 107, xdo: 'KP_Add' };
SHORTCUT_KEYS['numpad-'] = { vk: 109, xdo: 'KP_Subtract' };
SHORTCUT_KEYS['numpad*'] = { vk: 106, xdo: 'KP_Multiply' };
SHORTCUT_KEYS['numpad/'] = { vk: 111, xdo: 'KP_Divide' };
SHORTCUT_KEYS['numpad.'] = { vk: 110, xdo: 'KP_Delete' };
for (const k of Object.keys(SHORTCUT_KEYS)) {
  if (SHORTCUT_KEYS[k] === null) delete SHORTCUT_KEYS[k];
}

/**
 * Faz parse de combos como 'ctrl+shift+esc', 'alt+f4', 'win+r', 'enter'.
 * Retorna { ok, mods:[{vk,xdo}], key:{vk,xdo}, xdoCombo } ou { ok:false, error }.
 */
export function parseShortcutCombo(raw) {
  const combo = String(raw || '').trim().toLowerCase();
  if (!combo) return { ok: false, error: 'Informe a combinação de teclas (ex.: ctrl+c).' };

  // Aceita '+' ou espaços como separador; nomes compostos com espaço são normalizados.
  const normalized = combo
    .replace(/page\s*up/g, 'pageup').replace(/page\s*down/g, 'pagedown')
    .replace(/print\s*screen/g, 'printscreen').replace(/caps\s*lock/g, 'capslock')
    .replace(/num\s*lock/g, 'numlock').replace(/scroll\s*lock/g, 'scrolllock')
    .replace(/seta\s+cima/g, 'up').replace(/seta\s+baixo/g, 'down')
    .replace(/seta\s+esquerda/g, 'left').replace(/seta\s+direita/g, 'right')
    .replace(/\s+/g, '+');

  const tokens = normalized.split('+').map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) return { ok: false, error: 'Combinação vazia.' };

  const mods = [];
  const keys = [];
  const seenMods = new Set();
  let needShift = false;

  for (const token of tokens) {
    if (SHORTCUT_MODS[token]) {
      if (!seenMods.has(token)) {
        seenMods.add(token);
        mods.push(SHORTCUT_MODS[token]);
      }
      continue;
    }
    const k = SHORTCUT_KEYS[token];
    if (!k) return { ok: false, error: `Tecla não reconhecida: "${token}".` };
    if (k.shift) needShift = true;
    keys.push(k);
  }

  if (keys.length !== 1) {
    return { ok: false, error: 'Informe exatamente uma tecla principal (ex.: ctrl+shift+esc).' };
  }
  if (needShift && !mods.some((m) => m.vk === 16)) {
    mods.unshift(SHORTCUT_MODS.shift);
  }

  const key = keys[0];
  const xdoParts = [...mods.map((m) => m.xdo), key.xdo];
  return { ok: true, mods, key, xdoCombo: xdoParts.join('+') };
}

/* ------------------------------------------------------------------ */
/* Detecção de binários no Linux                                       */
/* ------------------------------------------------------------------ */

export { SHORTCUT_MODS, SHORTCUT_KEYS };
