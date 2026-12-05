import { useLayoutEffect, useRef, useState } from "react";
import { previewLandingHtml } from "../../services/landingActions";

// A canvas landing page (a fixed-width vshield-page) as a gallery card shows
// it: drawn at its own width in a sandboxed frame, scaled down to the card's
// width, top of the page first. Nothing in it runs.
const CanvasPageThumbnail = ({ html, title }) => {
  const boxRef = useRef(null);
  const [box, setBox] = useState({ scale: 0.25, height: 215 });
  const width = parseInt(/data-page-width="(\d+)"/.exec(String(html || ""))?.[1], 10) || 1280;

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const fit = () => {
      if (el.clientWidth) setBox({ scale: el.clientWidth / width, height: el.clientHeight || 215 });
    };
    fit();
    if (typeof ResizeObserver === "undefined") return undefined;
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [width]);

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden bg-white">
      <iframe
        title={title}
        sandbox=""
        srcDoc={
          '<!DOCTYPE html><html><head><meta charset="utf-8"/><style>html,body{margin:0;padding:0;overflow:hidden;background:#ffffff;}</style></head><body>' +
          previewLandingHtml(html) +
          "</body></html>"
        }
        className="border-none pointer-events-none select-none"
        style={{
          width: `${width}px`,
          height: `${Math.ceil(box.height / box.scale)}px`,
          transform: `scale(${box.scale})`,
          transformOrigin: "top left",
        }}
      />
    </div>
  );
};

export default CanvasPageThumbnail;
