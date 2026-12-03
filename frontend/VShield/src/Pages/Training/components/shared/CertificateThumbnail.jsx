import { useRef, useState, useEffect, useMemo } from "react";
import { parseCertificateDimensions } from "../../../../services/certificateLayout";
import { resolveCertificateHtml } from "../../../../services/certificateExport";

export const CertificateThumbnail = ({
  certificate,
  userName = "Abhay H S",
  trainingPathName = "Anti-Phishing & Social Engineering Remediation",
  completionDate = "18-Sep-2026",
}) => {
  const containerRef = useRef(null);
  const [scale, setScale] = useState(0.25);

  const { width: cardW, height: cardH } = useMemo(
    () => parseCertificateDimensions(certificate["Certificate(html)"]),
    [certificate],
  );

  useEffect(() => {
    if (!containerRef.current) return;

    const updateScale = () => {
      if (containerRef.current) {
        const width = containerRef.current.clientWidth || containerRef.current.offsetWidth;
        const height = containerRef.current.clientHeight || containerRef.current.offsetHeight;
        if (width > 0) {
          const nextScale = height > 0 ? Math.min(width / cardW, height / cardH) : width / cardW;
          setScale(nextScale);
        }
      }
    };

    updateScale();
    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(updateScale);
    });
    observer.observe(containerRef.current);

    const timer = setTimeout(updateScale, 100);

    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [cardW, cardH]);

  const renderedHtml = useMemo(
    () =>
      resolveCertificateHtml(certificate, {
        userName,
        trainingPathName,
        completionDate,
      }),
    [certificate, userName, trainingPathName, completionDate],
  );

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative overflow-hidden bg-slate-950 flex items-center justify-center pointer-events-none select-none"
    >
      <div
        style={{
          width: `${cardW}px`,
          height: `${cardH}px`,
          transform: `scale(${scale})`,
          transformOrigin: "center center",
          flexShrink: 0,
        }}
      >
        <iframe
          title={`Thumbnail-${certificate.TrainingCertificateID}`}
          srcDoc={renderedHtml}
          className="w-full h-full border-none pointer-events-none"
          sandbox="allow-same-origin"
          scrolling="no"
        />
      </div>
    </div>
  );
};
