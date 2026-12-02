// End-to-end test: loads dist/<browser> in a real browser and tests automatic retrieval, the keyboard shortcuts and the clipboard.
// Every site, web.archive.org too, is a local HTTPS server behind a local proxy. refused.test and nxdomain.test bypass the proxy:
// the first one is a closed port on 127.0.0.1, the second one doesn't exist.
// Usage: node test/e2e/run.mjs [chrome] [firefox]   (run `npm run build` first, `npm run test:e2e` does both)
// Requires: puppeteer (npm install) with its browsers (npx puppeteer browsers install chrome firefox) and openssl.
// FIREFOX_EXECUTABLE tests another Firefox, for example the installed one or the minimum version.
import puppeteer from "puppeteer";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const EXTENSION_ID = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8")).browser_specific_settings.gecko.id;
const SNAPSHOT = "https://web.archive.org/web/20200101000000/";
const NOT_FOUND_HOSTS = ["refused.test", "nxdomain.test"];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function certificate(){
	let dir = path.join(os.tmpdir(), "get-archive-e2e-cert");
	let key = path.join(dir, "key.pem");
	let cert = path.join(dir, "cert.pem");
	if(!fs.existsSync(cert)){
		fs.mkdirSync(dir, { recursive: true });
		execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "30", "-subj", "/CN=get-archive-e2e"], { stdio: "ignore" });
	}
	return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

function html(title, body){
	return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
}

