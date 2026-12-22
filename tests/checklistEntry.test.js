import test from "node:test";
import assert from "node:assert/strict";
import { mergeChecklistDetails, showChecklistDates, splitChecklistLines } from "../src/checklistUtils.js";

test("single checklist entries retain punctuation and internal spaces", () => {
  assert.deepEqual(splitChecklistLines("  Read  1, 2 and 3  "), ["Read  1, 2 and 3"]);
  assert.deepEqual(splitChecklistLines("  \n\t"), []);
});

test("pasted checklists keep order and repeats across line endings", () => {
  assert.deepEqual(splitChecklistLines(" A\r\n\r\nB\r C \nA\n"), ["A", "B", "C", "A"]);
});

test("legacy descriptions move into the editable text once without changing deadlines", () => {
  const step = { id: "a", text: "Review", body: "Unit 5\nPractice", dueDate: "2026-12-22", dueTime: "09:00", isDone: true };
  const lists = [{ id: "list", items: [step, { text: "", body: "Notes" }, { text: "Only", body: "" }] }];
  const merged = mergeChecklistDetails(lists);
  assert.deepEqual(merged[0].items, [
    { id: "a", text: "Review\nUnit 5\nPractice", dueDate: "2026-12-22", dueTime: "09:00", isDone: true },
    { text: "Notes" }, { text: "Only" },
  ]);
  assert.equal(step.text, "Review");
  assert.deepEqual(mergeChecklistDetails(JSON.parse(JSON.stringify(merged))), merged);
  merged[0].items[0].text = "Edited";
  assert.equal(mergeChecklistDetails(merged)[0].items[0].text, "Edited");
});

test("dates default to visible and each checklist can override or inherit the setting", () => {
  assert.equal(showChecklistDates({}, {}), true);
  for (const checklistDatesEnabled of [true, false]) {
    const settings = { checklistDatesEnabled };
    assert.equal(showChecklistDates({}, settings), checklistDatesEnabled);
    assert.equal(showChecklistDates({ showDueDates: null }, settings), checklistDatesEnabled);
    assert.equal(showChecklistDates({ showDueDates: false }, settings), false);
    assert.equal(showChecklistDates({ showDueDates: true }, settings), true);
  }
});
