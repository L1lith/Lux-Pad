import test from "node:test"
import assert from "node:assert/strict"
import * as custom from "../source/custom.js"
import * as core from "../source/core.js"
import * as full from "../source/index.js"

function fakeEnvironment(gamepad) {
	let time = 0
	const state = { calls: 0 }
	const navigator = {
		platform: "Win32",
		getGamepads() {
			state.calls++
			return [gamepad]
		},
	}
	return {
		state,
		navigator,
		padOptions: {
			navigator,
			window: null,
			now: () => time,
		},
		advance(ms = 20) {
			time += ms
		},
	}
}

function standardGamepad(overrides = {}) {
	return {
		index: 0,
		id: "Test Controller (STANDARD GAMEPAD)",
		mapping: "standard",
		connected: true,
		buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
		axes: [0, 0, 0, 0],
		timestamp: 0,
		...overrides,
	}
}

test("custom entry omits bundled databases and built-in definitions", () => {
	assert.equal(Object.prototype.hasOwnProperty.call(custom, "SDL_DATABASE"), false)
	assert.equal(Object.prototype.hasOwnProperty.call(custom, "SDL_DB_META"), false)
	assert.equal(Object.prototype.hasOwnProperty.call(custom, "BUILTIN_DEFINITIONS"), false)
	for (const name of [
		"createLuxPad",
		"createMappingFreeLuxPad",
		"parseMappingDatabase",
		"parseControllerDefinitions",
		"parseGameControllerDB",
		"generateCompactDatabase",
		"serializeMappingDatabase",
		"createRemapSession",
		"createActionMapping",
		"mapController",
		"profileErrors",
	]) {
		assert.equal(typeof custom[name], "function", `custom.${name} should be a function`)
	}

	assert.equal(Object.prototype.hasOwnProperty.call(core, "SDL_DATABASE"), false)
	assert.equal(Object.prototype.hasOwnProperty.call(core, "BUILTIN_DEFINITIONS"), true)
	assert.equal(Object.prototype.hasOwnProperty.call(full, "SDL_DATABASE"), true)
	assert.equal(Object.prototype.hasOwnProperty.call(full, "BUILTIN_DEFINITIONS"), true)
})

test("custom entry has no active mappings by default", () => {
	const env = fakeEnvironment(standardGamepad())
	const lux = custom.createLuxPad(env.padOptions)
	env.advance()
	const controller = lux.controllers[0]
	assert.equal(controller.type, "unknown")
	assert.equal(controller.mappingSource, "fallback")
	assert.equal(controller.buttons.a, false)

	const aliasLux = custom.createMappingFreeLuxPad(env.padOptions)
	env.advance()
	assert.equal(aliasLux.controllers[0].mappingSource, "fallback")
})

test("custom entry can opt into the standard W3C mapping", () => {
	const env = fakeEnvironment(standardGamepad())
	const lux = custom.createLuxPad({ ...env.padOptions, standardMapping: true })
	env.advance()
	const controller = lux.controllers[0]
	assert.equal(controller.type, "standard gamepad")
	assert.equal(controller.mappingSource, "standard")
	assert.equal(typeof controller.buttons.a, "boolean")

	assert.equal(core.createLuxPad(env.padOptions).controllers.length > 0, true)
	assert.equal(full.createLuxPad(env.padOptions).controllers.length > 0, true)
})

test("custom entry can load custom TXT, JSON databases and definitions", () => {
	const txt =
		"030000004c050000c405000000000000,PS4 Controller,a:b1,b:b2,leftx:a0,lefttrigger:a3,platform:Windows,"
	const compact = custom.parseMappingDatabase(txt)
	const gamepad = {
		index: 0,
		id: "Wireless Controller (Vendor: 054c Product: 05c4)",
		mapping: "",
		connected: true,
		buttons: Array.from({ length: 7 }, () => ({ pressed: false, value: 0 })),
		axes: [0, 0, 0, 0],
		timestamp: 0,
	}
	const env = fakeEnvironment(gamepad)
	gamepad.buttons[1].pressed = true
	gamepad.buttons[1].value = 1
	const lux = custom.createLuxPad({ ...env.padOptions, database: JSON.stringify(compact) })
	env.advance()
	const controller = lux.controllers[0]
	assert.equal(controller.type, "PS4 Controller")
	assert.equal(controller.mappingSource, "sdl-guid")
	assert.equal(controller.buttons.a, true)

	const defs = JSON.stringify({
		definitions: [
			{
				type: "my custom pad",
				match: "My Pad",
				mapping: { a: { type: "button", index: 0 }, b: { type: "button", index: 1 } },
			},
		],
	})
	const customGamepad = {
		index: 0,
		id: "My Pad",
		mapping: "",
		connected: true,
		buttons: Array.from({ length: 4 }, () => ({ pressed: false, value: 0 })),
		axes: [0, 0],
		timestamp: 0,
	}
	customGamepad.buttons[1].pressed = true
	customGamepad.buttons[1].value = 1
	const env2 = fakeEnvironment(customGamepad)
	const lux2 = custom.createLuxPad({ ...env2.padOptions, definitions: defs })
	env2.advance()
	const customController = lux2.controllers[0]
	assert.equal(customController.type, "my custom pad")
	assert.equal(customController.mappingSource, "builtin")
	assert.equal(customController.buttons.b, true)
})

test("custom entry does not include built-in controller definitions, while core does", () => {
	const xbox = {
		index: 0,
		id: "Xbox 360 Controller",
		mapping: "",
		connected: true,
		buttons: Array.from({ length: 11 }, () => ({ pressed: false, value: 0 })),
		axes: [0, 0, 0, 0],
		timestamp: 0,
	}
	const customEnv = fakeEnvironment(xbox)
	const customLux = custom.createLuxPad(customEnv.padOptions)
	customEnv.advance()
	assert.equal(customLux.controllers[0].type, "unknown")
	assert.equal(customLux.controllers[0].mappingSource, "fallback")

	const coreEnv = fakeEnvironment(xbox)
	const coreLux = core.createLuxPad(coreEnv.padOptions)
	coreEnv.advance()
	assert.equal(coreLux.controllers[0].type, "xbox 360")
	assert.equal(coreLux.controllers[0].mappingSource, "builtin")
})

test("custom entry keeps action mapping, remapping and profiles working", () => {
	const gamepad = standardGamepad({ id: "My Pad" })
	const env = fakeEnvironment(gamepad)
	const lux = custom.createLuxPad({
		...env.padOptions,
		standardMapping: true,
	})
	env.advance()
	const controller = lux.controllers[0]
	const mapped = custom.mapController(controller, custom.createActionMapping({ jump: "a" }))
	gamepad.buttons[0].pressed = true
	gamepad.buttons[0].value = 1
	env.advance()
	assert.equal(mapped.actions.jump, true)

	const remap = custom.createRemapSession(controller, { pollInterval: 1 })
	remap.bindCanonical("b", { type: "button", index: 3 })
	const profile = remap.toProfile()
	assert.equal(profile.overrides.b.index, 3)
	assert.deepEqual(custom.parseProfile(custom.serializeProfile(profile)).overrides.b, {
		type: "button",
		index: 3,
	})
})
