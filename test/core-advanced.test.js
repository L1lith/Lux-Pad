import test from "node:test"
import assert from "node:assert/strict"
import { createLuxPad } from "../source/index.js"
import { setupPad, makeGamepad, setButton, setAxis, createMockWindow } from "./helpers.js"

test("createLuxPad validates options, definitions and navigator support", () => {
	const navigator = { getGamepads: () => [] }
	assert.throws(() => createLuxPad({ navigator: {} }), /does not support the Gamepad API/)
	assert.throws(() => createLuxPad({ navigator, deadzone: -0.1 }), /Deadzone/)
	assert.throws(() => createLuxPad({ navigator, deadzone: 1 }), /Deadzone/)
	assert.throws(() => createLuxPad({ navigator, definitions: "nope" }), /Definitions must be an array/)
	assert.throws(() => createLuxPad({ navigator, definitions: [{ type: "missing match" }] }), /match/)
	assert.throws(
		() => createLuxPad({ navigator, definitions: [{ match: /x/ }] }),
		/type must be a non-empty string/,
	)
})

test("sampling window, sampleInterval 0, refresh and shared controller samples", () => {
	const { lux, state, addGamepad, advance } = setupPad({ sampleInterval: 50 })
	addGamepad(makeGamepad({ index: 0 }))
	addGamepad(makeGamepad({ index: 1, id: "Second (STANDARD GAMEPAD)" }))
	assert.equal(state.calls, 0)
	const controllers = lux.controllers
	assert.equal(controllers.length, 2)
	assert.equal(state.calls, 1)
	advance(40)
	controllers[0].buttons.a
	assert.equal(state.calls, 1)
	advance(20)
	controllers[0].buttons.a
	controllers[1].buttons.b
	assert.equal(state.calls, 2)
	lux.refresh()
	assert.equal(state.calls, 3)
	lux.destroy()
	lux.refresh()
	assert.equal(state.calls, 3)

	const zero = setupPad({ sampleInterval: 0 })
	zero.addGamepad(makeGamepad())
	const zeroController = zero.lux.controllers[0]
	const callsAfterFirst = zero.state.calls
	zeroController.buttons.a
	assert.ok(zero.state.calls > callsAfterFirst)
})

test("custom definitions, extra buttons, features and regex lastIndex handling", () => {
	const { lux, addGamepad, advance } = setupPad({
		definitions: [
			{
				type: "mystery",
				match: /Mystery/g,
				mapping: {
					a: { type: "button", index: 0 },
					leftStickX: { type: "axis", index: 0 },
				},
				extraButtons: { turbo: 2 },
				details: { manufacturer: "Acme" },
				features: ({ sample, getRaw }) => ({
					get customAxis() {
						sample()
						return getRaw()?.axes?.[1] ?? 0
					},
				}),
			},
			{
				type: "string match",
				match: "Special Device",
				mapping: { b: { type: "button", index: 1 } },
			},
		],
	})
	const first = addGamepad(makeGamepad({ index: 0, id: "Mystery Controller", mapping: "", buttonCount: 4, axisCount: 2 }))
	const second = addGamepad(
		makeGamepad({ index: 1, id: "Mystery Controller II", mapping: "", buttonCount: 4, axisCount: 2 }),
	)
	setButton(first, 0, true)
	setButton(first, 2, true)
	setAxis(first, 0, 0.5)
	setAxis(first, 1, 0.25)
	advance()
	const controllers = lux.controllers
	assert.equal(controllers[0].type, "mystery")
	assert.equal(controllers[1].type, "mystery")
	assert.equal(controllers[0].mappingSource, "builtin")
	assert.equal(controllers[0].buttons.a, true)
	assert.equal(controllers[0].buttons.turbo, true)
	assert.equal(controllers[0].customAxis, 0.25)
	assert.equal(controllers[0].details.manufacturer, "Acme")
	assert.equal(controllers[0].toJSON().buttons.turbo, true)
	assert.equal(controllers[1].buttons.a, false)
	assert.equal(second.index, 1)

	const stringMatch = addGamepad(
		makeGamepad({ index: 2, id: "Special Device", mapping: "", buttonCount: 4, axisCount: 1 }),
	)
	setButton(stringMatch, 1, true)
	advance()
	const third = lux.findController({ type: "string match" })
	assert.ok(third)
	assert.equal(third.buttons.b, true)
})

