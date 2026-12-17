import test from "node:test"
import assert from "node:assert/strict"
import { createActionMapping, mapController, mapActions } from "../source/index.js"
import { setupPad, makeGamepad, setButton, setAxis } from "./helpers.js"

function controllerSetup() {
	const setup = setupPad({ deadzone: 0.1 })
	const gamepad = setup.addGamepad(makeGamepad())
	setup.advance()
	return { ...setup, gamepad, controller: setup.lux.controllers[0] }
}

test("action values preserve single input types and combine multiple inputs", () => {
	const { controller, gamepad, advance } = controllerSetup()
	const mapped = mapController(controller, {
		jump: "a",
		leftTrigger: "lt",
		rightTrigger: "rt",
		look: "leftStick",
		moveX: "leftStickX",
		fire: ["lt", "rt"],
		attack: ["a", "lt"],
		sticks: ["leftStick", "rightStick"],
	})
	setButton(gamepad, 0, true)
	setButton(gamepad, 6, true, 0.4)
	setButton(gamepad, 7, true, 0.85)
	setAxis(gamepad, 0, 0.5)
	advance()
	assert.equal(mapped.actions.jump, true)
	assert.equal(mapped.actions.leftTrigger, 0.4)
	assert.equal(mapped.actions.rightTrigger, 0.85)
	assert.equal(mapped.actions.fire, 0.85)
	assert.equal(mapped.actions.attack, true)
	assert.equal(typeof mapped.actions.look, "object")
	assert.ok(mapped.actions.look.x > 0.4)
	assert.ok(typeof mapped.actions.moveX === "number")
	assert.equal(mapped.actions.sticks, true)
	assert.equal(mapped.actions.missing, undefined)
	assert.equal(mapped.controller, controller)
	assert.equal(mapped.luxController, controller)
	assert.equal(mapActions(controller, createActionMapping({ jump: "a" })).actions.jump, true)
	assert.ok("actions" in mapped)
	assert.ok("type" in mapped)
	assert.ok(Object.keys(mapped).includes("actions"))
})

test("action values return false for inactive mixed inputs", () => {
	const { controller, gamepad, advance } = controllerSetup()
	const mapped = mapController(controller, {
		attack: ["a", "lt"],
		sticks: ["leftStick", "rightStick"],
	})
	setButton(gamepad, 6, true, 0.2)
	advance()
	assert.equal(mapped.actions.attack, false)
	assert.equal(mapped.actions.sticks, false)
})

test("action mapping validation covers malformed definitions and frozen output", () => {
	assert.throws(() => createActionMapping(null), /must be an object/)
	assert.throws(() => createActionMapping([]), /must be an object/)
	assert.throws(() => createActionMapping({}), /at least one action/)
	assert.throws(() => createActionMapping({ "": "a" }), /non-empty/)
	assert.throws(() => createActionMapping({ jump: 5 }), /input name/)
	assert.throws(() => createActionMapping({ jump: [] }), /at least one/)
	assert.throws(() => createActionMapping({ jump: [5] }), /input name/)
	assert.throws(() => createActionMapping({ jump: "unknown" }), /Unknown input/)
	assert.throws(() => mapController(null, { jump: "a" }), /Expected a Lux controller/)
	const mapping = createActionMapping({ jump: "a", fire: ["lt", "rt"], look: "leftStick" })
	assert.equal(Object.isFrozen(mapping), true)
	assert.deepEqual(mapping.jump, ["a"])
	assert.deepEqual(mapping.fire, ["lt", "rt"])
	assert.equal(Object.keys(mapping).length, 3)
})