// The sites: /gone is a dead page, /cf a bot check of Cloudflare and web.archive.org has a snapshot of everything
function handle(request, response){
	let url = new URL(request.url, "https://" + request.headers.host);
	let send = (status, headers, body) => {
		response.writeHead(status, Object.assign({ "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, headers));
		response.end(body);
	};
	if(url.hostname == "web.archive.org"){
		// /web/1/ (the oldest snapshot) and /web/2/ (the newest) redirect to a snapshot
		let wanted = url.pathname.match(/^\/web\/[12]\/(.+)$/);
		if(wanted){
			return send(302, { location: SNAPSHOT + wanted[1] + url.search }, "");
		}
		return send(200, {}, html("Archived page", "<p>An archived copy of a page.</p>"));
	}
	switch(url.pathname){
		case "/gone":
			return send(404, {}, html("Gone", "<p>This page is gone.</p>"));
		case "/cf":
			return send(503, { "cf-mitigated": "challenge" }, html("Just a moment...", "<p>Checking your browser.</p>"));
		case "/form":
			return send(200, {}, html("Form", "<textarea></textarea>"));
	}
	return send(200, {}, html("Alive", "<p>This page works.</p>"));
}

function listen(server){
	return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
}

async function startNetwork(){
	let site = https.createServer(certificate(), handle);
	let sitePort = await listen(site);

	// An HTTP proxy that sends every HTTPS connection to the site
	let proxy = http.createServer(handle);
	let sockets = new Set();
	proxy.on("connect", (request, client, head) => {
		let upstream = net.connect(sitePort, "127.0.0.1", () => {
			client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
			upstream.write(head);
			upstream.pipe(client);
			client.pipe(upstream);
		});
		for(let socket of [client, upstream]){
			sockets.add(socket);
			socket.on("error", () => {});
			socket.on("close", () => sockets.delete(socket));
		}
	});
	let proxyPort = await listen(proxy);

	// A port where nothing listens: connection refused
	let closed = net.createServer();
	let closedPort = await listen(closed);
	await new Promise((resolve) => closed.close(resolve));

	return {
		proxyPort,
		closedPort,
		stop: () => {
			for(let socket of sockets) socket.destroy();
			site.closeAllConnections();
			proxy.closeAllConnections();
			site.close();
			proxy.close();
		}
	};
}

async function launchChrome(network){
	let browser = await puppeteer.launch({
		browser: "chrome", headless: true, pipe: true, enableExtensions: true, acceptInsecureCerts: true,
		args: [
			"--proxy-server=127.0.0.1:" + network.proxyPort,
			"--proxy-bypass-list=" + NOT_FOUND_HOSTS.join(";"),
			"--host-resolver-rules=MAP refused.test 127.0.0.1, MAP nxdomain.test ~NOTFOUND",
			"--ignore-certificate-errors"
		]
	});
	let id = await browser.installExtension(path.join(ROOT, "dist/chrome"));
	let worker = await (await browser.waitForTarget((target) => target.type() == "service_worker" && target.url().includes(id))).worker();
	let workerErrors = [];
	worker.on("console", (message) => {
		if(message.type() == "error") workerErrors.push(message.text());
	});
	return {
		browser,
		optionsUrl: `chrome-extension://${id}/options.html`,
		workerErrors
	};
}

async function launchFirefox(network){
	let uuid = crypto.randomUUID();
	let browser = await puppeteer.launch({
		browser: "firefox", headless: true, acceptInsecureCerts: true,
		executablePath: process.env.FIREFOX_EXECUTABLE || undefined,
		extraPrefsFirefox: {
			"network.proxy.type": 1,
			"network.proxy.http": "127.0.0.1",
			"network.proxy.http_port": network.proxyPort,
			"network.proxy.ssl": "127.0.0.1",
			"network.proxy.ssl_port": network.proxyPort,
			"network.proxy.no_proxies_on": NOT_FOUND_HOSTS.join(", "),
			"network.dns.localDomains": "refused.test",
			"network.trr.mode": 5,
			"dom.security.https_first": false,
			// A known address for the options page
			"extensions.webextensions.uuids": JSON.stringify({ [EXTENSION_ID]: uuid })
		}
	});
	await browser.installExtension(path.join(ROOT, "dist/firefox"));
	await wait(1500); // let the background start
	return { browser, optionsUrl: `moz-extension://${uuid}/options.html`, workerErrors: [] };
}

// location.href, because page.url() can be old after an error page (Firefox)
async function href(tab){
	try {
		return await tab.evaluate(() => location.href);
	} catch(error){
		return "";
	}
}

async function waitFor(condition, timeout){
	let end = Date.now() + (timeout || 10000);
	let value;
	while(Date.now() < end){
		value = await condition();
		if(value) return value;
		await wait(200);
	}
	return value;
}

async function open(browser, url){
	let tab = await browser.newPage();
	await tab.goto(url, { waitUntil: "load", timeout: 15000 }).catch(() => {}); // error pages and forwards
	return tab;
}

// The content script runs at document_idle, and keys go to the tab in front
async function ready(tab){
	await waitFor(async () => (await tab.evaluate(() => document.readyState).catch(() => "")) == "complete");
	await wait(500);
	await tab.bringToFront();
}

async function pasteInForm(browser){
	let form = await open(browser, "https://alive.example.com/form");
	await ready(form);
	await form.focus("textarea");
	await form.keyboard.press("Insert");
	let value = await waitFor(() => form.$eval("textarea", (field) => field.value), 5000);
	await form.close();
	return value;
}

async function run(name){
	let network = await startNetwork();
	let env = await (name == "chrome" ? launchChrome : launchFirefox)(network);
	let browser = env.browser;
	let results = [];
	let check = (title, ok, detail) => {
		results.push(Boolean(ok));
		console.log(`${ok ? "ok" : "FAILED"}  ${name}: ${title}${ok || detail === undefined ? "" : "  (" + detail + ")"}`);
	};
	let created = [];
	browser.on("targetcreated", (target) => created.push(target));

	try {
		// The options page. It turns the keyboard shortcuts on, and the light icon (Chrome: an error in the background when that fails).
		let options = await browser.newPage();
		let optionsErrors = [];
		options.on("pageerror", (error) => optionsErrors.push(error.message));
		await options.goto(env.optionsUrl, { timeout: 5000 }).catch(() => {}); // Firefox: goto doesn't finish, but the page loads
		let version = await waitFor(() => options.evaluate(() => {
			let title = document.querySelector("nav.views .title");
			return title && /\d{4}\.\d+\.\d+/.test(title.textContent) ? title.textContent : null;
		}).catch(() => null));
		check("the options page loads", /\d{4}\.\d+\.\d+/.test(version || "") && optionsErrors.length == 0, version + " " + optionsErrors.join(", "));
		await options.evaluate(() => browser.storage.local.set({ getarchive_disable_all_shortcuts: false, getarchive_enable_ctrl_c: true, getarchive_key_services: true, getarchive_key_close_tab: true, getarchive_key_insert: true, getarchive_icon_theme: "light" }));
		await wait(500);

		let alive = await open(browser, "https://alive.example.com/");
		await wait(2000);
		check("a page that works stays", await href(alive) == "https://alive.example.com/", await href(alive));

		let dead = await open(browser, "https://dead.example.com/gone");
		let forwarded = await waitFor(async () => (await href(dead)) == SNAPSHOT + "https://dead.example.com/gone");
		check("a dead page (404) goes to the archive, in the same tab", forwarded, await href(dead));
		await wait(1000); // the snapshot URL is copied when the snapshot loads
		let pasted = await pasteInForm(browser);
		check("the snapshot URL is copied, Insert pastes it", pasted == SNAPSHOT + "https://dead.example.com/gone", pasted);
		await dead.bringToFront();
		await dead.goBack().catch(() => {});
		await wait(2500);
		check("Back shows the dead page again", await href(dead) == "https://dead.example.com/gone", await href(dead));

		let bot = await open(browser, "https://bot.example.com/cf");
		await wait(2000);
		check("a bot check of Cloudflare (503) stays", await href(bot) == "https://bot.example.com/cf", await href(bot));

		for(let [title, url] of [["connection refused", `https://refused.test:${network.closedPort}/`], ["unknown host", "https://nxdomain.test/"]]){
			let tab = await open(browser, url);
			let ok = await waitFor(async () => (await href(tab)) == SNAPSHOT + url);
			check(title + ": goes to the archive", ok, await href(tab));
			await tab.close();
		}

		let copy = await open(browser, "https://copy.example.com/page");
		await ready(copy);
		await copy.keyboard.down("Control");
		await copy.keyboard.press("c");
		await copy.keyboard.up("Control");
		await wait(1000);
		pasted = await pasteInForm(browser);
		check("Ctrl+C copies the page URL, Insert pastes it", pasted == "https://copy.example.com/page", pasted);

		let source = await open(browser, "https://source.example.com/article");
		await ready(source);
		created.length = 0;
		await source.keyboard.press("3");
		let archived = await waitFor(async () => {
			for(let target of created){
				let tab = await target.page().catch(() => null);
				if(tab != null && (await href(tab)) == SNAPSHOT + "https://source.example.com/article") return tab;
			}
			return null;
		});
		check("key 3 opens archive.org in a new tab", archived != null, created.map((target) => target.url()).join(", "));
		check("the page itself stays", await href(source) == "https://source.example.com/article", await href(source));
		await wait(1000);
		pasted = await pasteInForm(browser);
		check("the snapshot URL of the new tab is copied", pasted == SNAPSHOT + "https://source.example.com/article", pasted);

		// Ctrl+3: the browser doesn't keep Ctrl+1 to Ctrl+9 for itself, so the page (and Get Archive) gets it.
		// Puppeteer sends the keys to the page directly, so this checks the content script, not the browser.
		await ready(source);
		created.length = 0;
		await source.keyboard.down("Control");
		await source.keyboard.press("3");
		await source.keyboard.up("Control");
		let shortcut = await waitFor(async () => {
			for(let target of created){
				let tab = await target.page().catch(() => null);
				if(tab != null && (await href(tab)) == SNAPSHOT + "https://source.example.com/article") return tab;
			}
			return null;
		});
		check("Ctrl+3 opens archive.org in a new tab", shortcut != null, created.map((target) => target.url()).join(", "));

		await ready(source);
		await source.keyboard.press("x").catch(() => {}); // the tab can close before the key goes up
		let closed = await waitFor(async () => !(await browser.pages()).includes(source), 5000);
		check("key x closes the tab", closed);

		check("no errors in the background", env.workerErrors.length == 0, env.workerErrors.join(" | "));
	} catch(error){
		check("no exceptions", false, error.stack);
	} finally {
		await browser.close().catch(() => {});
		network.stop();
	}
	return results.every(Boolean);
}

let browsers = process.argv.slice(2).filter((arg) => ["chrome", "firefox"].includes(arg));
if(browsers.length == 0) browsers = ["chrome", "firefox"];
let passed = true;
for(let name of browsers){
	passed = (await run(name)) && passed;
}
console.log(passed ? "All end-to-end tests passed" : "Some end-to-end tests FAILED");
process.exit(passed ? 0 : 1);
