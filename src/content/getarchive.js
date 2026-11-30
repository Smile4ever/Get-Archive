globalThis.browser = globalThis.browser || globalThis.chrome;

(function(root){
	"use strict";

	const GetArchive = root.GetArchive;
	const { PREFS, validPrefs } = GetArchive.defaults;
	const services = GetArchive.services;
	const keyutils = GetArchive.keyutils;

	const LINK_SEARCH = "https://nl.wikipedia.org/w/index.php?title=Special:LinkSearch&target=";
	const SHORTCUT_PREFS = {
		"archive.org": "getarchive_archiveorg_keyboard_shortcut",
		"archive.is": "getarchive_archiveis_keyboard_shortcut",
		"webcitation.org": "getarchive_webcitation_keyboard_shortcut"
	};
	const SINGLE_KEYS = { "3": "archive.org", "4": "archive.is", "5": "webcitation.org" };

	let prefs = validPrefs({});

	function loadPrefs(){
		return browser.storage.local.get(Object.keys(PREFS)).then((stored) => {
			prefs = validPrefs(stored);
		}).catch(() => {});
	}

	function send(message){
		return browser.runtime.sendMessage(message).catch(() => null);
	}

	function hasSelection(win){
		try {
			let selection = win.getSelection();
			return selection != null && selection.toString().length > 0;
		} catch(error){
			return false; // cross-origin frame
		}
	}

	function isTextField(element){
		if(element == null){
			return false;
		}
		let tag = element.tagName ? element.tagName.toLowerCase() : "";
		return tag == "textarea" || tag == "select" || (tag == "input" && !["button", "checkbox", "radio", "submit", "reset", "image", "file", "range", "color"].includes((element.type || "").toLowerCase()));
	}

	function isEditable(element){
		return isTextField(element) || (element != null && element.isContentEditable === true);
	}

	function hasSelectedText(element){
		try {
			return typeof element.selectionStart == "number" && element.selectionStart != element.selectionEnd;
		} catch(error){
			return false;
		}
	}

	// Copying the page URL must never replace the copy of selected text, also not in a (same-origin) frame
	function isCopySafe(){
		if(hasSelection(window)){
			return false;
		}
		for(let frame of document.querySelectorAll("frame, iframe")){
			if(frame.contentWindow && hasSelection(frame.contentWindow)){
				return false;
			}
		}
		return true;
	}

	function getBodyText(){
		return document.body ? document.body.innerText || document.body.textContent || "" : "";
	}

	// On a talk page of nl.wikipedia.org with exactly one "Dode link" section (posted by a bot), that dead link is the target
	function getTalkPageUrl(){
		if(location.hostname != "nl.wikipedia.org" || document.body == null){
			return null;
		}
		let talk = document.body.classList.contains("ns-talk") || document.querySelector("#ca-talk.selected") != null;
		if(!talk){
			return null;
		}
		let headings = document.querySelectorAll("#mw-content-text [id^='Dode_']");
		if(headings.length != 1){
			return null;
		}
		for(let link of document.querySelectorAll("#mw-content-text a.external[href]")){
			if(headings[0].compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING){
				return link.href;
			}
		}
		return null;
	}

	// Original URL of an archived page, read from the page itself (for short links like archive.is/AbCdE)
	function getOriginalUrlFromPage(){
		let url = location.href;
		if(services.isWaybackUrl(url)){
			let input = document.querySelector("#wmtbURL");
			return input && services.isHttpUrl(input.value) ? input.value : null;
		}
		if(!services.isArchiveTodayUrl(url) || document.body == null){
			return null;
		}

		let html = document.body.innerHTML;
		for(let label of ["Redirected from", "Original"]){
			let position = html.indexOf(label);
			let start = position > -1 ? html.indexOf("http", position) : -1;
			let end = start > -1 ? html.indexOf("\"", start) : -1;
			if(end > -1){
				let candidate = html.substring(start, end).replace(/&amp;/g, "&");
				if(services.isHttpUrl(candidate)){
					return candidate;
				}
			}
		}

		let input = document.querySelector("input[name='q']");
		let value = input ? input.value || input.getAttribute("value") : "";
		return value ? services.extractOriginalUrl(value) || (services.isHttpUrl(value) ? value : null) : null;
	}

	function getPageInfo(){
		return {
			invalid: services.isInvalidPage(document.title, getBodyText()),
			talkUrl: getTalkPageUrl(),
			originalUrl: getOriginalUrlFromPage()
		};
	}

	// Links in the selected text, sorted and without duplicates
	function getSelectionLinks(){
		let selection = window.getSelection();
		let links = new Set();
		let add = (anchor) => {
			let href = anchor.getAttribute("href");
			if(!href || href.startsWith("#")){
				return;
			}
			try {
				let absolute = new URL(href, document.baseURI).href;
				if(absolute.includes("://")){
					links.add(absolute);
				}
			} catch(error){
				// not a URL
			}
		};

		for(let i = 0; selection != null && i < selection.rangeCount; i++){
			let range = selection.getRangeAt(i);
			range.cloneContents().querySelectorAll("a[href]").forEach(add);
			let container = range.commonAncestorContainer;
			let element = container.nodeType == Node.ELEMENT_NODE ? container : container.parentElement;
			let anchor = element ? element.closest("a[href]") : null;
			if(anchor){
				add(anchor);
			}
		}
		return Array.from(links).sort();
	}

	// archive.today page listing the snapshots of one URL
	function getArchiveTodayListing(){
		let first = document.querySelector(".THUMBS-BLOCK a[href]");
		if(document.title == ""){
			return { state: "unknown", firstSnapshot: null };
		}
		if(!document.title.includes(":")){
			return { state: "none", firstSnapshot: null };
		}
		return first ? { state: "found", firstSnapshot: first.href } : { state: "unknown", firstSnapshot: null };
	}

	function getLongLink(){
		let element = document.querySelector("#SHARE_LONGLINK");
		if(element == null){
			return null;
		}
		let value = (element.value || element.getAttribute("value") || element.textContent || "").trim();
		return value || null;
	}

	function copyText(text){
		try {
			return navigator.clipboard.writeText(text).then(() => true, () => false);
		} catch(error){
			return Promise.resolve(false); // no navigator.clipboard on http pages
		}
	}

	function readClipboard(){
		return send({ type: "readClipboard" }).then((text) => {
			if(typeof text == "string"){
				return text;
			}
			try {
				return navigator.clipboard.readText().catch(() => null);
			} catch(error){
				return null;
			}
		});
	}

	function insertAtCursor(element, text){
		element.focus();
		if(document.execCommand("insertText", false, text)){
			return;
		}
		if(typeof element.setRangeText == "function"){
			try {
				element.setRangeText(text, element.selectionStart, element.selectionEnd, "end");
				element.dispatchEvent(new Event("input", { bubbles: true }));
			} catch(error){
				element.value += text;
			}
		}
	}

	async function paste(element, withComment){
		let text = await readClipboard();
		if(!text){
			return;
		}
		let url = services.cleanUrl(text);
		insertAtCursor(element, withComment ? services.getPasteComment(url, location.hostname) : url);
	}

	function openArchive(service){
		let url = hasSelection(window) ? services.findUrlInText(window.getSelection().toString()) : null;
		send({ type: "openArchive", service: service, url: url });
	}

	function canCopyPageUrl(event){
		if(!prefs.getarchive_enable_ctrl_c || !isCopySafe()){
			return false;
		}
		let element = event.target;
		if(element != null && element.isContentEditable){
			return false;
		}
		if(isTextField(element)){
			return !prefs.getarchive_require_focus && !hasSelectedText(element);
		}
		return true;
	}

	function onKeyDown(event){
		if(event.defaultPrevented || event.isComposing || prefs.getarchive_disable_all_shortcuts){
			return;
		}

		let element = event.target;
		let noModifiers = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;

		// Insert pastes the clipboard as a clean URL, Pause pastes it as an archive reference for nl.wikipedia.org
		if(isEditable(element) && noModifiers && (event.key == "Insert" || event.key == "Pause")){
			event.preventDefault();
			paste(element, event.key == "Pause");
			return;
		}

		if(keyutils.matchesShortcut("ctrl+c", event)){
			if(canCopyPageUrl(event)){
				event.preventDefault();
				send({ type: "copyPageUrl", close: false });
			}
			return;
		}

		// Typing in a field is never interrupted
		if(isEditable(element)){
			return;
		}

		for(let service of Object.keys(SHORTCUT_PREFS)){
			if(keyutils.matchesShortcut(prefs[SHORTCUT_PREFS[service]], event)){
				event.preventDefault();
				openArchive(service);
				return;
			}
		}

		if(keyutils.matchesShortcut("alt+l", event)){
			event.preventDefault();
			location.href = LINK_SEARCH + encodeURIComponent(location.href);
			return;
		}

		if(!noModifiers || event.repeat || hasSelection(window)){
			return;
		}

		for(let key of Object.keys(SINGLE_KEYS)){
			if(keyutils.matchesShortcut(key, event)){
				event.preventDefault();
				send({ type: "openArchive", service: SINGLE_KEYS[key], url: null });
				return;
			}
		}

		if(keyutils.matchesShortcut("g", event) && !location.hostname.endsWith("feedly.com")){
			event.preventDefault();
			send({ type: "search" });
		} else if(keyutils.matchesShortcut("x", event)){
			event.preventDefault();
			send({ type: "closeTab" });
		} else if(keyutils.matchesShortcut("c", event) && services.isArchiveUrl(location.href) && isCopySafe()){
			event.preventDefault();
			send({ type: "copyPageUrl", close: true });
		}
	}

	function answerMessage(message){
		switch(message && message.type){
			case "getPageInfo":
				return getPageInfo();
			case "getSelectionLinks":
				return getSelectionLinks();
			case "getArchiveTodayListing":
				return getArchiveTodayListing();
			case "getLongLink":
				return getLongLink();
			case "copy":
				return copyText(message.text);
		}
		return undefined;
	}

	// Answers with sendResponse: Chrome ignores a returned Promise
	browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
		let answer = answerMessage(message);
		if(answer === undefined){
			return undefined;
		}
		Promise.resolve(answer).then(sendResponse, () => sendResponse(null));
		return true;
	});

	browser.storage.onChanged.addListener((changes, area) => {
		if(area == "local" && Object.keys(changes).some((key) => key in PREFS)){
			loadPrefs();
		}
	});

	document.addEventListener("keydown", onKeyDown, true);
	loadPrefs();
})(globalThis);
