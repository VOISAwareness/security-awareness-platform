import { Suspense, lazy, useEffect } from 'react';
import { createPortal } from 'react-dom';

import PageLoading from '../../GlobalComponents/PageLoading';

// The Gamification Engine screen itself, loaded when the pop-up first opens.
const GamificationEngine = lazy(() => import('./GamificationEngine'));

/**
 * The Gamification Engine screen as a pop-up over the campaign wizard (it is
 * no longer in the side menu). With `campaignId`: that campaign's own points
 * (services/campaignPoints.js). Without: the engine's defaults, which new
 * campaigns start with (an Admin's). `onSaved` gets the campaign's points as
 * saved, so the wizard's card shows them at once. Esc, the backdrop or Done
 * closes it.
 */
export default function GamificationPointsPopup({ campaignId = null, onClose, onSaved, isDark = false }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[2147483646] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => onClose?.()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={campaignId ? 'Gamification points for this campaign' : 'Gamification Engine'}
        className={`relative w-[min(1500px,96vw)] h-[min(900px,92vh)] rounded-2xl overflow-auto shadow-2xl pt-4 ${
          isDark ? 'bg-[#0F1013]' : 'bg-[#F4F6F8]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <Suspense fallback={<PageLoading show isDark={isDark} surface="page" />}>
          <GamificationEngine campaignId={campaignId} onClose={onClose} onSaved={onSaved} />
        </Suspense>
      </div>
    </div>,
    document.body,
  );
}
