import "./action-icon.css";

const paths = {
  ai: "M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z",
  edit: "M4 20h4L20 8l-4-4L4 16z",
  copy: "M8 8h12v12H8zM4 16V4h12",
  save: "M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6",
  cancel: "M6 6l12 12M18 6L6 18",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  book: "M12 6q-5-3-10-1v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  connect: "M9 7V3m6 4V3M7 7h10v4a5 5 0 0 1-10 0zm5 9v5",
  trash: "M3 6h18M8 6V3h8v3m3 0-1 15H6L5 6m5 4v7m4-7v7",
  back: "M19 12H5m6-6-6 6 6 6",
  check: "M4 12l5 5L20 6",
  download: "M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4",
  upload: "M12 15V3m-4 4 4-4 4 4M4 16v4h16v-4",
  restore: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2",
  photo: "M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M16 8h.01",
  search: "M15.5 15.5 21 21M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  list: "M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01",
  shuffle:
    "M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3c1.5 0 2.7-1 4-3m4-6c1.3-2 2.5-3 4-3h3m-3-3 3 3-3 3",
};

export function ActionIcon({ kind }: { kind: keyof typeof paths }) {
  return (
    <span className="actionIcon" data-kind={kind} aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={paths[kind]} />
      </svg>
    </span>
  );
}
