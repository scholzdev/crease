// Everything that covers the board: title, folding book, shop, collection, end screens. They lie on each other like sheets of
// paper: the one opened last is on top and alone takes input, and going back uncovers the one below.

interface Layer {
  el: HTMLElement;
  back?: () => void;
  /** What had the focus in the layer below. */
  cameFrom: HTMLElement | null;
}
const stack: Layer[] = [];
let report: (covered: boolean) => void = () => {};

/** Told when the board gets covered and when it is free again. */
export const onCover = (tell: (covered: boolean) => void) => void (report = tell);
export const isCovered = () => stack.length > 0;
export const isOnTop = (el: HTMLElement) => stack.at(-1)?.el === el;
/** Escape. A layer without a way back stays. */
export const goBack = () => stack.at(-1)?.back?.();

function settle() {
  const top = stack.at(-1)?.el;
  for (const el of document.body.children) if (el instanceof HTMLElement && !(el instanceof HTMLDialogElement)) el.inert = !!top && el !== top;
}

export function openLayer(el: HTMLElement, back?: () => void) {
  if (stack.some((l) => l.el === el)) return;
  stack.push({ el, back, cameFrom: document.activeElement instanceof HTMLElement ? document.activeElement : null });
  el.style.zIndex = String(30 + stack.length);
  el.classList.remove('hidden');
  settle();
  if (stack.length === 1) report(true);
}

export function closeLayer(el: HTMLElement) {
  const i = stack.findIndex((l) => l.el === el);
  if (i === -1) return;
  const [layer] = stack.splice(i, 1);
  el.classList.add('hidden');
  settle();
  if (stack.length) layer.cameFrom?.focus({ preventScroll: true });
  else report(false);
}

export const closeAllLayers = () => stack.map((l) => l.el).reverse().forEach(closeLayer);
