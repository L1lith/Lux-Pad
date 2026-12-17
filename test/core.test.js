import test from "node:test"
import assert from "node:assert/strict"
import { inspect } from "node:util"
import { setupPad, makeGamepad, setButton, setAxis } from "./helpers.js"

test("sampling is lazy and cached per sample window", () => {
	const { lux, state, addGamepad } = setupPad()
	assert.equal(state.calls, 0)
	assert.deepEqual(lux.controllers, [])
	assert.equal(state.calls, 1)
	const gamepad = addGamepad(makeGamepad())
	// Same sample window: cached snapshot, no extra getGamepads calls.
	assert.deepEqual(lux.controllers, [])
	assert.equal(state.calls, 1)
	state.time += 20
	const controller = lux.controllers[0]
	assert.ok(controller)
	assert.equal(state.calls, 2)
	for (let i = 0; i < 20; i++) {
		controller.buttons.a
		controller.sticks.left
		controller.type
	}
	assert.equal(state.calls, 2)
	state.time += 200
	assert.equal(state.calls, 2)
	controller.buttons.b
	assert.equal(state.calls, 3)
	assert.equal(gamepad.index, 0)
})

test("standard mapping reads buttons, triggers, sticks and dpad", () => {
	const { lux, addGamepad, advance } = setupPad({ deadzone: 0.1 })
	const gamepad = addGamepad(makeGamepad())
	setButton(gamepad, 0, true)
	setButton(gamepad, 6, true, 0.5)
	setButton(gamepad, 12, true)
	setAxis(gamepad, 0, 0.5)
	setAxis(gamepad, 1, 0)
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.type, "standard gamepad")
	assert.equal(controller.mappingSource, "standard")
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.buttons.b, false)
	assert.equal(controller.triggers.lt, 0.5)
	assert.equal(controller.triggers.rt, 0)
	assert.deepEqual(controller.dPad, { x: 0, y: -1 })
	assert.ok(Math.abs(controller.sticks.left.x - (0.5 - 0.1) / (1 - 0.1)) < 1e-9)
	assert.equal(controller.sticks.left.y, 0)
	// Radial deadzone rescales the remaining range.
	setAxis(gamepad, 0, 0.05)
	setAxis(gamepad, 1, 0.05)
	advance()
	assert.deepEqual(controller.sticks.left, { x: 0, y: 0 })
	setAxis(gamepad, 0, 0.55)
	setAxis(gamepad, 1, 0)
	advance()
	assert.ok(Math.abs(controller.sticks.left.x - 0.5) < 1e-9)
})

test("justPressed and justReleased use sample-to-sample edges", () => {
	const { lux, addGamepad, advance } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.justPressed.a, false)
	assert.equal(controller.justReleased.a, false)
	setButton(gamepad, 0, true)
	advance()
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.justPressed.a, true)
	assert.equal(controller.justReleased.a, false)
	advance()
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.justPressed.a, false)
	setButton(gamepad, 0, false)
	advance()
	assert.equal(controller.buttons.a, false)
	assert.equal(controller.justReleased.a, true)
	assert.equal(controller.justPressed.a, false)
})

test("raw proxy exposes fresh snapshot values", () => {
	const { lux, addGamepad, advance } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	advance()
	const controller = lux.controllers[0]
	setButton(gamepad, 4, true)
	setAxis(gamepad, 2, -0.75)
	advance()
	assert.equal(controller.raw.buttons[4].pressed, true)
	assert.equal(controller.raw.axes[2], -0.75)
	assert.equal(controller.raw.index, 0)
})

test("xbox 360 and Mayflash Wii built-ins resolve and expose features", () => {
	const { lux, addGamepad, advance } = setupPad()
	const xbox = addGamepad(
		makeGamepad({ index: 0, id: "Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e Product: 028e)" }),
	)
	const wii = addGamepad(makeGamepad({ index: 1, id: "Mayflash Wiimote", mapping: "", buttonCount: 14, axisCount: 8 }))
	setButton(wii, 2, true)
	setButton(wii, 6, true)
	setAxis(wii, 0, 0.5)
	setAxis(wii, 2, 0.5)
	setAxis(wii, 5, 0.2)
	advance()
	const controllers = lux.controllers
	const xboxController = controllers[0]
	const wiiController = controllers[1]
	assert.equal(xboxController.type, "xbox 360")
	assert.equal(xboxController.mappingSource, "standard")
	assert.equal(wiiController.type, "wii remote")
	assert.equal(wiiController.mappingSource, "builtin")
	assert.equal(wiiController.buttons.a, true)
	assert.equal(wiiController.buttons["1"], false)
	assert.equal(wiiController.nunchuck.Z, true)
	assert.deepEqual(wiiController.nunchuck.stick, { x: 0.5, y: 0 })
	assert.deepEqual(wiiController.aim, { x: 0.5, y: 0.2, aiming: true })
	assert.equal(xbox.connected, true)
	assert.equal(wiiController.playerNumber, "unknown")
})

