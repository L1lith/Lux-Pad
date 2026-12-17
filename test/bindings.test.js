import test from "node:test"
import assert from "node:assert/strict"
import { bindingError, isBinding, normalizeBinding, bindingsConflict, cloneBinding } from "../source/input/bindings.js"
import {
	evalDigital,
	evalAnalog,
	evaluateInput,
	applyRadialDeadzone,
	getStick,
	getDPad,
	readRawButton,
	readRawAxis,
} from "../source/input/evaluate.js"

function raw(buttons = [], axes = []) {
	return {
		buttons: buttons.map(value => {
			if (typeof value === "object") return value
			if (typeof value === "number") return { pressed: value > 0, value }
			return { pressed: !!value, value: value ? 1 : 0 }
		}),
		axes,
	}
}

test("bindingError validates binding shapes and field types", () => {
	assert.equal(bindingError(null), null)
	assert.equal(bindingError(undefined), null)
	assert.match(bindingError("button"), /object or null/)
	assert.match(bindingError([]), /object or null/)
	assert.match(bindingError({ type: "button", index: "0" }), /invalid field types/)
	assert.match(bindingError({ type: "unknown", index: 0 }), /Unknown binding type/)
	assert.match(bindingError({ type: "button", index: -1 }), /non-negative integer/)
	assert.match(bindingError({ type: "button", index: 1.5 }), /non-negative integer/)
	assert.match(bindingError({ type: "axis", index: 0, sign: 2 }), /sign must be 1 or -1/)
	assert.match(bindingError({ type: "axis", index: 0, threshold: 1.5 }), /threshold/)
	assert.match(bindingError({ type: "axis", index: 0, threshold: -0.1 }), /threshold/)
	assert.match(bindingError({ type: "axis", index: 0, min: 0, max: 0 }), /must differ/)
	assert.match(bindingError({ type: "legacyHatAxis", index: 0, direction: {} }), /direction/)
	assert.equal(bindingError({ type: "button", index: 0 }), null)
	assert.equal(bindingError({ type: "axis", index: 2, invert: true, threshold: 0.25, min: -1, max: 1 }), null)
	assert.equal(bindingError({ type: "hat", index: 0, direction: 1 }), null)
	assert.equal(bindingError({ type: "legacyHatAxis", index: 9, direction: "up" }), null)
	assert.equal(isBinding({ type: "button", index: 0 }), true)
	assert.equal(isBinding(null), false)
	assert.equal(isBinding({ type: "nope", index: 0 }), false)
})

test("normalizeBinding converts raw captures for each canonical input kind", () => {
	assert.equal(normalizeBinding(null, "a"), null)
	assert.deepEqual(normalizeBinding({ type: "button", index: 4 }, "a"), { type: "button", index: 4 })
	assert.deepEqual(normalizeBinding({ type: "axis", index: 5, sign: -1 }, "a"), {
		type: "axis",
		index: 5,
		sign: -1,
		threshold: 0.5,
	})
	assert.deepEqual(normalizeBinding({ type: "axis", index: 5, sign: 1, threshold: 0.7 }, "b"), {
		type: "axis",
		index: 5,
		sign: 1,
		threshold: 0.7,
	})
	assert.deepEqual(normalizeBinding({ type: "button", index: 6 }, "lt"), { type: "button", index: 6, analog: true })
	assert.deepEqual(normalizeBinding({ type: "axis", index: 3, sign: -1 }, "lt"), {
		type: "axis",
		index: 3,
		invert: true,
		mode: "trigger",
	})
	assert.deepEqual(normalizeBinding({ type: "axis", index: 3, invert: true, min: -1, max: 1 }, "rt"), {
		type: "axis",
		index: 3,
		invert: true,
		mode: "trigger",
		min: -1,
		max: 1,
	})
	assert.deepEqual(normalizeBinding({ type: "button", index: 2 }, "leftStickX"), {
		type: "button",
		index: 2,
		analog: true,
	})
	assert.deepEqual(normalizeBinding({ type: "axis", index: 2, sign: -1 }, "leftStickX"), {
		type: "axis",
		index: 2,
		invert: true,
	})
	assert.deepEqual(normalizeBinding({ type: "legacyHatAxis", index: 9, direction: "up" }, "dpadUp"), {
		type: "legacyHatAxis",
		index: 9,
		direction: "up",
	})
	assert.deepEqual(normalizeBinding({ type: "hat", index: 0, direction: 2 }, "dpadUp"), {
		type: "hat",
		index: 0,
		direction: 2,
	})
	assert.throws(() => normalizeBinding({ type: "button", index: -1 }, "a"), /non-negative/)
})

