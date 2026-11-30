/**
 * Custom Web Component for rendering X3D scenes using the X_ITE library.
 *
 * <edirom-3d-viewer> provides an interface to load, view, and interact with
 * 3D scenes in X3D format using the X_ITE X3D browser (https://create3000.github.io/x_ite/).
 * The X_ITE library is loaded by the component itself from a CDN (pinned version),
 * so host applications that do not display 3D content never pay its load cost.
 *
 * @class
 * @extends HTMLElement
 *
 * @example
 * <edirom-3d-viewer src="path/to/scene.x3d"></edirom-3d-viewer>
 *
 * @attribute {string} src - The URL of the X3D file to render.
 * @attribute {string} x-ite-url - The URL of the X_ITE module to load. Must be set
 *   before the element is attached to the DOM; defaults to a pinned CDN version.
 * @attribute {string} viewpoint - Name, description or index of the viewpoint to bind.
 * @attribute {string} triggerviewall - Any value change fits the whole scene into view.
 * @attribute {string} triggerresetview - Any value change returns to the first viewpoint.
 * @attribute {string} triggerplay - Any value change starts/resumes the scene's animations.
 * @attribute {string} triggerpause - Any value change pauses the scene's animations.
 * @attribute {string} triggerresetanimation - Any value change rewinds the animations to the start (paused).
 *
 * @fires communicate-[property]-update - Fired when a property is updated via attribute change.
 * @fires ready - Fired once the X_ITE browser is initialized. detail: { browser }.
 * @fires load - Fired when an X3D scene has been loaded. detail: { src }.
 * @fires error - Fired when initialization or scene loading fails. detail: { error, src }.
 *
 * @method load - Load an X3D file from a URL (same as setting the src attribute).
 * @method resetView - Return to the scene's first viewpoint.
 * @method viewAll - Fit the whole scene into view.
 * @method getViewpoints - List the scene's viewpoints ({ index, name, description, bound }).
 * @method setViewpoint - Bind a viewpoint by name, description or index.
 * @method nextViewpoint - Bind the next viewpoint in the scene.
 * @method previousViewpoint - Bind the previous viewpoint in the scene.
 * @method hasAnimation - Whether the scene contains animations (TimeSensor nodes).
 * @method isPlaying - Whether the animations are currently running.
 * @method setLoop - Enable/disable loop playback (resets per scene load).
 * @method getLoop - Whether loop playback is enabled.
 * @method play - Start or resume the scene's animations.
 * @method pause - Pause the scene's animations.
 * @method resetAnimation - Rewind the animations to the start (paused).
 */

/** Pinned X_ITE version. Loaded lazily and cached per URL so that multiple
 *  viewer instances share a single library download. */
const X_ITE_DEFAULT_URL = "https://cdn.jsdelivr.net/npm/x_ite@16.6.1/dist/x_ite.min.mjs";

/** @type {Map<string, Promise<object>>} cache of X_ITE module loads, keyed by URL */
const xiteLoaders = new Map();

/**
 * Loads the X_ITE library once per URL and returns the X3D namespace object.
 * @param {string} url - URL of the X_ITE ES module.
 * @returns {Promise<object>} The X3D namespace object.
 */
function loadXITE(url) {
    if (!xiteLoaders.has(url)) {
        // ESM build exports X3D as default; fall back to the global for classic builds
        xiteLoaders.set(url, import(url).then((module) => module.default ?? window.X3D));
    }
    return xiteLoaders.get(url);
}

class Edirom3DViewer extends HTMLElement {

