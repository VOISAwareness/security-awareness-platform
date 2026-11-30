// The end of a people dropdown that searches the directory a page at a time
// (services/people.js usePeopleSearch): "Searching…", "No one matches", an
// error with a retry, or "Show more" while there are more pages.
const PeopleSearchFooter = ({ search, isDark = false }) => {
  const { people, loading, error, hasMore, loadMore, reload } = search;
  const quiet = `px-2 py-1.5 text-[9.5px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`;
  const button = `mx-auto my-1 px-3 py-1 rounded-lg text-[9.5px] font-bold cursor-pointer disabled:cursor-wait disabled:opacity-60 ${
    isDark ? 'bg-white/10 text-white hover:bg-white/15' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
  }`;
  const stop = (fn) => (e) => {
    e.stopPropagation();
    fn();
  };
  if (error) {
    return (
      <button type="button" className={button} onClick={stop(reload)}>
        Could not load people. Try again
      </button>
    );
  }
  if (!people.length) return <p className={quiet}>{loading ? 'Searching…' : 'No one matches.'}</p>;
  if (!hasMore) return null;
  return (
    <button type="button" className={button} disabled={loading} onClick={stop(loadMore)}>
      {loading ? 'Loading…' : 'Show more'}
    </button>
  );
};

export default PeopleSearchFooter;
