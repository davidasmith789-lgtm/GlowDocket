import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assessmentDateInputValue } from "../src/assessmentUtils.js";
import { parsePastedAssignmentRows } from "../src/bulkImportUtils.js";
import { summarizeWorkload } from "../src/workloadUtils.js";

const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
const now = new Date(2026, 11, 28);

test("assignment entry, calendar prefill and editing retain the selected year", () => {
  assert.match(app, /onChange\(selectedMonth, selectedDay, Number\(selectedYear\) \|\| null\)/);
  assert.match(app, /const newTask = \{[^}]*dueYear,\s*dueMonth:/);
  assert.match(app, /setDueYear\(date.getFullYear\(\)\)/);
  assert.match(app, /editingTask.dueYear, .*handleEditFieldChange\("dueYear", year\)/);
  assert.equal(assessmentDateInputValue({ dueYear: 2027, dueMonth: 1, dueDay: 2 }, 2026), "2027-01-02");
  assert.equal(assessmentDateInputValue({ dueMonth: 1, dueDay: 2 }, 2026), "2026-01-02");
});

test("a December workload includes January of the next year only for a spanning week", () => {
  const [task] = parsePastedAssignmentRows("Math, Review, 1/2/2027", ["Math"], { now });
  assert.equal(task.dueYear, 2027);
  assert.match(app, /dueYear: hasValidDate \? year : null/);
  const tasks = [task, { ...task, dueYear: 2026 }];
  assert.deepEqual(summarizeWorkload(tasks, "week", { now }).tasks, [task]);
  assert.equal(summarizeWorkload(tasks, "month", { now }).taskCount, 0);
  assert.deepEqual(summarizeWorkload(tasks, "today", { now: new Date(2027, 0, 2) }).tasks, [task]);
});