    /**
     * Creates an instance of Edirom3DViewer.
     * @constructor
     */
    constructor() {
        super();

        /** attach shadow root with mode "open" */
        this.attachShadow({ mode: 'open' });

        /** @type {object|null} X3D namespace object once X_ITE is loaded */
        this.X3D = null;

        /** @type {object|null} X_ITE browser instance bound to the canvas */
        this.browser = null;

        /** @type {number} increments per loadScene call; stale loads are ignored */
        this._loadToken = 0;

        /** @type {Array<object>} TimeSensor nodes of the current scene */
        this._timeSensors = [];

        /** @type {Array<object>} viewpoint nodes of the current scene */
        this._viewpoints = [];

        /** animation state: started once / currently paused (needed to decide
         *  between startTime and resumeTime semantics on TimeSensors) */
        this._animStarted = false;
        this._animPaused = false;

        /** @type {boolean} loop playback (resets to the file's semantics per scene) */
        this._loop = false;

        /** set global properties from attributes */
        this.src = this.getAttribute('src') || '';
        this['x-ite-url'] = this.getAttribute('x-ite-url') || X_ITE_DEFAULT_URL;
    }

    /**
     * Returns the list of observed attributes for the Edirom3DViewer custom element.
     * @static
     * @returns {Array<string>} The list of observed attributes.
     */
    static get observedAttributes() {
        return ['src', 'x-ite-url', 'viewpoint', 'triggerviewall', 'triggerresetview',
            'triggerplay', 'triggerpause', 'triggerresetanimation'];
    }

    /**
     * Lifecycle callback invoked when the custom element is added to the DOM.
     * Renders the shadow DOM and initializes the X_ITE browser.
     */
    connectedCallback() {
        this.render();
        this.initBrowser();
    }

    /**
     * Lifecycle callback invoked when the custom element is removed from the DOM.
     * Disposes the X_ITE browser instance.
     */
    disconnectedCallback() {
        if (this.browser) {
            this.browser.dispose();
            this.browser = null;
        }
    }

    /**
     * Invoked when one of the custom element's attributes is added, removed, or changed.
     * @param {string} property - The name of the attribute that was changed.
     * @param {*} oldValue - The previous value of the attribute.
     * @param {*} newValue - The new value of the attribute.
     */
    attributeChangedCallback(property, oldValue, newValue) {
        if (oldValue === newValue) return;

        // handle property change
        this.set(property, newValue);
    }

    /**
     * Sets the value of a global property and triggers property update events.
     * @param {string} property - The name of the property to set.
     * @param {*} newPropertyValue - The new value to set for the property.
     */
    set(property, newPropertyValue) {

        /** set internal and html properties */
        this[property] = newPropertyValue;

        /** custom event for property update */
        const event = new CustomEvent('communicate-' + property + '-update', {
            detail: {
                element: this.tagName.toLowerCase(),
                property: property,
                value: newPropertyValue
            },
            bubbles: true
        });

        this.dispatchEvent(event);
        this.handlePropertyChange(property, newPropertyValue);
    }

    /**
     * Handles side effects of a property change.
     * @param {string} property - The name of the changed property.
     * @param {*} value - The new property value.
     */
    handlePropertyChange(property, value) {
        switch (property) {
            case 'src':
                if (this.browser) this.loadScene(value);
                break;
            case 'viewpoint':
                if (this.browser) this.setViewpoint(value);
                break;
            // trigger attributes: any value change fires the action (image-viewer convention)
            case 'triggerviewall':
                if (this.browser) this.viewAll();
                break;
            case 'triggerresetview':
                if (this.browser) this.resetView();
                break;
            case 'triggerplay':
                if (this.browser) this.play();
                break;
            case 'triggerpause':
                if (this.browser) this.pause();
                break;
            case 'triggerresetanimation':
                if (this.browser) this.resetAnimation();
                break;
            // x-ite-url only takes effect before initialization — documented limitation
            // sizing is pure CSS: the host element fills its container, the canvas fills the host
        }
    }

