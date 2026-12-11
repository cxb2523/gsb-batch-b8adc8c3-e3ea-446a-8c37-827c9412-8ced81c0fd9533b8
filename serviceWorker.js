"use strict";

/*
 * GridSound service worker.
 *
 * Caching strategy:
 *   - every cache is version scoped ( `gridsound-${ VERSION }-*` ),
 *     so a new app version can never be served from an old version cache;
 *   - old caches (including the legacy unversioned "daw" cache) are deleted
 *     on `activate`, and the page can also force a full rebuild through a
 *     postMessage when it detects a version mismatch;
 *   - static assets are cache-first: a warm start never touches the network,
 *     while navigation requests stay network-first so an updated page wins;
 *   - the runtime cache has a fixed entry cap, so repeated launches and
 *     retries cannot make the cache (and its in-memory bookkeeping) grow
 *     without bounds.
 *
 * `APP_VERSION` is kept in sync with `version` / `build-conf.json` by the
 * build. It is only a fallback: the page sends its own version at runtime,
 * which also covers deployments where this file is served byte-identical.
 */
const APP_VERSION = "2.60.2";
const CACHE_PREFIX = "gridsound";
const LEGACY_CACHES = [ "daw" ];
const RUNTIME_CACHE_CAP = 150;

const PRECACHE_URLS = [
	"/",
	"/index.html",
	"/manifest.json",
	"/assets/ico.svg",
	"/assets/logo/gs-gs-logo.svg",
	"/assets/logo/gs-gridsound-logo-animated.svg",
	"/assets/gsuiLibrarySamples-v1.js",
	"/assets/gswaPeriodicWavesList-v1.js",
	// assets loaded dynamically from src/run.js at startup:
	"/assets/gsuiLibrarySamples-v2.js",
	"/assets/gsuiWaveletList-v1.js",
	"/assets/fonts/fa-brands-400.woff2",
	"/assets/fonts/fa-duotone-900.woff2",
	"/assets/fonts/unica-one-400-latin.woff2",
	"/assets/fonts/montserrat-500-latin.woff2",
	"/assets/fonts/montserrat-700-latin.woff2",
	"/assets/fonts/inconsolata-400-latin.woff2",
];

let pageVersion = APP_VERSION;

const cacheName = ( kind, version ) =>
	`${ CACHE_PREFIX }-${ version }-${ kind }`;
const precacheName = v => cacheName( "precache", v );
const runtimeName = v => cacheName( "runtime", v );

/*
 * Adds every URL independently: one unreachable resource must not make the
 * whole installation fail (which used to leave the SW half-installed and the
 * page stuck on "downloading..." forever).
 */
function precache( version ) {
	return caches.open( precacheName( version ) )
		.then( cache => Promise.all( PRECACHE_URLS.map( url =>
			cache.match( url ).then( res => res ||
				fetch( url ).then(
					res => {
						if ( res.ok ) {
							cache.put( url, res.clone() );
						}
					},
					() => {}
				)
			)
		) ) );
}

function deleteCache( name ) {
	return caches.delete( name ).catch( () => {} );
}

/*
 * Keeps only the caches matching the active version, plus any in-flight
 * precache of that same version. Everything else is stale and must go.
 */
function pruneCaches( version ) {
	const keep = new Set( [
		precacheName( version ),
		runtimeName( version ),
	] );
	return caches.keys()
		.then( keys => Promise.all( keys
			.filter( key =>
				!keep.has( key ) &&
				( LEGACY_CACHES.includes( key ) || key.startsWith( `${ CACHE_PREFIX }-` ) )
			)
			.map( deleteCache )
		) );
}

/*
 * Enforces a hard cap on the runtime cache by evicting the oldest entries
 * (Response objects keep their insertion order in Cache keys()).
 * `keep` is the URL of the entry just inserted: it must survive eviction.
 */
