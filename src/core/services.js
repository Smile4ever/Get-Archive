(function(root){
	"use strict";

	const GetArchive = root.GetArchive = root.GetArchive || {};

	const SERVICES = {
		"archive.org": {
			name: "Archive.org",
			icon: "icons/archiveorg32.png",
			// /web/2005/ redirects to the snapshot closest to 2005, so the oldest version of a page is usually shown
			get: (url) => "https://web.archive.org/web/2005/" + url,
			save: (url) => "https://web.archive.org/save/" + url
		},
		"archive.is": {
			name: "Archive.is",
			icon: "icons/archiveis32.png",
			get: (url) => "https://archive.is/" + url,
			save: (url) => "https://archive.is/?run=1&url=" + encodeURIComponent(url)
		},
		"webcitation.org": {
			name: "WebCitation.org",
			icon: "icons/webcite16.png",
			get: (url) => "https://www.webcitation.org/query?url=" + encodeURIComponent(url),
			save: null
		}
	};

	const SEARCH_ENGINES = {
		"google": "https://www.google.com/search?q=",
		"duckduckgo": "https://duckduckgo.com/?q=",
		"bing": "https://www.bing.com/search?q="
	};

	// HTTP status codes of a main frame that mean "this page is (probably) gone", see automatic retrieval
	const HTTP_FAIL_CODES = [404, 408, 410, 451, 500, 502, 503, 504, 509, 520, 521, 523, 524, 525, 526];

	// Network errors of a main frame that mean "this site is (probably) gone": Firefox (NS_ERROR_*) and Chrome (net::ERR_*).
	// Aborted loads, certificate errors, being offline etc. are not in this list.
	const NETWORK_FAIL_ERRORS = [
		"NS_ERROR_UNKNOWN_HOST", "NS_ERROR_CONNECTION_REFUSED", "NS_ERROR_NET_TIMEOUT", "NS_ERROR_NET_RESET", "NS_ERROR_NET_INTERRUPT",
		"net::ERR_NAME_NOT_RESOLVED", "net::ERR_CONNECTION_REFUSED", "net::ERR_CONNECTION_TIMED_OUT", "net::ERR_TIMED_OUT",
		"net::ERR_CONNECTION_RESET", "net::ERR_CONNECTION_CLOSED", "net::ERR_EMPTY_RESPONSE"
	];

	const ARCHIVE_TODAY_HOSTS = ["archive.is", "archive.ph", "archive.today", "archive.li", "archive.vn", "archive.fo", "archive.md"];

	const ARCHIVE_TODAY_DATE = /^(\d{4})\.?(\d{2})\.?(\d{2})-?(\d{2})(\d{2})(\d{2})$/;

	function parseUrl(url){
		try {
			return new URL(url);
		} catch(error){
			return null;
		}
	}

	function hostOf(url){
		let parsed = parseUrl(url);
		return parsed ? parsed.hostname.toLowerCase().replace(/^www\./, "") : "";
	}

	function isWaybackUrl(url){
		let host = hostOf(url);
		return host == "web.archive.org" || host == "wayback.archive.org";
	}

	function isArchiveTodayUrl(url){
		return ARCHIVE_TODAY_HOSTS.includes(hostOf(url));
	}

	function isWebCitationUrl(url){
		return hostOf(url) == "webcitation.org";
	}

	function isArchiveUrl(url){
		let host = hostOf(url);
		return host == "archive.org" || host.endsWith(".archive.org") || ARCHIVE_TODAY_HOSTS.includes(host) || host == "webcitation.org" || host == "archive.wikiwix.com";
	}

	function isHttpUrl(url){
		let parsed = parseUrl(url);
		return parsed != null && (parsed.protocol == "http:" || parsed.protocol == "https:");
	}

	// "www.example.com/x" => "http://www.example.com/x", "http:/example.com" => "http://example.com"
	function normalizeEmbeddedUrl(text, defaultScheme){
		if(!text){
			return null;
		}
		let url = text.replace(/^(https?|ftp):\/+/i, (match, scheme) => scheme.toLowerCase() + "://");
		if(!/^(https?|ftp):\/\//.test(url)){
			if(!/^[^/?#\s]+\.[^/?#\s]+/.test(url)){
				return null;
			}
			url = defaultScheme + url;
		}
		return parseUrl(url) ? url : null;
	}

	// Path and query of an archive URL, without the host. The fragment belongs to the archive page.
	function pathOf(parsed){
		return parsed.pathname + parsed.search;
	}

	// Returns the original URL of an archived page, or null when it cannot be derived from the URL alone
	function extractOriginalUrl(url){
		let parsed = parseUrl(url);
		if(parsed == null || !isArchiveUrl(url)){
			return null;
		}

		if(isWaybackUrl(url)){
			let match = /^\/(?:web\/[^/]*|save(?:\/_embed)?)\/(.+)$/.exec(pathOf(parsed));
			return match ? normalizeEmbeddedUrl(match[1], "http://") : null;
		}

		if(isArchiveTodayUrl(url)){
			let embedded = parsed.searchParams.get("url");
			if(embedded && (parsed.pathname == "/" || parsed.pathname == "/submit/")){
				return normalizeEmbeddedUrl(embedded, "http://");
			}

			let path = pathOf(parsed).substring(1);
			let match = /^o\/[^/]+\/(.+)$/.exec(path);
			if(match){
				return normalizeEmbeddedUrl(match[1], "https://");
			}

			let slash = path.indexOf("/");
			if(slash > -1){
				let first = path.substring(0, slash);
				if(ARCHIVE_TODAY_DATE.test(first) || first == "newest" || first == "oldest" || first == "timegate" || first == "timemap"){
					return normalizeEmbeddedUrl(path.substring(slash + 1), "http://");
				}
			}

			// Listing page: archive.is/http://example.com/ or archive.is/example.com
			if(/^(https?|ftp):\//i.test(path) || /^[^/?#]+\.[a-z]{2,}(\/|$)/i.test(path)){
				return normalizeEmbeddedUrl(path, "http://");
			}

			// Short snapshot link like archive.is/AbCdE: the original URL is only on the page itself
			return null;
		}

		let embedded = parsed.searchParams.get("url");
		return embedded ? normalizeEmbeddedUrl(embedded, "http://") : null;
	}

	function getServiceUrl(serviceId, url, kind){
		let service = SERVICES[serviceId];
		if(service == null || service[kind] == null){
			return null;
		}
		return service[kind](extractOriginalUrl(url) || url);
	}

	function buildArchiveUrl(serviceId, url){
		return getServiceUrl(serviceId, url, "get");
	}

	function buildSaveUrl(serviceId, url){
		return getServiceUrl(serviceId, url, "save");
	}

	// True when an archive URL points to one specific snapshot (and not to a search, listing or "not archived" page)
	function isSnapshotUrl(url){
		let parsed = parseUrl(url);
		if(parsed == null){
			return false;
		}

		if(isWaybackUrl(url)){
			return /^\/web\/\d{14}[a-z_]*\/./.test(parsed.pathname);
		}

		if(isArchiveTodayUrl(url)){
			let path = parsed.pathname.substring(1);
			let slash = path.indexOf("/");
			if(slash > -1){
				return ARCHIVE_TODAY_DATE.test(path.substring(0, slash));
			}
			return /^[A-Za-z0-9]{4,8}$/.test(path) && !["about", "faq", "rss", "submit", "newest", "oldest", "timemap", "timegate"].includes(path.toLowerCase());
		}

		if(isWebCitationUrl(url)){
			return parsed.pathname == "/query" || /^\/[A-Za-z0-9]{6,}$/.test(parsed.pathname);
		}

		return false;
	}

	// True for an archive.today page that lists the snapshots of one URL
	function isArchiveTodayListingUrl(url){
		return isArchiveTodayUrl(url) && !isSnapshotUrl(url) && extractOriginalUrl(url) != null && parseUrl(url).searchParams.get("run") == null;
	}

	// Date of a snapshot (UTC), or null
	function getDateFromUrl(url){
		let parsed = parseUrl(url);
		if(parsed == null){
			return null;
		}

		let digits = null;
		if(isWaybackUrl(url)){
			let match = /^\/web\/(\d{8,14})/.exec(parsed.pathname);
			digits = match ? match[1] : null;
		} else if(isArchiveTodayUrl(url)){
			let match = /^\/(\d{4})\.?(\d{2})\.?(\d{2})-?(\d{2})(\d{2})(\d{2})\//.exec(parsed.pathname);
			digits = match ? match.slice(1).join("") : null;
		}

		if(digits == null){
			return null;
		}

		digits = digits.padEnd(14, "0");
		let parts = [0, 4, 6, 8, 10, 12].map((start, index) => parseInt(digits.substring(start, index == 0 ? 4 : start + 2), 10));
		let date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]));
		if(isNaN(date.getTime()) || date.getUTCMonth() != parts[1] - 1 || date.getUTCDate() != parts[2]){
			return null;
		}
		return date;
	}

	function formatDate(date, locale){
		if(!(date instanceof Date)){
			return "";
		}
		try {
			return date.toLocaleDateString(locale || undefined, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
		} catch(error){
			return date.toISOString().substring(0, 10);
		}
	}

	// "https://archive.ph/2012.05.30-154426/http://example.com/" => "https://archive.is/20120530154426/http://example.com/"
	function toLongArchiveTodayUrl(url){
		let parsed = parseUrl(url);
		if(parsed == null || !isArchiveTodayUrl(url)){
			return null;
		}

		let path = pathOf(parsed).substring(1);
		let slash = path.indexOf("/");
		let match = slash > -1 ? ARCHIVE_TODAY_DATE.exec(path.substring(0, slash)) : null;
		if(match == null){
			return null;
		}
		return "https://archive.is/" + match.slice(1).join("") + path.substring(slash);
	}

	function isPrivateHost(hostname){
		let host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
		if(host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.indexOf(".") == -1){
			return true;
		}
		if(/^(0|10|127)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)){
			return true;
		}
		return host.includes(":"); // IPv6 literal
	}

	// Decides if automatic retrieval may forward a failed page to an archive
	function isGoodToArchive(url){
		let parsed = parseUrl(url);
		if(parsed == null || !isHttpUrl(url) || isArchiveUrl(url) || isPrivateHost(parsed.hostname)){
			return false;
		}
		// Wikis answer with 404 for pages that do not exist yet, which is not a dead link
		let host = parsed.hostname.toLowerCase();
		return !(host.includes("wiki") && host.endsWith(".org"));
	}

	// True when a main frame response means that the page is (probably) gone
	function isFailedResponse(statusCode, responseHeaders){
		if(!HTTP_FAIL_CODES.includes(statusCode)){
			return false;
		}
		// A bot check (Cloudflare) answers with an error code, but the page itself is fine
		return !(responseHeaders || []).some((header) => String(header.name).toLowerCase() == "cf-mitigated");
	}

	function cleanUrl(text){
		let url = String(text || "").trim().replace(/^[\[=\s]+/, "").trim();
		if(/^ttps?:\/\//i.test(url)){
			url = "h" + url;
		} else if(/^tps?:\/\//i.test(url)){
			url = "ht" + url;
		}
		return url;
	}

	// First URL in a piece of selected text, or null
	function findUrlInText(text){
		let match = /(?:https?|ttps?|tps?|ftp):\/\/[^\s<>"\]|]+/i.exec(String(text || ""));
		if(match == null){
			return null;
		}
		let url = cleanUrl(match[0]).replace(/[.,;:!?]+$/, "");
		if(url.endsWith(")") && !url.includes("(")){
			url = url.slice(0, -1);
		}
		return isHttpUrl(url) || /^ftp:\/\//i.test(url) ? url : null;
	}

	// Text to paste on nl.wikipedia.org: archive parameters for {{Citeer web}}, or a comment with the current URL
	function getPasteComment(url, hostname){
		if(hostname != "nl.wikipedia.org"){
			return url;
		}
		if(isArchiveUrl(url)){
			return " |archiefurl=" + url + " |archiefdatum=" + formatDate(getDateFromUrl(url), "nl-BE") + " |dodeurl=ja";
		}
		return "<!-- Actuele link: " + url + " -->";
	}

	function decodeUrlForDisplay(url){
		try {
			return decodeURI(url);
		} catch(error){
			return url;
		}
	}

	const INVALID_TITLES = ["404 Not Found", "page not found", "cannot be found", "object not found", "403 Forbidden", "seite nicht gefunden", "500 Internal Server Error", "IIS 8.5 Detailed Error", "404 - File or directory not found.", "Fehler 404", "Impossibile trovare la pagina", "Erreur 404", "Internet Archive Wayback Machine", "Wayback Machine", "Pagina non trovata", "Connection timed out", "Domain Default page", "Object niet gevonden!", "Pagina não encontrada", "File not found", "Pagina niet gevonden", "Seite wurde nicht gefunden", "Nothing found", "can't be found", "502 Bad Gateway", "Side ikke fundet", "Seite nicht Verfügbar", "Fant ikke siden", "403 - Forbidden: Access is denied.", "410 Gone", "Bad Request"];

	const INVALID_CONTENT = ["Wayback Machine doesn't have that page archived.", "The machine that serves this file is down. We're working on it.", "404 - File or directory not found.", "404 Not Found", "An error occurred", "cannot be found", "page not found", "buy this domain", "Artikel niet gevonden", "503 Service Unavailable", "504 Gateway Time-out", "Error 522", "DB Connection failed", "koop dit domein", "page can’t be found", "Page Unavailable"];

	// Error pages are short. Longer pages that merely mention "not found" are real pages.
	const INVALID_CONTENT_MAX_LENGTH = 5000;

	// Guesses if a page is an error page ("404", "domain for sale", "not archived", ...)
	function isInvalidPage(title, bodyText){
		let titleLower = String(title || "").toLowerCase();
		if(INVALID_TITLES.some((invalid) => titleLower.includes(invalid.toLowerCase())) || /\b404\b/.test(titleLower) || /^\s*error\s*(\d{3}\b|[:\-–|]|$)/.test(titleLower)){
			return true;
		}

		let text = String(bodyText || "").replace(/\s+/g, " ").trim();
		if(text.length > INVALID_CONTENT_MAX_LENGTH){
			return false;
		}
		let textLower = text.toLowerCase();
		return INVALID_CONTENT.some((invalid) => textLower.includes(invalid.toLowerCase())) || /\b(Not Found|NOT FOUND|Not found)\b/.test(text);
	}

	// True for the edit page of a wiki (MediaWiki: action=edit or action=submit, VisualEditor: veaction=edit)
	function isEditPageUrl(url){
		let parsed = parseUrl(url);
		if(parsed == null){
			return false;
		}
		let action = parsed.searchParams.get("action");
		return action == "edit" || action == "submit" || parsed.searchParams.get("veaction") == "edit";
	}

	// Returns { query, newTab } for the "Search with" action.
	// pageUrl is the URL of the tab (default: url). On an edit page the search opens in a new tab, to keep the unsaved changes.
	function buildSearchQuery(selectionText, url, pageUrl){
		let result = buildSearchQueryFor(selectionText, url);
		if(isEditPageUrl(pageUrl === undefined ? url : pageUrl)){
			result.newTab = true;
		}
		return result;
	}

	function buildSearchQueryFor(selectionText, url){
		let selection = String(selectionText || "").trim();
		if(selection != ""){
			return { query: selection, newTab: false };
		}

		let target = extractOriginalUrl(url) || url || "";
		let parsed = parseUrl(target);
		if(parsed == null){
			return { query: target, newTab: false };
		}

		// Searching from a search engine result page: search the same terms
		let q = parsed.searchParams.get("q");
		if(q){
			return { query: q, newTab: false };
		}

		// MediaWiki Special:LinkSearch: search the (dead) link, keep the list of links open
		let linkTarget = parsed.searchParams.get("target");
		if(linkTarget){
			return { query: linkTarget, newTab: true };
		}

		let fileName = parsed.pathname.substring(parsed.pathname.lastIndexOf("/") + 1);
		if(/\.pdf$/i.test(fileName)){
			fileName = decodeUrlForDisplay(fileName);
			// On an archive the site is probably gone, so search the file anywhere
			if(isArchiveUrl(url)){
				return { query: fileName, newTab: false };
			}
			return { query: "site:" + parsed.hostname + " " + fileName, newTab: false };
		}

		return { query: decodeUrlForDisplay(target).replace(/[_-]/g, " "), newTab: false };
	}

	function buildSearchUrl(engine, query){
		let base = SEARCH_ENGINES[engine] || SEARCH_ENGINES.google;
		return base + encodeURIComponent(query);
	}

	GetArchive.services = {
		SERVICES, SEARCH_ENGINES, HTTP_FAIL_CODES, NETWORK_FAIL_ERRORS, ARCHIVE_TODAY_HOSTS,
		isHttpUrl, hostOf, isWaybackUrl, isArchiveTodayUrl, isWebCitationUrl, isArchiveUrl, isSnapshotUrl, isArchiveTodayListingUrl,
		extractOriginalUrl, buildArchiveUrl, buildSaveUrl, getDateFromUrl, formatDate, toLongArchiveTodayUrl,
		isGoodToArchive, isFailedResponse, cleanUrl, findUrlInText, getPasteComment, decodeUrlForDisplay, isInvalidPage, isEditPageUrl, buildSearchQuery, buildSearchUrl
	};

	if(typeof module === "object" && module.exports){
		module.exports = GetArchive.services;
	}
})(globalThis);
