![GitHub License](https://img.shields.io/github/license/Edirom/edirom-3d-viewer)

# Edirom 3D Viewer Component

This web component renders 3D scenes using the [X_ITE](https://create3000.github.io/x_ite/) X3D browser. Its primary format is [X3D](https://www.web3d.org/x3d/what-x3d), but the component can display any format X_ITE supports, including VRML, glTF, OBJ, STL and PLY. It is intended to be used in the Edirom Online — where currently only X3D documents are detected and passed to the viewer — but can also be (re-)used in other web applications. No compilation or building is necessary to use the web component.

The component was initially developed for the [Tanz/Musik digital (TaMudi) project](https://git.uni-paderborn.de/tanzmusikdigital/edition/edition-data), whose digital edition provides the 3D motion data it was built to display.

It was developed with assistance from Claude Code (Anthropic) as a tool; all design decisions, testing and review by the author.

**Note:** This repository only contains the bare JavaScript-based component. There is a separate [demo suite](https://github.com/Edirom/edirom-web-components) for web components developed in the Edirom Online Reloaded project, where the component can be seen and tested.

## Features

- **3D Rendering**: Load and render X3D scenes (and other X_ITE-supported formats) with full interactive navigation (rotate, pan, zoom) provided by X_ITE
- **Self-Contained Library Loading**: The component lazily loads X_ITE itself from a CDN (pinned version) — host applications without 3D content never load it; multiple viewer instances share one download
- **Attribute-Driven**: All interactions through standard HTML attributes
- **Event Communication**: Custom events for state changes and lifecycle (`ready`, `load`, `error`)
- **Shadow DOM**: Style isolation from the host application

## How to Use This Web Component

### 1. Include the Component

Add the web component script to your HTML page's `<head>`:

```html
<script src="path/to/edirom-3d-viewer.js"></script>
```

The X_ITE library does **not** need to be included — the component loads it on demand.

### 2. Add the Custom Element

Include the custom element in your HTML `<body>`:

```html
<edirom-3d-viewer src="path/to/scene.x3d"></edirom-3d-viewer>
```

### 3. Sizing

The component has no size attributes and no fixed size of its own — it fills whatever box it is given (`width`/`height: 100%` by default). Size it with regular CSS, either directly on the element:

```css
edirom-3d-viewer { width: 800px; height: 450px; }
```

or by placing it in a sized container:

```html
<div style="width: 800px; height: 450px;">
    <edirom-3d-viewer src="scene.x3d"></edirom-3d-viewer>
</div>
```

**Note:** the default `height: 100%` only works if an ancestor has a definite height. In a free-flowing page without one, the element collapses to zero height and the viewer is invisible. A responsive pattern that avoids fixed heights entirely:

```css
edirom-3d-viewer { width: 100%; aspect-ratio: 16 / 9; }
```

### 4. Interact via Attributes

| Attribute | Description | Default |
|---|---|---|
| `src` | URL of the X3D file to render. Changing it loads the new scene. | — |
| `x-ite-url` | URL of the X_ITE ES module. Only effective before the element is attached to the DOM. | pinned CDN version |
| `viewpoint` | Viewpoint to bind, by DEF name, description or index. | — |
| `triggerviewall` | Any value change fits the whole scene into view. | — |
| `triggerresetview` | Any value change returns to the scene's first viewpoint. | — |
| `triggerplay` | Any value change starts/resumes the scene's animations. | — |
| `triggerpause` | Any value change pauses the scene's animations. | — |
| `triggerresetanimation` | Any value change rewinds the animations to the start (paused). | — |

The viewer has no size attributes — it fills its container (see Sizing above).

```js
const viewer = document.querySelector('edirom-3d-viewer');
viewer.setAttribute('src', 'another-scene.x3d');
viewer.setAttribute('viewpoint', 'Pos2');
viewer.setAttribute('triggerplay', Date.now()); // trigger attributes fire on every change
```

### 5. Public Methods

| Method | Description |
|---|---|
| `load(src)` | Load an X3D file from a URL (same as setting the `src` attribute) |
| `resetView()` | Return to the scene's first viewpoint |
| `viewAll()` | Fit the whole scene into view |
| `getViewpoints()` | List the scene's viewpoints: `[{ index, name, description, bound }]` |
| `setViewpoint(target)` | Bind a viewpoint by DEF name, description or index |
| `nextViewpoint()` / `previousViewpoint()` | Cycle through the scene's viewpoints |
| `hasAnimation()` | Whether the scene contains animations (TimeSensor nodes) |
| `isPlaying()` | Whether the animations are currently running |
| `setLoop(bool)` / `getLoop()` | Loop playback (resets to the file's semantics per scene load) |
| `play()` | Start or resume the animations (restarts a finished one-shot animation) |
| `pause()` | Pause the animations |
| `resetAnimation()` | Rewind the animations to the start and pause there |

Exported X3D files often declare their TimeSensors with a `startTime` in the past, so their animations never run on their own — `play()` is what makes them visible. The component ships no control UI; host applications build their own controls on top of these methods or the trigger attributes (Edirom Online uses its window toolbar).

The underlying X_ITE browser instance is available as the `browser` property for advanced use.

### 6. Listen to Events

The component communicates outward through DOM events — use them to react to loading progress or failures (e.g. show your own spinner or error message):

```js
const viewer = document.querySelector('edirom-3d-viewer');

// lifecycle events
viewer.addEventListener('ready', (e) => console.log('browser initialized', e.detail.browser));
viewer.addEventListener('load', (e) => console.log('scene loaded', e.detail.src));
viewer.addEventListener('error', (e) => console.error('failed', e.detail.src, e.detail.error));

// generic property update events (Edirom web component convention)
viewer.addEventListener('communicate-src-update', (e) => console.log(e.detail));
```

## Sample Data

This repository contains no sample files, to keep it (and everything that embeds it) lean. Example X3D files are available in the [TaMudi edition data repository](https://git.uni-paderborn.de/tanzmusikdigital/edition/edition-data/-/tree/main/content/movengine-files). For local testing, download a file into a `sample-data/` directory next to the component (it is gitignored) and point the `src` attribute at it.

## License

The `edirom-3d-viewer.js` comes with the MIT license.

The imported X_ITE library comes with the MIT license.
