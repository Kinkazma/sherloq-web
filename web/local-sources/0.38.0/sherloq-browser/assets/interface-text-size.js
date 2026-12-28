export const DEFAULT_INTERFACE_TEXT_SIZE = 100;
export const INTERFACE_TEXT_SIZES = Object.freeze(Array.from({length: 13}, (_, index) => 80 + 10 * index));

export function validateInterfaceTextSize(value = DEFAULT_INTERFACE_TEXT_SIZE) {
 if (!INTERFACE_TEXT_SIZES.includes(value)) throw new TypeError('Invalid interface text size');
 return value;
}

export function interfaceTextScale(document = globalThis.document) {
 const element = document?.documentElement;
 const root = element?.ownerDocument?.documentElement ?? element;
 return (Number(root?.dataset?.textSize) || DEFAULT_INTERFACE_TEXT_SIZE) / 100;
}

export function applyInterfaceTextSize(document, value) {
 const textSize = validateInterfaceTextSize(value);
 const root = document.documentElement;
 if (root.dataset.textSize === String(textSize)) return false;
 root.dataset.textSize = String(textSize);
 root.toggleAttribute('data-large-text', textSize > DEFAULT_INTERFACE_TEXT_SIZE);
 root.style.setProperty('--sherloq-text-scale', String(textSize / 100));
 document.dispatchEvent(new CustomEvent('sherloq-text-size-change', {detail:{textSize}}));
 return true;
}

export function readStartupInterfaceTextSize(storage) {
 try {
  storage ??= globalThis.localStorage;
  const key = 'sherloq.workspace.preferences';
  const raw = storage.getItem('sherloq.recovery.value.' + key) ?? storage.getItem(key);
  return validateInterfaceTextSize(JSON.parse(raw)?.textSize);
 } catch {
  return DEFAULT_INTERFACE_TEXT_SIZE;
 }
}
