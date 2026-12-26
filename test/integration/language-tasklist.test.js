const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

describe("language-tasklist", () => {
  let editor;
  let languageMode;
  let grammar;
  const packagePath = (name) => path.resolve(__dirname, "../../..", name);

  const setUp = async (text) => {
    editor = await lumine.workspace.open();
    editor.setGrammar(grammar);
    editor.setText(text);
    languageMode = editor.getBuffer().getLanguageMode();
    await languageMode.ready;
    await languageMode.atTransactionEnd();
  };

  const scopesAt = (needle, offset = 0) => {
    const index = editor.getText().indexOf(needle);
    assert.notEqual(index, -1);
    const point = editor.getBuffer().positionForCharacterIndex(index + offset);
    return editor.scopeDescriptorForBufferPosition(point).getScopesArray();
  };

  const foldedBufferRanges = () =>
    editor.displayLayer.foldRangesSnapshot().map((range) => [range.start.row, range.end.row]);

  const rootNode = () =>
    editor.getSyntaxNodeAtBufferPosition([0, 0], (node) => node.parent == null);

  beforeEach(async () => {
    await lumine.packages.activatePackage("language-tasklist");
    grammar = lumine.grammars.grammarForScopeName("text.tasklist");
  });

  it("registers only the Tree-sitter tasklist grammar", () => {
    assert.ok(grammar);
    assert.equal(grammar.name, "Tasklist");
    assert.equal(grammar.constructor.name, "TreeSitterGrammar");
  });

  it("selects the tasklist grammar for .tasklist and .todo files", () => {
    assert.equal(lumine.grammars.selectGrammar("notes.tasklist", ""), grammar);
    assert.equal(lumine.grammars.selectGrammar("notes.todo", ""), grammar);
  });

  it("accepts empty documents, leading blank lines and NUL task content", async () => {
    for (const source of ["", "\n", " \t\n\n☐ task\n", "☐ a\0b\n"]) {
      await setUp(source);
      assert.equal(languageMode.tree.rootNode.hasError, false);
      if (source.includes("\0")) {
        assert.equal(languageMode.tree.rootNode.descendantsOfType("inline")[0].text, "a\0b");
      }
    }
  });

  it("keeps whitespace before a header colon outside its title scope", async () => {
    await setUp("Header a :\n");
    const header = rootNode().descendantsOfType("header")[0];
    assert.equal(header.childForFieldName("title").text, "Header a");
    assert.equal(header.childForFieldName("colon").text, ":");
    assert.ok(scopesAt("Header a").includes("text.header.tasklist"));
    assert.ok(!scopesAt(" :").includes("text.header.tasklist"));
    assert.ok(scopesAt(":").includes("punctuation.definition.symbol.header.tasklist"));
  });

  it("keeps nonfinal title colons separate from the final header delimiter", async () => {
    await setUp("");
    for (const source of ["a::", "a: :"]) {
      editor.setText(`${source}\n  Child::\n    ☐ nested\nSibling:\n`);
      await languageMode.atTransactionEnd();
      const root = rootNode();
      assert.equal(root.hasError, false);
      const header = root.descendantsOfType("header")[0];
      assert.equal(header.childForFieldName("title").text, "a:");
      assert.equal(header.childForFieldName("colon").text, ":");
      assert.equal(header.childForFieldName("colon").startPosition.column, source.lastIndexOf(":"));
      assert.ok(scopesAt("a:", 1).includes("text.header.tasklist"));
      assert.ok(!scopesAt("a:", 1).includes("punctuation.definition.symbol.header.tasklist"));
      const finalScope = editor
        .scopeDescriptorForBufferPosition([0, source.length - 1])
        .getScopesArray();
      assert.ok(finalScope.includes("punctuation.definition.symbol.header.tasklist"));
      assert.ok(!finalScope.includes("text.header.tasklist"));
      if (source === "a: :") {
        assert.ok(
          !editor
            .scopeDescriptorForBufferPosition([0, 2])
            .getScopesArray()
            .includes("text.header.tasklist"),
        );
      }
      const parent = root.namedChild(0);
      assert.equal(parent.type, "layout_group");
      const child = parent.childForFieldName("body").namedChild(0);
      assert.equal(child.type, "layout_group");
      assert.equal(
        child.childForFieldName("owner").descendantsOfType("header")[0].childForFieldName("title")
          .text,
        "Child:",
      );
      assert.equal(child.childForFieldName("body").descendantsOfType("task").length, 1);
      assert.equal(editor.isFoldableAtBufferRow(0), true);
      assert.equal(editor.isFoldableAtBufferRow(1), true);
      assert.equal(editor.isFoldableAtBufferRow(2), false);
      editor.unfoldAll();
      editor.foldBufferRow(0);
      assert.deepEqual(foldedBufferRanges(), [[0, 2]]);
      editor.unfoldAll();
      editor.foldBufferRow(1);
      assert.deepEqual(foldedBufferRanges(), [[1, 2]]);
      editor.unfoldAll();
    }
  });

  it("updates title colon scopes and header folding after incremental colon edits", async () => {
    await setUp("a::\n  Child::\n    ☐ nested\nSibling:\n");
    const replace = async (start, end, text) => {
      editor.setTextInBufferRange(
        [
          [0, start],
          [0, end],
        ],
        text,
      );
      await languageMode.atGrammarSettlement();
      assert.equal(rootNode().hasError, false);
      assert.equal(rootNode().descendantsOfType("task").length, 1);
      assert.equal(editor.isFoldableAtBufferRow(1), true);
    };
    await replace(2, 2, " ");
    let header = rootNode().descendantsOfType("header")[0];
    assert.equal(header.childForFieldName("title").text, "a:");
    assert.equal(header.childForFieldName("colon").startPosition.column, 3);
    assert.ok(
      !editor
        .scopeDescriptorForBufferPosition([0, 2])
        .getScopesArray()
        .includes("text.header.tasklist"),
    );
    assert.equal(editor.isFoldableAtBufferRow(0), true);

    await replace(2, 3, "");
    await replace(2, 3, "");
    header = rootNode().descendantsOfType("header")[0];
    assert.equal(header.childForFieldName("title").text, "a");
    assert.equal(header.childForFieldName("colon").startPosition.column, 1);
    await replace(1, 2, "");
    assert.deepEqual(
      rootNode().namedChild(0).childForFieldName("owner").descendantsOfType("header"),
      [],
    );
    assert.ok(!scopesAt("a").includes("text.header.tasklist"));
    assert.equal(editor.isFoldableAtBufferRow(0), false);

    await replace(1, 1, ": :");
    header = rootNode().descendantsOfType("header")[0];
    assert.equal(header.childForFieldName("title").text, "a:");
    assert.equal(header.childForFieldName("colon").startPosition.column, 3);
    assert.ok(scopesAt("a:", 1).includes("text.header.tasklist"));
    assert.ok(
      editor
        .scopeDescriptorForBufferPosition([0, 3])
        .getScopesArray()
        .includes("punctuation.definition.symbol.header.tasklist"),
    );
    assert.equal(editor.isFoldableAtBufferRow(0), true);
  });

  it("updates formatting after adding and removing a previously missing closer", async () => {
    await setUp("*a *b\nAfter\n");
    assert.equal(rootNode().descendantsOfType("bold").length, 0);
    editor.setTextInBufferRange(
      [
        [0, 5],
        [0, 5],
      ],
      "*",
    );
    await languageMode.atTransactionEnd();
    assert.deepEqual(
      rootNode()
        .descendantsOfType("bold")
        .map((node) => node.text),
      ["*a *b*"],
    );
    assert.ok(scopesAt("*a").includes("markup.bold.format.tasklist"));
    editor.setTextInBufferRange(
      [
        [0, 5],
        [0, 6],
      ],
      "",
    );
    await languageMode.atTransactionEnd();
    assert.equal(rootNode().descendantsOfType("bold").length, 0);
    assert.ok(!scopesAt("*a").includes("markup.bold.format.tasklist"));
  });

  it("parses every line form without assigning hierarchy to chapters", async () => {
    await setUp(
      "# Chapter\n  ## indented text\nHeader:\n▷ urgent\n☐ pending\n✔ finished\n✘ rejected\n• note\nplain text\n",
    );

    const root = rootNode();
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    assert.equal(root.descendantsOfType("chapter").length, 1);
    assert.equal(root.descendantsOfType("header").length, 1);
    assert.equal(root.descendantsOfType("task").length, 4);
    assert.equal(root.descendantsOfType("note").length, 1);
    assert.equal(root.descendantsOfType("text_line").length, 2);
  });

  it("preserves line precedence and ASCII-space boundaries", async () => {
    await setUp("☐ task:\n• note:\n# Chapter:\n :\n###   \nHeader:\t\n");

    const lines = rootNode().descendantsOfType("line");
    assert.deepEqual(
      lines.map((line) => line.namedChild(0).type),
      ["task", "note", "chapter", "header", "chapter", "text_line"],
    );
    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
  });

  it("applies stable scopes to line markers and contents", async () => {
    await setUp(
      "▷ urgent item\n☐ pending item\n✔ finished item\n✘ rejected item\n• informational note\n# Chapter title\nHeader title:\n",
    );

    for (const [needle, scope] of [
      ["▷", "punctuation.definition.tick.high.task.tasklist"],
      ["☐", "punctuation.definition.tick.todo.task.tasklist"],
      ["✔", "punctuation.definition.tick.done.task.tasklist"],
      ["✘", "punctuation.definition.tick.fail.task.tasklist"],
      ["•", "punctuation.definition.tick.info.task.tasklist"],
      ["urgent item", "text.high.task.tasklist"],
      ["pending item", "text.todo.task.tasklist"],
      ["finished item", "text.done.task.tasklist"],
      ["rejected item", "text.fail.task.tasklist"],
      ["informational note", "text.info.task.tasklist"],
      ["#", "punctuation.definition.symbol.chapter.tasklist"],
      ["Chapter title", "text.chapter.tasklist"],
      ["Header title", "text.header.tasklist"],
      [":", "punctuation.definition.symbol.header.tasklist"],
    ]) {
      assert.ok(scopesAt(needle).includes(scope));
    }
  });

  it("keeps indentation, separators, and trailing spaces outside task text", async () => {
    await setUp("  ☐ todo  \n");

    const scopesAtColumn = (column) =>
      editor.scopeDescriptorForBufferPosition([0, column]).getScopesArray();
    assert.ok(!scopesAtColumn(0).includes("text.todo.task.tasklist"));
    assert.ok(scopesAtColumn(2).includes("punctuation.definition.tick.todo.task.tasklist"));
    assert.ok(!scopesAtColumn(3).includes("text.todo.task.tasklist"));
    assert.ok(scopesAtColumn(4).includes("text.todo.task.tasklist"));
    assert.ok(!scopesAtColumn(9).includes("text.todo.task.tasklist"));
  });

  it("highlights the five opaque inline formats", async () => {
    await setUp("☐ ~strike~ *bold* _italic_ $math$ `raw` ~~ ** __ $$ ``\n");

    for (const [needle, scope] of [
      ["~strike~", "markup.strike.format.tasklist"],
      ["*bold*", "markup.bold.format.tasklist"],
      ["_italic_", "markup.italic.format.tasklist"],
      ["$math$", "markup.math.format.tasklist"],
      ["`raw`", "markup.raw.format.tasklist"],
      ["~~", "markup.strike.format.tasklist"],
      ["**", "markup.bold.format.tasklist"],
      ["__", "markup.italic.format.tasklist"],
      ["$$", "markup.math.format.tasklist"],
      ["``", "markup.raw.format.tasklist"],
    ]) {
      assert.ok(scopesAt(needle).includes(scope));
    }
  });

  it("keeps done, failed, and formatted contents opaque to nested highlighting", async () => {
    await lumine.packages.activatePackage(packagePath("language-hyperlink"));
    await lumine.packages.activatePackage(packagePath("language-todo"));
    await setUp(
      "☐ active TODO https://example.com\n☐ *TODO https://formatted.example*\n✔ done TODO https://done.example *bold*\n✘ failed FIXME https://failed.example _italic_\n",
    );

    await conditionPromise(() =>
      scopesAt("https://example.com").some((scope) => scope.includes("markup.underline.link")),
    );

    assert.ok(scopesAt("active TODO", 7).includes("storage.type.class.todo"));
    assert.ok(scopesAt("https://example.com").includes("markup.underline.link.hyperlink"));

    for (const [needle, offset] of [
      ["TODO https://formatted.example", 0],
      ["done TODO", 5],
      ["https://done.example", 0],
      ["failed FIXME", 7],
      ["https://failed.example", 0],
    ]) {
      const scopes = scopesAt(needle, offset);
      assert.equal(
        scopes.some((scope) => scope.includes("storage.type.class")),
        false,
      );
      assert.equal(
        scopes.some((scope) => scope.includes("markup.underline.link")),
        false,
      );
    }

    assert.ok(scopesAt("*TODO https://formatted.example*").includes("markup.bold.format.tasklist"));
    assert.ok(!scopesAt("*bold*").includes("markup.bold.format.tasklist"));
    assert.ok(!scopesAt("_italic_").includes("markup.italic.format.tasklist"));
  });

  it("indents only after parsed header lines", async () => {
    await setUp("");

    for (const text of ["Header:", "Header:   ", "plain text:"]) {
      editor.setText(text);
      await languageMode.atTransactionEnd();
      editor.setCursorBufferPosition([0, Infinity]);
      editor.getLastSelection().insertText("\n", {
        autoIndent: true,
        autoIndentNewline: true,
      });
      await languageMode.atTransactionEnd();
      assert.equal(editor.lineTextForBufferRow(1), "  ");
    }

    for (const text of [
      ":",
      "☐ no colon",
      "☐ task:",
      "# Chapter:",
      "• note:",
      "Header:\t",
      "☐ task:\t",
    ]) {
      editor.setText(text);
      await languageMode.atTransactionEnd();
      editor.setCursorBufferPosition([0, Infinity]);
      editor.getLastSelection().insertText("\n", {
        autoIndent: true,
        autoIndentNewline: true,
      });
      await languageMode.atTransactionEnd();
      assert.equal(editor.lineTextForBufferRow(1), "");
    }
  });

  it("folds chapters and nested headers without folding task or prose groups", async () => {
    await setUp(
      "# Parent\nHeader:\n  Child:\n    ☐ task\n      ☐ nested task\n  Sibling:\n## Subchapter\ntext\n# Empty\nPlain\n  indented\n☐ task\n  ☐ nested\n",
    );

    assert.equal(editor.languageMode.tree.rootNode.hasError, false);
    for (const row of [0, 1, 2, 6, 8]) assert.equal(editor.isFoldableAtBufferRow(row), true);
    for (const row of [3, 4, 5, 7, 9, 10, 11, 12]) {
      assert.equal(editor.isFoldableAtBufferRow(row), false);
    }

    editor.foldBufferRow(0);
    assert.deepEqual(foldedBufferRanges(), [[0, 7]]);
    editor.unfoldAll();
    editor.foldBufferRow(1);
    assert.deepEqual(foldedBufferRanges(), [[1, 5]]);
    editor.unfoldAll();
    editor.foldBufferRow(2);
    assert.deepEqual(foldedBufferRanges(), [[2, 4]]);
    editor.unfoldAll();
    editor.foldBufferRow(6);
    assert.deepEqual(foldedBufferRanges(), [[6, 7]]);
    editor.unfoldAll();
    editor.foldBufferRow(8);
    assert.deepEqual(foldedBufferRanges(), [[8, 12]]);
  });

  it("exposes nested chapter and header symbols with distinct icons while excluding tasks", async () => {
    await setUp(
      "# Parent\nHeader:\n  Child:\n    ☐ task\n      ☐ nested task\n  Sibling:\n## Subchapter\ntext\n# Empty\n☐ task outside\n :\n###   \n",
    );
    const groups = await editor.getGrammarQueryCaptureGroups("tagsQuery");
    const captures = groups.flatMap((group) => group.captures);
    const names = captures.filter((capture) => capture.name === "name");
    const entries = captures
      .filter((capture) => capture.name === "definition.heading")
      .map((capture) => ({
        name: names.find(
          (name) =>
            name.node.startIndex >= capture.node.startIndex &&
            name.node.endIndex <= capture.node.endIndex,
        ).node.text,
        icon: capture.setProperties["symbol.icon"],
        start: capture.node.startIndex,
        end: capture.node.endIndex,
        children: [],
      }))
      .sort((left, right) => left.start - right.start || right.end - left.end);
    assert.deepEqual(
      entries.map(({ name, icon }) => [name, icon]),
      [
        ["Parent", "book"],
        ["Header", "bookmark"],
        ["Child", "bookmark"],
        ["Sibling", "bookmark"],
        ["Subchapter", "book"],
        ["Empty", "book"],
      ],
    );
    const roots = [];
    const stack = [];
    for (const entry of entries) {
      while (stack.length > 0 && entry.start >= stack.at(-1).end) stack.pop();
      (stack.at(-1)?.children ?? roots).push(entry);
      stack.push(entry);
    }
    const simplify = (items) =>
      items.map((item) => ({ name: item.name, children: simplify(item.children) }));

    assert.deepEqual(simplify(roots), [
      {
        name: "Parent",
        children: [
          {
            name: "Header",
            children: [
              { name: "Child", children: [] },
              { name: "Sibling", children: [] },
            ],
          },
          { name: "Subchapter", children: [] },
        ],
      },
      { name: "Empty", children: [] },
    ]);
  });
});
