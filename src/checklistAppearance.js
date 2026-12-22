// Each entry pairs a user-facing label with the theme color it follows by default.
export const widgetColors = [
  ["checklistWidget", "Widget background", "surface"],
  ["checklistFrame", "Widget border", "border"],
  ["checklistHeader", "Widget header background", "surface"],
  ["checklistHeading", "Widget header text", "text"],
  ["checklistControls", "Header buttons", "surfaceAlt"],
  ["checklistIcons", "Header button symbols", "text"],
];

export const listColors = [
  ["checklistTitle", "List title", "text"],
  ["checklistSurface", "Item background", "surface"],
  ["checklistText", "Item text", "text"],
  ["checklistOutline", "Item border", "border"],
  ["checklistAccent", "Checked boxes and active pin", "primary"],
  ["checklistEmptyBox", "Empty checkboxes", "input"],
  ["checklistDone", "Completed item text", "checklistText"],
  ["checklistEntry", "New item box", "input"],
  ["checklistEntryText", "New item text", "text"],
  ["checklistAdd", "Add button", "primary"],
  ["checklistAddText", "Add button text", "primaryText"],
  ["checklistDate", "Date and Clear buttons", "surfaceAlt"],
  ["checklistDateText", "Date and Clear text", "text"],
  ["checklistTimeLeft", "Time remaining", "muted"],
  ["checklistDelete", "Delete symbol", "danger"],
  ["checklistGrip", "Drag handle", "checklistText"],
];

export const checklistFields = [...widgetColors, ...listColors];
export const checklistVariable = (key) => "--" + key.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase());

export function checklistPalette(settings, defaults) {
  const builtIn = Array.from({ length: 5 }, (_, i) => {
    const id = `checklistPalette${i + 1}`;
    return { id, name: settings.checklistColorNames?.[id] ?? `Color ${i + 1}`,
      color: settings.customColors?.[id] || defaults[id], builtIn: true };
  });
  return [...builtIn, ...(settings.extraChecklistColors || [])];
}

export function checklistOverrides(colors = {}) {
  return Object.fromEntries(listColors
    .filter(([key]) => /^#[0-9a-f]{6}$/i.test(colors[key]))
    .map(([key]) => [checklistVariable(key), colors[key]]));
}
