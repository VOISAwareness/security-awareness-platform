import { useEffect, useMemo, useRef, useState } from "react";
import { parseCertificateDimensions } from "../../../../services/certificateLayout";

/**
 * Responsive non-scrolling certificate frame that scales an 840x504 (or legacy
 * 842x595 / 800x500) certificate document to fit cleanly inside any preview viewport.
 */
export const ScaledCertificateFrame = ({
  html,
  title = "Certificate Preview",
  maxScale = 1.15,
  minScale = 0.25,
  padding = 24,
  sandbox = "allow-same-origin allow-popups allow-popups-to-escape-sandbox",
  className = "",
}) => {
  const containerRef = useRef(null);
  const [scale, setScale] = useState(1);

  const { width: cardW, height: cardH } = useMemo(
    () => parseCertificateDimensions(html),
    [html],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateScale = () => {
      const availableW = el.clientWidth - padding;
      const availableH = el.clientHeight - padding;
      if (availableW > 0 && availableH > 0) {
        const fitScale = Math.min(availableW / cardW, availableH / cardH);
        setScale(Math.max(minScale, Math.min(maxScale, fitScale)));
      }
    };

    updateScale();
    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(updateScale);
    });
    observer.observe(el);

    const timer = setTimeout(updateScale, 80);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [cardW, cardH, maxScale, minScale, padding]);

  const styledHtml = useMemo(() => {
    const doc = String(html || "");
    const fitStyle = `<style>
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        height: 100% !important;
        overflow: hidden !important;
        background: transparent !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
      }
      .cert-card, .cert-container {
        margin: auto !important;
      }
    </style>`;
    if (/<\/head>/i.test(doc)) {
      return doc.replace(/<\/head>/i, `${fitStyle}</head>`);
    }
    return `<!DOCTYPE html><html><head><meta charset="UTF-8">${fitStyle}</head><body>${doc}</body></html>`;
  }, [html]);

  return (
    <div
      ref={containerRef}
      className={`w-full h-full flex-1 min-h-0 overflow-hidden flex items-center justify-center p-3 ${className}`}
    >
      <div
        className="flex-shrink-0 flex items-center justify-center"
        style={{
          width: `${Math.floor(cardW * scale)}px`,
          height: `${Math.floor(cardH * scale)}px`,
        }}
      >
        <div
          className="bg-white rounded-xl shadow-2xl overflow-hidden flex-shrink-0"
          style={{
            width: `${cardW}px`,
            height: `${cardH}px`,
            transform: `scale(${scale})`,
            transformOrigin: "center center",
          }}
        >
          <iframe
            title={title}
            srcDoc={styledHtml}
            className="w-full h-full border-none"
            sandbox={sandbox}
            scrolling="no"
          />
        </div>
      </div>
    </div>
  );
};

export default ScaledCertificateFrame;