test("bindingsConflict handles button, axis direction and hat conflicts", () => {
	const button = index => ({ type: "button", index })
	const axis = (index, sign) => ({ type: "axis", index, ...(sign === undefined ? {} : { sign }) })
	assert.equal(bindingsConflict(button(1), button(1)), true)
	assert.equal(bindingsConflict(button(1), button(2)), false)
	assert.equal(bindingsConflict(button(1), axis(1)), false)
	assert.equal(bindingsConflict(axis(2, 1), axis(2, 1)), true)
	assert.equal(bindingsConflict(axis(2, 1), axis(2, -1)), false)
	assert.equal(bindingsConflict(axis(2, 1), axis(2)), true)
	assert.equal(bindingsConflict(axis(2), axis(3)), false)
	assert.equal(bindingsConflict({ type: "hat", index: 0, direction: 1 }, { type: "hat", index: 0, direction: 2 }), false)
	assert.equal(
		bindingsConflict({ type: "hat", index: 0, direction: 1 }, { type: "hat", index: 0, direction: 1 }),
		true,
	)
	assert.equal(
		bindingsConflict(
			{ type: "legacyHatAxis", index: 9, direction: "up" },
			{ type: "legacyHatAxis", index: 9, direction: "up" },
		),
		true,
	)
	assert.equal(
		bindingsConflict(
			{ type: "legacyHatAxis", index: 9, direction: "up" },
			{ type: "legacyHatAxis", index: 9, direction: "down" },
		),
		false,
	)
	assert.equal(bindingsConflict(null, button(1)), false)
	assert.equal(bindingsConflict(button(1), null), false)
	const original = { type: "axis", index: 2, invert: true }
	const copy = cloneBinding(original)
	assert.deepEqual(copy, original)
	assert.notEqual(copy, original)
	assert.equal(cloneBinding(null), null)
})

test("evalDigital evaluates buttons, axes, inversion, thresholds and legacy hats", () => {
	const state = raw([{ pressed: true, value: 1 }, { pressed: false, value: 0.4 }], [0.8, -0.4, 0.2])
	assert.equal(evalDigital({ type: "button", index: 0 }, state), true)
	assert.equal(evalDigital({ type: "button", index: 1 }, state), false)
	assert.equal(evalDigital({ type: "button", index: 99 }, state), false)
	assert.equal(evalDigital({ type: "axis", index: 0, sign: 1, threshold: 0.5 }, state), true)
	assert.equal(evalDigital({ type: "axis", index: 0, sign: -1, threshold: 0.5 }, state), false)
	assert.equal(evalDigital({ type: "axis", index: 1, sign: -1, threshold: 0.3 }, state), true)
	assert.equal(evalDigital({ type: "axis", index: 1, sign: -1, threshold: 0.3, invert: true }, state), false)
	assert.equal(evalDigital({ type: "axis", index: 2, threshold: 0.5 }, state), false)
	assert.equal(evalDigital({ type: "axis", index: 2, threshold: 0.15 }, state), true)
	assert.equal(evalDigital(null, state), false)
	assert.equal(evalDigital({ type: "hat", index: 0, direction: 1 }, state), false)
	assert.equal(evalDigital({ type: "legacyHatAxis", index: 0, direction: "left" }, raw([], [0.6])), true)
	assert.equal(evalDigital({ type: "legacyHatAxis", index: 0, direction: "down" }, raw([], [0.6])), false)
	assert.equal(evalDigital({ type: "legacyHatAxis", index: 0, direction: "right" }, raw([], [-0.6])), true)
	assert.equal(evalDigital({ type: "legacyHatAxis", index: 0, direction: "up" }, raw([], [0.9])), true)
	assert.equal(evalDigital({ type: "legacyHatAxis", index: 0, direction: "unknown" }, raw([], [0.6])), false)
})

test("evalAnalog normalizes buttons, triggers and stick axes", () => {
	assert.equal(evalAnalog({ type: "button", index: 0 }, raw([0.75]), "trigger"), 0.75)
	assert.equal(evalAnalog({ type: "button", index: 9 }, raw([]), "trigger"), 0)
	assert.equal(evalAnalog({ type: "axis", index: 0 }, raw([], [1]), "trigger"), 1)
	assert.equal(evalAnalog({ type: "axis", index: 0 }, raw([], [0]), "trigger"), 0.5)
	assert.equal(evalAnalog({ type: "axis", index: 0, invert: true }, raw([], [-1]), "trigger"), 1)
	assert.equal(
		evalAnalog({ type: "axis", index: 0, min: 0.25, max: 0.75 }, raw([], [0.5]), "trigger"),
		0.5,
	)
	assert.equal(
		evalAnalog({ type: "axis", index: 0, min: 0.25, max: 0.75 }, raw([], [1]), "trigger"),
		1,
	)
	assert.equal(evalAnalog({ type: "axis", index: 0 }, raw([], [0.4]), "stickAxis"), 0.4)
	assert.equal(evalAnalog({ type: "axis", index: 0 }, raw([], [2]), "stickAxis"), 1)
	assert.equal(evalAnalog({ type: "axis", index: 0, invert: true }, raw([], [0.4]), "stickAxis"), -0.4)
	assert.equal(
		evalAnalog({ type: "axis", index: 0, min: -0.5, max: 0.5 }, raw([], [0.5]), "stickAxis"),
		1,
	)
	assert.equal(evalAnalog({ type: "hat", index: 0 }, raw([], [1]), "stickAxis"), 0)
	assert.equal(evalAnalog(null, raw(), "trigger"), 0)
})

