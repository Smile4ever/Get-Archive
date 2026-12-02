"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { services, defaults } = require("./helpers.js");

test("extractOriginalUrl: Wayback Machine", () => {
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/web/20190101120000/https://example.com/a?b=1"), "https://example.com/a?b=1");
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/web/20190101120000id_/http://example.com/"), "http://example.com/");
	assert.strictEqual(services.extractOriginalUrl("https://web.archive.org/web/1/example.com/page"), "http://example.com/page");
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
	assert.strictEqual(services.buildArchiveUrl("archive.org", "https://archive.is/https://example.com/"), "https://web.archive.org/web/1/https://example.com/");
	assert.strictEqual(services.buildSaveUrl("archive.is", snapshot), "https://archive.is/?run=1&url=https%3A%2F%2Fexample.com%2F");
});

test("WebCite can't save pages and unknown services give no URL", () => {
	assert.strictEqual(services.buildSaveUrl("webcitation.org", "https://example.com/"), null);
	assert.strictEqual(services.buildArchiveUrl("webcache.googleusercontent.com", "https://example.com/"), null);
	assert.strictEqual(services.buildArchiveUrl("webcitation.org", "https://example.com/?a=1&b=2"), "https://www.webcitation.org/query?url=https%3A%2F%2Fexample.com%2F%3Fa%3D1%26b%3D2");
});

test("serviceOfArchiveUrl", () => {
	assert.strictEqual(services.serviceOfArchiveUrl("https://web.archive.org/web/20190101120000/https://example.com/"), "archive.org");
	assert.strictEqual(services.serviceOfArchiveUrl("https://archive.ph/AbCdE"), "archive.is");
	assert.strictEqual(services.serviceOfArchiveUrl("https://www.webcitation.org/query?url=https%3A%2F%2Fexample.com%2F"), "webcitation.org");
	assert.strictEqual(services.serviceOfArchiveUrl("https://archive.org/details/book"), null);
	assert.strictEqual(services.serviceOfArchiveUrl("https://example.com/"), null);
	assert.strictEqual(services.serviceOfArchiveUrl(undefined), null);
});

test("isSnapshotUrl", () => {
	assert.ok(services.isSnapshotUrl("https://web.archive.org/web/20190101120000/https://example.com/"));
	assert.ok(services.isSnapshotUrl("https://web.archive.org/web/20190101120000im_/https://example.com/a.png"));
	assert.ok(!services.isSnapshotUrl("https://web.archive.org/web/1/https://example.com/"));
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
	assert.ok(!services.isArchiveTodayListingUrl("https://web.archive.org/web/1/https://example.com/"));
});

test("getDateFromUrl", () => {
	assert.strictEqual(services.getDateFromUrl("https://web.archive.org/web/20190102030405/https://example.com/").toISOString(), "2019-01-02T03:04:05.000Z");
	assert.strictEqual(services.getDateFromUrl("https://web.archive.org/web/20190102/https://example.com/").toISOString(), "2019-01-02T00:00:00.000Z");
	assert.strictEqual(services.getDateFromUrl("https://archive.ph/2012.05.30-154426/http://example.com/").toISOString(), "2012-05-30T15:44:26.000Z");
	assert.strictEqual(services.getDateFromUrl("https://web.archive.org/web/1/https://example.com/"), null);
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
	assert.ok(!services.isGoodToArchive("https://web.archive.org/web/1/https://example.com/"), "no loop through the archive");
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
	assert.deepStrictEqual(services.buildSearchQuery("", "https://web.archive.org/web/1/https://example.com/report.pdf"), { query: "report.pdf", newTab: false });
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
	let custom = [{ id: "custom-a", name: "A", url: "https://example.com/find?q=%s&also=%s" }];
	assert.strictEqual(services.buildSearchUrl("custom-a", "a&b c", custom), "https://example.com/find?q=a%26b%20c&also=a%26b%20c");
	assert.strictEqual(services.buildSearchUrl("custom-b", "x", custom), "https://www.google.com/search?q=x", "a search engine that was removed");
});

test("archive.today: one list of domains, and the domain can be chosen", () => {
	assert.deepStrictEqual(defaults.CHOICES.getarchive_archivetoday_domain, services.ARCHIVE_TODAY_HOSTS);
	try {
		services.setArchiveTodayHost("archive.li");
		assert.strictEqual(services.buildArchiveUrl("archive.is", "https://example.com/"), "https://archive.li/https://example.com/");
		services.setArchiveTodayHost("evil.example.com");
		assert.strictEqual(services.buildArchiveUrl("archive.is", "https://example.com/"), "https://archive.is/https://example.com/", "only a domain of archive.today");
	} finally {
		services.setArchiveTodayHost("archive.is");
	}
});

