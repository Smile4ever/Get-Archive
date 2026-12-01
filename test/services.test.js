"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { services } = require("./helpers.js");

test("extractOriginalUrl: Wayback Machine", () => {
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/web/20190101120000/https://example.com/a?b=1"), "https://example.com/a?b=1");
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/web/20190101120000id_/http://example.com/"), "http://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/web/2005/example.com/page"), "http://example.com/page");
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/web/*/http:/example.com/"), "http://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/save/https://example.com/"), "https://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/"), null);
});

test("extractOriginalUrl: archive.today", () => {
	assert.strictEqual(services.extractOriginalUrl("https://archive.ph/2012.05.30-154426/http://example.com/"), "http://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://archive.is/20120530154426/http://example.com/"), "http://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://archive.is/newest/https://example.com/"), "https://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://archive.is/https://example.com/"), "https://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://archive.is/example.com"), "http://example.com");
	assert.strictEqual(services.extractOriginalUrl("https://archive.is/?run=1&url=" + encodeURIComponent("https://example.com/?a=1&b=2")), "https://example.com/?a=1&b=2");
	assert.strictEqual(services.extractOriginalUrl("https://archive.is/o/AbCdE/example.com/page"), "https://example.com/page");
	assert.strictEqual(services.extractOriginalUrl("https://archive.is/AbCdE"), null, "a short link has no URL");
});

test("extractOriginalUrl: WebCite and other sites", () => {
	assert.strictEqual(services.extractOriginalUrl("https://www.webcitation.org/query?url=" + encodeURIComponent("http://example.com/")), "http://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://example.com/?url=https://example.org/"), null, "not an archive");
});

test("an archive URL is never archived again", () => {
	let snapshot = "https://web.archive.org/web/20190101120000/https://example.com/";
	assert.strictEqual(services.buildArchiveUrl("archive.is", snapshot), "https://archive.is/https://example.com/");
	assert.strictEqual(services.buildArchiveUrl("archive.org", "https://archive.is/https://example.com/"), "https://web.archive.org/web/2005/https://example.com/");
	assert.strictEqual(services.buildSaveUrl("archive.is", snapshot), "https://archive.is/?run=1&url=https%3A%2F%2Fexample.com%2F");
});

test("WebCite can't save pages and unknown services give no URL", () => {
	assert.strictEqual(services.buildSaveUrl("webcitation.org", "https://example.com/"), null);
	assert.strictEqual(services.buildArchiveUrl("webcache.googleusercontent.com", "https://example.com/"), null);
	assert.strictEqual(services.buildArchiveUrl("webcitation.org", "https://example.com/?a=1&b=2"), "https://www.webcitation.org/query?url=https%3A%2F%2Fexample.com%2F%3Fa%3D1%26b%3D2");
});

test("isSnapshotUrl", () => {
	assert.ok(services.isSnapshotUrl("https://web.archive.org/web/20190101120000/https://example.com/"));
	assert.ok(services.isSnapshotUrl("https://web.archive.org/web/20190101120000im_/https://example.com/a.png"));
	assert.ok(!services.isSnapshotUrl("https://web.archive.org/web/2005/https://example.com/"));
	assert.ok(!services.isSnapshotUrl("https://web.archive.org/save/https://example.com/"));
	assert.ok(services.isSnapshotUrl("https://archive.ph/AbCdE"));
	assert.ok(services.isSnapshotUrl("https://archive.is/2012.05.30-154426/http://example.com/"));
	assert.ok(!services.isSnapshotUrl("https://archive.is/https://example.com/"));
	assert.ok(!services.isSnapshotUrl("https://archive.is/submit/"));
	assert.ok(!services.isSnapshotUrl("https://archive.is/faq"));
	assert.ok(!services.isSnapshotUrl("https://example.com/web/20190101120000/x"));
});

test("isArchiveTodayListingUrl", () => {
	assert.ok(services.isArchiveTodayListingUrl("https://archive.is/https://example.com/"));
	assert.ok(!services.isArchiveTodayListingUrl("https://archive.is/AbCdE"));
	assert.ok(!services.isArchiveTodayListingUrl("https://archive.is/?run=1&url=https%3A%2F%2Fexample.com%2F"), "saving");
	assert.ok(!services.isArchiveTodayListingUrl("https://web.archive.org/web/2005/https://example.com/"));
});

test("getDateFromUrl", () => {
	assert.strictEqual(services.getDateFromUrl("https://web.archive.org/web/20190102030405/https://example.com/").toISOString(), "2019-01-02T03:04:05.000Z");
	assert.strictEqual(services.getDateFromUrl("https://web.archive.org/web/20190102/https://example.com/").toISOString(), "2019-01-02T00:00:00.000Z");
	assert.strictEqual(services.getDateFromUrl("https://archive.ph/2012.05.30-154426/http://example.com/").toISOString(), "2012-05-30T15:44:26.000Z");
	assert.strictEqual(services.getDateFromUrl("https://web.archive.org/web/2005/https://example.com/"), null);
	assert.strictEqual(services.getDateFromUrl("https://web.archive.org/web/20191340000000/https://example.com/"), null, "month 13");
	assert.strictEqual(services.getDateFromUrl("https://archive.is/AbCdE"), null);
	assert.strictEqual(services.formatDate(null, "en"), "");
	assert.strictEqual(services.formatDate(new Date(Date.UTC(2019, 0, 2, 23, 0)), "en-US"), "January 2, 2019");
});

test("toLongArchiveTodayUrl", () => {
	assert.strictEqual(services.toLongArchiveTodayUrl("https://archive.ph/2012.05.30-154426/http://example.com/"), "https://archive.is/20120530154426/http://example.com/");
	assert.strictEqual(services.toLongArchiveTodayUrl("https://archive.is/20120530154426/http://example.com/"), "https://archive.is/20120530154426/http://example.com/");
	assert.strictEqual(services.toLongArchiveTodayUrl("https://archive.is/AbCdE"), null);
	assert.strictEqual(services.toLongArchiveTodayUrl("https://web.archive.org/web/20190101120000/https://example.com/"), null);
});

test("isGoodToArchive", () => {
	assert.ok(services.isGoodToArchive("https://example.com/gone"));
	assert.ok(!services.isGoodToArchive("https://web.archive.org/web/2005/https://example.com/"), "no loop through the archive");
	assert.ok(!services.isGoodToArchive("https://archive.ph/AbCdE"));
	assert.ok(!services.isGoodToArchive("http://localhost:8080/"));
	assert.ok(!services.isGoodToArchive("http://192.168.1.1/"));
	assert.ok(!services.isGoodToArchive("http://172.20.0.1/"));
	assert.ok(services.isGoodToArchive("http://172.32.0.1/"));
	assert.ok(!services.isGoodToArchive("http://intranet/"));
	assert.ok(!services.isGoodToArchive("http://[::1]/"));
	assert.ok(!services.isGoodToArchive("https://nl.wikipedia.org/wiki/Bestaat_niet"));
	assert.ok(!services.isGoodToArchive("about:blank"));
});

test("isFailedResponse: error codes, but not a bot check", () => {
	assert.ok(services.isFailedResponse(404, []));
	assert.ok(services.isFailedResponse(503, undefined));
	assert.ok(!services.isFailedResponse(200, []));
	assert.ok(!services.isFailedResponse(403, []));
	assert.ok(!services.isFailedResponse(503, [{ name: "Server", value: "cloudflare" }, { name: "cf-mitigated", value: "challenge" }]));
});

test("findUrlInText", () => {
	assert.strictEqual(services.findUrlInText("See https://example.com/a_(b) for more."), "https://example.com/a_(b)");
	assert.strictEqual(services.findUrlInText("(https://example.com/a)"), "https://example.com/a");
	assert.strictEqual(services.findUrlInText("[ttp://example.com/a]"), "http://example.com/a");
	assert.strictEqual(services.findUrlInText("tp://example.com/a, b"), "http://example.com/a");
	assert.strictEqual(services.findUrlInText("no link here"), null);
	assert.strictEqual(services.findUrlInText(undefined), null);
});

test("cleanUrl removes what a copy from a wiki adds", () => {
	assert.strictEqual(services.cleanUrl("  [https://example.com/ "), "https://example.com/");
	assert.strictEqual(services.cleanUrl("=ttps://example.com/"), "https://example.com/");
});

test("getPasteComment, only on nl.wikipedia.org", () => {
	assert.strictEqual(services.getPasteComment("https://example.com/", "example.com"), "https://example.com/");
	assert.strictEqual(services.getPasteComment("https://example.com/", "nl.wikipedia.org"), "<!-- Actuele link: https://example.com/ -->");
	assert.strictEqual(services.getPasteComment("https://web.archive.org/web/20190102030405/https://example.com/", "nl.wikipedia.org"),
		" |archiefurl=https://web.archive.org/web/20190102030405/https://example.com/ |archiefdatum=" + services.formatDate(new Date(Date.UTC(2019, 0, 2)), "nl-BE") + " |dodeurl=ja");
});

test("isInvalidPage", () => {
	assert.ok(services.isInvalidPage("404 Not Found", ""));
	assert.ok(services.isInvalidPage("Page 404", ""));
	assert.ok(services.isInvalidPage("Error", ""));
	assert.ok(services.isInvalidPage("Wayback Machine", ""));
	assert.ok(services.isInvalidPage("Example", "This domain is for sale. Buy this domain!"));
	assert.ok(services.isInvalidPage("Example", "File Not Found"));
	assert.ok(!services.isInvalidPage("Error handling in JavaScript", "An article."), "a title that only mentions error");
	assert.ok(!services.isInvalidPage("Example", "A long article. ".repeat(400) + "page not found"), "a long page that mentions not found");
	assert.ok(!services.isInvalidPage("Example", "A normal page"));
});

test("buildSearchQuery", () => {
	assert.deepStrictEqual(services.buildSearchQuery(" selected text ", "https://example.com/"), { query: "selected text", newTab: false });
	assert.deepStrictEqual(services.buildSearchQuery("", "https://www.google.com/search?q=get+archive"), { query: "get archive", newTab: false });
	assert.deepStrictEqual(services.buildSearchQuery("", "https://nl.wikipedia.org/w/index.php?title=Special:LinkSearch&target=http%3A%2F%2Fexample.com"), { query: "http://example.com", newTab: true });
	assert.deepStrictEqual(services.buildSearchQuery("", "https://example.com/docs/My%20Report.pdf"), { query: "site:example.com My Report.pdf", newTab: false });
	assert.deepStrictEqual(services.buildSearchQuery("", "https://web.archive.org/web/2005/https://example.com/report.pdf"), { query: "report.pdf", newTab: false });
	assert.deepStrictEqual(services.buildSearchQuery("", "https://example.com/some_page-title"), { query: "https://example.com/some page title", newTab: false });
});

test("buildSearchQuery: on an edit page of a wiki the search opens in a new tab", () => {
	let edit = "https://nl.wikipedia.org/w/index.php?title=Voorbeeld&action=edit&section=3";
	assert.deepStrictEqual(services.buildSearchQuery("dead link", edit), { query: "dead link", newTab: true });
	assert.deepStrictEqual(services.buildSearchQuery("", "https://example.com/files/report.pdf", edit), { query: "site:example.com report.pdf", newTab: true });
	assert.deepStrictEqual(services.buildSearchQuery("dead link", "https://nl.wikipedia.org/w/index.php?title=Voorbeeld&action=submit"), { query: "dead link", newTab: true });
	assert.deepStrictEqual(services.buildSearchQuery("dead link", "https://nl.wikipedia.org/wiki/Voorbeeld?veaction=edit"), { query: "dead link", newTab: true });
	// Reading a wiki page: the search may replace the page
	assert.deepStrictEqual(services.buildSearchQuery("dead link", "https://nl.wikipedia.org/wiki/Voorbeeld"), { query: "dead link", newTab: false });
	assert.deepStrictEqual(services.buildSearchQuery("dead link", "https://nl.wikipedia.org/w/index.php?title=Voorbeeld&action=history"), { query: "dead link", newTab: false });
});

test("buildSearchUrl encodes the query", () => {
	assert.strictEqual(services.buildSearchUrl("duckduckgo", "a&b c"), "https://duckduckgo.com/?q=a%26b%20c");
	assert.strictEqual(services.buildSearchUrl("unknown", "x"), "https://www.google.com/search?q=x");
});
