import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const appSource = fs.readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
const componentsSource = fs.readFileSync(new URL("../src/components/AppDisplayComponents.jsx", import.meta.url), "utf8");

test("single-panel settings stay open without a minimize control", () => {
  for (const title of ["Calendar Display", "Class Repeats", "Privacy & Data"]) {
    const openingTag = appSource.match(new RegExp(`<SettingsCard title="${title}"[^>]*>`))?.[0] || "";
    assert.match(openingTag, /collapsible=\{false\}/, `${title} should not be collapsible`);
  }

  assert.match(componentsSource, /const expanded = !collapsible \|\|/);
  assert.match(componentsSource, /\{collapsible && \(/);
  assert.doesNotMatch(appSource.match(/<SettingsCard title="Add Email & Enable Cross-Device Sync"[^>]*>/)?.[0] || "", /collapsible=\{false\}/);
});

test("both checklist panels start open and retain their collapse controls", () => {
  for (const title of ["Checklist Deadlines", "Checklist Appearance"]) {
    assert.ok(appSource.includes(`<SettingsCard title="${title}" defaultOpen className="settings-section-wide`));
  }
  assert.match(componentsSource, /useState\(defaultOpen\)/);
});

test("checklist settings and widget share date overrides and the studio color editor", () => {
  const panel = appSource.split('settingsSection === "checklists" && (').at(-1).split('settingsSection === "reminders"')[0];
  assert.match(panel, /checklists\.map\(\(list\)/);
  assert.ok(panel.includes("checked={showChecklistDates(list, userSettings)}"));
  assert.ok(panel.includes("setChecklistDates(list.id, event.target.checked)"));
  assert.ok(panel.includes("setChecklistDates(list.id, null)"));
  assert.ok(appSource.includes("setChecklistDates(selectedList.id,"));
  assert.ok(panel.includes('renderThemeColorControls("Checklists")'));
  assert.ok(appSource.includes("{renderThemeColorControls(group)}"));
  assert.doesNotMatch(panel, /Open Checklist Color Studio/);
});

test("saved colors use the name field in place of a second label", () => {
  assert.ok(appSource.includes("heading || <span>{label}</span>"));
  const choices = appSource.split('className="checklist-choice-grid"')[1].split("<h5>Checklist widget")[0];
  assert.match(choices, /checklist-choice-heading[\s\S]*?value=\{choice.name\}/);
  assert.equal(choices.match(/type="text"/g).length, 1);
});

test("checklist appearance keeps the save note inline and Add color above the palette", () => {
  assert.match(appSource, /title="Checklist Appearance"[^>]*headerNote="Colors save automatically/);
  assert.match(componentsSource, /<h4>\{title\}\{headerNote &&/);
  const section = appSource.split('className="checklist-color-settings"')[1].split("<h5>Checklist widget")[0];
  assert.match(section, /checklist-color-tips[\s\S]*checklist-palette-toolbar[\s\S]*\+ Add color[\s\S]*checklist-choice-grid/);
});
