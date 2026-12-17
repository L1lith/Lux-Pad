import test from "node:test"
import assert from "node:assert/strict"
import {
	createRemapSession,
	createProfile,
	parseProfile,
	serializeProfile,
	profileErrors,
	applyProfile,
	createProfileStore,
	PROFILE_VERSION,
} from "../source/index.js"
import { setupPad, makeGamepad, setButton, setAxis } from "./helpers.js"

function setupController(options = {}) {
	const setup = setupPad(options)
	const gamepad = setup.addGamepad(makeGamepad())
	setup.advance()
	const controller = setup.lux.controllers[0]
	const remap = createRemapSession(controller, { pollInterval: 1 })
	return { ...setup, gamepad, controller, remap }
}

test("createRemapSession validates controllers and binding normalization", () => {
	assert.throws(() => createRemapSession({}), /Expected a Lux controller proxy/)
	const { remap } = setupController()
	assert.throws(() => remap.bindingForCanonical("bogus", { type: "button", index: 0 }), /Unknown canonical input/)
	assert.throws(() => remap.bindingForCanonical("a", { type: "button", index: -1 }), /non-negative/)
	assert.deepEqual(remap.bindingForCanonical("dpadRight", { type: "axis", index: 4, sign: -1 }), {
		type: "axis",
		index: 4,
		sign: -1,
		threshold: 0.5,
	})
	assert.deepEqual(remap.bindingForCanonical("lt", { type: "axis", index: 3, sign: 1 }), {
		type: "axis",
		index: 3,
		mode: "trigger",
	})
	assert.deepEqual(remap.bindingForCanonical("lt", { type: "button", index: 6 }), {
		type: "button",
		index: 6,
		analog: true,
	})
	assert.deepEqual(remap.bindingForCanonical("leftStickY", { type: "axis", index: 5, sign: -1 }), {
		type: "axis",
		index: 5,
		invert: true,
	})
	assert.deepEqual(remap.bindingForCanonical("rt", { type: "axis", index: 4, sign: 1 }, { min: -0.9, max: 0.9 }), {
		type: "axis",
		index: 4,
		mode: "trigger",
		min: -0.9,
		max: 0.9,
	})
})

test("bindCanonical conflict modes: keep, error, swap and axis sign rules", () => {
	const { controller, remap, gamepad, advance } = setupController()
	const before = remap.getBindings()
	assert.throws(() => remap.bindCanonical("a", { type: "button", index: 1 }, { onConflict: "error" }), /conflicts with: b/)
	assert.deepEqual(remap.getBindings(), before)
	const kept = remap.bindCanonical("a", { type: "button", index: 1 }, { onConflict: "keep" })
	assert.deepEqual(kept.conflicts, ["b"])
	setButton(gamepad, 1, true)
	advance()
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.buttons.b, true)
	remap.resetAll()
	advance()
	assert.equal(controller.buttons.a, false)
	assert.equal(controller.buttons.b, true)

	const swapped = setupController()
	swapped.remap.bindCanonical("a", { type: "button", index: 1 }, { onConflict: "swap" })
	assert.deepEqual(swapped.remap.getOverrides(), {
		b: { type: "button", index: 0 },
		a: { type: "button", index: 1 },
	})
	setButton(swapped.gamepad, 0, true)
	swapped.advance()
	assert.equal(swapped.controller.buttons.b, true)
	assert.equal(swapped.controller.buttons.a, false)
	setButton(swapped.gamepad, 0, false)
	setButton(swapped.gamepad, 1, true)
	swapped.advance()
	assert.equal(swapped.controller.buttons.a, true)
	assert.equal(swapped.controller.buttons.b, false)

	const axes = setupController()
	const left = axes.remap.bindCanonical("dpadLeft", { type: "axis", index: 5, sign: -1 })
	assert.deepEqual(left.conflicts, [])
	const right = axes.remap.bindCanonical("dpadRight", { type: "axis", index: 5, sign: 1 })
	assert.deepEqual(right.conflicts, [])
	const full = axes.remap.bindCanonical("leftStickX", { type: "axis", index: 5 }, { onConflict: "keep" })
	assert.deepEqual(full.conflicts.sort(), ["dpadLeft", "dpadRight"])
})