test("setDatabase re-resolves existing controllers", () => {
	const text =
		"030000004c050000c405000000000000,PS4 Controller,a:b1,b:b2,leftx:a0,lefttrigger:a3,platform:Windows,"
	const { lux, addGamepad, advance } = setupPad({ database: null })
	const gamepad = addGamepad(
		makeGamepad({
			id: "Wireless Controller (Vendor: 054c Product: 05c4)",
			mapping: "",
			buttonCount: 8,
			axisCount: 4,
		}),
	)
	setButton(gamepad, 1, true)
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.mappingSource, "fallback")
	assert.equal(controller.buttons.a, false)
	lux.setDatabase(text)
	assert.equal(controller.mappingSource, "sdl-guid")
	assert.equal(controller.type, "PS4 Controller")
	assert.equal(controller.buttons.a, true)
})

test("event listeners can be added, removed, deduplicated and tolerate errors", () => {
	const { lux, addGamepad, removeGamepad } = setupPad()
	const events = []
	const callback = controller => events.push(controller.id)
	const unsubscribe = lux.onController(callback)
	lux.onController(callback) // duplicate ignored
	lux.onGamepad(controller => events.push("gamepad:" + controller.id))
	lux.on("controllerDisconnected", controller => events.push("off:" + controller.id))
	lux.refresh()
	const gamepad = addGamepad(makeGamepad())
	lux.refresh()
	assert.deepEqual(events, [gamepad.id, "gamepad:" + gamepad.id])
	unsubscribe()
	lux.off("controller", callback)
	removeGamepad(0)
	lux.refresh()
	assert.ok(events.includes("off:" + gamepad.id))
	assert.throws(() => lux.on("bogus", () => {}), /Invalid Event Name/)
	assert.throws(() => lux.on("controller", "nope"), /Callback must be a function/)
	assert.throws(() => lux.removeEventListener("bogus", () => {}), /Invalid Event Name/)
	assert.throws(() => lux.removeEventListener("controller", "nope"), /Callback must be a function/)

	const originalError = console.error
	const errors = []
	console.error = (...args) => errors.push(args)
	try {
		const order = []
		lux.on("controller", () => {
			throw new Error("listener boom")
		})
		lux.on("controller", controller => order.push(controller.id))
		const next = makeGamepad({ index: 1, id: "Another" })
		addGamepad(next)
		lux.refresh()
		assert.deepEqual(order, [next.id])
		assert.equal(errors.length, 1)
	} finally {
		console.error = originalError
	}
})

test("window gamepad events trigger connection lifecycle", async () => {
	const { lux, window, state, addGamepad } = setupPad()
	const connected = []
	const disconnected = []
	lux.on("connect", controller => connected.push(controller.id))
	lux.on("disconnect", controller => disconnected.push(controller.id))
	const gamepad = makeGamepad()
	addGamepad(gamepad)
	window.dispatch("gamepadconnected", { gamepad })
	await Promise.resolve()
	assert.deepEqual(connected, [gamepad.id])
	delete state.gamepads[0]
	window.dispatch("gamepaddisconnected", { gamepad })
	await Promise.resolve()
	assert.deepEqual(disconnected, [gamepad.id])
})

