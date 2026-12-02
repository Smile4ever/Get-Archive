"use strict";
// The Firefox and Chrome builds: each manifest only refers to files that are in that build
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { ROOT } = require("./helpers.js");
const { COMMON_FILES, TARGETS, CHROME_PERMISSIONS, buildManifest } = require("../scripts/build.js");

function inBuild(target, file){
	return COMMON_FILES.concat(TARGETS[target].files).some((included) => file == included || file.startsWith(included + "/"));
}

function referencedFiles(manifest){
	let files = [manifest.options_ui.page, manifest.action.default_icon];
	files.push(...Object.values(manifest.icons));
	for(let icon of manifest.action.theme_icons || []) files.push(icon.light, icon.dark);
	for(let script of manifest.content_scripts) files.push(...script.js);
	files.push(...(manifest.background.scripts || []));
	if(manifest.background.service_worker) files.push(manifest.background.service_worker);
	return files;
}

for(let target of Object.keys(TARGETS)){
	test(target + ": the manifest only refers to files of the build", () => {
		for(let file of referencedFiles(buildManifest(target))){
			assert.ok(inBuild(target, file), file + " is in the build");
			assert.ok(fs.existsSync(path.join(ROOT, file)), file + " exists");
		}
	});
}

test("manifest.json in the repository has no Chrome-only permissions, so Firefox loads it without warnings", () => {
	let manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
	for(let permission of CHROME_PERMISSIONS){
		assert.ok(!manifest.permissions.includes(permission), permission);
	}
});

test("firefox: background scripts, without the keys and permissions of Chrome", () => {
	let manifest = buildManifest("firefox");
	assert.ok(Array.isArray(manifest.background.scripts));
	assert.strictEqual(manifest.background.service_worker, undefined);
	assert.strictEqual(manifest.minimum_chrome_version, undefined);
	assert.ok(!manifest.permissions.includes("offscreen"));
	assert.strictEqual(manifest.browser_specific_settings.gecko.id, "getarchive@hugsmile.eu");
});

test("chrome: a service worker, without the keys of Firefox", () => {
	let manifest = buildManifest("chrome");
	assert.deepStrictEqual(Object.keys(manifest.background), ["service_worker"]);
	assert.strictEqual(manifest.browser_specific_settings, undefined);
	assert.strictEqual(manifest.action.theme_icons, undefined);
	assert.ok(manifest.permissions.includes("offscreen"));
	assert.ok(manifest.icons["128"], "the Chrome Web Store needs a 128 px icon");
});

test("chrome: the service worker loads the scripts of the Firefox background, and the offscreen clipboard", () => {
	let manifest = buildManifest("chrome");
	let worker = manifest.background.service_worker;
	let source = fs.readFileSync(path.join(ROOT, worker), "utf8");
	let imported = source.match(/importScripts\(([^)]*)\)/)[1].match(/"[^"]+"/g).map((script) => path.posix.join(path.posix.dirname(worker), JSON.parse(script)));
	let firefox = buildManifest("firefox").background.scripts;
	assert.deepStrictEqual(imported.filter((script) => firefox.includes(script)), firefox);
	assert.deepStrictEqual(imported.filter((script) => !firefox.includes(script)), ["src/background/offscreen-clipboard.js"]);
	assert.ok(imported.indexOf("src/background/offscreen-clipboard.js") < imported.indexOf("src/background/background.js"));
	for(let script of imported){
		assert.ok(inBuild("chrome", script) && fs.existsSync(path.join(ROOT, script)), script);
	}
});

test("chrome: the offscreen document and its scripts are only in the Chrome build", () => {
	let html = fs.readFileSync(path.join(ROOT, "offscreen.html"), "utf8");
	let scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1]);
	assert.deepStrictEqual(scripts, ["src/background/offscreen.js"]);
	for(let file of ["offscreen.html", "src/background/offscreen-clipboard.js"].concat(scripts)){
		assert.ok(inBuild("chrome", file) && !inBuild("firefox", file), file);
	}
	assert.match(fs.readFileSync(path.join(ROOT, "src/background/offscreen-clipboard.js"), "utf8"), /url: "offscreen\.html"/);
});

test("the popup of the toolbar button and its files are in both builds", () => {
	let html = fs.readFileSync(path.join(ROOT, "popup.html"), "utf8");
	let script = fs.readFileSync(path.join(ROOT, "popup.js"), "utf8");
	let files = ["popup.html"].concat(Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), (match) => match[1]));
	assert.deepStrictEqual(files, ["popup.html", "css/popup.css", "src/core/defaults.js", "src/core/services.js", "popup.js"]);
	// The icons of the buttons are in popup.js
	let icons = Array.from(new Set(Array.from(script.matchAll(/"(icons\/[^"]+)"/g), (match) => match[1])));
	assert.deepStrictEqual(icons.sort(), ["icons/archiveis32.png", "icons/archiveorg32.png", "icons/search/auto.svg"]);
	files = files.concat(icons);
	for(let target of Object.keys(TARGETS)){
		for(let file of files){
			assert.ok(inBuild(target, file) && fs.existsSync(path.join(ROOT, file)), target + ": " + file);
		}
	}
	assert.match(fs.readFileSync(path.join(ROOT, "src/background/background.js"), "utf8"), /const POPUP = "popup.html";/);
});
