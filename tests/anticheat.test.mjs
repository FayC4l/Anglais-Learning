// What counts as typing in the exam's Writing paper.
import test from "node:test";
import assert from "node:assert/strict";
import { change } from "../src/anticheat.js";

test("the part added is found, whatever the length of the text", () => {
  assert.deepEqual(change("I like cats.", "I like big cats."), { added: "big ", removed: 0 });
  assert.deepEqual(change("I like cats.", "I like dogs."), { added: "dog", removed: 3 });
  assert.deepEqual(change("", "a"), { added: "a", removed: 0 });
  assert.deepEqual(change("abc", ""), { added: "", removed: 3 });
  assert.deepEqual(change("aaaa", "aaaaa"), { added: "a", removed: 0 });
});
test("a rewritten text of the same length is an insertion, not nothing", () => {
  const before = "Cars are bad because the air is bad and people are sick of them all.";
  const after = "Vehicular emissions exert a pernicious influence on public health now.";
  assert.ok(change(before, after).added.length > 45);
});
