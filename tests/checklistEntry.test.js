import test from "node:test";
import assert from "node:assert/strict";
import { splitChecklistLines } from "../src/checklistUtils.js";

test("single checklist entries retain punctuation and internal spaces", () => {
  assert.deepEqual(splitChecklistLines("  Read  1, 2 and 3  "), ["Read  1, 2 and 3"]);
  assert.deepEqual(splitChecklistLines("  \n\t"), []);
});

test("pasted checklists keep order and repeats across line endings", () => {
  assert.deepEqual(splitChecklistLines(" A\r\n\r\nB\r C \nA\n"), ["A", "B", "C", "A"]);
});
