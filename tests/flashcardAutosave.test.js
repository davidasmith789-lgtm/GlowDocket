import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/components/FlashcardsHub.jsx", import.meta.url), "utf8");

function sourceBetween(start, end) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0 && endIndex > startIndex, `Missing editor code: ${start}`);
  return source.slice(startIndex, endIndex);
}

function createEditorHarness() {
  const requests = [];
  const fakeClient = {
    rpc(name, args) {
      if (name === "flashcard_reward_summary") return Promise.resolve({ data: null });
      assert.equal(name, "save_flashcard_deck");
      const { promise, resolve } = Promise.withResolvers();
      requests.push({ payload: args.deck_payload, resolve });
      return promise;
    },
  };

  // Exercise the component's real editor handlers without a DOM or a live account.
  const editor = runInNewContext(`
    let editor, dirty, saving, saveError, timer, cleanup, autosaveEffect;
    const editorSession = { current: null };
    const useCallback = (callback) => callback;
    const useEffect = (callback) => { autosaveEffect = callback; };
    const setEditor = (value) => { editor = value; };
    const setDirty = (value) => { dirty = value; };
    const setSaving = (value) => { saving = value; };
    const setSaveError = (value) => { saveError = value; };
    const setTimeout = (callback) => { timer = callback; return callback; };
    const clearTimeout = (callback) => { if (timer === callback) timer = undefined; };
    const load = () => {};
    const publicProfile = {}, reduceMotion = true, rewardSummary = null;
    const parseFlashcardTags = () => [];
    const stripFlashcardProfileTags = (tags) => tags;
    ${sourceBetween("const hasBothCardSides", "export default function")}
    ${sourceBetween("  const openEditor", "  const openDeck")}
    ${sourceBetween("  const save = useCallback", "  const toggleDeckStar")}
    ({
      openEditor, change, save,
      state: () => ({ editor, dirty, saving, saveError }),
      nextAutosave() {
        cleanup?.();
        cleanup = autosaveEffect();
        return timer;
      }
    });
  `, { getSupabaseBrowserClient: () => fakeClient });
  return { ...editor, requests };
}

const card = { id: "card-a", front: "Question", back: "Answer" };
const blankDeck = { title: "QA", course_name: "Math", tags: "", visibility: "private", cards: [card] };

test("autosave keeps changes made during a slow initial save and writes them to the same deck", async () => {
  const editor = createEditorHarness();
  editor.openEditor(blankDeck);
  editor.change("description", "First edit");
  const first = editor.nextAutosave()();
  await Promise.resolve();
  assert.equal(editor.state().saving, true);
  assert.equal(editor.requests[0].payload.description, "First edit");

  editor.change("cards", [{ ...card, back: "Latest answer" }]);
  editor.change("description", "Latest edit");
  assert.equal(editor.nextAutosave(), undefined);
  await editor.save();
  assert.equal(editor.requests.length, 1);
  editor.requests[0].resolve({ data: "saved-deck" });
  await first;

  assert.equal(editor.state().dirty, true);
  const next = editor.nextAutosave()();
  await Promise.resolve();
  assert.equal(editor.requests[1].payload.id, "saved-deck");
  assert.equal(editor.requests[1].payload.description, "Latest edit");
  assert.equal(editor.requests[1].payload.cards[0].back, "Latest answer");
  editor.requests[1].resolve({ data: "saved-deck" });
  await next;
  assert.equal(editor.state().dirty, false);
  assert.equal(editor.nextAutosave(), undefined);
});

test("clearing a saved card blocks autosave and failed writes keep the draft available to retry", async () => {
  const editor = createEditorHarness();
  editor.openEditor({ ...blankDeck, id: "saved-deck" });
  editor.change("cards", [{ ...card, front: "", back: "" }]);
  await editor.nextAutosave()();
  assert.equal(editor.requests.length, 0);
  assert.match(editor.state().saveError, /Finish both sides of card 1/);
  assert.equal(editor.state().dirty, true);

  editor.change("cards", [{ ...card, front: "Rewritten question" }]);
  const pending = editor.nextAutosave()();
  await Promise.resolve();
  editor.requests[0].resolve({ error: { message: "Connection lost" } });
  await pending;
  assert.equal(editor.state().dirty, true);
  assert.match(editor.state().saveError, /Connection lost/);
  assert.equal(editor.nextAutosave(), undefined);

  const retry = editor.save();
  await Promise.resolve();
  assert.equal(editor.requests[1].payload.cards[0].front, "Rewritten question");
  assert.equal(editor.requests[1].payload.cards[0].id, card.id);
  editor.requests[1].resolve({ data: "saved-deck" });
  await retry;
  assert.equal(editor.state().dirty, false);
  assert.equal(editor.state().saveError, "");
});
