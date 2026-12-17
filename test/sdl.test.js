import test from "node:test"
import assert from "node:assert/strict"
import {
	SDL_DATABASE,
	SDL_DB_META,
	generateCompactDatabase,
	parseGameControllerDB,
	parseMappingString,
	parseSDLToken,
	createFingerprint,
	parseGamepadId,
	resolveSdlMapping,
} from "../source/index.js"
import { setupPad, makeGamepad, setButton, setAxis } from "./helpers.js"

test("parseSDLToken handles buttons, axes, half axes, inversion and hats", () => {
	assert.deepEqual(parseSDLToken("b12").binding, { type: "button", index: 12 })
	assert.deepEqual(parseSDLToken("a3").binding, { type: "axis", index: 3 })
	assert.deepEqual(parseSDLToken("a3~").binding, { type: "axis", index: 3, invert: true })
	assert.deepEqual(parseSDLToken("+a2").binding, { type: "axis", index: 2, sign: 1, threshold: 0.5 })
	assert.deepEqual(parseSDLToken("-a0").binding, { type: "axis", index: 0, sign: -1, threshold: 0.5 })
	const hat = parseSDLToken("h0.1")
	assert.deepEqual(hat.binding, { type: "hat", index: 0, direction: 1 })
	assert.ok(hat.unsupported)
	assert.ok(parseSDLToken("nonsense").error)
})

test("parseMappingString converts SDL fields to canonical bindings", () => {
	const parsed = parseMappingString(
		"a:b0,b:b1,leftshoulder:b4,leftx:a0,lefty:a1~,lefttrigger:a2,dpup:+a3,dpleft:-a0,dpright:h0.2",
	)
	assert.deepEqual(parsed.mapping.a, { type: "button", index: 0 })
	assert.deepEqual(parsed.mapping.lb, { type: "button", index: 4 })
	assert.deepEqual(parsed.mapping.leftStickX, { type: "axis", index: 0 })
	assert.deepEqual(parsed.mapping.leftStickY, { type: "axis", index: 1, invert: true })
	assert.deepEqual(parsed.mapping.lt, { type: "axis", index: 2, mode: "trigger" })
	assert.deepEqual(parsed.mapping.dpadUp, { type: "axis", index: 3, sign: 1, threshold: 0.5 })
	assert.deepEqual(parsed.mapping.dpadLeft, { type: "axis", index: 0, sign: -1, threshold: 0.5 })
	assert.equal(parsed.mapping.dpadRight.type, "hat")
	assert.equal(parsed.unresolved.length, 1)
	assert.equal(parsed.unresolved[0].input, "dpadRight")
})

test("parseGameControllerDB and compact generation preserve rows", () => {
	const text = [
		"# comment",
		"",
		"030000004c050000c405000000010000,PS4 Controller,a:b0,b:b1,leftx:a0,platform:Windows,",
		"030000004c050000c405000000010000,PS4 Controller,a:b0,b:b1,leftx:a0,platform:Mac OS X,",
		"030000004c050000c405000000010000,PS4 Controller,a:b0,b:b1,leftx:a0,platform:Linux,",
		"not-a-guid,Broken,a:b0,",
	].join("\n")
	const entries = parseGameControllerDB(text)
	assert.equal(entries.length, 3)
	assert.equal(entries[0].platform, "Windows")
	assert.equal(entries[0].mapString, "a:b0,b:b1,leftx:a0")
	const compact = generateCompactDatabase(text, { test: true })
	assert.equal(compact.rows.length, 3)
	assert.equal(compact.maps.length, 1)
	assert.deepEqual(compact.platforms, ["Windows", "Mac OS X", "Linux"])
	assert.equal(compact.meta.test, true)
})

test("bundled SDL database is populated and can resolve a PS4 by vendor/product", () => {
	assert.ok(SDL_DB_META.rows > 2000)
	assert.ok(SDL_DATABASE.rows.length > 2000)
	const fingerprint = parseGamepadId("Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 05c4)")
	assert.equal(fingerprint.vendor, "054c")
	assert.equal(fingerprint.product, "05c4")
	assert.equal(fingerprint.name, "Wireless Controller")
	const resolved = resolveSdlMapping(SDL_DATABASE, fingerprint, "Windows")
	assert.ok(resolved)
	assert.equal(resolved.source, "sdl-guid")
	assert.equal(resolved.details.platform, "Windows")
	assert.equal(resolved.mapping.a.type, "button")
	assert.equal(resolved.mapping.leftStickX.type, "axis")
})

test("parseGamepadId understands Chromium, Firefox and plain ids", () => {
	const chromium = parseGamepadId("Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e Product: 028e)")
	assert.equal(chromium.vendor, "045e")
	assert.equal(chromium.product, "028e")
	assert.equal(chromium.name, "Xbox 360 Controller")
	const firefox = parseGamepadId("045e-028e-Xbox 360 Controller")
	assert.equal(firefox.vendor, "045e")
	assert.equal(firefox.product, "028e")
	assert.equal(firefox.name, "Xbox 360 Controller")
	const plain = parseGamepadId("Nintendo Switch Pro Controller")
	assert.equal(plain.vendor, null)
	assert.equal(plain.normalizedName, "nintendoswitchprocontroller")
	assert.equal(createFingerprint(plain, "Linux"), "name:nintendoswitchprocontroller:Linux")
})

test("SDL mapping is used by the pad when the browser exposes no standard mapping", () => {
	const { lux, addGamepad, advance } = setupPad({ platform: "Win32" })
	const gamepad = addGamepad(
		makeGamepad({
			id: "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 05c4)",
			mapping: "",
			buttonCount: 12,
			axisCount: 4,
		}),
	)
	setButton(gamepad, 2, true)
	setAxis(gamepad, 3, 1)
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.mappingSource, "sdl-guid")
	assert.equal(controller.buttons.b, true)
	assert.ok(controller.mapping.leftStickX)
	assert.ok(Math.abs(controller.triggers.lt - 1) < 1e-9)
})

test("name matching resolves controllers without vendor/product ids", () => {
	const { lux, addGamepad, advance } = setupPad({ platform: "Linux" })
	addGamepad(makeGamepad({ id: "PS4 Controller", mapping: "", buttonCount: 16, axisCount: 4 }))
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.mappingSource, "sdl-name")
	assert.equal(controller.type, "PS4 Controller")
})

test("a raw GameControllerDB string can be passed as the database", () => {
	const text =
		"030000004c050000c405000000000000,PS4 Controller,a:b1,b:b2,leftx:a0,lefttrigger:a3,platform:Windows,"
	const { lux, addGamepad, advance } = setupPad({ database: text, platform: "Windows" })
	const gamepad = addGamepad(
		makeGamepad({
			id: "Wireless Controller (Vendor: 054c Product: 05c4)",
			mapping: "",
			buttonCount: 6,
			axisCount: 4,
		}),
	)
	setButton(gamepad, 1, true)
	advance()
	const controller = lux.controllers[0]
	assert.equal(controller.mappingSource, "sdl-guid")
	assert.equal(controller.buttons.a, true)
})