test("polling disconnects a gamepad still listed with connected: false", () => {
	const { lux, addGamepad } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	const other = addGamepad(makeGamepad({ index: 2, id: "Other" }))
	delete other.connected
	setButton(gamepad, 0, true)
	setAxis(gamepad, 0, 1)
	const [controller, second] = lux.controllers
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.sticks.left.x, 1)

	const disconnected = []
	lux.on("disconnect", pad => disconnected.push(pad.index))
	gamepad.connected = false
	lux.refresh()
	assert.deepEqual(lux.controllers.map(pad => pad.index), [2])
	assert.equal(lux.controllers[0], second)
	assert.equal(controller.connected, false)
	assert.equal(controller.buttons.a, false)
	assert.equal(controller.sticks.left.x, 0)
	lux.refresh()
	assert.deepEqual(disconnected, [0])

	addGamepad(makeGamepad())
	lux.refresh()
	const replacement = lux.findController({ index: 0 })
	assert.notEqual(replacement, controller)
	assert.equal(replacement.buttons.a, false)
})

test("controller replacement on the same slot emits disconnect and connect", () => {
	const { lux, addGamepad, advance } = setupPad()
	const events = []
	lux.on("disconnect", controller => events.push("disconnect:" + controller.id))
	lux.on("connect", controller => events.push("connect:" + controller.id))
	addGamepad(makeGamepad({ index: 0, id: "First" }))
	advance()
	const first = lux.controllers[0]
	assert.equal(first.id, "First")
	addGamepad(makeGamepad({ index: 0, id: "Second" }))
	advance()
	const second = lux.controllers[0]
	assert.equal(second.id, "Second")
	assert.equal(first.connected, false)
	assert.equal(first.buttons.a, false)
	assert.ok(events.includes("disconnect:First"))
	assert.ok(events.includes("connect:Second"))
})

test("find helpers, deep matching, null search and invalid queries", () => {
	const { lux, addGamepad, advance } = setupPad()
	addGamepad(
		makeGamepad({
			index: 0,
			id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)",
		}),
	)
	addGamepad(makeGamepad({ index: 1, id: "Second" }))
	advance()
	assert.equal(lux.findController().id, "Xbox 360 Controller (XInput STANDARD GAMEPAD)")
	assert.equal(lux.findControllers().length, 2)
	assert.equal(
		lux.findController({ details: { name: "Xbox 360 Controller", manufacturer: "Microsoft" } }).type,
		"xbox 360",
	)
	assert.equal(lux.findController({ type: "missing" }), null)
	assert.throws(() => lux.findControllers("bad"), /Search must be an object or null/)
	assert.throws(() => lux.findControllers([]), /Search must be an object or null/)
})

test("waitForController ignores non-matching connections and handles abort before resolution", async () => {
	const { lux, addGamepad, advance } = setupPad()
	advance()
	lux.controllers
	const waiting = lux.waitForController({ type: "xbox 360" }, { timeout: 1000 })
	addGamepad(makeGamepad({ index: 0, id: "Plain", mapping: "" }))
	lux.refresh()
	addGamepad(makeGamepad({ index: 1, id: "Xbox 360 Controller", mapping: "" }))
	lux.refresh()
	const found = await waiting
	assert.equal(found.type, "xbox 360")

	const aborted = new AbortController()
	aborted.abort()
	await assert.rejects(lux.waitForController({ type: "missing" }, { signal: aborted.signal }), {
		name: "AbortError",
	})
})

test("destroy stops controllers and subscriptions", () => {
	const rafCallbacks = []
	let cancelled = 0
	const { lux, addGamepad, advance } = setupPad({
		requestAnimationFrame: callback => {
			rafCallbacks.push(callback)
			return rafCallbacks.length
		},
		cancelAnimationFrame: () => {
			cancelled++
		},
	})
	addGamepad(makeGamepad())
	advance()
	const controller = lux.controllers[0]
	const values = []
	const unsub1 = lux.subscribe(controllers => values.push("a:" + controllers.length))
	const unsub2 = lux.subscribe(controllers => values.push("b:" + controllers.length))
	assert.equal(rafCallbacks.length, 1)
	rafCallbacks.shift()()
	assert.deepEqual(values, ["a:1", "b:1"])
	unsub1()
	rafCallbacks.shift()()
	assert.equal(cancelled, 0)
	unsub2()
	assert.equal(cancelled, 1)
	lux.destroy()
	assert.equal(lux.controllers.length, 0)
	assert.equal(controller.connected, false)
	assert.equal(controller.buttons.a, false)
	assert.equal(lux.destroyed, true)
})