    /**
     * Renders the component's shadow DOM: the X_ITE canvas and a status overlay.
     */
    render() {
        this.shadowRoot.innerHTML = `
            <style>
                :host {
                    display: block;
                    width: 100%;
                    height: 100%;
                }
                .container {
                    width: 100%;
                    height: 100%;
                    position: relative;
                }
                x3d-canvas {
                    width: 100%;
                    height: 100%;
                    display: block;
                }
                .status {
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    font-family: system-ui, sans-serif;
                    color: #666;
                    text-align: center;
                    padding: 1rem 1.4rem;
                    pointer-events: none;
                    /* stays readable when shown over an already rendered scene */
                    background: rgba(255, 255, 255, 0.85);
                    border-radius: 8px;
                }
                .status.error {
                    color: #c00;
                }
                .spinner {
                    width: 28px;
                    height: 28px;
                    margin: 0 auto 0.6rem;
                    border: 3px solid #ddd;
                    border-top-color: #888;
                    border-radius: 50%;
                    animation: edirom-3d-spin 0.9s linear infinite;
                }
                .status.error .spinner {
                    display: none;
                }
                @keyframes edirom-3d-spin {
                    to { transform: rotate(360deg); }
                }
            </style>
            <div class="container">
                <!-- X_ITE's own splash is off: the status overlay below is the loading UI -->
                <x3d-canvas splashScreen="false"></x3d-canvas>
                <div class="status">
                    <div class="spinner"></div>
                    <div class="status-text">Loading X3D scene …</div>
                </div>
            </div>
        `;
    }

    /**
     * Loads the X_ITE library, binds a browser instance to the canvas,
     * and loads the initial scene if a src is set.
     */
    async initBrowser() {
        const canvas = this.shadowRoot.querySelector('x3d-canvas');

        try {
            this.X3D = await loadXITE(this['x-ite-url']);
            this.browser = await this.X3D.getBrowser(canvas);

            this.browser.setBrowserOption('Antialiased', true);
            this.browser.setBrowserOption('StraightenHorizon', true);

            if (this.src) {
                await this.loadScene(this.src);
            } else {
                this.showStatus(null);
            }

            this.dispatchEvent(new CustomEvent('ready', {
                detail: { browser: this.browser },
                bubbles: true
            }));
        } catch (error) {
            console.error('edirom-3d-viewer initialization error:', error);
            this.showStatus('Failed to initialize 3D viewer', true);
            this.dispatchEvent(new CustomEvent('error', {
                detail: { error: error, src: this.src },
                bubbles: true
            }));
        }
    }

    /**
     * Loads an X3D scene from a URL into the browser.
     * @param {string} src - The URL of the X3D file.
     */
    async loadScene(src) {
        // guard against overlapping loads: if src changes while a load is in
        // flight, the stale completion must not fire events or touch the overlay
        const token = ++this._loadToken;

        this.showStatus('Loading X3D scene …');

        try {
            await this.browser.loadURL(new this.X3D.MFString(src));
            if (token !== this._loadToken) return;

            this.collectSceneNodes();
            this.showStatus(null);

            this.dispatchEvent(new CustomEvent('load', {
                detail: { src: src },
                bubbles: true
            }));
        } catch (error) {
            if (token !== this._loadToken) return;

            console.error('edirom-3d-viewer scene load error:', error);
            this.showStatus('Failed to load: ' + src, true);

            this.dispatchEvent(new CustomEvent('error', {
                detail: { error: error, src: src },
                bubbles: true
            }));
        }
    }

    /**
     * Shows or hides the status overlay.
     * @param {string|null} message - The message to display, or null to hide.
     * @param {boolean} [isError=false] - Whether to style the message as an error.
     */
    showStatus(message, isError = false) {
        const status = this.shadowRoot.querySelector('.status');
        if (!status) return;

        if (message === null) {
            status.style.display = 'none';
        } else {
            status.style.display = 'block';
            status.querySelector('.status-text').textContent = message;
            status.classList.toggle('error', isError);
        }
    }

    /**
     * Loads an X3D file from a URL (public API, same as setting the src attribute).
     * @param {string} src - The URL of the X3D file.
     */
    load(src) {
        this.setAttribute('src', src);
    }

    /**
     * Resets the view to the scene's first viewpoint, clearing any user
     * navigation. Re-binding an already-bound viewpoint is a no-op in X3D,
     * so the accumulated user offsets are reset explicitly.
     */
    resetView() {
        if (!this.browser) return;
        this.browser.firstViewpoint();
        this._resetUserOffsets();
    }

    /**
     * Clears the user navigation offsets of the active viewpoint
     * (X_ITE API, same as its context menu's "Reset view").
     */
    _resetUserOffsets() {
        try {
            const active = this.browser.getActiveViewpoint();
            if (active && typeof active.resetUserOffsets === 'function') {
                active.resetUserOffsets();
            }
        } catch (error) { /* no active viewpoint — nothing to reset */ }
    }

