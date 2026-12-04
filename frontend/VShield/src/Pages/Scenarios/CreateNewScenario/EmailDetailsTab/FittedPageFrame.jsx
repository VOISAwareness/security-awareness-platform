import { useLayoutEffect, useRef, useState } from "react";
import { fitScale, pageSizeOf } from "../../../../services/canvasLayout";
import { previewDocument } from "../../../../services/simulationPages";

// =========================================================================
// A canvas page in a preview, as the canvas draws it (foundation §5): at its
// own fixed width, scaled down to fit the width it is given, never wider, so
// it never scrolls sideways. A page taller than the space scrolls up and
// down. The frame is sandboxed: nothing on the page runs.
// HTML that is not a laid-out page fills the frame as it is.
// =========================================================================

const FittedPageFrame = ({ html, title, background = "#f3f4f6", className = "" }) => {
  const scrollRef = useRef(null);
  const [available, setAvailable] = useState(0);
  const size = pageSizeOf(html);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    // clientWidth leaves out the vertical scrollbar, so the page fits beside it.
    const measure = () => setAvailable(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const doc = previewDocument(html || "", { background, padding: "0" });

  if (!size) {
    return (
      <div ref={scrollRef} className={`h-full w-full ${className}`}>
        <iframe title={title} sandbox="" srcDoc={doc} className="block h-full w-full border-0" style={{ background }} />
      </div>
    );
  }

  const scale = fitScale(available, size.width);
  const height = size.height || 720;
  return (
    <div
      ref={scrollRef}
      data-testid="fitted-page-scroller"
      className={`h-full w-full overflow-y-auto overflow-x-hidden ${className}`}
      style={{ background }}
    >
      <div
        data-testid="fitted-page"
        style={{ width: `${size.width * scale}px`, height: `${height * scale}px`, margin: "0 auto", overflow: "hidden" }}
      >
        <iframe
          title={title}
          sandbox=""
          scrolling="no"
          srcDoc={doc.replace("<style>", "<style>html,body{overflow:hidden;}")}
          style={{
            display: "block",
            border: 0,
            width: `${size.width}px`,
            height: `${height}px`,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            background,
          }}
        />
      </div>
    </div>
  );
};

export default FittedPageFrame;
