"use strict";
// Runs the background scripts against a fake browser API
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ROOT } = require("./helpers.js");

const SCRIPTS = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).background.scripts;
const SERVICE_WORKER = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).background.service_worker;
const EXTENSION_ID = "getarchive@hugsmile.eu";

function event(){
	let listeners = [];
	return {
		listeners: listeners,
		addListener: (fn) => listeners.push(fn),
		removeListener: (fn) => listeners.splice(listeners.indexOf(fn), 1),
		fire: (...args) => listeners.map((fn) => fn(...args))
	};
}

// A fake Firefox, or a fake Chrome with { chrome: true }: no theme_icons, menu icons, tab menus, event filters or clipboard in the background
function createBrowser(initialStorage, options){
	let chrome = options != null && options.chrome === true;
	let local = Object.assign({}, initialStorage);
	let session = {};
	let onChanged = event();
	let area = (store, name) => ({
		get: async (keys) => {
			let result = {};
			for(let key of keys == null ? Object.keys(store) : [].concat(keys)) if(store[key] !== undefined) result[key] = JSON.parse(JSON.stringify(store[key]));
			return result;
		},
		set: async (values) => {
			let changes = {};
			for(let key of Object.keys(values)){
				changes[key] = { oldValue: store[key], newValue: values[key] };
				store[key] = JSON.parse(JSON.stringify(values[key]));
			}
			if(name == "local") setTimeout(() => onChanged.fire(changes, name), 0);
		},
		remove: async (keys) => {
			for(let key of [].concat(keys)) delete store[key];
		}
	});

	let nextTabId = 100;
	let browser = {
		local: local,
		sessionData: session,
		menus: [],
		created: [],
		updated: [],
		removed: [],
		shown: [],
		clipboard: [],
		// Text that the clipboard API reads
		clipboardText: "https://example.com/clipboard",
		icons: [],
		offscreenDocuments: 0,
		visited: [],
		searches: [],
		// Answers of the content script: (tabId, request) => answer
		contentScript: () => null,
		runtime: {
			id: EXTENSION_ID,
			lastError: null,
			getManifest: () => ({ version: "2026.11.30" }),
			getURL: (file) => (chrome ? "chrome-extension://test/" : "moz-extension://test/") + file,
			onMessage: event(), onStartup: event(), onInstalled: event()
		},
		i18n: {
			getMessage: (id, substitutions) => id + (substitutions ? ":" + [].concat(substitutions).join(",") : ""),
			getUILanguage: () => "en-US"
		},
		storage: { local: area(local, "local"), session: area(session, "session"), onChanged: onChanged },
		action: { setIcon: async (details) => { browser.icons.push(details.path); }, enable: async () => {}, disable: async () => {}, onClicked: event() },
		contextMenus: {
			onClicked: event(),
			removeAll: async () => { browser.menus.length = 0; },
			create: (properties, callback) => {
				if(chrome && (properties.icons != null || properties.contexts.includes("tab"))){
					throw new TypeError("Error in invocation of contextMenus.create");
				}
				browser.runtime.lastError = browser.menus.some((menu) => menu.id == properties.id) ? { message: "duplicate id" } : null;
				if(browser.runtime.lastError == null) browser.menus.push(properties);
				if(callback) callback();
				browser.runtime.lastError = null;
			}
		},
		tabs: {
			onUpdated: event(), onRemoved: event(),
			create: async (properties) => { let tab = Object.assign({ id: nextTabId++ }, properties); browser.created.push(properties); return tab; },
			update: async (tabId, properties) => { browser.updated.push([tabId, properties.url]); return { id: tabId, url: properties.url }; },
			get: async (tabId) => ({ id: tabId, status: "loading", url: "about:blank" }),
			remove: async (tabId) => { browser.removed.push(tabId); },
			sendMessage: async (tabId, request) => browser.contentScript(tabId, request)
		},
		notifications: {
			create: async (id, options) => { browser.shown.push(Object.assign({ id: id }, options)); return id; },
			clear: async () => true
		},
		history: { addUrl: async (details) => { browser.visited.push(details.url); } },
		search: { query: async (details) => { browser.searches.push(details); } },
		webRequest: { onCompleted: event(), onErrorOccurred: event() }
	};
	if(chrome){
		let onUpdated = browser.tabs.onUpdated;
		let addListener = onUpdated.addListener;
		onUpdated.addListener = (fn, filter) => {
			if(filter !== undefined) throw new TypeError("This event does not support filters");
			addListener(fn);
		};
		// The offscreen document (src/background/offscreen.js) answers messages with target "offscreen"
		browser.offscreen = {
			createDocument: async (details) => {
				assert.strictEqual(details.url, "offscreen.html");
				if(browser.offscreenDocuments > 0) throw new Error("Only a single offscreen document may be created.");
				browser.offscreenDocuments++;
			},
			closeDocument: async () => {
				if(browser.offscreenDocuments == 0) throw new Error("No current offscreen document.");
				browser.offscreenDocuments--;
			}
		};
		browser.runtime.sendMessage = async (request) => {
			assert.strictEqual(browser.offscreenDocuments, 1, "the offscreen document is open");
			assert.strictEqual(request.target, "offscreen");
			if(request.type == "copy"){
				browser.clipboard.push(request.text);
				return true;
			}
			return request.type == "paste" ? browser.clipboardText : null;
		};
	} else {
		browser.runtime.getBrowserInfo = async () => ({ name: "Firefox" });
	}
	return browser;
}

