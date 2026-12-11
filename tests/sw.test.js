"use strict";

/*
 * Minimal, dependency-free test harness for serviceWorker.js.
 * It mocks the ServiceWorkerGlobalScope surface the script uses
 * (self, caches, fetch, clients) and exercises its lifecycle.
 *
 * Run: node tests/sw.test.js
 */

const assert = require( "node:assert/strict" );
const fs = require( "node:fs" );
const path = require( "node:path" );
const vm = require( "node:vm" );

const ORIGIN = "https://daw.gridsound.com";
let passed = 0;
const test = ( name, fn ) => ( { name, fn } );

function makeResponse( body, init = {} ) {
	return {
		body,
		url: init.url || ORIGIN,
		ok: init.ok !== false,
		status: init.status || 200,
		type: init.type || "basic",
		clone() {
			return makeResponse( body, init );
		},
	};
}

function makeEnv( { failUrls = [] } = {} ) {
	const stores = new Map(); // name -> Map(url -> response)
	const listeners = {};
	const fetchedUrls = [];

	const caches = {
		async open( name ) {
			if ( !stores.has( name ) ) {
				stores.set( name, new Map() );
			}
			const store = stores.get( name );
			// Real Cache API matches by normalized URL (relative === absolute
			// origin path) and accepts strings, URL and Request-like objects.
			const norm = u => {
				const s = typeof u === "string" ? u : u.url;
				return s.startsWith( ORIGIN ) ? s.slice( ORIGIN.length ) || "/" : s;
			};
			return {
				async match( url ) {
					const k = norm( url );
					return store.has( k ) ? store.get( k ) : undefined;
				},
				async put( url, res ) {
					// Mirrors the real Cache API: the mutation is observable
					// only once the returned promise settles (a microtask later).
					const k = norm( url );
					await Promise.resolve();
					store.set( k, res );
				},
				async keys() {
					// Real Cache.keys() returns Request objects with absolute URLs.
					return [ ...store.keys() ].map( u => ( {
						url: u.startsWith( "http" ) ? u : ORIGIN + u,
					} ) );
				},
				async delete( req ) {
					const k = norm( req );
					await Promise.resolve();
					return store.delete( k );
				},
			};
		},
		async keys() {
			return [ ...stores.keys() ];
		},
		async match( req, opts = {} ) {
			const url = typeof req === "string" ? req : req.url;
			const norm = s => ( s.startsWith( ORIGIN ) ? s.slice( ORIGIN.length ) || "/" : s );
			if ( !opts.cacheName ) {
				for ( const store of stores.values() ) {
					if ( store.has( norm( url ) ) ) {
						return store.get( norm( url ) );
					}
				}
				return undefined;
			}
			const store = stores.get( opts.cacheName );
			return store && store.has( norm( url ) ) ? store.get( norm( url ) ) : undefined;
		},
		async delete( name ) {
			return stores.delete( name );
		},
	};

	const fetch = async req => {
		const url = typeof req === "string" ? req : req.url;
		fetchedUrls.push( url );
		if ( failUrls.some( f => url.includes( f ) ) ) {
			throw new Error( `network error: ${ url }` );
		}
		return makeResponse( `body:${ url }`, { url } );
	};

	const posted = [];
	const self = {
		location: { origin: ORIGIN },
		clients: { claim: async () => {} },
		skipWaiting: () => {},
		addEventListener( type, fn ) {
			( listeners[ type ] ||= [] ).push( fn );
		},
		postMessage( msg ) {
			posted.push( msg );
		},
	};
	self.self = self;
	self.caches = caches;
	self.fetch = fetch;

	const ctx = vm.createContext( {
		self,
		caches,
		fetch,
		URL,
		Promise,
		Set,
		Map,
		Array,
		String,
		console,
		setTimeout,
		clearTimeout,
	} );
	const code = fs.readFileSync(
		path.join( __dirname, "..", "serviceWorker.js" ),
		"utf8"
	);
	vm.runInContext( code, ctx );

	const dispatch = async ( type, event = {} ) => {
		// Assign waitUntil before invoking listeners: they call it synchronously.
		const done = {};
		event.waitUntil = p => ( done.p = p );
		( listeners[ type ] || [] ).forEach( l => l( event ) );
		if ( done.p ) {
			await done.p;
		}
	};

	return {
		stores,
		caches,
		fetchedUrls,
		posted,
		listeners,
		dispatch,
		respondTo( request ) {
			let captured;
			const event = {
				request,
				respondWith( p ) {
					captured = p;
				},
				waitUntil( p ) {
					captured = p;
				},
			};
			listeners.fetch.forEach( l => l( event ) );
			return captured;
		},
	};
}

