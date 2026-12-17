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
} from "../source/index.js"
import { setupPad, makeGamepad, setButton, setAxis } from "./helpers.js"

function createSessionSetup() {
	const setup = setupPad()
	const gamepad = setup.addGamepad(makeGamepad())
	setup.advance()
	const controller = setup.lux.controllers[0]
	return { ...setup, gamepad, controller, remap: createRemapSession(controller, { pollInterval: 1 }) }
}

test("bindCanonical overrides live input and reset restores defaults", () => {
	const { controller, remap, gamepad, advance } = createSessionSetup()
	remap.bindCanonical("a", { type: "button", index: 20 })
	assert.equal(controller.mappingSource, "user")
	setButton(gamepad, 20, true)
	advance()
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.mapping.a.index, 20)
	setButton(gamepad, 20, false)
	remap.resetCanonical("a")
	assert.equal(controller.mappingSource, "standard")
	advance()
	assert.equal(controller.buttons.a, false)
	remap.unbindCanonical("a")
	setButton(gamepad, 0, true)
	advance()
	assert.equal(controller.buttons.a, false)
	remap.resetAll()
	assert.equal(controller.mappingSource, "standard")
	advance()
	assert.equal(controller.buttons.a, true)
})

test("conflicts can replace, error, or swap", () => {
	const { controller, remap, gamepad, advance } = createSessionSetup()
	assert.throws(() => remap.bindCanonical("a", { type: "button", index: 1 }, { onConflict: "error" }), /conflicts/i)
	const replaced = remap.bindCanonical("a", { type: "button", index: 1 })
	assert.deepEqual(replaced.conflicts, ["b"])
	setButton(gamepad, 1, true)
	advance()
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.buttons.b, false)
	// swap moves x's old binding onto the conflicting input
	const swapped = remap.bindCanonical("x", { type: "button", index: 1 }, { onConflict: "swap" })
	assert.ok(swapped.conflicts.includes("a"))
	advance()
	assert.equal(controller.buttons.x, true)
	assert.equal(controller.buttons.a, false)
	assert.equal(controller.buttons.b, false)
	setButton(gamepad, 2, true)
	advance()
	assert.equal(controller.buttons.a, true)
})

test("captureNext detects buttons and axes from raw snapshots", async () => {
	const { gamepad, remap, advance } = createSessionSetup()
	const buttonCapture = remap.captureNext({ timeout: 1000 })
	setTimeout(() => {
		setButton(gamepad, 7, true)
	}, 5)
	const buttonBinding = await buttonCapture
	assert.deepEqual(buttonBinding, { type: "button", index: 7 })

	const axisCapture = remap.captureNext({ timeout: 1000, threshold: 0.5 })
	setTimeout(() => {
		setAxis(gamepad, 2, 0.9)
	}, 5)
	const axisBinding = await axisCapture
	assert.deepEqual(axisBinding, { type: "axis", index: 2, sign: 1 })

	setAxis(gamepad, 2, 0)
	advance()
	const negativeAxisCapture = remap.captureNext({ timeout: 1000, threshold: 0.5 })
	setTimeout(() => {
		setAxis(gamepad, 2, -0.8)
	}, 5)
	const negativeBinding = await negativeAxisCapture
	assert.deepEqual(negativeBinding, { type: "axis", index: 2, sign: -1 })
})

test("capture timeout rejects with TimeoutError", async () => {
	const { remap } = createSessionSetup()
	await assert.rejects(remap.captureNext({ timeout: 15 }), error => {
		assert.equal(error.name, "TimeoutError")
		return true
	})
})

test("captureAndBind normalizes bindings by canonical input kind", async () => {
	const { controller, remap, gamepad, advance } = createSessionSetup()
	const triggerCapture = remap.captureAndBind("lt", { timeout: 1000 })
	setTimeout(() => setAxis(gamepad, 3, 1), 5)
	const bound = await triggerCapture
	assert.equal(bound.binding.type, "axis")
	assert.equal(bound.binding.mode, "trigger")
	assert.equal(controller.triggers.lt, 1)
	advance()
	assert.equal(controller.triggers.lt, 1)

	setAxis(gamepad, 3, 0)
	advance()
	const dpadCapture = remap.captureAndBind("dpadRight", { timeout: 1000 })
	setTimeout(() => setAxis(gamepad, 4, -0.9), 5)
	const dpadBound = await dpadCapture
	assert.deepEqual(dpadBound.binding, { type: "axis", index: 4, sign: -1, threshold: 0.5 })
	assert.equal(controller.buttons.dpadRight, true)
})

test("wizard walks targets and can skip timeouts", async () => {
	const { gamepad, remap } = createSessionSetup()
	setTimeout(() => setButton(gamepad, 4, true), 5)
	const results = await remap.runRemapWizard(["lb", "rb"], { timeout: 20, skipOnTimeout: true, pollInterval: 1 })
	assert.equal(results.length, 2)
	assert.equal(results[0].input, "lb")
	assert.equal(results[1].skipped, true)
})

test("profiles serialize, validate, apply and persist", () => {
	const { controller, remap } = createSessionSetup()
	remap.bindCanonical("a", { type: "button", index: 7 })
	const profile = remap.toProfile()
	assert.equal(profile.device.vendor, "045e")
	assert.equal(profile.device.product, "028e")
	const parsed = parseProfile(serializeProfile(profile))
	assert.deepEqual(parsed.overrides.a, { type: "button", index: 7 })
	assert.ok(parsed.device.fingerprint.length > 0)
	assert.deepEqual(profileErrors(parsed), [])
	assert.ok(profileErrors({ version: 99, device: {}, overrides: {} }).length > 0)
	assert.throws(() => parseProfile("{not json"), /Invalid profile JSON/)
	assert.throws(() => parseProfile({ version: 1, device: { fingerprint: "x" }, overrides: { nope: { type: "button", index: 0 } } }), /Unknown canonical input/)

	applyProfile(controller, {
		version: 1,
		device: { fingerprint: "x" },
		overrides: { a: { type: "button", index: 9 } },
	})
	assert.equal(controller.mappingSource, "user")

	const backing = new Map()
	const storage = {
		getItem: key => (backing.has(key) ? backing.get(key) : null),
		setItem: (key, value) => backing.set(key, value),
	}
	const store = createProfileStore({ storage, key: "test-profiles" })
	const saved = store.save(profile)
	assert.equal(store.load(profile.device.fingerprint).version, 1)
	assert.equal(store.list().length, 1)
	assert.equal(store.load("missing"), null)
	assert.equal(store.remove(saved.device.fingerprint), true)
	assert.equal(store.list().length, 0)
	store.clear()
	assert.equal(backing.get("test-profiles"), JSON.stringify({ version: 1, profiles: {} }))
})

test("profiles work for controllers without vendor/product ids", () => {
	const setup = setupPad()
	setup.addGamepad(makeGamepad({ id: "Plain Gamepad", mapping: "" }))
	setup.advance()
	const controller = setup.lux.controllers[0]
	const remap = createRemapSession(controller)
	remap.bindCanonical("a", { type: "button", index: 3 })
	const profile = remap.toProfile()
	assert.equal(profile.device.vendor, undefined)
	assert.deepEqual(profileErrors(profile), [])
	assert.deepEqual(parseProfile(serializeProfile(profile)).overrides.a, { type: "button", index: 3 })
})
