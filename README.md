# Lux Pad

Controller recognition, canonical input mappings, haptics, and manual remapping for the browser Gamepad API.

- Normalizes controllers to the W3C Standard Gamepad layout.
- Ships a compact, generated copy of [SDL_GameControllerDB](https://github.com/mdqinc/SDL_GameControllerDB) (2,300+ mappings).
- Loads custom controller mappings from GameControllerDB TXT files, the compact JSON database format, or declarative controller definitions.
- Provides a mapping-free `lux-pad/custom` entry point for tree-shakable bundles that only include the mappings you supply.
- Uses lazy Proxy-backed controller objects: reading an input only calls `navigator.getGamepads()` when the snapshot is stale.
- Supports live hardware remapping with input capture, conflict handling, versioned profiles, and JSON import/export.
- Includes declarative built-ins for Xbox 360/XInput, Nintendo Switch GameCube-style Fight Pads, and the Mayflash Wii Remote.
- Supports browser rumble through `Gamepad.vibrationActuator`.
- ESM-only, plain JavaScript, no classes.

## Install

```bash
npm install lux-pad
```

Choose the entry point that matches how much mapping data you want bundled:

| Import | SDL database | Built-in definitions | Standard W3C mapping | Best for |
| --- | --- | --- | --- | --- |
| `lux-pad` | Yes | Yes | Yes | Default, works out of the box |
| `lux-pad/core` | No | Yes | Yes | Smaller bundle, still recognizes built-in controllers |
| `lux-pad/custom` | No | No | Opt-in via `standardMapping: true` | Smallest bundle; supply your own mappings |

```js
import { createLuxPad } from "lux-pad" // full bundled database
// import { createLuxPad } from "lux-pad/core" // built-ins, no SDL database
// import { createLuxPad } from "lux-pad/custom" // no mappings loaded
```

`lux-pad/custom` loads no controller mappings by default. Standard-mapped controllers are only recognized if you pass `standardMapping: true`, and non-standard controllers require a custom `database` or `definitions` option.

## Quick start

```js
import { createLuxPad } from "lux-pad"

const lux = createLuxPad()
const controller = await lux.waitForController()

controller.type // "xbox 360", "standard gamepad", "PS4 Controller", "unknown", ...
controller.mappingSource // "standard" | "sdl-guid" | "sdl-name" | "builtin" | "user" | "fallback"

controller.buttons.a // boolean
controller.buttons.dpadUp // boolean
controller.triggers.lt // 0..1
controller.sticks.left // { x, y }, radial deadzone applied
controller.sticks.right // { x, y }
controller.dPad // { x, y }
controller.justPressed.a // true on the sample where A went down
controller.justReleased.a // true on the sample where A went up
controller.raw.buttons[0].pressed // raw snapshot access
controller.toJSON() // plain snapshot object for console logging and JSON.stringify
```

You can read inputs directly in a render loop:

```js
function frame() {
	const left = controller.sticks.left
	const moving = Math.hypot(left.x, left.y) > 0.5
	if (controller.buttons.a) jump()
	requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
```

Or let Lux Pad run one shared animation-frame loop:

```js
const unsubscribe = lux.subscribe(controllers => {
	for (const pad of controllers) {
		// read pad.buttons, pad.sticks, etc. once per frame
	}
})
```

## Canonical input model

All controllers are normalized to the W3C Standard Gamepad layout. Face buttons follow **position**, not printed labels (bottom `a`, right `b`, left `x`, top `y`), matching the SDL mapping guide.

### Digital buttons

`controller.buttons`:

`a`, `b`, `x`, `y`, `lb`, `rb`, `back`, `start`, `guide`, `ls`, `rs`, `dpadUp`, `dpadDown`, `dpadLeft`, `dpadRight`, `paddle1`, `paddle2`, `paddle3`, `paddle4`, `touchpad`, `misc1`, `misc2`, `misc3`, `misc4`.

Device-specific extra buttons are also exposed through `controller.buttons`. For example, the Mayflash Wii Remote adds `"1"`, `"2"`, `"-"`, `"+"`, and `"Home"`.

### Analog inputs

- `controller.triggers.lt` and `controller.triggers.rt`: numbers from `0` to `1`.
- `controller.sticks.left` and `controller.sticks.right`: `{ x, y }` in `[-1, 1]` with a radial deadzone applied and the remaining range rescaled.
- `controller.sticks.left.x` / `.y` are sign-normalized to the standard convention (`+x` right, `+y` down; raw axis inversion is handled by the mapping).
- `controller.dPad`: `{ x, y }` derived from `dpadLeft` / `dpadRight` / `dpadUp` / `dpadDown`.

Raw canonical names used in remapping and mapping descriptors are:

```js
[
	"a", "b", "x", "y", "lb", "rb", "back", "start", "guide", "ls", "rs",
	"dpadUp", "dpadDown", "dpadLeft", "dpadRight",
	"paddle1", "paddle2", "paddle3", "paddle4", "touchpad",
	"misc1", "misc2", "misc3", "misc4",
	"lt", "rt", "leftStickX", "leftStickY", "rightStickX", "rightStickY",
]
```

## Controller API

A controller object is a lazy Proxy over the latest raw gamepad snapshot.

| Property | Description |
| --- | --- |
| `id` | Raw `Gamepad.id` string. |
| `index` | Gamepad slot index. |
| `connected` | Whether the controller is currently connected. |
| `type` | Built-in type, SDL controller name, `"standard gamepad"`, or `"unknown"`. |
| `name` | Parsed controller name from the raw id. |
| `fingerprint` | Parsed id metadata (`rawId`, `name`, `normalizedName`, `vendor`, `product`). |
| `fingerprintKey` | Stable profile key based on vendor/product or normalized name plus platform. |
| `platform` | Detected platform: `"Windows"`, `"Mac OS X"`, `"Linux"`, `"Android"`, `"iOS"`, or `""`. |
| `mappingSource` | `"user"` when overrides exist, otherwise the base source. |
| `baseMappingSource` | `"standard"`, `"sdl-guid"`, `"sdl-name"`, `"builtin"`, or `"fallback"`. |
| `mapping` | Effective canonical input bindings (base mapping plus user overrides). |
| `unresolvedInputs` | Inputs that could not be mapped, such as SDL hat-switch D-pads. |
| `details` | Metadata such as controller name, GUID, platform, and manufacturer. |
| `buttons` | Lazy canonical button object. |
| `triggers` | Lazy trigger values `{ lt, rt }`. |
| `sticks` | Lazy stick objects `{ left, right }`. |
| `dPad` | Current `{ x, y }` D-pad state. |
| `justPressed` | Lazy edge-state object for digital inputs. |
| `justReleased` | Lazy edge-state object for digital inputs. |
| `raw` | Lazy raw snapshot view (`buttons`, `axes`, `timestamp`, etc.). |
| `haptics` | Haptics capability object. |
| `rumble(params)` | Shorthand for playing a `"dual-rumble"` effect. |
| `toJSON()` | Plain, JSON-serializable snapshot of the controller. |

### Logging and serialization

Controller objects are Proxies, but they expose readable properties and support snapshot serialization:

```js
console.log(controller.toJSON())
console.log(controller.buttons.toJSON())

JSON.stringify(controller) // uses toJSON automatically
```

`controller.toJSON()` returns a plain object containing controller metadata, the current mapping, buttons, triggers, sticks, D-pad, haptics support, and a copy of the raw snapshot.

### Sample options and lazy polling

There is no background `setInterval` by default. Reading any controller property calls the internal sample function through the Proxy traps:

- `navigator.getGamepads()` is called at most once per sample window (16 ms by default).
- Repeated reads of buttons, sticks, triggers, raw values, and properties within the same sample window share one snapshot and cached derived values.
- If nothing reads a controller, nothing is polled.
- `justPressed` / `justReleased` compare the current sample with the previous sample. Read inputs at least once per frame when using edge detection.
- `lux.subscribe(callback)` starts a single `requestAnimationFrame` loop only while subscribed and stops when the last subscriber unsubscribes.

`createLuxPad(options)` accepts:

| Option | Default | Description |
| --- | --- | --- |
| `sampleInterval` | `16` | Minimum milliseconds between snapshots. `0` samples on every read. |
| `refreshRate` | — | Legacy alias for `sampleInterval`. |
| `deadzone` | `0.12` | Radial stick deadzone, from `0` to `<1`. |
| `database` | bundled SDL DB (`null` for `core`/`custom`) | SDL compact DB object or JSON string, raw `GameControllerDB` TXT, parsed entries array, `{ entries }` / `{ database }` wrapper, or `null`. |
| `definitions` | `[]` | Custom controller definitions as an array, single definition, `{ definitions }` / `{ controllers }` wrapper, or JSON string. Checked before built-ins. |
| `standardMapping` | `true` (`false` for `lux-pad/custom`) | Use the W3C standard layout when `gamepad.mapping === "standard"`. |
| `platform` | detected | Override platform detection. |
| `navigator` | `globalThis.navigator` | Inject a navigator implementation for tests or non-browser environments. |
| `window` | `globalThis.window` | Inject a window implementation for connection events. |
| `now` | `performance.now()` | Inject a clock function. |
| `requestAnimationFrame` / `cancelAnimationFrame` | window/global | Inject frame scheduling for `subscribe`. |

## Events, discovery, and lifecycle

```js
const lux = createLuxPad()

const off = lux.on("controller", controller => {})
lux.on("controllerDisconnected", controller => {})
lux.on("connect", controller => {})
lux.on("disconnect", controller => {})

lux.controllers // array of current controller proxies
lux.getControllers()

lux.findController({ type: "xbox 360" })
lux.findControllers({ mappingSource: "user" })
lux.findControllers() // all controllers

const controller = await lux.waitForController(
	{ type: "standard gamepad" },
	{ timeout: 5000, signal: abortController.signal },
)

const unsubscribe = lux.subscribe(controllers => {
	// Called once per animation frame while subscribed.
})

lux.refresh() // force a sample now
lux.setDatabase(nextDatabase) // re-resolve existing controller mappings
lux.destroy() // remove listeners and stop frame loops
```

- `findController` / `findControllers` accept a property query object and compare values deeply. Passing `null` or omitting the query matches all controllers.
- `waitForController` resolves with the first matching controller, rejects with `TimeoutError` after `timeout` ms (`30000` default), or rejects with `AbortError` when the signal aborts, or if already aborted.
- Event listeners can also be managed through `addEventListener`, `removeEventListener`, `off`, `onController`, and `onGamepad`.
- `on("controller", callback)` returns an unsubscribe function.

## Haptics

Rumble uses the browser `Gamepad.vibrationActuator` API when the controller exposes one:

```js
controller.haptics.supported // boolean
controller.haptics.effects // e.g. ["dual-rumble"]

await controller.rumble({
	duration: 200,
	startDelay: 0,
	strongMagnitude: 0.8,
	weakMagnitude: 0.4,
})

await controller.haptics.play("trigger-rumble", {
	duration: 200,
	leftTrigger: 0.5,
	rightTrigger: 0.5,
})

await controller.haptics.stop()
```

- `controller.rumble(params)` plays a `"dual-rumble"` effect and returns `Promise<boolean>`.
- `controller.haptics.play(effectType, params)` allows other supported effect types such as `"trigger-rumble"`.
- `controller.haptics.stop()` calls `reset()` when available, or sends a zero-magnitude dual-rumble effect.
- Unsupported controllers return `false`.
- Legacy `pulse()` actuators fall back to `pulse(strongMagnitude, duration)` for `"dual-rumble"`.
- Browsers may require a user gesture before vibration is allowed.

## SDL_GameControllerDB

The default entry point includes a compact generated representation of SDL_GameControllerDB: **2,302 rows** and **880 unique mapping templates** across Windows, macOS, Linux, Android, and iOS.

### Resolution order

1. Browser `mapping === "standard"` uses the W3C standard layout (`"standard"`).
2. SDL database vendor/product GUID match (`"sdl-guid"`).
3. Normalized controller-name match (`"sdl-name"`).
4. Curated built-in definitions (`"builtin"`), empty or unresolved inputs from SDL rows are filled from the built-in mapping when available.
5. Raw fallback (`"fallback"`).

Built-in metadata and special features (for example the Wii Remote nunchuk and aim) are applied when the raw controller id matches a built-in definition.

### Browser limitations

- Browsers do not expose the full SDL GUID. Vendor and product ids are parsed from common Chromium (`Vendor: 045e Product: 028e`) and Firefox (`045e-028e-...`) formats when present.
- Browser Gamepad API has no hat-switch concept. SDL hat mappings (`hN.D`) are retained as unresolved inputs, listed in `controller.unresolvedInputs`, and can be replaced through manual remapping.
- SDL indices come from SDL's own device backend and can differ from a browser's raw indices on some platforms. Browser standard mappings take priority, and manual remapping is available for corrections.

### Custom or updated databases

The `database` option accepts any of these formats:

1. **GameControllerDB TXT** — the original `gamecontrollerdb.txt` text format.
2. **Compact JSON** — a JSON string or imported object in Lux Pad's compact database format.
3. **Entries array** — the objects returned by `parseGameControllerDB()`, or plain entries with `guid`, `name`, `platform`, and `mapString` / `mapping` / `tokens`.
4. **Wrapper objects** — `{ entries: [...] }` or `{ database: ... }`.

`lux.setDatabase(...)` accepts the same formats at runtime and re-resolves connected controllers.

#### GameControllerDB TXT

```js
import { createLuxPad } from "lux-pad"

const text = await (await fetch("/gamecontrollerdb.txt")).text()
const lux = createLuxPad({ database: text })
```

Passing `database: null` disables all SDL database lookups for that instance.

#### Compact JSON database format

```json
{
  "meta": {
    "source": "custom",
    "rows": 1,
    "uniqueMappings": 1
  },
  "platforms": ["Windows"],
  "names": ["My Controller"],
  "maps": ["a:b0,b:b1,leftx:a0,lefttrigger:a2"],
  "rows": [["03000000aaaa0000bbbb000000000000", 0, 0, 0]]
}
```

Each row is `[guid, nameIndex, platformIndex, mappingIndex]` referencing the `names`, `platforms`, and `maps` arrays.

```js
import customDatabase from "./my-controllers.json" with { type: "json" }
import { createLuxPad } from "lux-pad"

const lux = createLuxPad({ database: customDatabase })
```

JSON text is accepted too, so you can load it with `fetch()`:

```js
const text = await (await fetch("/my-controllers.json")).text()
const lux = createLuxPad({ database: text })
```

Convert or validate databases at runtime:

```js
import {
	parseMappingDatabase,
	serializeMappingDatabase,
	parseGameControllerDB,
	generateCompactDatabase,
} from "lux-pad"

const compactFromText = parseMappingDatabase(txt)
const compactFromEntries = parseMappingDatabase(parseGameControllerDB(txt))
const compactFromJson = parseMappingDatabase(jsonText)
const json = serializeMappingDatabase(compactFromText, 2)
```

Or generate a compact database module at build time:

```js
import { generateCompactDatabase } from "lux-pad"

const compact = generateCompactDatabase(text, { fetchedAt: new Date().toISOString() })
```

#### Using the mapping-free entry point

```js
import { createLuxPad } from "lux-pad/custom"

const lux = createLuxPad({
	database: customTxtOrJson,
	// standardMapping: true // optional: enable the W3C standard layout
})
```

`lux-pad/custom` includes no bundled SDL database and no built-in controller definitions. Add your own `database`, `definitions`, or both. Its parser/matcher utilities are included, so TXT and compact JSON loading behave the same as in the full build.

SDL exports:

- `SDL_DATABASE`, `SDL_DB_META` (full entry only)
- `SDL_TO_CANONICAL`, `parseSDLToken`, `parseMappingString`, `parseGameControllerDB`, `generateCompactDatabase`
- `parseMappingDatabase`, `serializeMappingDatabase`, `normalizeDatabase`
- `parseGamepadId`, `createFingerprint`, `detectPlatform`, `normalizeControllerName`, `resolveSdlMapping`

## Action mappings

The device layout maps raw inputs to canonical inputs. The action layer maps canonical inputs to application actions:

```js
import { createLuxPad, createActionMapping, mapController } from "lux-pad"

const actions = createActionMapping({
	jump: ["a"],
	fire: ["lt", "rt"],
	look: "leftStick",
	moveX: "leftStickX",
})

const mapped = mapController(await createLuxPad().waitForController(), actions)

mapped.actions.jump // boolean
mapped.actions.fire // 0..1, max of the mapped triggers
mapped.actions.look // { x, y }
mapped.actions.moveX // stick axis value
mapped.buttons.a // normal controller properties are forwarded
```

Action values:

- A single digital input returns a boolean.
- A single trigger input returns a number `0..1`.
- A single `leftStick` / `rightStick` alias returns `{ x, y }`.
- A single stick-axis input returns its axis value.
- Multiple trigger inputs return the maximum trigger value.
- Mixed or multiple digital inputs return `true` if any input is active.

`createActionMapping(definition)` validates the definition and returns a frozen mapping. `mapActions` is an alias for `mapController`.

## Manual remapping

Hardware remapping edits canonical input bindings for one controller. Changes apply live to that controller proxy.

```js
import { createLuxPad, createRemapSession, createProfileStore } from "lux-pad"

const controller = await createLuxPad().waitForController()
const remap = createRemapSession(controller)

await remap.captureAndBind("a") // wait for the next physical input and bind it to canonical A
remap.bindCanonical("b", { type: "button", index: 3 })
remap.unbindCanonical("b") // suppress the binding with a null override
remap.resetCanonical("a") // remove the override, inheriting the base mapping again
remap.resetAll()

const profile = remap.toProfile()
const store = createProfileStore()
store.save(profile)
store.loadForController(controller)
```

### Binding descriptors

A binding describes one physical input:

```js
{ type: "button", index: 2 }
{ type: "button", index: 6, analog: true }
{ type: "axis", index: 0 }
{ type: "axis", index: 1, invert: true }
{ type: "axis", index: 3, sign: -1, threshold: 0.5 }
{ type: "axis", index: 2, mode: "trigger", min: -1, max: 1 }
{ type: "hat", index: 0, direction: 1 }
{ type: "legacyHatAxis", index: 9, direction: "up" }
```

Optional fields:

- `sign`: `1` or `-1` for half-axis / directional bindings.
- `invert`: negate the raw axis value.
- `threshold`: activation threshold for digital inputs mapped from an axis (default `0.5`).
- `analog`: marks a button binding as analog (for triggers or stick axes).
- `mode`: `"trigger"` normalizes an axis as a trigger.
- `min` / `max`: calibration range for axis-to-trigger or axis normalization.
- `direction`: direction for hat or legacy hat-axis bindings.

### Capture API

`createRemapSession(controller, options)` options:

- `pollInterval` (default `16`): fallback polling interval when `requestAnimationFrame` is unavailable.
- `requestAnimationFrame` / `cancelAnimationFrame`: optional scheduler injection.

Session methods:

```js
const rawBinding = await remap.captureNext({
	timeout: 5000, // 0 disables timeout
	threshold: 0.5,
	signal,
	ignore: [{ type: "button", index: 0 }],
})
// { type: "button", index } or { type: "axis", index, sign }
```

- `captureNext(options)` waits for the next button press or axis movement relative to the snapshot captured when called.
- `bindingForCanonical(input, rawBinding, { min, max })` converts a raw capture into a binding normalized for the canonical input kind (digital, trigger, or stick axis).
- `bindCanonical(input, binding, { onConflict })` applies a binding live:
  - `"replace"` (default): unbinds conflicting canonical inputs.
  - `"swap"`: moves the target's previous binding onto the first conflicting input.
  - `"keep"`: allow conflicts.
  - `"error"`: throw an error listing conflicting inputs.
  - Passing `null` as the binding unbinds the canonical input.
- `captureAndBind(input, options)` combines `captureNext`, `bindingForCanonical`, and `bindCanonical`. Returns `{ input, binding, rawBinding, conflicts }`.
- `unbindCanonical(input)` sets an explicit `null` override.
- `resetCanonical(input)` removes the override so the base mapping applies again.
- `resetAll()` removes all overrides.
- `getBindings()` returns the effective mapping.
- `getOverrides()` returns only the user overrides.
- `toProfile()` creates a versioned profile for the controller.
- `applyProfile(profile)` validates and applies a profile.
- `runRemapWizard(targets, options)` captures a sequence of inputs:
  - `targets`: array of canonical input names or `{ input, label }` objects.
  - Options: `timeout`, `skipOnTimeout`, `threshold`, `signal`, `ignore`, `onConflict`, `onProgress`, `onBound`.
  - Returns an array of bound results, or `{ input, skipped: true }` entries when `skipOnTimeout` is enabled.

### Profiles

```json
{
	"version": 1,
	"device": {
		"id": "Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)",
		"name": "Xbox 360 Controller",
		"type": "xbox 360",
		"vendor": "045e",
		"product": "028e",
		"platform": "Windows",
		"fingerprint": "vp:045e:028e:Windows"
	},
	"overrides": {
		"a": { "type": "button", "index": 1 },
		"b": null
	}
}
```

Profile utilities are validated with [Sandhands](https://github.com/L1lith/Sandhands):

```js
import {
	PROFILE_VERSION,
	profileErrors,
	assertValidProfile,
	createProfile,
	parseProfile,
	serializeProfile,
	applyProfile,
	createProfileStore,
} from "lux-pad"

profileErrors(profile) // array of validation errors
assertValidProfile(profile) // throws on invalid profile
parseProfile(jsonOrObject) // validates and normalizes
serializeProfile(profile) // JSON string
applyProfile(controller, profile) // applies live to a controller
```

`createProfileStore({ key = "lux-pad-profiles", storage = globalThis.localStorage })` returns:

- `save(profile)`
- `load(fingerprint)`
- `loadForController(controller)`
- `remove(fingerprint)`
- `list()`
- `clear()`
- `key`

Profiles store only overrides, keyed by fingerprint, so database updates continue to improve unchanged inputs.

## Special controllers and custom definitions

Built-in definitions cover:

- **Xbox 360 / XInput**
- **Nintendo Switch GameCube-style Fight Pad Pro**
- **Mayflash Wii Remote** with:
  - `controller.nunchuck.Z`, `.C`, `.stick`
  - `controller.aim` (`x`, `y`, `aiming`)
  - `controller.playerNumber`
  - extra buttons `"1"`, `"2"`, `"-"`, `"+"`, `"Home"`

Custom definitions use the same declarative shape and are checked before built-ins:

```js
const lux = createLuxPad({
	definitions: [
		{
			type: "my controller",
			match: /My Controller/i,
			details: { manufacturer: "Acme" },
			extraButtons: { turbo: 8 },
			mapping: {
				a: { type: "button", index: 0 },
				b: { type: "button", index: 1 },
				leftStickX: { type: "axis", index: 0 },
				leftStickY: { type: "axis", index: 1 },
			},
		},
	],
})
```

Definition fields: `type` (required), `match` (string or RegExp, required), `mapping`, `details`, `extraButtons`, `features`, and `unresolved`.

### JSON controller definitions

Definitions can also be loaded from JSON. In JSON, `match` must be a string (RegExp and `features` functions are JavaScript-only):

```json
{
  "controllers": [
    {
      "type": "my controller",
      "match": "My Controller",
      "details": { "manufacturer": "Acme" },
      "extraButtons": { "turbo": 8 },
      "mapping": {
        "a": { "type": "button", "index": 0 },
        "b": { "type": "button", "index": 1 },
        "leftStickX": { "type": "axis", "index": 0 },
        "leftStickY": { "type": "axis", "index": 1 }
      }
    }
  ]
}
```

```js
import definitions from "./my-definitions.json" with { type: "json" }
import { createLuxPad, parseControllerDefinitions } from "lux-pad"

const lux = createLuxPad({ definitions })
// Also validated/normalized explicitly:
const parsed = parseControllerDefinitions(definitions)
```

Accepted definition inputs for the `definitions` option and `parseControllerDefinitions()`:

- An array of definition objects
- `{ definitions: [...] }` or `{ controllers: [...] }`
- A single definition object
- A JSON string containing any of the above

Custom definitions work with any entry point. With `lux-pad/custom`, they are the only mappings loaded unless you also pass `database` or `standardMapping: true`.

## Browser bundles

The package ships five bundles in `dist/`:

- `dist/index.js` — ESM bundle including the SDL database (`import ... from "lux-pad"`).
- `dist/core.js` — ESM bundle without the SDL database, with built-in definitions (`import ... from "lux-pad/core"`).
- `dist/custom.js` — ESM bundle without the SDL database or built-in definitions (`import ... from "lux-pad/custom"`).
- `dist/lux_bundle.js` — unminified IIFE that exposes the global `Lux`.
- `dist/lux-pad.min.js` — minified IIFE that exposes the global `Lux`.

Use the IIFE bundle directly:

```html
<script src="https://unpkg.com/lux-pad/dist/lux-pad.min.js"></script>
<script>
	const { createLuxPad } = Lux
	const lux = createLuxPad()
	window.lux = lux
</script>
```

With a bundler, import the package normally. The `unpkg` and `jsdelivr` fields point to the minified IIFE bundle.

## Debugger and remapper example

The repository includes a live controller debugger/remapper at `examples/controller-debugger.html`. It exposes `window.Lux`, `window.lux`, `window.controller`, and `window.remap` for console testing.

```bash
npm install
npm run dev
```

`npm run dev` builds the bundles first, starts Vite on port `5173`, and opens `/examples/controller-debugger.html`. If your environment cannot auto-open a browser, visit:

```
http://localhost:5173/examples/controller-debugger.html
```

The debugger includes live canonical inputs, raw snapshots, per-button remap capture, profile save/load/export/import, and rumble controls.

## Development

Development requires Node `>=20.19.0`.

```bash
npm install
npm test # run the Node test suite
npm run test:coverage # run tests with Node's built-in coverage report
npm run build # build dist/ bundles with esbuild
npm run verify # run tests and build together
npm run dev # build and start the Vite debugger example
npm run update-db # refresh source/sdl/generated.js from SDL_GameControllerDB
```

### Publishing

Publishing is guarded by tests:

- `prepublishOnly` runs `npm test`, so `npm publish` aborts if any test fails.
- `prepack` runs `npm run build`, so the generated `dist/` files are always fresh in the published tarball.
- Published files are whitelisted in `package.json` (`dist`, `README.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `package.json`).

To inspect the publish payload without uploading:

```bash
npm pack --dry-run
```

## License

MIT — see [LICENSE](./LICENSE).

SDL_GameControllerDB mapping data is distributed under the zlib license — see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
