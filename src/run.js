"use strict";

/*
 * GridSound startup flow.
 *
 * The splash button drives a small explicit state machine:
 *
 *   idle -> starting -> started                 (success, terminal)
 *                     \-> error -> starting ... (retry, any number of times)
 *
 * Guarantees:
 *   - every startup dependency (audio context + audio resource scripts)
 *     must be ready before the workspace is mounted, so the app can never
 *     reach a half-started screen with missing instruments or waveforms;
 *   - a failed step puts the splash back in a retryable "error" state with
 *     a clear message instead of hanging forever on "downloading...";
 *   - rapid clicks / repeated launches are ignored while a boot is in
 *     flight and the workspace is constructed at most once, so the audio
 *     context is never re-initialized and the workspace never double-mounts;
 *   - script loading is idempotent (per-URL in-flight/loaded sets), so
 *     retries never re-fetch or re-execute a resource that already landed;
 *   - all timers are cleared when a boot settles; global listeners are
 *     registered once for the whole page lifetime, never per boot.
 */

/* Kept in sync with `version` and build-conf.json's "version" field. */
const APP_VERSION = "2.60.2";

/*
 * The complete list of audio resources the workspace needs to be usable.
 * The workspace is mounted only once every entry below has loaded, so this
 * array is the single source of truth of "what ready means". Keep it in
 * sync with the service worker PRECACHE_URLS list (offline support).
 */
const STARTUP_ASSETS = [
	{ url: "assets/gsuiLibrarySamples-v2.js" },
	{ url: "assets/gsuiWaveletList-v1.js" },
];

const SCRIPT_LOAD_TIMEOUT_MS = 20000;
const AUDIO_RESUME_TIMEOUT_MS = 10000;

document.addEventListener( "gsui", ( { detail: d } ) =>
	console.warn( `uncatched event: "${ d.$event }"`, d.$args, d.$target ) );

/* ------------------------------------------------------------------ */
/* Service worker registration + version handshake                     */
/* ------------------------------------------------------------------ */

if ( "serviceWorker" in navigator ) {
	let reloadingForNewController = false;

	navigator.serviceWorker
		.register( "serviceWorker.js" )
		.then( reg => {
			const sendVersion = sw => {
				if ( sw ) {
					sw.postMessage( { type: "VERSION", version: APP_VERSION } );
				}
			};

			sendVersion( reg.active );
			reg.addEventListener( "updatefound", () => {
				const sw = reg.installing;
				if ( sw ) {
					sw.addEventListener( "statechange", () => {
						if ( sw.state === "activated" ) {
							sendVersion( sw );
						}
					} );
				}
			} );
		} )
		.catch( err => console.warn( "[GridSound] service worker registration failed:", err ) );

	/*
	 * A new controller means a new app version took over: reload exactly
	 * once so the page and its caches can never be mixed across versions.
	 * The flag makes a reload loop impossible.
	 */
	navigator.serviceWorker.addEventListener( "controllerchange", () => {
		if ( !reloadingForNewController ) {
			reloadingForNewController = true;
			window.location.reload();
		}
	} );
}

/* ------------------------------------------------------------------ */
/* Idempotent script loader                                            */
/* ------------------------------------------------------------------ */

const loadedScripts = new Set();   // URLs fully loaded & executed
const loadingScripts = new Map();  // URL -> in-flight promise

/*
 * Loads a script at most once per URL, even under concurrent calls or
 * retries. A failed (or timed-out) load removes its <script> node and its
 * bookkeeping, so the next retry starts clean. The sets/maps hold at most
 * STARTUP_ASSETS.length entries and never grow across boot cycles.
 */
