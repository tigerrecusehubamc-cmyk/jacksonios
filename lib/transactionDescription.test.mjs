// Run: node --experimental-default-type=module lib/transactionDescription.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parseTransactionDescription as p, findGameIcon } from "./transactionDescription.js";

test("server format", () => {
  assert.deepEqual(p("Game task completed - Coin Master - Reach level 5"),
    { title: "Coin Master", gameName: "Coin Master", taskName: "Reach level 5" });
});
test("game name containing a dash", () => {
  assert.deepEqual(p("Game task completed - Mini-Golf Pro - Win 3 - rounds"),
    { title: "Mini-Golf Pro", gameName: "Mini-Golf Pro", taskName: "Win 3 - rounds" });
});
test("plain / empty descriptions do not crash", () => {
  assert.equal(p("Daily Reward").title, "Daily Reward");
  assert.equal(p("Daily Reward").gameName, null);
  assert.equal(p(null).title, "Game Reward");
  assert.equal(p(42).title, "Game Reward");
  assert.equal(p(" - ").title, "Game Reward");
});
test("icon lookup", () => {
  const games = [{ name: "Coin Master", image: "x.png" }];
  assert.equal(findGameIcon("coin master", games), "x.png");
  assert.equal(findGameIcon("Unknown", games), null);
  assert.equal(findGameIcon("a", undefined), null);
});
test("via <provider> prefix", () => {
  assert.deepEqual(p("Game task completed via Besitos - Coin Master - Reach level 5"),
    { title: "Coin Master", gameName: "Coin Master", taskName: "Reach level 5" });
});
test("prefix + single part (game id) shows it as the title, no crash", () => {
  assert.deepEqual(p("Game task completed - 12345"),
    { title: "12345", gameName: "12345", taskName: null });
});
test("icon from images.* (discover shape)", () => {
  const games = [{ name: "Tile Match", images: { icon: "i.png" } }];
  assert.equal(findGameIcon("Tile Match", games), "i.png");
});
