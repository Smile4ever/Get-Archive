"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { keyutils } = require("./helpers.js");

const key = (properties) => Object.assign({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, key: "", code: "" }, properties);

test("parseShortcut", () => {
	assert.deepStrictEqual(keyutils.parseShortcut("CTRL+3"), { ctrl: true, alt: false, shift: false, meta: false, key: "3" });
	assert.deepStrictEqual(keyutils.parseShortcut(" Alt-Shift-L "), { ctrl: false, alt: true, shift: true, meta: false, key: "l" });
	assert.deepStrictEqual(keyutils.parseShortcut("cmd+c"), { ctrl: false, alt: false, shift: false, meta: true, key: "c" });
	assert.deepStrictEqual(keyutils.parseShortcut("ctrl+-"), { ctrl: true, alt: false, shift: false, meta: false, key: "-" });
	assert.deepStrictEqual(keyutils.parseShortcut("ctrl++"), { ctrl: true, alt: false, shift: false, meta: false, key: "+" });
	assert.deepStrictEqual(keyutils.parseShortcut("Pause"), { ctrl: false, alt: false, shift: false, meta: false, key: "pause" });
	assert.strictEqual(keyutils.parseShortcut(""), null);
	assert.strictEqual(keyutils.parseShortcut("ctrl+"), null);
	assert.strictEqual(keyutils.parseShortcut("hello+3"), null);
});

test("isSingleKey: Shift is not enough to avoid typing", () => {
	assert.ok(keyutils.isSingleKey(keyutils.parseShortcut("g")));
	assert.ok(keyutils.isSingleKey(keyutils.parseShortcut("shift+g")));
	assert.ok(!keyutils.isSingleKey(keyutils.parseShortcut("ctrl+g")));
	assert.ok(!keyutils.isSingleKey(null));
});

test("matchesShortcut: modifiers must match exactly", () => {
	assert.ok(keyutils.matchesShortcut("ctrl+3", key({ ctrlKey: true, key: "3", code: "Digit3" })));
	assert.ok(!keyutils.matchesShortcut("ctrl+3", key({ ctrlKey: true, shiftKey: true, key: "3", code: "Digit3" })));
	assert.ok(!keyutils.matchesShortcut("ctrl+3", key({ key: "3", code: "Digit3" })));
	assert.ok(!keyutils.matchesShortcut("ctrl+3", null));
	assert.ok(!keyutils.matchesShortcut("", key({ key: "3" })));
});

test("matchesShortcut: digits by position (AZERTY) and on the numeric keypad", () => {
	assert.ok(keyutils.matchesShortcut("ctrl+3", key({ ctrlKey: true, key: "\"", code: "Digit3" })));
	assert.ok(keyutils.matchesShortcut("ctrl+3", key({ ctrlKey: true, key: "3", code: "Numpad3" })));
	assert.ok(!keyutils.matchesShortcut("ctrl+3", key({ ctrlKey: true, key: "4", code: "Digit4" })));
});

test("matchesShortcut: letters by position only with Ctrl, Alt or Meta", () => {
	assert.ok(keyutils.matchesShortcut("alt+l", key({ altKey: true, key: "¬", code: "KeyL" })));
	assert.ok(!keyutils.matchesShortcut("g", key({ key: "h", code: "KeyG" })), "a single key follows the keyboard layout");
	assert.ok(keyutils.matchesShortcut("g", key({ key: "g", code: "KeyG" })));
	assert.ok(keyutils.matchesShortcut("pause", key({ key: "Pause", code: "Pause" })));
	assert.ok(keyutils.matchesShortcut("insert", key({ key: "Insert", code: "Insert" })));
});