test("haptics reports support, plays effects and stops", async () => {
	const { lux, addGamepad, advance } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	const calls = []
	let resetCalled = false
	gamepad.vibrationActuator = {
		effects: ["dual-rumble"],
		async playEffect(type, params) {
			calls.push({ type, params })
			return true
		},
		async reset() {
			resetCalled = true
		},
	}
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.haptics.supported, true)
	assert.deepEqual(controller.haptics.effects, ["dual-rumble"])
	assert.equal(
		await controller.rumble({ duration: 150, strongMagnitude: 0.8, weakMagnitude: 0.4 }),
		true,
	)
	assert.equal(calls.length, 1)
	assert.equal(calls[0].type, "dual-rumble")
	assert.equal(calls[0].params.duration, 150)
	assert.equal(calls[0].params.strongMagnitude, 0.8)
	assert.equal(calls[0].params.weakMagnitude, 0.4)
	assert.equal(await controller.haptics.play("trigger-rumble", {}), false)
	assert.equal(await controller.haptics.stop(), true)
	assert.equal(resetCalled, true)
})

test("controllers without a vibration actuator report unsupported haptics", async () => {
	const { lux, addGamepad, advance } = setupPad()
	addGamepad(makeGamepad())
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.haptics.supported, false)
	assert.deepEqual(controller.haptics.effects, [])
	assert.equal(await controller.rumble({ duration: 100 }), false)
	assert.equal(await controller.haptics.stop(), false)
})

test("controller exposes plain snapshots for console and JSON logging", () => {
	const { lux, addGamepad, advance } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	setButton(gamepad, 0, true)
	setButton(gamepad, 6, true, 0.5)
	setAxis(gamepad, 0, 0.5)
	advance()
	const controller = lux.controllers[0]
	const snapshot = controller.toJSON()
	assert.equal(snapshot.type, "standard gamepad")
	assert.equal(snapshot.buttons.a, true)
	assert.equal(snapshot.triggers.lt, 0.5)
	assert.ok(snapshot.sticks.left.x > 0)
	assert.equal(controller.buttons.toJSON().a, true)
	assert.equal(controller.triggers.toJSON().lt, 0.5)
	assert.ok(controller.sticks.toJSON().left.x > 0)
	const serialized = JSON.parse(JSON.stringify(controller))
	assert.equal(serialized.type, "standard gamepad")
	assert.equal(serialized.buttons.a, true)
	assert.equal(serialized.triggers.lt, 0.5)
	assert.ok(Object.keys(controller).includes("type"))
	assert.ok(Object.keys(controller).includes("buttons"))
	const description = inspect(controller, { depth: 2 })
	assert.match(description, /type:/)
	assert.match(description, /buttons:/)
	assert.doesNotMatch(description, /^\s*Proxy/)
})

test("unknown controller falls back to raw access", () => {
	const { lux, addGamepad, advance } = setupPad()
	addGamepad(makeGamepad({ id: "Mystery Box", mapping: "", axisCount: 2 }))
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.type, "unknown")
	assert.equal(controller.mappingSource, "fallback")
	assert.equal(controller.buttons.a, false)
	assert.equal(controller.raw.id, "Mystery Box")
})

test("waitForController resolves on connect, timeout, and abort", async () => {
	const { lux, addGamepad, advance } = setupPad()
	advance()
	lux.controllers
	const waitPromise = lux.waitForController({ type: "standard gamepad" }, { timeout: 1000 })
	addGamepad(makeGamepad())
	lux.refresh()
	const found = await waitPromise
	assert.equal(found.type, "standard gamepad")

	const timeoutPromise = lux.waitForController({ type: "xbox 360" }, { timeout: 20 })
	await assert.rejects(timeoutPromise, error => {
		assert.ok(error instanceof Error)
		assert.equal(error.name, "TimeoutError")
		assert.match(error.message, /Timed out after 0\.02 seconds/)
		return true
	})

	const abortController = new AbortController()
	const abortPromise = lux.waitForController({ type: "missing" }, { signal: abortController.signal, timeout: 0 })
	abortController.abort()
	await assert.rejects(abortPromise, error => error.name === "AbortError")
})

test("connect and disconnect events and destroy cleanup", () => {
	const { lux, addGamepad, removeGamepad, window } = setupPad()
	const connected = []
	const disconnected = []
	lux.on("controller", controller => connected.push(controller.id))
	lux.on("controllerDisconnected", controller => disconnected.push(controller.id))
	lux.refresh()
	const gamepad = addGamepad(makeGamepad())
	lux.refresh()
	assert.deepEqual(connected, [gamepad.id])
	assert.equal(lux.controllers.length, 1)
	removeGamepad(0)
	lux.refresh()
	assert.deepEqual(disconnected, [gamepad.id])
	assert.equal(lux.controllers.length, 0)
	lux.destroy()
	assert.equal(lux.destroyed, true)
	assert.equal(window.listeners.get("gamepadconnected").length, 0)
})

test("subscribe runs a frame loop only while subscribed", async () => {
	let frames = []
	const rafQueue = []
	const { lux, addGamepad } = setupPad({
		requestAnimationFrame: callback => {
			rafQueue.push(callback)
			return rafQueue.length
		},
		cancelAnimationFrame: () => {},
	})
	addGamepad(makeGamepad())
	const unsubscribe = lux.subscribe(controllers => frames.push(controllers.length))
	assert.equal(rafQueue.length, 1)
	rafQueue.shift()()
	assert.deepEqual(frames, [1])
	assert.equal(rafQueue.length, 1)
	unsubscribe()
	rafQueue.shift()()
	assert.equal(rafQueue.length, 0)
})
