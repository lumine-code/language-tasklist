const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");

const PACKAGE_NAME = "language-tasklist";
const EXPECTED_GRAMMARS = 1;

describe(`${PACKAGE_NAME} Tree-sitter queries`, () => {
  let grammars;

  beforeEach(async () => {
    grammars = await globalThis.grammarFixtures.load(PACKAGE_NAME);
  });

  it(`registers all ${EXPECTED_GRAMMARS} Tree-sitter grammar config(s)`, () => {
    assert.equal(grammars.length, EXPECTED_GRAMMARS);
    assert.equal(
      grammars.every((grammar) => grammar.constructor.name === "TreeSitterGrammar"),
      true,
    );
  });

  it("loads every parser and compiles every query", () =>
    globalThis.grammarFixtures.compileQueries(grammars));
});
