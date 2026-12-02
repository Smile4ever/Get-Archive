// Content script for archive.org only (document_start): hides the donation banner (#donato) when
// getarchive_hide_donation_banner is on.
//
// On other pages of archive.org a style element in the page hides it. On a snapshot of the Wayback Machine the
// toolbar script (bundle-playback.js, __wm.bt()) moves the toolbar with #donato into a closed shadow root, where
// the styles of the page don't reach. So #donato is caught the moment the parser adds it, before that script runs,
// and is hidden with its own style, which moves along. The toolbar takes the height of #donato into account, so
// with a hidden banner it gets its normal height.
globalThis.browser = globalThis.browser || globalThis.chrome;

(function(root){
	"use strict";

	const { PREFS, validPrefs } = root.GetArchive.defaults;
	const PREF = "getarchive_hide_donation_banner";
	const STYLE_ID = "getarchive-hide-donation-banner";

	// Until the preference is read (storage answers later than the parser adds the banner), the default applies
	let hide = PREFS[PREF];
	// Elements of the Wayback toolbar, kept before they disappear into the closed shadow root
	let toolbar = { base: null, donato: null, inside: null, capinfo: null };

	function applyStyle(){
		let style = document.getElementById(STYLE_ID);
		if(hide && style == null){
			style = document.createElement("style");
			style.id = STYLE_ID;
			style.textContent = "#donato { display: none !important; }";
			(document.head || document.documentElement).appendChild(style);
		} else if(!hide && style != null){
			style.remove();
		}
	}

	function applyBanner(){
		let donato = toolbar.donato;
		if(donato == null){
			return;
		}
		if(hide){
			donato.style.setProperty("display", "none", "important");
		} else {
			donato.style.removeProperty("display");
		}
		fixToolbarHeight();
	}

	// Like adjustHeight() of the toolbar: the toolbar without the capture info, plus the banner
	function fixToolbarHeight(){
		let { base, donato, inside, capinfo } = toolbar;
		if(base == null || inside == null || base.style.height == ""){
			return; // the toolbar sets its height itself when it starts
		}
		let height = (donato != null ? donato.offsetHeight : 0) + inside.offsetHeight - (capinfo != null ? capinfo.offsetHeight : 0);
		base.style.height = height + "px";
		document.documentElement.style.setProperty("--wm-toolbar-height", height + "px");
	}

	function apply(){
		applyStyle();
		applyBanner();
	}

	function remember(node){
		switch(node.id){
			case "wm-ipp-base": toolbar.base = node; break;
			case "donato": toolbar.donato = node; applyBanner(); break;
			case "wm-ipp-inside": toolbar.inside = node; break;
			case "wm-capinfo": toolbar.capinfo = node; break;
		}
	}

	// The parser adds the elements one by one, so each one is an added node itself
	function watchToolbar(){
		if(typeof MutationObserver != "function"){
			return;
		}
		let observer = new MutationObserver((records) => {
			for(let record of records){
				for(let node of record.addedNodes){
					if(node.nodeType == 1 && node.id){
						remember(node);
					}
				}
			}
		});
		observer.observe(document, { childList: true, subtree: true });
		document.addEventListener("DOMContentLoaded", () => observer.disconnect(), { once: true });
	}

	function load(){
		return browser.storage.local.get(PREF).then((stored) => {
			hide = validPrefs(stored)[PREF];
			apply();
		}).catch(() => {});
	}

	browser.storage.onChanged.addListener((changes, area) => {
		if(area == "local" && PREF in changes){
			load();
		}
	});

	watchToolbar();
	apply();
	load();
})(globalThis);