function loadBackground(browser){
	let context = {
		console: console,
		URL: URL,
		Date: Date,
		setTimeout: setTimeout,
		clearTimeout: clearTimeout
	};
	context.globalThis = context;
	vm.createContext(context);
	let run = (script) => vm.runInContext(fs.readFileSync(path.join(ROOT, script), "utf8"), context, { filename: script });
	if(browser.offscreen != null){
		// Chrome: a service worker without navigator.clipboard, that loads the scripts with importScripts()
		context.chrome = browser;
		context.navigator = {};
		context.importScripts = (...scripts) => scripts.forEach((script) => run(path.posix.join(path.posix.dirname(SERVICE_WORKER), script)));
		run(SERVICE_WORKER);
	} else {
		context.browser = browser;
		context.navigator = {
			clipboard: {
				writeText: async (text) => { browser.clipboard.push(text); },
				readText: async () => browser.clipboardText
			}
		};
		for(let script of SCRIPTS) run(script);
	}
	return context;
}

// Sends a message like a content script does: the answer comes through sendResponse
function ask(browser, request, sender){
	return new Promise((resolve) => {
		let keepOpen = browser.runtime.onMessage.listeners[0](request, sender, resolve);
		if(keepOpen !== true) resolve(undefined);
	});
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms || 20));
const plain = (value) => JSON.parse(JSON.stringify(value));
const tab = (url, id) => ({ id: id || 1, index: 0, windowId: 1, url: url });
const failed = (url, tabId, statusCode) => ({ url: url, tabId: tabId || 1, method: "GET", type: "main_frame", statusCode: statusCode || 404, responseHeaders: [] });

test("the listeners are registered synchronously, in Firefox and Chrome", () => {
	for(let chrome of [false, true]){
		let browser = createBrowser({}, { chrome: chrome });
		loadBackground(browser);
		for(let listeners of [browser.runtime.onInstalled, browser.runtime.onStartup, browser.runtime.onMessage, browser.contextMenus.onClicked,
			browser.action.onClicked, browser.tabs.onUpdated, browser.tabs.onRemoved, browser.webRequest.onCompleted, browser.webRequest.onErrorOccurred, browser.storage.onChanged]){
			assert.strictEqual(listeners.listeners.length, 1);
		}
	}
});

