// The Sort By choices of the My Training tables, as the Campaigns gallery
// offers its own: only what makes sense for each table. Each choice is the
// column and direction it sorts by; a click on a column header still sorts
// by that column until the next choice is picked.
export const SORT_OPTIONS = {
  pending: [
    { label: "Latest Assigned", key: "assignedDate", direction: "desc" },
    { label: "Oldest Assigned", key: "assignedDate", direction: "asc" },
    { label: "Due Soonest", key: "dueDate", direction: "asc" },
    { label: "Training Name A-Z", key: "TrainingPathName", direction: "asc" },
  ],
  historical: [
    { label: "Latest Assigned", key: "assignedDate", direction: "desc" },
    { label: "Oldest Assigned", key: "assignedDate", direction: "asc" },
    { label: "Most Points", key: "scoredPoints", direction: "desc" },
    { label: "Training Name A-Z", key: "TrainingPathName", direction: "asc" },
  ],
};

export const DEFAULT_SORT = "Latest Assigned";

export const sortOption = (tab, label) =>
  (SORT_OPTIONS[tab] || SORT_OPTIONS.pending).find((o) => o.label === label) ||
  (SORT_OPTIONS[tab] || SORT_OPTIONS.pending)[0];
