import { Eye } from 'lucide-react';

// Who can see a card's scenario (or draft): "For all" once published, else
// "Only for you". Sits in the card's top-right corner on the Scenarios and
// Start New Campaign galleries and their Drafts tabs.
export const ONLY_FOR_YOU_HINT = 'Can be made available for all after Publishing';

const VisibilityLabel = ({ forAll, className = '' }) => (
  <span
    data-visibility={forAll ? 'all' : 'you'}
    title={forAll ? undefined : ONLY_FOR_YOU_HINT}
    className={`inline-flex items-center gap-1 flex-shrink-0 whitespace-nowrap text-[10px] font-bold text-slate-700 dark:text-slate-300 cursor-default ${className}`}
  >
    <Eye className="w-3 h-3 flex-shrink-0" strokeWidth={2.4} aria-hidden="true" />
    {forAll ? 'For all' : 'Only for you'}
  </span>
);

export default VisibilityLabel;