test("the context menus follow the preferences, without duplicates", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	browser.runtime.onStartup.fire();
	await wait();
	assert.deepStrictEqual(browser.menus.map((menu) => menu.id), [
		"get:archive.org", "get:archive.is", "separator", "search", "save:archive.org", "save:archive.is",
		"action:archive.org", "action:archive.is", "action:webcitation.org"
	]);
	assert.strictEqual(browser.menus.find((menu) => menu.id == "search").title, "menu_search:Google");

	await browser.storage.local.set({ getarchive_show_contextmenu_item_webcitation: true, getarchive_show_contextmenu_item_archiveis: false, getarchive_search_engine: "auto" });
	await wait();
	assert.deepStrictEqual(browser.menus.filter((menu) => menu.contexts.includes("page")).map((menu) => menu.id), [
		"get:archive.org", "get:webcitation.org", "separator", "search", "save:archive.org", "save:archive.is"
	]);
	assert.strictEqual(browser.menus.find((menu) => menu.id == "search").title, "menu_search_default_engine");
});

test("old preferences are migrated", async () => {
	let browser = createBrowser({ getarchive_default_archive_service: "webcache.googleusercontent.com", getarchive_show_contextmenu_item_googlecache: true });
	let context = loadBackground(browser);
	let prefs = await context.GetArchive.background.ensureState();
	assert.strictEqual(prefs.getarchive_default_archive_service, "archive.org");
	assert.deepStrictEqual(browser.local, { getarchive_default_archive_service: "archive.org" });
});

test("an update from 4.0.0 keeps the shortcuts, a new install doesn't use them", async () => {
	let browser = createBrowser();
	let context = loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "update", previousVersion: "4.0.0" });
	await wait();
	assert.strictEqual(browser.local.getarchive_disable_all_shortcuts, false);
	assert.strictEqual(context.GetArchive.background.getState().getarchive_disable_all_shortcuts, false);

	browser = createBrowser();
	context = loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.strictEqual(browser.local.getarchive_disable_all_shortcuts, undefined);
	assert.strictEqual(context.GetArchive.background.getState().getarchive_disable_all_shortcuts, true);
});

test("automatic retrieval forwards a dead page once, also when going back", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	let onCompleted = browser.webRequest.onCompleted;
	let onTabUpdated = browser.tabs.onUpdated;

	onCompleted.fire(failed("https://example.com/gone"));
	await wait();
	assert.deepStrictEqual(browser.updated, [[1, "https://web.archive.org/web/2005/https://example.com/gone"]]);
	assert.strictEqual(browser.shown[0].message, "notify_load_failed_auto:404\n\nhttps://example.com/gone");

	// The user goes back to the dead page
	onTabUpdated.fire(1, { url: "https://web.archive.org/web/2005/https://example.com/gone" }, tab("https://web.archive.org/web/2005/https://example.com/gone"));
	onTabUpdated.fire(1, { url: "https://example.com/gone" }, tab("https://example.com/gone"));
	onCompleted.fire(failed("https://example.com/gone"));
	await wait();
	assert.strictEqual(browser.updated.length, 1, "no loop");

	// Another page and then the dead page again
	onTabUpdated.fire(1, { url: "https://example.com/" }, tab("https://example.com/"));
	await wait();
	onCompleted.fire(failed("https://example.com/gone"));
	await wait();
	assert.strictEqual(browser.updated.length, 2);
});

test("automatic retrieval: two tabs at the same time", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.webRequest.onCompleted.fire(failed("https://example.com/a", 1));
	browser.webRequest.onErrorOccurred.fire(Object.assign(failed("https://example.org/b", 2), { error: "NS_ERROR_UNKNOWN_HOST" }));
	await wait();
	assert.deepStrictEqual(plain(browser.sessionData.retrievedTabs), { 1: "https://example.com/a", 2: "https://example.org/b" });
	assert.deepStrictEqual(Object.keys(browser.sessionData.pendingTabs), ["1", "2"]);
});