test("subscribe catches callback errors and supports fallback intervals", async () => {
	const originalError = console.error
	const errors = []
	console.error = (...args) => errors.push(args)
	try {
		const { lux, addGamepad } = setupPad({ sampleInterval: 1 })
		addGamepad(makeGamepad())
		const unsubscribe = lux.subscribe(() => {
			throw new Error("frame error")
		})
		await new Promise(resolve => setTimeout(resolve, 30))
		unsubscribe()
		assert.ok(errors.length >= 1)
	} finally {
		console.error = originalError
	}
})

test("Wii Remote built-in features: player numbers, nunchuk, aim and extra buttons", () => {
	const { lux, addGamepad, advance } = setupPad()
	const remotes = []
	for (let index = 0; index < 4; index++) {
		remotes.push(
			addGamepad(
				makeGamepad({
					index,
					id: "Mayflash Wiimote",
					mapping: "",
					buttonCount: 14,
					axisCount: 8,
				}),
			),
		)
	}
	setButton(remotes[0], 0, true)
	setButton(remotes[0], 6, true)
	setButton(remotes[0], 7, true)
	setAxis(remotes[0], 0, 0.5)
	setAxis(remotes[0], 1, 0.05)
	setAxis(remotes[0], 2, 0.005)
	setAxis(remotes[0], 5, 0.005)
	advance()
	const controllers = lux.controllers
	assert.equal(controllers.length, 4)
	assert.deepEqual(
		controllers.map(controller => controller.playerNumber),
		[4, 3, 2, 1],
	)
	const wii = controllers[0]
	assert.equal(wii.type, "wii remote")
	assert.equal(wii.buttons["1"], true)
	assert.equal(wii.buttons["2"], false)
	assert.equal(wii.buttons.Home, false)
	assert.equal(wii.nunchuck.Z, true)
	assert.equal(wii.nunchuck.C, true)
	assert.deepEqual(wii.nunchuck.stick, { x: 0.5, y: 0 })
	assert.deepEqual(wii.aim, { x: 0, y: 0, aiming: false })
	setAxis(remotes[0], 2, 0.5)
	setAxis(remotes[0], 5, 0.2)
	advance()
	assert.deepEqual(wii.aim, { x: 0.5, y: 0.2, aiming: true })
})

test("Fight Pad Pro built-in mapping and legacy hat-axis D-pad", () => {
	const { lux, addGamepad, advance } = setupPad({ deadzone: 0.1 })
	const gamepad = addGamepad(
		makeGamepad({
			index: 0,
			id: "Fight Pad Pro for Nintendo Switch",
			mapping: "",
			buttonCount: 14,
			axisCount: 10,
		}),
	)
	setButton(gamepad, 2, true)
	setButton(gamepad, 11, true)
	setAxis(gamepad, 2, 0.9)
	setAxis(gamepad, 6, -0.9)
	setAxis(gamepad, 9, 0.6)
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.type, "nintendo switch gamecube pro")
	assert.equal(controller.mappingSource, "builtin")
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.buttons.rs, true)
	assert.ok(controller.sticks.right.x > 0)
	assert.ok(controller.sticks.right.y < 0)
	assert.deepEqual(controller.dPad, { x: -1, y: 0 })
	assert.equal(controller.buttons.dpadLeft, true)
})