test("evaluateInput dispatches by canonical input kind and handles missing mappings", () => {
	const state = raw([1, 0, 0, 0, 0, 0, { pressed: true, value: 0.5 }], [0.25, 0])
	const mapping = {
		a: { type: "button", index: 0 },
		lt: { type: "button", index: 6, analog: true },
		leftStickX: { type: "axis", index: 0 },
		leftStickY: { type: "axis", index: 1 },
	}
	assert.equal(evaluateInput("a", mapping, state), true)
	assert.equal(evaluateInput("lt", mapping, state), 0.5)
	assert.equal(evaluateInput("leftStickX", mapping, state), 0.25)
	assert.equal(evaluateInput("b", mapping, state), false)
	assert.equal(evaluateInput("rt", mapping, state), 0)
	assert.equal(evaluateInput("unknown", mapping, state), undefined)
	assert.equal(evaluateInput("a", null, state), false)
	assert.equal(evaluateInput("lt", null, state), 0)
	assert.equal(evaluateInput("leftStickX", null, state), 0)
})

test("readRawButton and readRawAxis handle missing and invalid values", () => {
	assert.deepEqual(readRawButton(raw([]), 4), { pressed: false, value: 0 })
	assert.deepEqual(readRawButton(raw([{ pressed: true }]), 0), { pressed: true, value: 1 })
	assert.deepEqual(readRawButton(raw([{ pressed: false, value: NaN }]), 0), { pressed: false, value: 0 })
	assert.equal(readRawAxis(raw([], [0.5, NaN]), 0), 0.5)
	assert.equal(readRawAxis(raw([], [NaN]), 0), 0)
	assert.equal(readRawAxis(raw([]), 4), 0)
})

test("radial deadzone and stick/dpad helpers normalize values", () => {
	assert.deepEqual(applyRadialDeadzone(0.05, 0.05, 0.12), { x: 0, y: 0 })
	assert.deepEqual(applyRadialDeadzone(0.12, 0, 0.12), { x: 0, y: 0 })
	const scaled = applyRadialDeadzone(0.55, 0, 0.12)
	assert.ok(Math.abs(scaled.x - (0.55 - 0.12) / (1 - 0.12)) < 1e-9)
	assert.equal(scaled.y, 0)
	const diagonal = applyRadialDeadzone(0.8, 0.8, 0)
	assert.ok(Math.hypot(diagonal.x, diagonal.y) <= 1 + 1e-9)
	const beyond = applyRadialDeadzone(5, 0, 0)
	assert.equal(beyond.x, 1)
	const negative = applyRadialDeadzone(-0.5, -0.5, 0.1)
	assert.ok(negative.x < 0 && negative.y < 0)
	const highDeadzone = applyRadialDeadzone(1, 0, 5)
	assert.deepEqual(highDeadzone, { x: 1, y: 0 })
	assert.deepEqual(applyRadialDeadzone(0.5, 0, NaN), { x: 0.5, y: 0 })
	const mapping = {
		leftStickX: { type: "axis", index: 0 },
		leftStickY: { type: "axis", index: 1 },
		dpadLeft: { type: "button", index: 0 },
		dpadRight: { type: "button", index: 1 },
		dpadUp: { type: "button", index: 2 },
		dpadDown: { type: "button", index: 3 },
	}
	const state = raw([1, 0, 0, 1], [0.4, 0.4])
	const stick = getStick(mapping, state, "left", 0.1)
	assert.ok(stick.x > 0 && stick.y > 0)
	assert.deepEqual(getStick(mapping, state, "right", 0.1), { x: 0, y: 0 })
	assert.deepEqual(getDPad(mapping, state), { x: -1, y: 1 })
	const cancel = raw([1, 1, 1, 1], [])
	assert.deepEqual(getDPad(mapping, cancel), { x: 0, y: 0 })
})