test("automatic retrieval skips what isn't a dead page", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.webRequest.onCompleted.fire(failed("https://web.archive.org/web/2005/https://example.com/gone"));
	browser.webRequest.onCompleted.fire(failed("http://localhost:8080/"));
	browser.webRequest.onCompleted.fire(failed("https://en.wikipedia.org/wiki/Not_yet"));
	browser.webRequest.onCompleted.fire(failed("https://example.com/", 1, 200));
	browser.webRequest.onCompleted.fire(Object.assign(failed("https://example.com/"), { method: "POST" }));
	browser.webRequest.onCompleted.fire(Object.assign(failed("https://example.com/"), { tabId: -1 }));
	browser.webRequest.onCompleted.fire(Object.assign(failed("https://example.com/", 1, 503), { responseHeaders: [{ name: "CF-Mitigated", value: "challenge" }] }));
	browser.webRequest.onErrorOccurred.fire(Object.assign(failed("https://example.com/"), { error: "NS_BINDING_ABORTED" }));
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.deepStrictEqual(browser.shown, []);
});

test("without automatic retrieval there's only a notification", async () => {
	let browser = createBrowser({ getarchive_automatic_retrieval: false });
	loadBackground(browser);
	browser.webRequest.onErrorOccurred.fire(Object.assign(failed("https://example.com/gone"), { error: "NS_ERROR_CONNECTION_REFUSED" }));
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.strictEqual(browser.shown[0].message, "notify_load_failed_manual:NS_ERROR_CONNECTION_REFUSED\n\nhttps://example.com/gone");
});

test("the toolbar button opens the archive next to the tab and copies the snapshot URL", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getPageInfo" ? { invalid: false } : null;
	browser.action.onClicked.fire(Object.assign(tab("https://example.com/page", 7), { index: 3 }));
	await wait();
	assert.deepStrictEqual(plain(browser.created), [{ url: "https://web.archive.org/web/2005/https://example.com/page", active: true, windowId: 1, openerTabId: 7, index: 4 }]);

	// The redirect of the Wayback Machine to a snapshot
	let snapshot = "https://web.archive.org/web/20190102030405/https://example.com/page";
	browser.tabs.onUpdated.fire(100, { status: "loading", url: snapshot }, tab(snapshot, 100));
	browser.tabs.onUpdated.fire(100, { status: "complete" }, Object.assign(tab(snapshot, 100), { title: " Example page " }));
	await wait();
	assert.deepStrictEqual(browser.clipboard, [snapshot]);
	assert.deepStrictEqual(plain(browser.shown.map((notification) => [notification.title, notification.message])), [["notify_copied_title:web.archive.org", "Example page\n" + snapshot + "\nJanuary 2, 2019"]]);
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {});

	browser.tabs.onUpdated.fire(100, { status: "complete" }, tab(snapshot, 100));
	await wait();
	assert.strictEqual(browser.clipboard.length, 1, "copied once");
});

test("a snapshot that loads before it was marked is copied", async () => {
	let dead = "https://example.com/gone";
	let snapshot = "https://web.archive.org/web/20190102030405/https://example.com/gone";
	let browser = createBrowser();
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getPageInfo" ? { invalid: false } : null;

	// Same tab: the dead page finishes loading and the snapshot loads before tabs.update() answers
	let update = browser.tabs.update;
	browser.tabs.update = async (tabId, properties) => {
		browser.tabs.onUpdated.fire(1, { status: "complete" }, tab(dead));
		await wait();
		browser.tabs.onUpdated.fire(1, { status: "loading", url: snapshot }, tab(snapshot));
		browser.tabs.onUpdated.fire(1, { status: "complete" }, tab(snapshot));
		await wait();
		return update(tabId, properties);
	};
	browser.webRequest.onCompleted.fire(failed(dead));
	await wait(100);
	assert.deepStrictEqual(browser.clipboard, [snapshot]);
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {});

	// New tab: it has loaded when tabs.create() answers
	browser.tabs.get = async (tabId) => Object.assign(tab(snapshot, tabId), { status: "complete" });
	browser.action.onClicked.fire(tab("https://example.com/page", 7));
	await wait();
	browser.tabs.onUpdated.fire(100, { status: "complete" }, tab(snapshot, 100));
	await wait();
	assert.deepStrictEqual(browser.clipboard, [snapshot, snapshot], "copied once");
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {});
});