    /**
     * Collects TimeSensor and viewpoint nodes of the current scene by walking
     * the scene graph (only SFNode/MFNode fields are followed, so large
     * geometry arrays are never iterated). Called after each scene load.
     */
    collectSceneNodes() {
        this._timeSensors = [];
        this._viewpoints = [];
        this._animStarted = false;
        this._animPaused = false;
        this._loop = false;

        if (!this.browser) return;

        const C = this.X3D.X3DConstants;
        const seen = new Set();

        const walk = (node) => {
            if (!node || typeof node.getNodeTypeName !== 'function') return;
            // DEF/USE: visit each concrete node once (proxies differ, ids do not)
            const key = typeof node.getId === 'function' ? node.getId() : node;
            if (seen.has(key)) return;
            seen.add(key);

            const typeName = node.getNodeTypeName();
            if (typeName === 'TimeSensor') this._timeSensors.push(node);
            if (typeName === 'Viewpoint' || typeName === 'OrthoViewpoint' || typeName === 'GeoViewpoint') {
                this._viewpoints.push(node);
            }

            let defs;
            try { defs = node.getFieldDefinitions(); } catch (e) { return; }
            for (const fd of defs) {
                let field;
                try { field = node.getField(fd.name); } catch (e) { continue; }
                try {
                    const type = field.getType();
                    if (type === C.SFNode) {
                        const child = field.getValue();
                        if (child) walk(child);
                    } else if (type === C.MFNode) {
                        for (const child of field) walk(child);
                    }
                } catch (e) { /* field not accessible — skip */ }
            }
        };

        try {
            for (const root of this.browser.currentScene.rootNodes) walk(root);
        } catch (error) {
            console.error('edirom-3d-viewer scene traversal error:', error);
        }
    }

    /**
     * Fits the whole scene into view.
     */
    viewAll() {
        if (this.browser) {
            this.browser.viewAll();
        }
    }

    /**
     * Lists the viewpoints of the current scene.
     * @returns {Array<{index: number, name: string, description: string, bound: boolean}>}
     */
    getViewpoints() {
        return this._viewpoints.map((vp, index) => {
            let bound = false;
            try { bound = vp.getField('isBound').getValue(); } catch (error) { /* treat as unbound */ }
            return {
                index: index,
                name: vp.getNodeName(),
                description: String(vp.description || ''),
                bound: bound
            };
        });
    }

    /**
     * Binds a viewpoint by name, description or index. Selecting the already
     * bound viewpoint jumps back to its defined pose (re-binding alone would
     * be a no-op, so the user offsets are cleared instead).
     * @param {string|number} target - Viewpoint DEF name, description, or index into getViewpoints().
     */
    setViewpoint(target) {
        const byIndex = this._viewpoints[Number(target)];
        const vp = byIndex || this._viewpoints.find(
            (v) => v.getNodeName() === target || String(v.description || '') === target
        );
        if (!vp) return;

        let isBound = false;
        try { isBound = vp.getField('isBound').getValue(); } catch (error) { /* treat as unbound */ }
        if (isBound) {
            this._resetUserOffsets();
        } else {
            vp.set_bind = true;
        }
    }

    /**
     * Binds the next viewpoint in the scene. Cycles through all viewpoints of
     * getViewpoints() — unlike X_ITE's own nextViewpoint(), which skips
     * viewpoints without a description.
     */
    nextViewpoint() {
        this._stepViewpoint(1);
    }

    /**
     * Binds the previous viewpoint in the scene (cycles all viewpoints,
     * see nextViewpoint).
     */
    previousViewpoint() {
        this._stepViewpoint(-1);
    }

    /**
     * Steps through the viewpoint list relative to the currently bound one.
     * @param {number} step - +1 or -1.
     */
    _stepViewpoint(step) {
        const count = this._viewpoints.length;
        if (!count) return;

        const current = this._viewpoints.findIndex((vp) => {
            try { return vp.getField('isBound').getValue(); } catch (error) { return false; }
        });
        const target = current === -1 ? 0 : (current + step + count) % count;
        this.setViewpoint(target);
    }

