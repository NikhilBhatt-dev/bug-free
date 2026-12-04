export const JOB_CATEGORIES = [
  ["Full-stack developer", "Full-stack developer"],
  [
    "Software Development Engineer(SDE)",
    "Software Development Engineer (SDE)",
  ],
  ["Full-stack Developer with AI", "Full-stack Developer with AI"],
  ["Other", "Other"],
];

export const APPLICATION_STATUSES = [
  ["saved", "Saved"],
  ["ready", "Ready"],
  ["applied", "Applied"],
  ["interviewing", "Interview"],
  ["offer", "Offer"],
  ["rejected", "Rejected"],
  ["withdrawn", "Withdrawn"],
];

export function formatCategory(value) {
  return JOB_CATEGORIES.find(([key]) => key === value)?.[1] || value;
}