function trimRuntimeCache( cache, keep ) {
	return cache.keys().then( keys => {
		const toRemoveCount = keys.length - RUNTIME_CACHE_CAP;
		if ( toRemoveCount <= 0 ) {
			return null;
		}
		const toRemove = [];
		for ( const req of keys ) {
			if ( toRemove.length >= toRemoveCount ) {
				break;
			}
			if ( req.url !== keep ) {
				toRemove.push( req );
			}
		}
		return Promise.all( toRemove.map( req => cache.delete( req ) ) );
	} );
}

/*
 * Runtime-cache writes are serialized: without this chain, concurrent
 * fetches could each observe a pre-insertion `keys()` and skip trimming,
 * letting the cache drift past its cap. The chain also bounds in-flight
 * cache bookkeeping to a single pending transaction.
 */
let runtimeWriteChain = Promise.resolve();

function putInRuntime( request, response ) {
	if ( !response || response.status !== 200 || response.type === "opaque" ) {
		return runtimeWriteChain;
	}
	runtimeWriteChain = runtimeWriteChain
		.then( () => caches.open( runtimeName( pageVersion ) ) )
		.then( cache => cache
			.put( request, response.clone() )
			.then( () => trimRuntimeCache( cache, new URL( request.url ).href ) )
		)
		.catch( () => {} );
	return runtimeWriteChain;
}

function cachesMatchVersioned( request ) {
	return caches.match( request, {
		cacheName: precacheName( pageVersion ),
		ignoreSearch: false,
	} ).then( res => res || caches.match( request, {
		cacheName: runtimeName( pageVersion ),
		ignoreSearch: false,
	} ) );
}

self.addEventListener( "message", e => {
	const data = e.data || {};
	if ( data.type === "VERSION" && data.version ) {
		const previous = pageVersion;
		pageVersion = String( data.version );
		if ( previous !== pageVersion ) {
			/*
			 * The page belongs to another version: drop every cache this
			 * SW knows about — every gridsound-* cache (including the one
			 * matching the SW's own APP_VERSION, which the page must not
			 * use) plus the legacy unversioned "daw" cache — then rebuild
			 * the precache for the page's own version.
			 */
			e.waitUntil(
				caches.keys()
					.then( keys => Promise.all( keys
						.filter( key =>
							key === "daw" || key.startsWith( `${ CACHE_PREFIX }-` )
						)
						.map( deleteCache )
					) )
					.then( () => precache( pageVersion ) )
					.then( () => e.source && e.source.postMessage( {
						type: "VERSION_READY",
						version: pageVersion,
					} ) )
			);
		} else if ( e.source ) {
			e.source.postMessage( {
				type: "VERSION_READY",
				version: pageVersion,
			} );
		}
	}
} );

self.addEventListener( "install", e => {
	e.waitUntil(
		precache( APP_VERSION )
			.then( () => self.skipWaiting() )
	);
} );

self.addEventListener( "activate", e => {
	e.waitUntil(
		pruneCaches( pageVersion )
			.then( () => self.clients.claim() )
	);
} );

self.addEventListener( "fetch", e => {
	const req = e.request;
	if ( req.method !== "GET" || !req.url.startsWith( self.location.origin ) ) {
		return;
	}

	const url = new URL( req.url );
	if ( url.origin !== self.location.origin ) {
		return;
	}

	/*
	 * Navigation requests: network first, fall back to the cached shell when
	 * offline. Never serve an old-version HTML for an online navigation.
	 */
	if ( req.mode === "navigate" ) {
		e.respondWith(
			fetch( req )
				.then( res => putInRuntime( req, res ).then( () => res ) )
				.catch( () => cachesMatchVersioned( req )
					.then( cached => cached || caches.match( "/index.html" ) ) )
		);
		return;
	}

	/*
	 * Static assets: cache first, then network (and warm the runtime cache).
	 * Only the active version's caches are ever consulted, so stale assets
	 * cannot leak into a new version.
	 */
	e.respondWith(
		cachesMatchVersioned( req )
			.then( cached => {
				if ( cached ) {
					return cached;
				}
				return fetch( req )
					.then( res => putInRuntime( req, res ).then( () => res ) );
			} )
	);
} );