async function run() {
	const tests = [
		test( "install precaches all startup assets despite one failing URL", async () => {
			const env = makeEnv( { failUrls: [ "gsuiWaveletList-v1.js" ] } );
			await env.dispatch( "install" );
			const keys = await env.caches.keys();
			assert.equal( keys.length, 1 );
			const precache = env.stores.get( keys[ 0 ] );
			assert.ok( keys[ 0 ].includes( "2.60.2" ), "cache is version scoped" );
			assert.ok( precache.has( "/assets/gsuiLibrarySamples-v2.js" ) );
			assert.ok(
				!precache.has( "/assets/gsuiWaveletList-v1.js" ),
				"failed URL is simply skipped, install still succeeds"
			);
		} ),

		test( "activate deletes legacy 'daw' cache and other-version caches", async () => {
			const env = makeEnv();
			await env.caches.open( "daw" ).then( c => c.put( "/old", makeResponse( "x" ) ) );
			await env.caches
				.open( "gridsound-2.59.0-precache" )
				.then( c => c.put( "/old2", makeResponse( "x" ) ) );
			await env.caches
				.open( "gridsound-2.60.2-runtime" )
				.then( c => c.put( "/keep", makeResponse( "x" ) ) );
			await env.dispatch( "activate" );
			const remaining = await env.caches.keys();
			assert.deepEqual( remaining.sort(), [
				"gridsound-2.60.2-runtime",
			] );
		} ),

		test( "VERSION mismatch wipes every gridsound cache and rebuilds precache for page version", async () => {
			const env = makeEnv();
			await env.caches
				.open( "gridsound-2.60.2-precache" )
				.then( c => c.put( "/stale", makeResponse( "old" ) ) );
			await env.caches
				.open( "daw" )
				.then( c => c.put( "/stale2", makeResponse( "old" ) ) );
			const source = { postMessage: m => env.posted.push( m ) };
			await env.dispatch( "message", {
				data: { type: "VERSION", version: "2.61.0" },
				source,
			} );
			const keys = await env.caches.keys();
			assert.deepEqual( keys, [ "gridsound-2.61.0-precache" ] );
			const rebuilt = env.stores.get( "gridsound-2.61.0-precache" );
			assert.ok( rebuilt.has( "/assets/gsuiLibrarySamples-v2.js" ) );
			assert.equal( env.posted[ 0 ].type, "VERSION_READY" );
			assert.equal( env.posted[ 0 ].version, "2.61.0" );
		} ),

		test( "fetch: assets served cache-first without hitting the network on warm start", async () => {
			const env = makeEnv();
			const url = "/assets/gsuiWaveletList-v1.js";
			await env.caches
				.open( "gridsound-2.60.2-runtime" )
				.then( c => c.put( url, makeResponse( "cached" ) ) );
			const res = await env.respondTo( {
				method: "GET",
				mode: "cors",
				url: ORIGIN + url,
			} );
			assert.equal( res.body, "cached" );
			assert.equal( env.fetchedUrls.length, 0, "no network request on cache hit" );
		} ),

		test( "fetch: cache miss falls back to network and populates the runtime cache", async () => {
			const env = makeEnv();
			const url = "/assets/fonts/x.woff2";
			const res = await env.respondTo( {
				method: "GET",
				mode: "cors",
				url: ORIGIN + url,
			} );
			assert.ok( res.body.includes( url ) );
			const runtime = env.stores.get( "gridsound-2.60.2-runtime" );
			assert.ok( runtime.has( ORIGIN + url ) || runtime.has( url ) );
		} ),

		test( "fetch: old-version cache is never served (only active version caches consulted)", async () => {
			const env = makeEnv();
			const url = "/assets/gsuiLibrarySamples-v2.js";
			await env.caches
				.open( "gridsound-2.59.0-precache" )
				.then( c => c.put( url, makeResponse( "stale-old-version" ) ) );
			const res = await env.respondTo( {
				method: "GET",
				mode: "cors",
				url: ORIGIN + url,
			} );
			assert.ok( res.body.includes( url ), "fetched fresh, not stale" );
		} ),

		test( "fetch: navigation is network-first and falls back offline", async () => {
			const env = makeEnv( { failUrls: [ "" ] } ); // all fetches fail
			await env.caches
				.open( "gridsound-2.60.2-precache" )
				.then( c => c.put( "/index.html", makeResponse( "<html>cached</html>" ) ) );
			const res = await env.respondTo( {
				method: "GET",
				mode: "navigate",
				url: ORIGIN + "/",
			} );
			assert.equal( res.body, "<html>cached</html>" );
		} ),

		test( "runtime cache is capped so entries cannot accumulate forever", async () => {
			const env = makeEnv();
			for ( let i = 0; i < 160; ++i ) {
				const u = `/assets/a${ i }.js`;
				await env.respondTo( { method: "GET", mode: "cors", url: ORIGIN + u } );
			}
			const runtime = env.stores.get( "gridsound-2.60.2-runtime" );
			const keys = [ ...runtime.keys() ];
			assert.ok( keys.length <= 150, `cap enforced (got ${ keys.length })` );
			assert.ok(
				!keys.some( k => k.includes( "a0." ) ),
				"oldest entries evicted first"
			);
			assert.ok( keys.some( k => k.includes( "a159." ) ), "newest kept" );
		} ),

		test( "non-GET and cross-origin requests are ignored", async () => {
			const env = makeEnv();
			for ( const request of [
				{ method: "POST", mode: "cors", url: ORIGIN + "/save" },
				{ method: "GET", mode: "cors", url: "https://evil.example/x.js" },
			] ) {
				const p = env.respondTo( request );
				assert.equal( p, undefined, "no respondWith call" );
			}
		} ),
	];

	for ( const { name, fn } of tests ) {
		await fn();
		++passed;
		console.log( `  ✓ ${ name }` );
	}
	console.log( `\n${ passed }/${ tests.length } service worker tests passed` );
}

run().catch( err => {
	console.error( "\n✗ test failure:" );
	console.error( err );
	process.exit( 1 );
} );