test("Wayback Machine: the oldest snapshot, the newest one or the calendar", () => {
	try {
		assert.strictEqual(services.buildArchiveUrl("archive.org", "https://example.com/"), "https://web.archive.org/web/1/https://example.com/", "the oldest by default");
		services.setWaybackMode("newest");
		assert.strictEqual(services.buildArchiveUrl("archive.org", "https://example.com/"), "https://web.archive.org/web/2/https://example.com/");
		services.setWaybackMode("calendar");
		assert.strictEqual(services.buildArchiveUrl("archive.org", "https://example.com/"), "https://web.archive.org/web/*/https://example.com/");
		assert.ok(!services.isSnapshotUrl("https://web.archive.org/web/*/https://example.com/"), "the calendar is not copied");
		assert.strictEqual(services.buildSaveUrl("archive.org", "https://example.com/"), "https://web.archive.org/save/https://example.com/", "saving stays the same");
		services.setWaybackMode("unknown");
		assert.strictEqual(services.buildArchiveUrl("archive.org", "https://example.com/"), "https://web.archive.org/web/1/https://example.com/");
	} finally {
		services.setWaybackMode("oldest");
	}
});

test("automatic retrieval: the sites to skip", () => {
	// The default: wikis on .org
	assert.ok(!services.isGoodToArchive("https://en.wikipedia.org/wiki/Not_yet"));
	assert.ok(!services.isGoodToArchive("https://wiki.gentoo.org/wiki/Not_yet"));
	assert.ok(services.isGoodToArchive("https://www.wikihow.com/gone"));
	// Nothing skipped
	assert.ok(services.isGoodToArchive("https://en.wikipedia.org/wiki/Not_yet", ""));
	// A site covers its subdomains, * matches anything, a pasted URL counts as its host, # is a comment
	let exclude = "example.com\n  *.example.net  \n# old.example.org\nhttps://example.org/some/page?x=1\n";
	assert.ok(!services.isGoodToArchive("https://example.com/gone", exclude));
	assert.ok(!services.isGoodToArchive("https://www.example.com/gone", exclude));
	assert.ok(services.isGoodToArchive("https://notexample.com/gone", exclude), "not a subdomain");
	assert.ok(!services.isGoodToArchive("https://a.example.net/gone", exclude));
	assert.ok(services.isGoodToArchive("https://example.net/gone", exclude), "*.example.net needs a subdomain");
	assert.ok(!services.isGoodToArchive("https://example.org/other", exclude));
	assert.ok(services.isGoodToArchive("https://old.example.org.test/gone", exclude), "a comment skips nothing");
	assert.ok(!services.isGoodToArchive("https://EXAMPLE.COM/gone", "Example.com"), "not case sensitive");
	assert.deepStrictEqual(services.parseHostPatterns(exclude), ["example.com", "*.example.net", "example.org"]);
});

test("automatic retrieval: all errors or only a page or site that is gone", () => {
	for(let code of [404, 410]){
		assert.ok(services.isFailedResponse(code, [], "gone"), String(code));
	}
	for(let code of [408, 451, 500, 502, 503, 504, 520]){
		assert.ok(services.isFailedResponse(code, [], "all"), String(code));
		assert.ok(!services.isFailedResponse(code, [], "gone"), String(code));
	}
	assert.ok(services.isFailedResponse(503, []), "all errors without a mode");
	assert.ok(services.isFailedNetworkError("NS_ERROR_UNKNOWN_HOST", "gone"));
	assert.ok(services.isFailedNetworkError("net::ERR_NAME_NOT_RESOLVED", "gone"));
	assert.ok(!services.isFailedNetworkError("NS_ERROR_NET_TIMEOUT", "gone"));
	assert.ok(services.isFailedNetworkError("NS_ERROR_NET_TIMEOUT", "all"));
	assert.ok(!services.isFailedNetworkError("NS_BINDING_ABORTED", "all"));
});

test("paste as archive reference: the citation template of the chosen wiki", () => {
	let archived = "https://web.archive.org/web/20190102030405/https://example.com/";
	assert.strictEqual(services.getPasteComment(archived, "nl.wikipedia.org"), " |archiefurl=" + archived + " |archiefdatum=2 januari 2019 |dodeurl=ja", "nl.wikipedia.org by default");
	assert.strictEqual(services.getPasteComment(archived, "en.wikipedia.org", "en.wikipedia.org"), " |archive-url=" + archived + " |archive-date=2019-01-02 |url-status=dead");
	assert.strictEqual(services.getPasteComment(archived, "de.wikipedia.org", "de.wikipedia.org"), " |archiv-url=" + archived + " |archiv-datum=2019-01-02 |offline=ja");
	assert.strictEqual(services.getPasteComment("https://example.com/", "en.wikipedia.org", "en.wikipedia.org"), "<!-- Current link: https://example.com/ -->");
	assert.strictEqual(services.getPasteComment(archived, "nl.wikipedia.org", "en.wikipedia.org"), archived, "not the chosen wiki: the URL");
	assert.strictEqual(services.getPasteComment(archived, "en.wikipedia.org"), archived, "not the default wiki: the URL");
	assert.deepStrictEqual(Object.keys(services.WIKIS), defaults.CHOICES.getarchive_wiki, "every wiki of the options has a template");
	assert.strictEqual(services.buildLinkSearchUrl("en.wikipedia.org", "https://example.com/a?b=1"), "https://en.wikipedia.org/w/index.php?title=Special:LinkSearch&target=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1");
});

