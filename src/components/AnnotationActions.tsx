import { Trash2 } from "./Icons";
import menuStyles from "./annotation-menu.css?inline";

type MenuPoint = Pick<MouseEvent, "clientX" | "clientY">;
const openMenus = new WeakMap<Document | ShadowRoot, HTMLElement>();

export function showAnnotationActions(anchor: HTMLElement, point: MenuPoint, onEdit: () => void, onDelete: () => void) {
  showAnnotationMenu(anchor, point, [["Edit", onEdit], ["Delete", onDelete]]);
}

export function showAnnotationMenu(
  anchor: HTMLElement,
  point: MenuPoint,
  actions: ReadonlyArray<readonly [string, () => void]>,
) {
  const root = anchor.getRootNode();
  if (!(root instanceof Document || root instanceof ShadowRoot)) return;
  const doc = anchor.ownerDocument;
  if (!root.querySelector("style[data-jotdown-annotation-menu]")) {
    const style = doc.createElement("style");
    style.dataset.jotdownAnnotationMenu = "";
    style.textContent = menuStyles;
    (root instanceof Document ? root.head : root).append(style);
  }

  openMenus.get(root)?.remove();
  const menu = doc.createElement("div");
  menu.className = "jotdown-annotation-menu";
  menu.popover = "auto";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Annotation actions");
  const close = () => {
    if (openMenus.get(root) === menu) openMenus.delete(root);
    menu.remove();
  };
  menu.oncontextmenu = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const buttons = actions.map(([label, action]) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = label;
    if (label === "Delete") button.className = "annotation-menu-delete";
    button.onclick = (event) => {
      event.stopPropagation();
      menu.hidePopover();
      close();
      action();
    };
    menu.append(button);
    return button;
  });
  menu.addEventListener("toggle", (event) => {
    if (event.newState === "closed") close();
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      menu.hidePopover();
      close();
      return;
    }
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      event.stopPropagation();
      const index = buttons.findIndex((button) => button === event.target);
      const step = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
      buttons[(index + step + buttons.length) % buttons.length]?.focus();
    }
  });
  anchor.append(menu);
  openMenus.set(root, menu);
  menu.showPopover();

  const rect = menu.getBoundingClientRect();
  const origin = anchor.getBoundingClientRect();
  const keyboard = point.clientX === 0 && point.clientY === 0;
  const x = keyboard ? origin.left : point.clientX;
  const y = keyboard ? origin.top : point.clientY;
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)) + "px";
  menu.querySelector("button")?.focus({ preventScroll: true });
}

export function AnnotationTrashButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  return (
    <button type="button" className="icon-btn annotation-trash" aria-label={label} title={label} onClick={onDelete}>
      <Trash2 size={16} aria-hidden="true" />
    </button>
  );
}