function loadScript( url ) {
	if ( loadedScripts.has( url ) ) {
		return Promise.resolve();
	}
	if ( loadingScripts.has( url ) ) {
		return loadingScripts.get( url );
	}

	const promise = new Promise( ( resolve, reject ) => {
		const script = document.createElement( "script" );
		let settled = false;
		const timer = setTimeout( () =>
			fail( new Error( `timeout while loading ${ url }` ) ), SCRIPT_LOAD_TIMEOUT_MS );

		const fail = err => {
			if ( settled ) {
				return;
			}
			settled = true;
			clearTimeout( timer );
			script.remove();
			loadingScripts.delete( url );
			reject( err );
		};

		script.async = true;
		script.onload = () => {
			if ( settled ) {
				return;
			}
			settled = true;
			clearTimeout( timer );
			loadedScripts.add( url );
			loadingScripts.delete( url );
			resolve();
		};
		script.onerror = () => fail( new Error( `could not load ${ url }` ) );
		script.src = url;
		document.head.appendChild( script );
	} );

	loadingScripts.set( url, promise );
	return promise;
}

function resumeAudioContext() {
	return new Promise( ( resolve, reject ) => {
		const timer = setTimeout( () =>
			reject( new Error( "audio context did not resume in time" ) ), AUDIO_RESUME_TIMEOUT_MS );

		Promise.resolve( gswaContext.$resume() )
			.then(
				() => {
					clearTimeout( timer );
					resolve();
				},
				err => {
					clearTimeout( timer );
					reject( err instanceof Error ? err : new Error( String( err ) ) );
				}
			);
	} );
}

/* ------------------------------------------------------------------ */
/* Splash state machine                                                */
/* ------------------------------------------------------------------ */

const el = $( "#splashScreen" );
const elBtn = el.$query( "button" );
const elError = el.$query( "[data-alert=error]" );
const elFirefox = el.$query( "[data-alert=firefox]" );

GSUonFirefox
	? elFirefox.$css( "display", "block" )
	: elFirefox.$remove();

let bootState = "idle"; // "idle" | "starting" | "error" | "started"
let bootToken = 0;
let removeSplashTimer = 0;

function showError( message ) {
	bootState = "error";
	el.removeAttribute( "data-starting" );
	el.setAttribute( "data-error", "" );
	elError.textContent = message;
	elBtn.$disabled( false );
}

function boot() {
	/* A boot is already running, or the workspace is already mounted. */
	if ( bootState === "starting" || bootState === "started" ) {
		return;
	}

	const token = ++bootToken;
	bootState = "starting";
	el.removeAttribute( "data-error" );
	el.setAttribute( "data-starting", "" );
	elBtn.$disabled( true );
	clearTimeout( removeSplashTimer );

	/*
	 * 1) audio context (inside the click gesture, so autoplay policies
	 *    allow it), 2) every audio resource in parallel — the per-URL
	 *    loader dedupes retries — then 3) mount the workspace once.
	 */
	resumeAudioContext()
		.then( () => Promise.all( STARTUP_ASSETS.map( asset => loadScript( asset.url ) ) ) )
		.then( () => {
			if ( token !== bootToken ) {
				return;
			}

			const daw = new GSDAW();
			daw.$init();
			bootState = "started";
			el.removeAttribute( "data-starting" );
			el.setAttribute( "data-started", "" );
			removeSplashTimer = GSUsetTimeout( () => el.$remove(), .8 );
			// window.$daw = daw.getDAWCore();
		} )
		.catch( err => {
			/* A newer boot superseded this failure: let it own the UI. */
			if ( token !== bootToken ) {
				return;
			}
			console.error( "[GridSound] startup failed:", err );
			showError(
				navigator.onLine === false
					? "You are offline and some audio resources are not cached yet. Reconnect and retry."
					: `Startup failed: ${ err && err.message ? err.message : err }. Click retry.`
			);
		} );
}

/*
 * Registered exactly once for the page lifetime; the state guard inside
 * boot() absorbs rapid repeated clicks instead of piling listeners up.
 */
elBtn.$onclick( () => boot() );
elBtn.$disabled( false );
el.setAttribute( "data-loaded", "" );

/*
 * Connectivity hints while retrying. These two listeners are installed
 * once and only touch the UI when the splash is in the error state.
 */
window.addEventListener( "online", () => {
	if ( bootState === "error" ) {
		elError.textContent = "Connection restored — click retry.";
	}
} );
window.addEventListener( "offline", () => {
	if ( bootState === "error" ) {
		elError.textContent = "You are offline and some audio resources are not cached yet. Reconnect and retry.";
	}
} );
