const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Conservative tasklist indentation", () => {
  let editor;

  beforeEach(async (t) => {
    editor = await globalThis.grammarFixtures.open(t, "language-tasklist", "text.tasklist");
    editor.update({ tabLength: 4, softTabs: true });
    await editor.whenGrammarSettled();
  });

  for (const [name, source, row, columns] of [
    ["a header", "Project:", 0, 4],
    ["a task with a colon", "☐ Remember:", 0, 0],
    ["a note with a colon", "• Note:", 0, 0],
    ["a chapter with a colon", "# Chapter:", 0, 0],
    ["a nested task", "Project:\n    ☐ Task", 1, 4],
  ]) {
    it(`keeps the intended level after ${name}`, async () => {
      editor.setText(source);
      await editor.whenGrammarSettled();
      editor.setCursorBufferPosition([row, Infinity]);
      editor.insertText("\n", { autoIndent: true, autoIndentNewline: true });
      await editor.whenGrammarSettled();
      assert.equal(editor.lineTextForBufferRow(row + 1), " ".repeat(columns));
      assert.equal(editor.getCursorBufferPosition().column, columns);
    });
  }
});
