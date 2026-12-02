import { useCallback, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

const GAP = 4; // between the field and the panel
const EDGE = 8; // the panel keeps this far inside the window

// A dropdown's panel, portalled to <body> and fixed under its field (above it
// when there is no room below), as DateTimeField's calendar is. The wizards'
// cards clip overflow and each stack their own layers, so a panel kept inside
// them was cut off or drawn behind the next card. It takes on the page's zoom
// so it matches the field, is as wide as the field, and follows it on scroll
// and resize.
//
//   anchorRef   the field it hangs from; clicks in it don't close the panel
//               (the field's own onClick toggles it)
//   open        whether it shows
//   onClose()   a click outside the field and the panel, or Escape
//   ...rest     the panel's own props (role, aria-label, className, …)
const AnchoredPanel = ({ anchorRef, open, onClose, style, children, ...rest }) => {
  const panelRef = useRef(null);
  // The latest onClose, without re-adding the listeners on every render.
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  const place = useCallback(() => {
    const field = anchorRef.current;
    const panel = panelRef.current;
    if (!field || !panel) return;
    const rect = field.getBoundingClientRect();
    // The app shell and the wizards each zoom the page; match the field.
    const scale = field.offsetWidth ? rect.width / field.offsetWidth : 1;
    panel.style.zoom = String(scale);
    panel.style.width = `${field.offsetWidth}px`;
    const box = panel.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    let top = box.height <= below || below >= above ? rect.bottom + GAP : rect.top - GAP - box.height;
    top = Math.max(EDGE, Math.min(top, window.innerHeight - box.height - EDGE));
    const left = Math.max(EDGE, Math.min(rect.left, window.innerWidth - box.width - EDGE));
    panel.style.top = `${top / scale}px`;
    panel.style.left = `${left / scale}px`;
    panel.style.visibility = "visible";
  }, [anchorRef]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    place();
    const onPointerDown = (event) => {
      if (anchorRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return;
      onCloseRef.current?.();
    };
    const onKey = (event) => {
      if (event.key === "Escape") onCloseRef.current?.();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    // The panel's content can change height (a search narrowing a list).
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (resize && panelRef.current) resize.observe(panelRef.current);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      resize?.disconnect();
    };
  }, [open, place, anchorRef]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={panelRef}
      style={{ ...style, position: "fixed", top: 0, left: 0, zIndex: 9600, visibility: "hidden" }}
      {...rest}
    >
      {children}
    </div>,
    document.body,
  );
};

export default AnchoredPanel;
