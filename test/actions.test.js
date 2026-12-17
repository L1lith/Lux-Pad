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

test("action mappings combine digital, trigger and stick inputs", () => {
	const { controller, gamepad, advance } = controllerSetup()
	const mapping = createActionMapping({
		jump: ["a", "b"],
		fire: ["lt", "rt"],
		look: "leftStick",
		moveX: "leftStickX",
	})
	const mapped = mapController(controller, mapping)
	setButton(gamepad, 1, true)
	setButton(gamepad, 6, true, 0.4)
	setButton(gamepad, 7, true, 0.8)
	setAxis(gamepad, 0, 0.5)
	advance()
	assert.equal(mapped.actions.jump, true)
	assert.equal(mapped.actions.fire, 0.8)
	assert.ok(Math.abs(mapped.actions.moveX - (0.5 - 0.1) / (1 - 0.1)) < 1e-9)
	assert.ok(mapped.actions.look && typeof mapped.actions.look.x === "number")
	assert.equal(mapped.buttons.a, false)
	assert.equal(mapped.controller, controller)
})

test("action mapping validation and aliases", () => {
	assert.throws(() => createActionMapping(null), /must be an object/)
	assert.throws(() => createActionMapping({}), /at least one action/)
	assert.throws(() => createActionMapping({ jump: "nonexistent" }), /Unknown input/)
	assert.throws(() => createActionMapping({ jump: 5 }), /input name/)
	const mapping = createActionMapping({ jump: "a" })
	const { controller } = controllerSetup()
	const mapped = mapActions(controller, mapping)
	assert.equal(mapped.actions.jump, false)
	assert.ok("jump" in mapped.actions)
	assert.deepEqual(Object.keys(mapped.actions), ["jump"])
})