test("bindCanonical and unbind/reset update overrides and effective mapping", () => {
	const { controller, remap, gamepad, advance } = setupController()
	const result = remap.bindCanonical("a", { type: "button", index: 20 })
	assert.equal(result.input, "a")
	assert.deepEqual(remap.getOverrides(), { a: { type: "button", index: 20 } })
	const bindings = remap.getBindings()
	bindings.a.index = 99
	assert.equal(remap.getBindings().a.index, 20)
	const overrides = remap.getOverrides()
	overrides.a.index = 99
	assert.equal(remap.getOverrides().a.index, 20)

	remap.unbindCanonical("a")
	assert.deepEqual(remap.getOverrides(), { a: null })
	assert.equal(controller.mappingSource, "user")
	setButton(gamepad, 0, true)
	advance()
	assert.equal(controller.buttons.a, false)
	assert.equal(remap.resetCanonical("a"), true)
	assert.equal(remap.resetCanonical("a"), false)
	assert.equal(controller.mappingSource, "standard")
	assert.equal(controller.buttons.a, true)
	assert.throws(() => remap.bindCanonical("bogus", { type: "button", index: 0 }), /Unknown canonical input/)
	assert.throws(() => remap.bindCanonical("a", { type: "button", index: -1 }), /non-negative/)
	assert.throws(() => remap.unbindCanonical("bogus"), /Unknown canonical input/)
	assert.throws(() => remap.resetCanonical("bogus"), /Unknown canonical input/)
})

test("captureNext handles ignored buttons, thresholds and held inputs", async () => {
	const { gamepad, remap } = setupController()
	const ignoredButton = remap.captureNext({
		timeout: 1000,
		ignore: [{ type: "button", index: 2 }],
	})
	setTimeout(() => setButton(gamepad, 2, true), 5)
	setTimeout(() => setButton(gamepad, 3, true), 15)
	assert.deepEqual(await ignoredButton, { type: "button", index: 3 })

	const thresholdCapture = remap.captureNext({ timeout: 1000, threshold: 0.8 })
	setTimeout(() => setAxis(gamepad, 0, 0.6), 5)
	setTimeout(() => setAxis(gamepad, 0, 0.9), 15)
	assert.deepEqual(await thresholdCapture, { type: "axis", index: 0, sign: 1 })

	const held = setupController()
	setButton(held.gamepad, 0, true)
	await assert.rejects(held.remap.captureNext({ timeout: 15 }), error => error.name === "TimeoutError")
})

test("captureNext handles abort, disconnects and ignored axis directions", async () => {
	const { gamepad, remap, removeGamepad } = setupController()
	const controller = new AbortController()
	const aborted = remap.captureNext({ timeout: 1000, signal: controller.signal })
	setTimeout(() => controller.abort(), 5)
	await assert.rejects(aborted, { name: "AbortError" })

	const disconnected = remap.captureNext({ timeout: 1000 })
	setTimeout(() => removeGamepad(0), 5)
	await assert.rejects(disconnected, /disconnected while waiting/)

	const fresh = setupController()
	const axisIgnored = fresh.remap.captureNext({
		timeout: 1000,
		ignore: [{ type: "axis", index: 1, sign: 1 }],
	})
	setTimeout(() => setAxis(fresh.gamepad, 1, 0.9), 5)
	setTimeout(() => setAxis(fresh.gamepad, 1, -0.9), 15)
	assert.deepEqual(await axisIgnored, { type: "axis", index: 1, sign: -1 })
})

