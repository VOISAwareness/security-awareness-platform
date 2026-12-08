import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import useLayoutScale from './useLayoutScale';

// A full-screen pop-up layer: the backdrop behind a details window, a preview
// or a form. Every screen's pop-ups go through it so they behave the same way:
//
//  - Portalled to <body>, above the sidebar and header. A pop-up rendered
//    inside the page sits in the page's own layer (z-10 under <main>), so the
//    sidebar (z-50) and header (z-40) stayed on top of it and clickable.
//  - Re-applies the app shell's zoom (useLayoutScale), like DraftDialog, so it
//    lines up with the page.
//  - Esc, or a press on the backdrop itself, calls `onClose` (pass none to keep
//    a pop-up open until its own buttons close it, e.g. a form with work in it).
//    With pop-ups stacked (an email preview over a details window) only the top
//    one answers Esc.
//  - The page behind doesn't scroll while one is open.
//  - Marked as a modal dialog for screen readers, and focus moves into it.
//
// `className` is the backdrop's look (colour, blur, padding, alignment); its
// position and stacking are set here.

// Open overlays, newest last, and the page's own overflow from before the
// first one opened (restored when the last one closes, in whatever order).
const stack = [];
let pageOverflow = '';

export default function Overlay({
  onClose,
  className = 'bg-black/75 backdrop-blur-sm flex items-center justify-center p-4',
  zIndex = 9000,
  label,
  labelledBy,
  style,
  children,
  ...rest
}) {
  const layoutScale = useLayoutScale();
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const me = {};
    stack.push(me);
    const onKey = (e) => {
      if (e.key !== 'Escape' || stack[stack.length - 1] !== me) return;
      if (closeRef.current) {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);

    const body = document.body;
    if (stack.length === 1) pageOverflow = body.style.overflow;
    body.style.overflow = 'hidden';

    const returnFocus = document.activeElement;
    const node = ref.current;
    if (node && !node.contains(document.activeElement)) {
      const first = node.querySelector(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      (first || node).focus({ preventScroll: true });
    }

    return () => {
      window.removeEventListener('keydown', onKey);
      const at = stack.indexOf(me);
      if (at >= 0) stack.splice(at, 1);
      if (!stack.length) body.style.overflow = pageOverflow;
      if (returnFocus && typeof returnFocus.focus === 'function' && document.contains(returnFocus)) {
        returnFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      tabIndex={-1}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeRef.current?.();
      }}
      {...rest}
      style={{
        ...style,
        position: 'fixed',
        top: 0,
        left: 0,
        zIndex,
        zoom: layoutScale,
        width: `${100 / layoutScale}vw`,
        height: `${100 / layoutScale}vh`,
        outline: 'none',
      }}
      className={className}
    >
      {children}
    </div>,
    document.body
  );
}
