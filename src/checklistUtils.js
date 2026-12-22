// Local profiles, imports and cloud sync can all supply legacy descriptions.
export function mergeChecklistDetails(lists) {
  return lists.map((list) => {
    if (!list.items?.some((item) => typeof item.body === "string")) return list;
    return {
      ...list,
      items: list.items.map((item) => {
        if (typeof item.body !== "string") return item;
        const { body, ...step } = item;
        if (body.trim()) step.text = [step.text, body].filter(Boolean).join("\n");
        return step;
      }),
    };
  });
}

export function showChecklistDates(list, settings) {
  return list?.showDueDates ?? (settings.checklistDatesEnabled !== false);
}

export function splitChecklistLines(text) {
  return text.split(/\r\n?|\n/).map((line) => line.trim()).filter(Boolean);
}

/* Deadline parsing and display helpers for standalone checklist items. */
export function getChecklistDeadline(item) {
  if (!item?.dueDate) return null;

  const time = /^\d{2}:\d{2}$/.test(item.dueTime || "")
    ? item.dueTime
    : "23:59";
  const deadline = new Date(`${item.dueDate}T${time}:00`);
  return Number.isNaN(deadline.getTime()) ? null : deadline;
}

export function formatChecklistCountdown(item, now = new Date()) {
  const deadline = getChecklistDeadline(item);
  if (!deadline) return "";

  const difference = deadline.getTime() - now.getTime();
  if (difference < -60000) return "Overdue";
  if (difference <= 60000) return "Due now";

  const totalMinutes = Math.ceil(difference / 60000);
  if (totalMinutes >= 1440) {
    const days = Math.ceil(totalMinutes / 1440);
    return `${days} day${days === 1 ? "" : "s"} left`;
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (totalMinutes < 720) return hours > 0 ? `${hours}h ${minutes}m left` : `${minutes}m left`;
  return `${Math.max(1, Math.floor(totalMinutes / 60))}h left`;
}

export function formatChecklistDate(item) {
  const deadline = getChecklistDeadline(item);
  if (!deadline) return "";
  const month = String(deadline.getMonth() + 1).padStart(2, "0");
  const day = String(deadline.getDate()).padStart(2, "0");
  return `${month}/${day}/${String(deadline.getFullYear()).slice(-2)}`;
}

export function formatChecklistDeadline(item) {
  const deadline = getChecklistDeadline(item);
  if (!deadline) return "";

  const dateLabel = formatChecklistDate(item);
  if (!item.dueTime) return dateLabel;
  return `${dateLabel} · ${deadline.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}
