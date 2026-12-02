"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ROOT } = require("./helpers.js");

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms || 10));

// popup.html with its scripts in a fake page. local and session: what storage has. The background answers "info" with
// background(), or not at all (asleep).
function loadPopup({ url = "https://example.com/page", local = {}, session = {}, sessionArea = true, background = null } = {}){
	let asked = [];
	let closed = [];
	let elements = {};
	let element = (id) => elements[id] = elements[id] || {
		id, hidden: false, children: [], dataset: {}, className: "", textContent: "",
		appendChild(child){ this.children.push(child); }, append(...children){ this.children.push(...children); }, addEventListener(){}
	};
	let browser = {
		i18n: { getMessage: (id) => id, getUILanguage: () => "en" },
		tabs: { query: async () => [{ id: 3, url: url }] },
		storage: { local: { get: async () => local } },
		runtime: { sendMessage: (request) => { asked.push(request); return background ? Promise.resolve(background(request)) : new Promise(() => {}); } }
	};
	if(sessionArea){
		browser.storage.session = { get: async (key) => key in session ? { [key]: session[key] } : {} };
	}
	let context = vm.createContext({
		chrome: browser, console, Date, Promise, setTimeout, URL,
		document: {
			documentElement: {}, querySelectorAll: () => [],
			getElementById: element, createElement: (tag) => Object.assign(element(tag + Math.random()), { tag })
		},
		window: { close(){ closed.push(true); } }
	});
	context.globalThis = context;
	for(let file of ["src/core/defaults.js", "src/core/services.js", "popup.js"]){
		vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), context, { filename: file });
	}
	let labels = () => element("actions").children.map((button) => button.dataset.action + ":" + (button.dataset.service || ""));
	return { asked, closed, labels, notArchivedShown: () => !element("not_archived").hidden };
}

const ALL = ["get:archive.org", "get:archive.is", "copy:archive.org", "copy:archive.is", "save:archive.org", "save:archive.is", "search:"];

test("popup: the whole menu at once, without waiting for the background (a service worker that sleeps)", async () => {
	let popup = loadPopup({ local: { getarchive_toolbar_action: "menu" } });
	await wait();
	assert.deepStrictEqual(popup.labels(), ALL);
	assert.ok(!popup.notArchivedShown());
	assert.deepStrictEqual(popup.asked, [], "the background isn't asked");
});

test("popup: a page that archive.org doesn't have, from the check in storage.session", async () => {
	let session = { archiveChecks: { "https://example.com/page": { time: Date.now(), result: { state: "none" } } } };
	let popup = loadPopup({ session });
	await wait();
	assert.deepStrictEqual(popup.labels(), ["save:archive.org", "get:archive.is", "copy:archive.is", "save:archive.is", "search:"]);
	assert.ok(popup.notArchivedShown());
	// An old check, or the check turned off: everything
	session.archiveChecks["https://example.com/page"].time = Date.now() - 2 * 60 * 60 * 1000;
	popup = loadPopup({ session, local: { getarchive_toolbar_action: "menu" } });
	await wait();
	assert.deepStrictEqual(popup.labels(), ALL);
	session.archiveChecks["https://example.com/page"].time = Date.now();
	popup = loadPopup({ session, local: { getarchive_check_archives: false, getarchive_toolbar_action: "menu" } });
	await wait();
	assert.deepStrictEqual(popup.labels(), ALL);
});

test("popup: on an archived page, the check of the original page", async () => {
	let session = { archiveChecks: { "https://example.com/page": { time: Date.now(), result: { state: "none" } } } };
	let popup = loadPopup({ url: "https://archive.ph/20200304050607/https://example.com/page", session });
	await wait();
	assert.ok(popup.notArchivedShown());
});

test("popup: without storage.session it still shows everything at once", async () => {
	let popup = loadPopup({ sessionArea: false, local: { getarchive_toolbar_action: "menu" } });
	await wait();
	assert.deepStrictEqual(popup.labels(), ALL);
	assert.deepStrictEqual(popup.asked, []);
});

test("popup: where a click opens, copies or saves the archive, the background does that and the popup closes (the popup of the manifest)", async () => {
	for(let action of ["open", "copy", "save"]){
		let popup = loadPopup({ local: { getarchive_toolbar_action: action }, background: () => null });
		await wait();
		assert.deepStrictEqual(popup.labels(), [], action + ": no menu");
		assert.deepStrictEqual(JSON.parse(JSON.stringify(popup.asked)), [{ type: "popup", action: "click", tabId: 3 }], action);
		assert.deepStrictEqual(popup.closed, [true], action);
	}
	// A page that archive.org doesn't have: the remaining options, not archive.org
	let session = { archiveChecks: { "https://example.com/page": { time: Date.now(), result: { state: "none" } } } };
	let popup = loadPopup({ session, background: () => null });
	await wait();
	assert.ok(popup.notArchivedShown());
	assert.deepStrictEqual(popup.asked, []);
	// … unless archive.today is the default archive service, or the click saves
	for(let local of [{ getarchive_default_archive_service: "archive.is" }, { getarchive_toolbar_action: "save" }]){
		popup = loadPopup({ session, local, background: () => null });
		await wait();
		assert.deepStrictEqual(popup.asked.map((request) => request.action), ["click"], JSON.stringify(local));
	}
});

test("popup: the menu always opens with getarchive_toolbar_action \"menu\"", async () => {
	let popup = loadPopup({ local: { getarchive_toolbar_action: "menu" } });
	await wait();
	assert.deepStrictEqual(popup.labels(), ALL);
	assert.deepStrictEqual(popup.closed, []);
});
