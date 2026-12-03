import assert from "node:assert/strict";
import test from "node:test";
import { validateDisplayName, validateUsername } from "../src/lib/profile-validation.js";

test("username validation trims and lowercases accepted values", () => {
  assert.deepEqual(validateUsername("  Friendly_42 "), { ok: true, value: "friendly_42" });
});

test("username validation rejects short, long and unsupported usernames", () => {
  assert.equal(validateUsername("ab").ok, false);
  assert.equal(validateUsername("a".repeat(21)).ok, false);
  assert.equal(validateUsername("two words").ok, false);
  assert.equal(validateUsername("email.name").ok, false);
});

test("display name validation trims and enforces the 2–40 character range", () => {
  assert.deepEqual(validateDisplayName("  Player Name  "), { ok: true, value: "Player Name" });
  assert.equal(validateDisplayName(" ").ok, false);
  assert.equal(validateDisplayName("x".repeat(41)).ok, false);
});
