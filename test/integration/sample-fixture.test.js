const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("Tasklist sample fixtures", () => {
  beforeEach(async () => {
    await lumine.packages.activatePackage("language-tasklist");
  });

  it("parses sample.tasklist without error", async () => {
    const editor = await lumine.workspace.open(
      path.join(__dirname, "../../spec/fixtures", "sample.tasklist"),
    );
    const languageMode = editor.getBuffer().getLanguageMode();
    await languageMode.ready;

    assert.equal(editor.getGrammar().scopeName, "text.tasklist");
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    const root = editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => node.parent == null);
    assert.ok(root.descendantsOfType("task").length > 0);
    assert.ok(root.descendantsOfType("bold").length > 0);
  });
});