test("captureNext rejects immediately when controller is not connected", async () => {
	const setup = setupPad()
	setup.addGamepad(makeGamepad())
	setup.advance()
	const controller = setup.lux.controllers[0]
	const remap = createRemapSession(controller, { pollInterval: 1 })
	setup.removeGamepad(0)
	setup.lux.refresh()
	await assert.rejects(remap.captureNext({ timeout: 50 }), /not connected/)
})

test("runRemapWizard reports progress and binds sequential targets", async () => {
	const { gamepad, remap } = setupController()
	const progress = []
	const bound = []
	const wizard = remap.runRemapWizard(
		[
			{ input: "lb", label: "Left Bumper" },
			{ input: "rb", label: "Right Bumper" },
		],
		{
			timeout: 1000,
			onProgress: state => progress.push(state),
			onBound: result => {
				bound.push(result)
				if (result.input === "lb") setTimeout(() => setButton(gamepad, 5, true), 5)
			},
		},
	)
	setTimeout(() => setButton(gamepad, 4, true), 5)
	const results = await wizard
	assert.equal(results.length, 2)
	assert.equal(results[0].binding.index, 4)
	assert.equal(results[1].binding.index, 5)
	assert.deepEqual(bound.map(result => result.input), ["lb", "rb"])
	assert.deepEqual(progress.map(state => [state.index, state.total, state.label]), [
		[0, 2, "Left Bumper"],
		[1, 2, "Right Bumper"],
	])
	await assert.rejects(remap.runRemapWizard("nope"), /must be an array/)
	await assert.rejects(remap.runRemapWizard(["not-an-input"]), /Unknown remap target/)
})

test("profile validation reports all common profile errors", () => {
	const valid = {
		version: PROFILE_VERSION,
		device: { fingerprint: "vp:045e:028e:Windows", vendor: "045e", product: "028e" },
		overrides: { a: { type: "button", index: 1 }, b: null },
	}
	assert.deepEqual(profileErrors(valid), [])
	assert.match(profileErrors(null)[0], /must be an object/)
	assert.match(profileErrors([])[0], /must be an object/)
	assert.match(profileErrors({ version: 1 })[0], /device must be an object/)
	assert.match(profileErrors({ ...valid, version: 2 })[0], /Unsupported profile version/)
	assert.match(profileErrors({ ...valid, device: null })[0], /version, device and overrides/)
	assert.match(profileErrors({ ...valid, device: {} }).join(" "), /fingerprint/)
	assert.match(profileErrors({ ...valid, device: { fingerprint: "x", vendor: 5 } }).join(" "), /vendor/)
	assert.match(profileErrors({ ...valid, overrides: null })[0], /version, device and overrides/)
	assert.match(
		profileErrors({ ...valid, overrides: { nope: { type: "button", index: 0 } } }).join(" "),
		/Unknown canonical input/,
	)
	assert.match(
		profileErrors({ ...valid, overrides: { a: { type: "button", index: -2 } } }).join(" "),
		/non-negative/,
	)
})

test("createProfile, parseProfile, serializeProfile and applyProfile work end to end", () => {
	const device = { fingerprint: "vp:045e:028e:Windows", vendor: "045e", product: "028e", name: "Pad" }
	const original = { a: { type: "button", index: 1 }, b: null }
	const profile = createProfile(device, original)
	original.a.index = 99
	device.vendor = "ffff"
	assert.equal(profile.overrides.a.index, 1)
	assert.equal(profile.device.vendor, "045e")
	assert.equal(profile.version, PROFILE_VERSION)
	assert.throws(() => createProfile({}, { a: { type: "button", index: -1 } }), /Invalid profile/)
	assert.throws(() => createProfile({ fingerprint: "x" }, { nope: { type: "button", index: 0 } }), /Invalid profile/)

	const parsed = parseProfile(
		JSON.stringify({
			version: 1,
			device: { fingerprint: "x", unknown: "drop-me", vendor: null },
			overrides: { a: { type: "button", index: 2 }, b: null },
		}),
	)
	assert.equal(parsed.device.unknown, undefined)
	assert.equal(parsed.device.vendor, undefined)
	assert.equal(parsed.overrides.b, null)
	assert.equal(JSON.parse(serializeProfile(parsed)).version, 1)
	assert.throws(() => parseProfile("not-json"), /Invalid profile JSON/)
	assert.throws(() => serializeProfile({ version: 1, device: {}, overrides: {} }), /Invalid profile/)

	const { controller } = setupController()
	assert.equal(controller.mappingSource, "standard")
	applyProfile(controller, parsed)
	assert.equal(controller.mappingSource, "user")
	assert.equal(controller.mapping.a.index, 2)
	assert.throws(() => applyProfile(controller, { version: 99, device: {}, overrides: {} }), /Invalid profile/)
	assert.equal(controller.mapping.a.index, 2)
})

