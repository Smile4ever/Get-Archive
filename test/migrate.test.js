"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { migrate, defaults } = require("./helpers.js");

test("migrate: Google Cache becomes archive.org and its keys are removed", () => {
	let result = migrate.migrate({
		getarchive_default_archive_service: "webcache.googleusercontent.com",
		getarchive_show_contextmenu_item_googlecache: true,
		getarchive_googlecache_keyboard_shortcut: "CTRL+6"
	});
	assert.deepStrictEqual(result.set, { getarchive_default_archive_service: "archive.org" });
	assert.deepStrictEqual(result.remove.sort(), ["getarchive_googlecache_keyboard_shortcut", "getarchive_show_contextmenu_item_googlecache"]);
});

test("migrate: the misspelled key of old versions is moved", () => {
	assert.deepStrictEqual(migrate.migrate({ getarchive_defauflt_archive_service: "archive.is" }), {
		set: { getarchive_default_archive_service: "archive.is" },
		remove: ["getarchive_defauflt_archive_service"]
	});
	assert.deepStrictEqual(migrate.migrate({ getarchive_defauflt_archive_service: "archive.is", getarchive_default_archive_service: "webcitation.org" }), {
		set: {},
		remove: ["getarchive_defauflt_archive_service"]
	}, "the correct key wins");
});

test("migrate: nothing to do", () => {
	assert.deepStrictEqual(migrate.migrate({}), { set: {}, remove: [] });
	assert.deepStrictEqual(migrate.migrate(null), { set: {}, remove: [] });
	assert.deepStrictEqual(migrate.migrate({ getarchive_default_archive_service: "archive.is" }), { set: {}, remove: [] });
});

test("upgrade: users of 4.0.0 and earlier keep their shortcuts", () => {
	assert.deepStrictEqual(migrate.upgrade({}, "4.0.0"), { getarchive_disable_all_shortcuts: false });
	assert.deepStrictEqual(migrate.upgrade({ getarchive_disable_all_shortcuts: true }, "4.0.0"), {}, "a saved choice stays");
	assert.deepStrictEqual(migrate.upgrade({}, "2026.11.30"), {});
	assert.deepStrictEqual(migrate.upgrade({}, undefined), {});
});

test("upgrade: dark icons, the old default, follow the browser theme once", () => {
	let stored = { getarchive_disable_all_shortcuts: false, getarchive_icon_theme: "dark" };
	assert.deepStrictEqual(migrate.upgrade(stored, "4.0.1resigned1"), { getarchive_icon_theme: "auto" });
	assert.deepStrictEqual(migrate.upgrade(Object.assign({}, stored, { getarchive_icon_theme: "light" }), "4.0.0"), {});
	assert.deepStrictEqual(migrate.upgrade(stored, "2026.11.30"), {}, "a choice made in this version stays");
});

test("validPrefs: wrong types and unknown choices fall back to the default", () => {
	let prefs = defaults.validPrefs({
		getarchive_automatic_retrieval: "false",
		getarchive_default_archive_service: "webcache.googleusercontent.com",
		getarchive_search_engine: "duckduckgo",
		getarchive_unknown: 1
	});
	assert.strictEqual(prefs.getarchive_automatic_retrieval, true);
	assert.strictEqual(prefs.getarchive_default_archive_service, "archive.org");
	assert.strictEqual(prefs.getarchive_search_engine, "duckduckgo");
	assert.ok(!("getarchive_unknown" in prefs));
	assert.deepStrictEqual(Object.keys(prefs).sort(), Object.keys(defaults.PREFS).sort());
});