    /**
     * Whether the current scene contains animations (TimeSensor nodes).
     * @returns {boolean}
     */
    hasAnimation() {
        return this._timeSensors.length > 0;
    }

    /**
     * Whether any TimeSensor of the scene is currently active
     * (an X3D TimeSensor stays active while paused).
     * @returns {boolean}
     */
    _anySensorActive() {
        return this._timeSensors.some((ts) => {
            try { return ts.getField('isActive').getValue(); } catch (e) { return false; }
        });
    }

    /**
     * Sets loop playback for the scene's animations. Takes effect immediately
     * for running animations (at the end of the current cycle) and is reset
     * to the file's own semantics when a new scene is loaded.
     * @param {boolean} loop
     */
    setLoop(loop) {
        this._loop = !!loop;
        for (const ts of this._timeSensors) {
            ts.loop = this._loop;
        }
    }

    /**
     * Whether loop playback is enabled.
     * @returns {boolean}
     */
    getLoop() {
        return this._loop;
    }

    /**
     * Whether the animations are currently running (not paused, not finished).
     * Note: right after play() this can lag by one render frame, because a
     * freshly started TimeSensor only becomes active with the next frame.
     * @returns {boolean}
     */
    isPlaying() {
        return this._animStarted && !this._animPaused && this._anySensorActive();
    }

    /**
     * Starts or resumes the scene's animations. Exported X3D files often have
     * startTime=0 in the past, so their animations never run on their own —
     * this sets the TimeSensors' start/resume time to "now". A finished
     * (non-looping) animation is restarted from the beginning.
     */
    play() {
        if (!this._timeSensors.length) return;
        const now = Date.now() / 1000;
        const active = this._anySensorActive();
        for (const ts of this._timeSensors) {
            if (active && this._animPaused) {
                ts.resumeTime = now;
            } else if (!active) {
                // fresh start (also after a completed one-shot cycle);
                // note: set_startTime would be ignored on an active sensor
                ts.resumeTime = 0;
                ts.pauseTime = 0;
                ts.stopTime = 0;
                ts.startTime = now;
            }
            // active and not paused: already playing — nothing to do
        }
        this._animStarted = true;
        this._animPaused = false;
    }

    /**
     * Pauses the scene's animations.
     */
    pause() {
        if (!this._timeSensors.length || this._animPaused) return;
        const now = Date.now() / 1000;
        for (const ts of this._timeSensors) {
            ts.pauseTime = now;
        }
        this._animPaused = true;
    }

    /**
     * Rewinds the animations to the start and pauses there (first frame shown).
     * Staged because of TimeSensor semantics: an active sensor ignores
     * set_startTime (so: stop first), and X_ITE honors pauseTime only on an
     * active sensor (so: pause once the restart has taken effect).
     */
    resetAnimation() {
        if (!this._timeSensors.length) return;
        const now = Date.now() / 1000;
        for (const ts of this._timeSensors) {
            ts.resumeTime = now; // leave a possible pause so the stop is honored
            ts.stopTime = now;
        }
        setTimeout(() => {
            const t = Date.now() / 1000;
            for (const ts of this._timeSensors) {
                ts.resumeTime = 0;
                ts.pauseTime = 0;
                ts.stopTime = 0;
                ts.startTime = t;
            }
            this._animStarted = true;
            // pause as soon as the sensors have actually reactivated
            let tries = 0;
            const tryPause = () => {
                if (this._anySensorActive()) {
                    const p = Date.now() / 1000;
                    for (const ts of this._timeSensors) ts.pauseTime = p;
                    this._animPaused = true;
                } else if (++tries < 50) {
                    setTimeout(tryPause, 100);
                }
            };
            tryPause();
        }, 50);
    }
}

/** register the custom element */
customElements.define('edirom-3d-viewer', Edirom3DViewer);

/** make available globally for non-module usage */
window.Edirom3DViewer = Edirom3DViewer;