test("raw proxy exposes arrays, iteration, descriptors and updates", () => {
	const { lux, addGamepad, advance } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	setButton(gamepad, 3, true)
	setAxis(gamepad, 1, -0.5)
	advance()
	const controller = lux.controllers[0]
	const raw = controller.raw
	assert.equal(raw.index, 0)
	assert.equal(raw.buttons.length, 17)
	assert.equal(raw.axes.length, 4)
	assert.equal(raw.buttons[3].pressed, true)
	assert.equal(raw.axes[1], -0.5)
	assert.equal([...raw.buttons].length, 17)
	assert.equal([...raw.axes].length, 4)
	assert.ok(Object.keys(raw.buttons).includes("0"))
	assert.ok("3" in raw.buttons)
	assert.ok("1" in raw.axes)
	assert.equal(raw.toJSON?.(), undefined)
	setButton(gamepad, 4, true)
	advance()
	assert.equal(raw.buttons[4].pressed, true)
	assert.equal(raw.vibrationActuator, null)
})

test("haptics legacy pulse, zero-effect stop and clamping", async () => {
	const { lux, addGamepad, advance } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	const pulseCalls = []
	gamepad.hapticActuators = [
		{
			async pulse(magnitude, duration) {
				pulseCalls.push({ magnitude, duration })
				return true
			},
		},
	]
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.haptics.supported, true)
	assert.deepEqual(controller.haptics.effects, ["dual-rumble"])
	assert.equal(await controller.rumble({ duration: 120, strongMagnitude: 2 }), true)
	assert.deepEqual(pulseCalls, [{ magnitude: 1, duration: 120 }])
	assert.equal(await controller.haptics.play("trigger-rumble", {}), false)
	assert.equal(await controller.haptics.stop(), false)
})

test("haptics falls back to zero playEffect when reset is absent", async () => {
	const { lux, addGamepad, advance } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	const calls = []
	gamepad.vibrationActuator = {
		effects: ["dual-rumble"],
		async playEffect(type, params) {
			calls.push({ type, params })
			return true
		},
	}
	advance()
	const controller = lux.controllers[0]
	assert.equal(await controller.rumble({ duration: -5, strongMagnitude: -3, weakMagnitude: 9 }), true)
	assert.equal(calls[0].params.duration, 0)
	assert.equal(calls[0].params.strongMagnitude, 0)
	assert.equal(calls[0].params.weakMagnitude, 1)
	assert.equal(await controller.haptics.stop(), true)
	assert.equal(calls[1].params.strongMagnitude, 0)
	assert.equal(calls[1].params.weakMagnitude, 0)
})

test("haptics propagates play failures and handles unsupported effect lists", async () => {
	const { lux, addGamepad, advance } = setupPad()
	const gamepad = addGamepad(makeGamepad())
	gamepad.vibrationActuator = {
		effects: [],
		async playEffect() {
			return true
		},
	}
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.haptics.supported, false)
	assert.deepEqual(controller.haptics.effects, [])
	assert.equal(await controller.rumble({}), false)

	const { lux: lux2, addGamepad: add2, advance: advance2 } = setupPad()
	const gamepad2 = add2(makeGamepad())
	gamepad2.vibrationActuator = {
		effects: ["dual-rumble"],
		async playEffect() {
			throw new Error("haptics failed")
		},
	}
	advance2()
	await assert.rejects(lux2.controllers[0].rumble({}), /haptics failed/)
})

test("custom window implementation is usable and destroy removes listeners", () => {
	const mockWindow = createMockWindow()
	const navigator = { getGamepads: () => [] }
	const lux = createLuxPad({ navigator, window: mockWindow })
	assert.equal(mockWindow.listeners.get("gamepadconnected").length, 1)
	lux.destroy()
	assert.equal(mockWindow.listeners.get("gamepadconnected").length, 0)
	assert.equal(mockWindow.listeners.get("gamepaddisconnected").length, 0)
})
