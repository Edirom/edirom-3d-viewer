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
 *
 * @fires communicate-[property]-update - Fired when a property is updated via attribute change.
 * @fires ready - Fired once the X_ITE browser is initialized. detail: { browser }.
 * @fires load - Fired when an X3D scene has been loaded. detail: { src }.
 * @fires error - Fired when initialization or scene loading fails. detail: { error, src }.
 *
 * @method load - Load an X3D file from a URL (same as setting the src attribute).
 * @method resetView - Return to the scene's first viewpoint.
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
        return ['src', 'x-ite-url'];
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
                    padding: 1rem;
                    pointer-events: none;
                }
                .status.error {
                    color: #c00;
                }
            </style>
            <div class="container">
                <x3d-canvas></x3d-canvas>
                <div class="status">Loading X3D scene …</div>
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
            status.textContent = message;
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
     * Resets the view to the scene's first viewpoint.
     */
    resetView() {
        if (this.browser) {
            this.browser.firstViewpoint();
        }
    }
}

/** register the custom element */
customElements.define('edirom-3d-viewer', Edirom3DViewer);

/** make available globally for non-module usage */
window.Edirom3DViewer = Edirom3DViewer;
