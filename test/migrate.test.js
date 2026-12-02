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
		set: { getarchive_show_webcitation: true },
		remove: ["getarchive_defauflt_archive_service"]
	}, "the correct key wins (and WebCite stays visible, it is the default archive service)");
});

test("migrate: WebCite stays visible for whoever used it", () => {
	let shown = { set: { getarchive_show_webcitation: true }, remove: [] };
	assert.deepStrictEqual(migrate.migrate({ getarchive_show_contextmenu_item_webcitation: true }), shown, "its context menu item");
	assert.deepStrictEqual(migrate.migrate({ getarchive_show_actionmenu_item_webcitation: true }), shown, "its item in the menu of the toolbar button");
	assert.deepStrictEqual(migrate.migrate({ getarchive_default_archive_service: "webcitation.org" }), shown, "the default archive service");
	assert.deepStrictEqual(migrate.migrate({ getarchive_show_contextmenu_item_webcitation: false }), { set: {}, remove: [] }, "not used");
	assert.deepStrictEqual(migrate.migrate({ getarchive_show_contextmenu_item_webcitation: true, getarchive_show_webcitation: false }), { set: {}, remove: [] }, "turned off on purpose");
});

test("migrate: nothing to do", () => {
	assert.deepStrictEqual(migrate.migrate({}), { set: {}, remove: [] });
	assert.deepStrictEqual(migrate.migrate(null), { set: {}, remove: [] });
	assert.deepStrictEqual(migrate.migrate({ getarchive_default_archive_service: "archive.is" }), { set: {}, remove: [] });
});

const NEW_SHORTCUTS = { getarchive_disable_all_shortcuts: false, getarchive_enable_ctrl_c: false };

test("upgrade: everybody gets the new defaults of the shortcuts once, also over saved values", () => {
	let saved = { getarchive_disable_all_shortcuts: true, getarchive_enable_ctrl_c: true, getarchive_archiveorg_keyboard_shortcut: "ALT+A" };
	for(let version of ["3.2.0", "4.0.0", "2026.11.30", "2026.11.30.1"]){
		assert.deepStrictEqual(migrate.upgrade(saved, version), NEW_SHORTCUTS, version);
		assert.deepStrictEqual(migrate.upgrade({}, version), NEW_SHORTCUTS, version);
	}
	assert.deepStrictEqual(migrate.upgrade(saved, "2026.12.2"), {}, "a choice made in this version stays");
	assert.deepStrictEqual(migrate.upgrade(saved, "2026.12.10"), {});
	assert.deepStrictEqual(migrate.upgrade({}, undefined), {});
});

test("upgrade: dark icons, the old default, follow the browser theme once", () => {
	let stored = { getarchive_icon_theme: "dark" };
	assert.deepStrictEqual(migrate.upgrade(stored, "4.0.1resigned1"), Object.assign({ getarchive_icon_theme: "auto" }, NEW_SHORTCUTS));
	assert.deepStrictEqual(migrate.upgrade({ getarchive_icon_theme: "light" }, "4.0.0"), NEW_SHORTCUTS);
	assert.deepStrictEqual(migrate.upgrade(stored, "2026.11.30"), NEW_SHORTCUTS, "a choice made in 2026 stays");
});

test("compareVersions", () => {
	assert.strictEqual(migrate.compareVersions("2026.11.30.1", "2026.12.2"), -1);
	assert.strictEqual(migrate.compareVersions("2026.12.2", "2026.12.2"), 0);
	assert.strictEqual(migrate.compareVersions("2026.12.10", "2026.12.2"), 1);
	assert.strictEqual(migrate.compareVersions("4.0.1resigned1", "2026"), -1);
});

test("validPrefs: search engines", () => {
	// Before several search engines: the menu shows the one search engine that was chosen
	assert.deepStrictEqual(defaults.validPrefs({ getarchive_search_engine: "bing" }).getarchive_search_engines_menu, ["bing"]);
	assert.deepStrictEqual(defaults.validPrefs({}).getarchive_search_engines_menu, ["google"]);

	let good = { id: "custom-a1", name: " Wiki ", url: "https://example.com/?q=%s" };
	let prefs = defaults.validPrefs({
		getarchive_search_engine: "custom-gone",
		getarchive_search_engines_menu: ["custom-a1", "bing", "bing", "custom-bad", 3],
		getarchive_custom_search_engines: [good, { id: "custom-bad", name: "No %s", url: "https://example.com/" }, { id: "google", name: "G", url: "https://g/?q=%s" }, good, null]
	});
	assert.deepStrictEqual(prefs.getarchive_custom_search_engines, [{ id: "custom-a1", name: "Wiki", url: "https://example.com/?q=%s" }], "only valid ones, each once, not over a built-in one");
	assert.strictEqual(prefs.getarchive_search_engine, "google", "a default that doesn't exist becomes Google");
	assert.deepStrictEqual(prefs.getarchive_search_engines_menu, ["google"], "an invalid list is replaced");
	assert.deepStrictEqual(defaults.validPrefs({ getarchive_search_engines_menu: ["custom-a1", "bing", "bing", "custom-bad"], getarchive_custom_search_engines: [good] }).getarchive_search_engines_menu, ["custom-a1", "bing"]);

	assert.ok(defaults.isSearchUrl("https://example.com/s?q=%s"));
	assert.ok(!defaults.isSearchUrl("https://example.com/s?q="));
	assert.ok(!defaults.isSearchUrl("javascript:alert(%s)"));
	assert.notStrictEqual(defaults.getDefaultPrefs().getarchive_search_engines_menu, defaults.PREFS.getarchive_search_engines_menu, "a copy, so changing it changes no default");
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