test("a dead page or an archive page is replaced, a page that loads is not", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getPageInfo" ? { invalid: tabId == 1 } : null;
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", pageUrl: "https://example.com/404" }, tab("https://example.com/404", 1));
	browser.contextMenus.onClicked.fire({ menuItemId: "action:archive.is" }, tab("https://web.archive.org/web/2005/https://example.com/a", 2));
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", pageUrl: "https://example.com/ok" }, tab("https://example.com/ok", 3));
	await wait();
	assert.deepStrictEqual(browser.updated.sort(), [[1, "https://archive.is/https://example.com/404"], [2, "https://archive.is/https://example.com/a"]]);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://archive.is/https://example.com/ok"]);
});

test("context menu: a link, a URL in the selected text and the links in the selection", async () => {
	let browser = createBrowser({ getarchive_related_tabs: false });
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getSelectionLinks" ? ["https://example.com/1", "https://example.com/2"] : null;
	let page = tab("https://example.com/");
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.org", linkUrl: "https://example.com/link", pageUrl: page.url }, page);
	browser.contextMenus.onClicked.fire({ menuItemId: "save:archive.is", selectionText: "see ttp://example.com/text.", pageUrl: page.url }, page);
	await wait();
	browser.contextMenus.onClicked.fire({ menuItemId: "get:webcitation.org", selectionText: "two links", pageUrl: page.url }, page);
	await wait();
	assert.deepStrictEqual(plain(browser.created), [
		{ url: "https://web.archive.org/web/2005/https://example.com/link", active: true, windowId: 1 },
		{ url: "https://archive.is/?run=1&url=http%3A%2F%2Fexample.com%2Ftext", active: true, windowId: 1 },
		{ url: "https://www.webcitation.org/query?url=https%3A%2F%2Fexample.com%2F1", active: false, windowId: 1 },
		{ url: "https://www.webcitation.org/query?url=https%3A%2F%2Fexample.com%2F2", active: false, windowId: 1 }
	]);
	assert.deepStrictEqual(Object.keys(browser.sessionData.pendingTabs), ["100", "101"], "only a single archive tab is copied");
});

test("archive.today: forward to the first snapshot and copy the long link", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	let listing = "https://archive.is/https://example.com/";
	let snapshot = "https://archive.ph/AbCdE";
	browser.contentScript = (tabId, request) => {
		switch(request.type){
			case "getPageInfo": return { invalid: false };
			case "getArchiveTodayListing": return { state: "found", firstSnapshot: snapshot };
			case "getLongLink": return "https://archive.ph/2012.05.30-154426/https://example.com/";
		}
		return null;
	};
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", pageUrl: "https://example.com/" }, tab("https://example.com/"));
	await wait();
	browser.tabs.onUpdated.fire(100, { status: "complete" }, tab(listing, 100));
	await wait();
	assert.deepStrictEqual(browser.updated, [[100, snapshot]]);

	browser.tabs.onUpdated.fire(100, { status: "complete", url: snapshot }, tab(snapshot, 100));
	await wait();
	assert.deepStrictEqual(browser.clipboard, ["https://archive.is/20120530154426/https://example.com/"]);
	assert.deepStrictEqual(browser.visited, ["https://archive.is/20120530154426/https://example.com/"]);
});

test("archive.today: no snapshots", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.contentScript = (tabId, request) => request.type == "getArchiveTodayListing" ? { state: "none", firstSnapshot: null } : { invalid: false };
	browser.contextMenus.onClicked.fire({ menuItemId: "get:archive.is", linkUrl: "https://example.com/" }, tab("https://example.com/"));
	await wait();
	browser.tabs.onUpdated.fire(100, { status: "complete" }, tab("https://archive.is/https://example.com/", 100));
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.deepStrictEqual(browser.shown.map((notification) => notification.message), ["notify_not_found"]);
	assert.deepStrictEqual(plain(browser.sessionData.pendingTabs), {});
});