test("profile store handles save, load, corrupt data, invalid entries and removal", () => {
	const backing = new Map()
	const storage = {
		getItem: key => (backing.has(key) ? backing.get(key) : null),
		setItem: (key, value) => backing.set(key, value),
	}
	const store = createProfileStore({ storage, key: "profiles" })
	const profile = createProfile({ fingerprint: "fp:1", name: "Pad" }, { a: { type: "button", index: 1 } })
	const saved = store.save(profile)
	assert.equal(saved.device.fingerprint, "fp:1")
	assert.deepEqual(store.load("fp:1").overrides.a, { type: "button", index: 1 })
	assert.equal(store.load("missing"), null)
	assert.equal(store.load(""), null)
	assert.equal(store.list().length, 1)
	assert.equal(store.remove("missing"), false)
	assert.equal(store.remove("fp:1"), true)
	assert.deepEqual(store.list(), [])
	assert.throws(() => store.save({ version: 1, device: {}, overrides: {} }), /Invalid profile/)

	backing.set("profiles", "{not json")
	assert.deepEqual(store.list(), [])
	store.save(profile)
	assert.equal(store.load("fp:1").device.fingerprint, "fp:1")

	backing.set(
		"profiles",
		JSON.stringify({
			version: 1,
			profiles: {
				"fp:1": { version: 1, device: { fingerprint: "fp:1" }, overrides: {} },
				bad: { version: 1, device: {}, overrides: {} },
			},
		}),
	)
	assert.equal(store.list().length, 1)
	assert.equal(store.load("bad"), null)
	store.clear()
	assert.equal(store.load("fp:1"), null)
	assert.throws(() => createProfileStore({ storage: {} }), /requires getItem and setItem/)

	const setup = setupPad()
	setup.addGamepad(makeGamepad())
	setup.advance()
	const controller = setup.lux.controllers[0]
	const key = controller.fingerprintKey
	store.save(createProfile({ fingerprint: key, vendor: "045e", product: "028e" }, { a: { type: "button", index: 3 } }))
	assert.equal(store.loadForController(controller).overrides.a.index, 3)
	assert.equal(store.loadForController({}), null)
})

test("applyProfile replaces existing overrides and session getters are isolated", () => {
	const { controller, remap, gamepad, advance } = setupController()
	remap.bindCanonical("a", { type: "button", index: 20 })
	remap.applyProfile({
		version: 1,
		device: { fingerprint: "x" },
		overrides: { b: { type: "button", index: 21 }, a: null },
	})
	assert.deepEqual(remap.getOverrides(), { b: { type: "button", index: 21 }, a: null })
	setButton(gamepad, 20, true)
	advance()
	assert.equal(controller.buttons.a, false)
	setButton(gamepad, 21, true)
	advance()
	assert.equal(controller.buttons.b, true)
	const profile = remap.toProfile()
	assert.equal(profile.overrides.a, null)
	assert.equal(profile.overrides.b.index, 21)
	assert.equal(profile.device.fingerprint, controller.fingerprintKey)
})
