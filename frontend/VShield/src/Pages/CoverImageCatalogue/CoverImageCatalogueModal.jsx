import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Search, X, Check, RotateCw } from 'lucide-react';
import { coverSnapshot, loadCovers } from '../../services/coverCatalogue';

/*
  The ready-made scenario covers (docs/database.md section 1.27).

  GET /cover-images returns the whole catalogue in one answer, so it is
  fetched once and searched here in the browser: 50 entries is far too few to
  be worth a server-side query, and the pictures themselves come straight from
  CloudFront at /covers/<CoverImageID>.png, cached at the edge with no expiry
  and no presigning.

  The catalogue only changes when a maintainer reseeds it, so it is kept for
  the life of the page: reopening the picker costs nothing.
*/

export default function CoverImageCatalogueModal({
  isOpen,
  onClose,
  onSelect,
  selectedId = null,
}) {
  const [covers, setCovers] = useState(() => coverSnapshot());
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const searchRef = useRef(null);
  // The catalogue is read once per page, not once per open.
  const asked = useRef(false);

  const read = useCallback(({ fresh = false } = {}) => {
    asked.current = true;
    return loadCovers({ force: fresh })
      .then((rows) => {
        setCovers(rows);
        setError('');
      })
      .catch((e) => {
        // Whatever is already on screen stays: a failed refresh should not
        // empty a catalogue the author is still choosing from.
        setError(e?.message || 'The cover catalogue could not be loaded.');
      });
  }, []);

  // Opening asks for the catalogue; the answer arrives in the callbacks above,
  // so nothing is set while the effect runs.
  useEffect(() => {
    if (isOpen && !asked.current) read();
  }, [isOpen, read]);

  const retry = () => {
    setError('');
    read({ fresh: true });
  };

  // Escape closes, and the search box takes focus so typing filters at once.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    const focus = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focus);
    };
  }, [isOpen, onClose]);

  // Every word typed must match the name or one of the tags, so "phishing
  // mobile" narrows rather than widens.
  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return covers;
    return covers.filter((cover) => {
      const haystack = `${cover.title} ${(cover.tags || []).join(' ')}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [covers, query]);

  if (!isOpen) return null;

  // Nothing yet and nothing wrong: still reading.
  const isLoading = !covers.length && !error;
  const isFailed = Boolean(error) && !covers.length;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="relative w-full max-w-[900px] max-h-[85vh] rounded-xl bg-white dark:bg-[#15161a] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden flex flex-col"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Cover image catalogue"
      >
        {/* HEADER */}
        <div className="h-[58px] px-5 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-white/10 flex-shrink-0">
          <h2 className="text-[13px] font-voda font-bold uppercase tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            Cover Image Catalogue
          </h2>

          <div className="relative flex-1 max-w-[320px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or tag"
              aria-label="Search covers by name or tag"
              className="w-full h-[32px] pl-8 pr-3 rounded-md border border-slate-300 dark:border-white/10 bg-white dark:bg-[#18191f] text-slate-800 dark:text-white text-[11px] placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400 dark:focus:ring-white/30"
            />
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close the cover image catalogue"
            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 dark:text-slate-300 transition-all flex-shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* CONTENT */}
        <div className="p-5 overflow-y-auto flex-1">
          {isLoading && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-lg border border-slate-200 dark:border-white/10 overflow-hidden animate-pulse"
                >
                  <div className="w-full h-[135px] bg-slate-100 dark:bg-[#18191f]" />
                  <div className="p-3 space-y-2">
                    <div className="h-2 rounded bg-slate-100 dark:bg-[#18191f]" />
                    <div className="h-[30px] rounded bg-slate-100 dark:bg-[#18191f]" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {isFailed && (
            <div className="min-h-[220px] flex flex-col items-center justify-center text-center gap-3">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300">
                <ImageIcon className="w-6 h-6" />
              </div>
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 max-w-sm">
                {error}
              </p>
              <button
                type="button"
                onClick={retry}
                className="h-[30px] px-4 rounded-md bg-[#06080D] dark:bg-white text-white dark:text-black text-[9px] font-bold uppercase flex items-center justify-center gap-1.5 hover:opacity-90 transition-all"
              >
                <RotateCw className="w-3 h-3" />
                Try again
              </button>
            </div>
          )}

          {!isLoading && !isFailed && !results.length && (
            <div className="min-h-[220px] flex flex-col items-center justify-center text-center gap-2">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300">
                <ImageIcon className="w-6 h-6" />
              </div>
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                {covers.length ? `No cover matches "${query}"` : 'The catalogue is empty'}
              </p>
              {Boolean(covers.length) && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 underline underline-offset-2"
                >
                  Clear search
                </button>
              )}
            </div>
          )}

          {!isLoading && !isFailed && Boolean(results.length) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {results.map((cover) => {
                const isChosen = selectedId && cover.id === selectedId;
                return (
                  <div
                    key={cover.id}
                    className={`flex flex-col rounded-lg border bg-white dark:bg-[#202127] overflow-hidden transition-all hover:shadow-md ${
                      isChosen
                        ? 'border-slate-900 dark:border-white'
                        : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                    }`}
                  >
                    <div className="w-full h-[135px] bg-slate-100 dark:bg-[#18191f] overflow-hidden">
                      <img
                        src={cover.image}
                        alt={cover.title}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                      />
                    </div>

                    <div className="p-3 flex flex-col flex-1">
                      <h3
                        className="text-[10px] font-voda font-bold uppercase dark:text-white truncate"
                        title={cover.title}
                      >
                        {cover.title}
                      </h3>

                      {Boolean(cover.tags?.length) && (
                        <div className="flex flex-wrap gap-1 mt-1.5 min-h-[16px]">
                          {cover.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 text-[8px] font-semibold"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-auto pt-3">
                        <button
                          type="button"
                          onClick={() => onSelect?.(cover)}
                          className="w-full h-[30px] rounded-md bg-[#06080D] dark:bg-white text-white dark:text-black text-[8px] font-bold uppercase flex items-center justify-center gap-1 hover:opacity-90 transition-all"
                        >
                          <Check className="w-3 h-3" />
                          {isChosen ? 'Selected' : 'Select'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* FOOTER */}
        {!isLoading && !isFailed && Boolean(covers.length) && (
          <div className="h-[38px] px-5 flex items-center justify-between border-t border-slate-200 dark:border-white/10 flex-shrink-0">
            <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {results.length === covers.length
                ? `${covers.length} covers`
                : `${results.length} of ${covers.length} covers`}
            </span>
            {Boolean(error) && (
              <span className="text-[9px] font-semibold text-amber-600 dark:text-amber-400">
                Showing the last loaded catalogue
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
