"use strict";

/*
 * Dependency-free DOM-mocked tests for src/run.js.
 *
 * The real submodules (gs-utils, gswaContext, GSDAW ...) are replaced by
 * minimal fakes so the startup state machine can be exercised end to end:
 * boot success, failure/retry, rapid-click idempotency, no double mount,
 * script dedupe and listener/timer hygiene.
 *
 * Run: node tests/run.test.js
 */

const assert = require( "node:assert/strict" );
const fs = require( "node:fs" );
const path = require( "node:path" );
const vm = require( "node:vm" );

let passed = 0;
const test = ( name, fn ) => ( { name, fn } );

class FakeElement {
	constructor( tag ) {
		this.tagName = tag.toUpperCase();
		this.attrs = new Map();
		this.children = [];
		this.parentNode = null;
		this.handlers = {};
		this.disabled = false;
		this.textContent = "";
		this.head = false;
	}
	$query( sel ) {
		const name = sel.replace( /[#\[\]="()]/g, "" )
			.replace( /data-alert/, "data-alert" );
		const attr = sel.match( /data-alert=(\w+)/ );
		if ( attr ) {
			const found = this.flatten().find( e => e.attrs.get( "data-alert" ) === attr[ 1 ] );
			return found || new FakeElement( "span" );
		}
		return this.flatten().find( e => e.tagName === sel.toUpperCase() ) || new FakeElement( sel );
	}
	flatten() {
		const out = [];
		const walk = el => {
			out.push( el );
			el.children.forEach( walk );
		};
		walk( this );
		return out;
	}
	$addAttr( n ) {
		this.attrs.set( n, "" );
		return this;
	}
	$removeAttr( n ) {
		this.attrs.delete( n );
	}
	removeAttribute( n ) {
		this.attrs.delete( n );
	}
	setAttribute( n, v ) {
		this.attrs.set( n, v );
	}
	getAttribute( n ) {
		return this.attrs.has( n ) ? this.attrs.get( n ) : null;
	}
	$css() {
		return this;
	}
	$remove() {
		if ( this.parentNode ) {
			this.parentNode.children = this.parentNode.children.filter( c => c !== this );
			this.parentNode = null;
		}
		this.removed = true;
	}
	remove() {
		this.$remove();
	}
	$onclick( fn ) {
		this.handlers.click = fn;
		return this;
	}
	$disabled( v ) {
		this.disabled = v;
		return this;
	}
	click() {
		this.handlers.click && this.handlers.click();
	}
	appendChild( child ) {
		child.parentNode = this;
		this.children.push( child );
		return child;
	}
}

function makeWindow( { scriptFail = new Set(), audioFail = false } = {} ) {
	const timers = new Map();
	const pendingTimers = new Map(); // id -> { fn, ms } (not yet fired)
	let timerId = 0;
	const listeners = {};
	const appendedScripts = [];
	const mountedDAWs = [];
	const failUrls = new Set( scriptFail );

	const head = new FakeElement( "head" );
	const body = new FakeElement( "body" );
	const splash = new FakeElement( "div" );
	splash.attrs.set( "id", "splashScreen" );
	const btn = new FakeElement( "button" );
	const err = new FakeElement( "span" );
	err.attrs.set( "data-alert", "error" );
	const firefox = new FakeElement( "span" );
	firefox.attrs.set( "data-alert", "firefox" );
	splash.children.push( btn, err, firefox );
	body.children.push( splash );

	const document = {
		head,
		body,
		addEventListener( type, fn ) {
			( listeners[ type ] ||= [] ).push( fn );
		},
		createElement( tag ) {
			const el = new FakeElement( tag );
			return el;
		},
	};

	const context = {
		state: "suspended",
		resumeCount: 0,
		$resume() {
			++this.resumeCount;
			return audioFail
				? Promise.reject( new Error( "audio blocked" ) )
				: Promise.resolve().then( () => ( this.state = "running" ) );
		},
	};

	class GSDAW {
		constructor() {
			mountedDAWs.push( this );
		}
		$init() {
			this.initialized = true;
		}
	}

	const window = {
		location: { reloadCalled: 0, reload() {
			++this.reloadCalled;
		} },
		addEventListener( type, fn ) {
			( listeners[ type ] ||= [] ).push( fn );
		},
	};
	window.window = window;

	const GSUsetTimeout = ( fn, s ) => {
		const id = ++timerId;
		timers.set( id, { fn, at: s } );
		return id;
	};

	const swListeners = {};
	const serviceWorker = {
		controller: null,
		addEventListener( type, fn ) {
			( swListeners[ type ] ||= [] ).push( fn );
		},
		register() {
			const regListeners = {};
			const registration = {
				active: { postMessage() {} },
				installing: null,
				addEventListener( type, fn ) {
					( regListeners[ type ] ||= [] ).push( fn );
				},
				_fire( type, arg ) {
					( regListeners[ type ] || [] ).forEach( fn => fn( arg ) );
				},
			};
			swListeners._registration = registration;
			return Promise.resolve( registration );
		},
	};
	swListeners._fireControllerChange = () =>
		( swListeners.controllerchange || [] ).forEach( fn => fn() );

	const sandbox = {
		console,
		Promise,
		Map,
		Set,
		Error,
		String,
		clearTimeout( id ) {
			timers.delete( id );
			pendingTimers.delete( id );
		},
		// Timers do not fire on their own; tests advance them with flush().
		setTimeout( fn, ms ) {
			const id = ++timerId;
			timers.set( id, { fn, ms } );
			pendingTimers.set( id, { fn, ms } );
			return id;
		},
		GSUsetTimeout,
		GSUonFirefox: false,
		gswaContext: context,
		GSDAW,
		document,
		window,
		navigator: { onLine: true, serviceWorker },
		$: sel => ( sel === "#splashScreen" ? splash : new FakeElement( "div" ) ),
	};
	vm.createContext( sandbox );

	// Intercept <script> insertion: simulate network load/failure.
	const origAppend = head.appendChild.bind( head );
	head.appendChild = child => {
		origAppend( child );
		appendedScripts.push( child );
		Promise.resolve().then( () => {
			if ( failUrls.has( child.src ) ) {
				child.onerror && child.onerror();
			} else {
				child.onload && child.onload();
			}
		} );
		return child;
	};

	const code = fs.readFileSync( path.join( __dirname, "..", "src", "run.js" ), "utf8" );
	vm.runInContext( code, sandbox );

	return {
		sandbox,
		splash,
		btn,
		err,
		context,
		mountedDAWs,
		appendedScripts,
		timers,
		listeners,
		head,
		failUrls,
		swListeners,
		pendingTimers,
		// Let microtasks (promise chains, simulated script onload) settle,
		// then fire every still-pending timeout exactly once.
		flush: async () => {
			await new Promise( r => setTimeout( r, 5 ) );
			for ( const [ id, entry ] of [ ...pendingTimers ] ) {
				pendingTimers.delete( id );
				timers.delete( id );
				entry.fn();
			}
			await new Promise( r => setTimeout( r, 5 ) );
		},
	};
}

async function run() {
	const tests = [
		test( "successful boot: audio resumes once, both assets load, workspace mounts once", async () => {
			const env = makeWindow();
			env.btn.click();
			await env.flush();
			assert.equal( env.context.state, "running" );
			assert.equal( env.context.resumeCount, 1 );
			const urls = env.appendedScripts.map( s => s.src );
			assert.ok( urls.some( u => u.includes( "gsuiLibrarySamples-v2.js" ) ) );
			assert.ok( urls.some( u => u.includes( "gsuiWaveletList-v1.js" ) ) );
			assert.equal( env.mountedDAWs.length, 1, "exactly one GSDAW" );
			assert.equal( env.mountedDAWs[ 0 ].initialized, true );
			assert.ok( env.splash.attrs.has( "data-started" ) );
			assert.ok( !env.splash.attrs.has( "data-starting" ), "starting flag cleared once started" );
		} ),

		test( "rapid repeated clicks during boot run a single boot and mount a single workspace", async () => {
			const env = makeWindow();
			env.btn.click();
			env.btn.click();
			env.btn.click();
			await env.flush();
			assert.equal( env.context.resumeCount, 1 );
			assert.equal( env.mountedDAWs.length, 1 );
			assert.equal( env.appendedScripts.length, 2, "each asset requested once" );
		} ),

		test( "clicks after a completed boot are ignored (no re-init, no remount)", async () => {
			const env = makeWindow();
			env.btn.click();
			await env.flush();
			env.btn.click();
			env.btn.click();
			await env.flush();
			assert.equal( env.context.resumeCount, 1 );
			assert.equal( env.mountedDAWs.length, 1 );
		} ),

		test( "audio failure shows a retryable error and a later click retries successfully", async () => {
			const env = makeWindow( { audioFail: true } );
			env.btn.click();
			await env.flush();
			assert.equal( env.mountedDAWs.length, 0, "no half-mounted workspace" );
			assert.ok( env.splash.attrs.has( "data-error" ) );
			assert.equal( env.btn.disabled, false, "button re-enabled for retry" );
			// flip the audio context back to working for the retry
			env.sandbox.gswaContext.$resume = function () {
				++this.resumeCount;
				return Promise.resolve().then( () => ( this.state = "running" ) );
			};
			env.btn.click();
			await env.flush();
			assert.equal( env.mountedDAWs.length, 1 );
			assert.ok( !env.splash.attrs.has( "data-error" ) );
		} ),

		test( "script load failure is retryable; retry does not re-fetch already loaded assets", async () => {
			const failing = "assets/gsuiWaveletList-v1.js";
			const env = makeWindow( { scriptFail: new Set( [ failing ] ) } );
			env.btn.click();
			await env.flush();
			assert.ok( env.splash.attrs.has( "data-error" ) );
			assert.equal( env.mountedDAWs.length, 0 );
			const firstWaveletNodes = env.appendedScripts.filter( s => s.src === failing );
			assert.equal( firstWaveletNodes.length, 1 );
			assert.ok( firstWaveletNodes[ 0 ].removed, "failed script node cleaned up" );

			// Retry with the network restored: the previously loaded asset must not be re-injected.
			env.failUrls.clear();
			env.btn.click();
			await env.flush();
			assert.equal( env.mountedDAWs.length, 1 );
			const waveletNodes = env.appendedScripts.filter( s => s.src === failing );
			assert.equal( waveletNodes.length, 2, "one failed attempt + one retry attempt" );
			const samplesNodes = env.appendedScripts.filter( s =>
				s.src.includes( "gsuiLibrarySamples-v2.js" ) );
			assert.equal( samplesNodes.length, 1, "already-loaded asset not re-requested" );
		} ),

		test( "script load timeout surfaces an error instead of hanging", async () => {
			const env = makeWindow();
			// Neutralize onload to simulate a request that never completes; timers auto-fire.
			env.head.appendChild = function ( child ) {
				FakeElement.prototype.appendChild.call( this, child );
				env.appendedScripts.push( child );
			};
			env.btn.click();
			await env.flush();
			await env.flush();
			assert.ok( env.splash.attrs.has( "data-error" ), "timeout -> error state, retryable" );
			assert.equal( env.mountedDAWs.length, 0 );
		} ),

		test( "offline failure message differs from online failure", async () => {
			const env = makeWindow( { audioFail: true } );
			env.sandbox.navigator.onLine = false;
			env.btn.click();
			await env.flush();
			assert.ok( env.err.textContent.toLowerCase().includes( "offline" ) );
		} ),

		test( "online/offline listeners are registered once and only update the error state", async () => {
			const env = makeWindow();
			assert.equal( ( env.listeners.online || [] ).length, 1 );
			assert.equal( ( env.listeners.offline || [] ).length, 1 );
			env.listeners.offline[ 0 ]();
			assert.equal( env.err.textContent, "", "no message when not in error state" );
			env.sandbox.gswaContext.$resume = () => Promise.reject( new Error( "x" ) );
			env.btn.click();
			await env.flush();
			env.listeners.online[ 0 ]();
			assert.ok( env.err.textContent.includes( "retry" ) );
		} ),

		test( "successful boot leaves only the one-shot splash-removal timer pending", async () => {
			const env = makeWindow();
			env.btn.click();
			await env.flush();
			assert.equal( env.pendingTimers.size, 0, "no load/resume guard timers left" );
			const timerValues = [ ...env.timers.values() ];
			assert.equal( timerValues.length, 1, "only the splash-removal timer remains" );
			assert.equal( timerValues[ 0 ].at, 0.8 );
		} ),

		test( "failed boot leaves no pending timers (all guards cleared)", async () => {
			const env = makeWindow( { audioFail: true } );
			env.btn.click();
			await env.flush();
			assert.equal( env.pendingTimers.size, 0 );
			assert.equal( env.timers.size, 0 );
		} ),

		test( "a new service worker controller reloads the page exactly once (no loop)", async () => {
			const env = makeWindow();
			assert.equal( ( env.swListeners.controllerchange || [] ).length, 1 );
			env.swListeners._fireControllerChange();
			assert.equal( env.sandbox.window.location.reloadCalled, 1 );
			env.swListeners._fireControllerChange();
			assert.equal( env.sandbox.window.location.reloadCalled, 1, "second event ignored" );
		} ),
	];

	for ( const { name, fn } of tests ) {
		await fn();
		++passed;
		console.log( `  ✓ ${ name }` );
	}
	console.log( `\n${ passed }/${ tests.length } run.js tests passed` );
}

run().catch( err => {
	console.error( "\n✗ test failure:" );
	console.error( err );
	process.exit( 1 );
} );