test("messages of the content script", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	let sender = { id: EXTENSION_ID, tab: tab("https://web.archive.org/web/20190102030405/https://example.com/") };

	assert.strictEqual(browser.runtime.onMessage.listeners[0]({ type: "copyPageUrl" }, { id: "evil@example.com", tab: sender.tab }, () => {}), undefined, "only messages of Get Archive");
	assert.strictEqual(browser.runtime.onMessage.listeners[0]({ type: "copyPageUrl" }, { id: EXTENSION_ID }, () => {}), undefined, "only messages of a tab");

	assert.strictEqual(await ask(browser, { type: "copyPageUrl", close: true }, sender), true);
	assert.deepStrictEqual(browser.clipboard, [sender.tab.url]);
	assert.deepStrictEqual(browser.removed, [1]);
	assert.strictEqual(await ask(browser, { type: "readClipboard" }, sender), "https://example.com/clipboard");
	assert.strictEqual(await ask(browser, { type: "copyPageUrl" }, { id: EXTENSION_ID, tab: tab("about:blank") }), false);

	await ask(browser, { type: "openArchive", service: "archive.org", url: "https://example.com/selected" }, { id: EXTENSION_ID, tab: tab("https://example.com/") });
	assert.strictEqual(await ask(browser, { type: "openArchive", service: "webcache.googleusercontent.com" }, sender), null);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://web.archive.org/web/2005/https://example.com/selected"]);
});

test("search: with the default search engine or a search engine of the preferences", async () => {
	let browser = createBrowser({ getarchive_search_engine: "auto" });
	let context = loadBackground(browser);
	browser.contextMenus.onClicked.fire({ menuItemId: "search", selectionText: "dead link" }, tab("https://example.com/"));
	await wait();
	assert.deepStrictEqual(plain(browser.searches), [{ text: "dead link", tabId: 1 }]);

	await browser.storage.local.set({ getarchive_search_engine: "duckduckgo" });
	await wait();
	assert.strictEqual(context.GetArchive.background.getState().getarchive_search_engine, "duckduckgo");
	browser.contextMenus.onClicked.fire({ menuItemId: "search", linkUrl: "https://example.com/files/report.pdf" }, tab("https://example.com/"));
	await wait();
	assert.deepStrictEqual(browser.updated, [[1, "https://duckduckgo.com/?q=site%3Aexample.com%20report.pdf"]]);
});

test("search: on an edit page of a wiki the edit page stays open", async () => {
	let browser = createBrowser({ getarchive_search_engine: "auto" });
	let context = loadBackground(browser);
	let edit = tab("https://nl.wikipedia.org/w/index.php?title=Voorbeeld&action=edit", 5);
	browser.contextMenus.onClicked.fire({ menuItemId: "search", selectionText: "dead link" }, edit);
	await wait();
	assert.deepStrictEqual(plain(browser.searches), [{ text: "dead link", disposition: "NEW_TAB" }]);

	await browser.storage.local.set({ getarchive_search_engine: "duckduckgo" });
	await wait();
	assert.strictEqual(context.GetArchive.background.getState().getarchive_search_engine, "duckduckgo");
	browser.contextMenus.onClicked.fire({ menuItemId: "search", linkUrl: "https://example.com/files/report.pdf" }, edit);
	await wait();
	assert.deepStrictEqual(browser.updated, []);
	assert.deepStrictEqual(browser.created.map((created) => created.url), ["https://duckduckgo.com/?q=site%3Aexample.com%20report.pdf"]);
});

test("Chrome: menus without icons and tab menu, the dark icon for the browser theme", async () => {
	let browser = createBrowser({}, { chrome: true });
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.deepStrictEqual(browser.menus.map((menu) => menu.id), [
		"get:archive.org", "get:archive.is", "separator", "search", "save:archive.org", "save:archive.is",
		"action:archive.org", "action:archive.is", "action:webcitation.org"
	]);
	assert.ok(browser.menus.every((menu) => menu.icons == null && !menu.contexts.includes("tab")));
	assert.deepStrictEqual(browser.icons, ["/icons/dark/getarchive-64.png"]);

	await browser.storage.local.set({ getarchive_icon_theme: "light" });
	await wait();
	assert.deepStrictEqual(browser.icons.slice(1), ["/icons/light/getarchive-64.png"]);
});

