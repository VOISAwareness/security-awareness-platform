import { useState } from 'react';

import { useUserType } from '../UserTypeContext/UserTypeContext';
import { api } from '../services/api';
import { campaignPoints, pointsNow, readPoints, POINTS_LIMIT } from '../services/campaignPoints';
import { GAMIFICATION_EVENTS } from '../services/gamificationPoints';
import { actorFor } from '../services/identity';

/**
 * Changes one campaign's own points (services/campaignPoints.js). Saved
 * against the version that was read: if someone else changed them meanwhile,
 * the points as they are now are shown and nothing is overwritten.
 *
 * `campaign` needs campaignId, pointsRules and pointsVersion; `onSaved` gets
 * { pointsRules, pointsVersion, ... } as saved (or as they are now, after a
 * clash), so the screen shows the same.
 */
export default function CampaignPointsEditor({ campaign, enginePoints, onClose, onSaved, isDark = false }) {
  const { user } = useUserType?.() || {};
  const shown = campaignPoints(campaign, enginePoints);
  const [version, setVersion] = useState(shown.version);
  const [values, setValues] = useState(() =>
    Object.fromEntries(GAMIFICATION_EVENTS.map((name) => [name, shown.points[name] ?? ''])),
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const save = async () => {
    const { points, problem } = readPoints(values);
    if (problem) {
      setMessage({ error: true, text: problem });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const saved = await api.campaigns.setPoints(campaign.campaignId, {
        points,
        pointsVersion: version,
        actor: actorFor(user),
        role: user?.role || '',
      });
      onSaved?.(saved);
      onClose?.();
    } catch (e) {
      const now = pointsNow(e);
      if (now) {
        // someone else saved first: theirs, to look at and change again
        setVersion(Number(now.pointsVersion) || 0);
        setValues(Object.fromEntries(GAMIFICATION_EVENTS.map((name) => [name, now.pointsRules?.[name] ?? ''])));
        onSaved?.(now);
      }
      setMessage({ error: true, text: e?.message || 'The points could not be saved.' });
    } finally {
      setSaving(false);
    }
  };

  const panel = isDark ? 'bg-[#1C1E24] text-white border-white/10' : 'bg-white text-slate-900 border-slate-200';
  const field = isDark
    ? 'bg-[#2A2C33] border-white/15 text-white focus:border-[#8ED973]'
    : 'bg-[#F1F5F7] border-slate-300 text-slate-900 focus:border-[#5965A2]';

  return (
    <div
      className="fixed inset-0 z-[2147483646] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6"
      onClick={(e) => {
        e.stopPropagation();
        if (!saving) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="campaign-points-title"
        className={`w-full max-w-[420px] rounded-2xl border shadow-xl p-5 flex flex-col gap-4 font-sans ${panel}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col gap-1">
          <h3 id="campaign-points-title" className="text-[16px] font-voda font-bold tracking-tight">
            Points for this campaign
          </h3>
          <p className={`text-[11.5px] leading-snug ${isDark ? 'text-white/70' : 'text-slate-500'}`}>
            Everyone in this campaign earns these. Changes in the Gamification Engine or to other campaigns
            never change them. They are fixed once the campaign is approved.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          {GAMIFICATION_EVENTS.map((name) => (
            <label key={name} className="flex flex-col gap-1">
              <span className="text-[11px] font-bold">{name}</span>
              <input
                type="number"
                step="1"
                min={-POINTS_LIMIT}
                max={POINTS_LIMIT}
                value={values[name]}
                disabled={saving}
                onChange={(e) => setValues((prev) => ({ ...prev, [name]: e.target.value }))}
                className={`h-8 rounded-lg border px-2.5 text-[12px] font-semibold outline-none ${field}`}
              />
            </label>
          ))}
        </div>

        {message && (
          <p role="alert" className={`text-[11.5px] font-semibold ${message.error ? 'text-[#E60000]' : ''}`}>
            {message.text}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onClose?.()}
            disabled={saving}
            className={`px-4 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${
              isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-slate-100 hover:bg-slate-200'
            }`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="px-5 py-1.5 rounded-full bg-[#E60000] hover:bg-[#cc0000] text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save points'}
          </button>
        </div>
      </div>
    </div>
  );
}

