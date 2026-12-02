"use strict";
// src/content/archiveorg.js in a vm context with a fake document and browser: hides the donation banner
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { ROOT } = require("./helpers.js");

const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

function load(stored){
	let local = Object.assign({}, stored);
	let listeners = [];
	let elements = [];
	let head = {
		appendChild: (element) => { elements.push(element); element.remove = () => elements.splice(elements.indexOf(element), 1); },
		style: fakeStyle()
	};
	let document = {
		head: head,
		documentElement: head,
		createElement: (tag) => ({ tagName: tag.toUpperCase() }),
		getElementById: (id) => elements.find((element) => element.id == id) || null,
		addEventListener: () => {}
	};
	// The parser of the page: adds an element, MutationObserver tells it
	let observers = [];
	class MutationObserver {
		constructor(callback){ this.callback = callback; }
		observe(){ observers.push(this); }
		disconnect(){ observers.splice(observers.indexOf(this), 1); }
	}
	let parse = (node) => {
		node.nodeType = 1;
		node.style = node.style || fakeStyle();
		for(let observer of observers) observer.callback([{ addedNodes: [node] }]);
		return node;
	};
	let browser = {
		storage: {
			local: {
				get: async (keys) => Object.fromEntries([].concat(keys).filter((key) => key in local).map((key) => [key, local[key]])),
				set: async (values) => {
					let changes = {};
					for(let key in values){
						changes[key] = { oldValue: local[key], newValue: values[key] };
						local[key] = values[key];
					}
					for(let listener of listeners) listener(changes, "local");
				}
			},
			onChanged: { addListener: (listener) => listeners.push(listener) }
		}
	};
	let context = vm.createContext({ browser, document, MutationObserver });
	for(let script of ["src/core/defaults.js", "src/content/archiveorg.js"]){
		vm.runInContext(fs.readFileSync(path.join(ROOT, script), "utf8"), context, { filename: script });
	}
	return { browser, elements, parse, document };
}

function fakeStyle(){
	let properties = {};
	return {
		properties: properties,
		get height(){ return properties.height || ""; },
		set height(value){ properties.height = value; },
		setProperty: (name, value, priority) => { properties[name] = value + (priority ? " !" + priority : ""); },
		removeProperty: (name) => { delete properties[name]; }
	};
}

// The Wayback Machine: the toolbar (with #donato) goes into a closed shadow root, so the style element doesn't reach it
test("Wayback Machine: #donato is hidden when the parser adds it, before the preference is read", () => {
	let page = load({});
	let donato = page.parse({ id: "donato", offsetHeight: 0 });
	assert.strictEqual(donato.style.properties.display, "none !important");
});

test("Wayback Machine: with the option off the banner comes back and the toolbar gets its height", async () => {
	let page = load({ getarchive_hide_donation_banner: false });
	let base = page.parse({ id: "wm-ipp-base" });
	let donato = page.parse({ id: "donato", offsetHeight: 0 });
	page.parse({ id: "wm-ipp-inside", offsetHeight: 80 });
	page.parse({ id: "wm-capinfo", offsetHeight: 15 });
	assert.strictEqual(donato.style.properties.display, "none !important", "hidden while the preference is read");
	// The toolbar script sets the height without the hidden banner
	base.style.height = "65px";

	donato.offsetHeight = 250; // shown again
	await wait();
	assert.strictEqual(donato.style.properties.display, undefined);
	assert.strictEqual(base.style.height, "315px");
	assert.strictEqual(page.document.documentElement.style.properties["--wm-toolbar-height"], "315px");

	donato.offsetHeight = 0;
	await page.browser.storage.local.set({ getarchive_hide_donation_banner: true });
	await wait();
	assert.strictEqual(donato.style.properties.display, "none !important");
	assert.strictEqual(base.style.height, "65px");
});

test("archive.org: the donation banner is hidden by default, unless the option is off", async () => {
	let page = load({});
	await wait();
	assert.strictEqual(page.elements.length, 1);

	page = load({ getarchive_hide_donation_banner: false });
	await wait();
	assert.strictEqual(page.elements.length, 0);
});

test("archive.org: the option hides #donato, also after a change of the option", async () => {
	let page = load({ getarchive_hide_donation_banner: true });
	await wait();
	assert.strictEqual(page.elements.length, 1);
	assert.strictEqual(page.elements[0].tagName, "STYLE");
	assert.match(page.elements[0].textContent, /#donato\s*\{\s*display:\s*none !important;/);

	await page.browser.storage.local.set({ getarchive_hide_donation_banner: false });
	await wait();
	assert.strictEqual(page.elements.length, 0);

	await page.browser.storage.local.set({ getarchive_hide_donation_banner: true });
	await page.browser.storage.local.set({ getarchive_hide_donation_banner: true });
	await wait();
	assert.strictEqual(page.elements.length, 1, "only one style element");
});