test("Firefox: menus with icons and tab menu, theme_icons for the browser theme", async () => {
	let browser = createBrowser();
	loadBackground(browser);
	browser.runtime.onInstalled.fire({ reason: "install" });
	await wait();
	assert.ok(browser.menus.filter((menu) => menu.id != "separator").every((menu) => menu.icons != null));
	assert.ok(browser.menus.find((menu) => menu.id == "get:archive.org").contexts.includes("tab"));
	assert.deepStrictEqual(browser.icons, [null]);
});

test("Chrome: the clipboard through an offscreen document", async () => {
	let browser = createBrowser({}, { chrome: true });
	let context = loadBackground(browser);
	let sender = { id: EXTENSION_ID, tab: tab("https://web.archive.org/web/20190102030405/https://example.com/") };

	assert.strictEqual(await ask(browser, { type: "copyPageUrl" }, sender), true);
	assert.deepStrictEqual(browser.clipboard, [sender.tab.url]);
	assert.strictEqual(await ask(browser, { type: "readClipboard" }, sender), "https://example.com/clipboard");
	assert.strictEqual(browser.offscreenDocuments, 0, "closed again");

	// At the same time: one after another, so there is only one offscreen document
	let answers = await Promise.all([
		ask(browser, { type: "readClipboard" }, sender),
		context.GetArchive.background.copyTabUrl(tab("https://archive.is/20120530154426/https://example.com/")),
		ask(browser, { type: "readClipboard" }, sender)
	]);
	assert.deepStrictEqual(answers, ["https://example.com/clipboard", true, "https://example.com/clipboard"]);
	assert.strictEqual(browser.offscreenDocuments, 0);

	// An offscreen document that is still open (the service worker stopped) is used and closed
	browser.offscreenDocuments = 1;
	browser.clipboardText = "https://example.com/other";
	assert.strictEqual(await ask(browser, { type: "readClipboard" }, sender), "https://example.com/other");
	assert.strictEqual(browser.offscreenDocuments, 0);
});

test("Chrome: copying falls back to the page when the offscreen document fails", async () => {
	let browser = createBrowser({}, { chrome: true });
	loadBackground(browser);
	browser.runtime.sendMessage = async () => { throw new Error("Could not establish connection"); };
	let copied = [];
	browser.contentScript = (tabId, request) => {
		if(request.type == "copy"){
			copied.push(request.text);
			return true;
		}
		return null;
	};
	let sender = { id: EXTENSION_ID, tab: tab("https://web.archive.org/web/20190102030405/https://example.com/") };
	assert.strictEqual(await ask(browser, { type: "copyPageUrl" }, sender), true);
	assert.deepStrictEqual(copied, [sender.tab.url]);
	assert.strictEqual(await ask(browser, { type: "readClipboard" }, sender), null);
	assert.strictEqual(browser.offscreenDocuments, 0);
});

test("Chrome: network errors forward a dead page", async () => {
	let browser = createBrowser({}, { chrome: true });
	loadBackground(browser);
	let details = (error, tabId) => ({ url: "https://dead.example.com/", tabId: tabId, method: "GET", type: "main_frame", error: error });
	browser.webRequest.onErrorOccurred.fire(details("net::ERR_NAME_NOT_RESOLVED", 1));
	browser.webRequest.onErrorOccurred.fire(details("net::ERR_ABORTED", 2));
	browser.webRequest.onErrorOccurred.fire(details("net::ERR_CERT_DATE_INVALID", 3));
	await wait();
	assert.deepStrictEqual(browser.updated, [[1, "https://web.archive.org/web/2005/https://dead.example.com/"]]);
});