test("search: the built-in search engines and the search of the wiki", () => {
	assert.strictEqual(services.buildSearchUrl("brave", "dead link"), "https://search.brave.com/search?q=dead%20link");
	assert.strictEqual(services.buildSearchUrl("startpage", "dead link"), "https://www.startpage.com/sp/search?query=dead%20link");
	assert.strictEqual(services.buildSearchUrl("ecosia", "dead link"), "https://www.ecosia.org/search?q=dead%20link");
	assert.strictEqual(services.buildSearchUrl("qwant", "dead link"), "https://www.qwant.com/?q=dead%20link");
	assert.strictEqual(services.buildSearchUrl("wiki", "dead link", [], "en.wikipedia.org"), "https://en.wikipedia.org/w/index.php?search=dead%20link");
	assert.strictEqual(services.buildSearchUrl("wiki", "dead link"), "https://nl.wikipedia.org/w/index.php?search=dead%20link", "nl.wikipedia.org by default");
	// Every built-in search engine of the options has an address and a name (auto and wiki are named by the caller)
	for(let id of defaults.SEARCH_ENGINE_IDS.filter((id) => id != "auto" && id != "wiki")){
		assert.ok(services.SEARCH_ENGINES[id] && services.SEARCH_ENGINE_NAMES[id], id);
	}
});

test("archive check: the Wayback Machine availability API", () => {
	assert.strictEqual(services.buildWaybackCheckUrl("https://example.com/a?b=1"), "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1");
	assert.strictEqual(services.buildWaybackCheckUrl("https://example.com/", true), "https://archive.org/wayback/available?url=https%3A%2F%2Fexample.com%2F&timestamp=1", "the oldest snapshot");
	let found = services.parseWaybackCheck({ url: "example.com/", archived_snapshots: { closest: { status: "200", available: true, url: "http://web.archive.org/web/20190102030405/https://example.com/", timestamp: "20190102030405" } } });
	assert.strictEqual(found.state, "found");
	assert.strictEqual(found.url, "https://web.archive.org/web/20190102030405/https://example.com/");
	assert.strictEqual(found.date.toISOString(), "2019-01-02T03:04:05.000Z");
	assert.deepStrictEqual(services.parseWaybackCheck({ url: "example.com/", archived_snapshots: {} }), { state: "none", date: null, url: null });
	assert.strictEqual(services.parseWaybackCheck(null), null, "unknown");
	assert.strictEqual(services.parseWaybackCheck({ error: "busy" }), null, "unknown");
});

test("Copy archive link: the newest snapshot of the TimeMap of archive.today", () => {
	try {
		services.setArchiveTodayHost("archive.ph");
		let page = "https://www.youtube.com/watch?v=oaY_GhS9JMw&list=RDPzJOZAOsgdY&index=27";
		assert.strictEqual(services.buildArchiveTodayTimemapUrl(page), "https://archive.today/timemap/" + page, "always archive.today: archive.ph and archive.is answer with a captcha");
		let timemap = "<" + page + '>; rel="original",\n' +
			"<http://archive.md/20120530154426/" + page + '>; rel="first memento"; datetime="Wed, 30 May 2012 15:44:26 GMT",\n' +
			"<http://archive.md/20200304050607/" + page + '>; rel="last memento"; datetime="Wed, 04 Mar 2020 05:06:07 GMT"';
		let found = services.parseArchiveTodayTimemap(200, timemap);
		assert.strictEqual(found.state, "found");
		assert.strictEqual(found.url, "https://archive.ph/20200304050607/" + page, "the long link of the newest snapshot, on the domain of the options");
		assert.strictEqual(found.date.toISOString(), "2020-03-04T05:06:07.000Z");
		assert.ok(services.isSnapshotUrl(found.url), "a snapshot, not the listing page");
		assert.strictEqual(services.parseArchiveTodayTimemap(200, timemap.split("watch").join("recaptcha")).state, "found", "a TimeMap is never a captcha");
	} finally {
		services.setArchiveTodayHost("archive.is");
	}
	assert.deepStrictEqual(services.parseArchiveTodayTimemap(404, ""), { state: "none", date: null, url: null });
	const captcha = { state: "captcha", date: null, url: null };
	assert.deepStrictEqual(services.parseArchiveTodayTimemap(200, "<html>Please complete the security check</html>"), captcha, "a captcha with status 200 (as archive.today answers)");
	assert.deepStrictEqual(services.parseArchiveTodayTimemap(429, "<div class=\"g-recaptcha\"></div>"), captcha, "a captcha with status 429");
	assert.strictEqual(services.parseArchiveTodayTimemap(429, ""), null, "too many requests: unknown");
	assert.strictEqual(services.parseArchiveTodayTimemap(500, "<html>error</html>"), null, "an error: unknown");
});
