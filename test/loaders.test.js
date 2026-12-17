import test from "node:test"
import assert from "node:assert/strict"
import {
	parseMappingDatabase,
	serializeMappingDatabase,
	normalizeDatabase,
	parseGameControllerDB,
	parseControllerDefinitions,
	generateCompactDatabase,
	resolveSdlMapping,
	parseGamepadId,
} from "../source/index.js"
import { setupPad, makeGamepad, setButton } from "./helpers.js"

const DB_TEXT = [
	"# custom database",
	"030000004c050000c405000000000000,PS4 Controller,a:b1,b:b2,leftx:a0,lefttrigger:a3,platform:Windows,",
	"030000004c050000c405000000010000,PS4 Controller,a:b0,leftx:a1,platform:Linux,",
].join("\n")

test("parseMappingDatabase loads TXT, compact JSON, entries and wrapped inputs", () => {
	const compact = parseMappingDatabase(DB_TEXT)
	assert.equal(compact.rows.length, 2)
	assert.equal(compact.names.length, 1)
	assert.equal(compact.maps.length, 2)
	assert.deepEqual(compact.platforms, ["Windows", "Linux"])
	assert.equal(compact.meta.rows, 2)
	assert.equal(compact.meta.uniqueMappings, 2)
	assert.equal(compact.meta.source, "custom")

	const asJsonText = JSON.stringify(compact)
	const fromJson = parseMappingDatabase(asJsonText)
	assert.deepEqual(fromJson, compact)
	assert.equal(parseMappingDatabase(compact), compact)
	assert.equal(serializeMappingDatabase(compact), JSON.stringify(compact))
	assert.equal(serializeMappingDatabase(compact, 2), JSON.stringify(compact, null, 2))
	assert.equal(parseMappingDatabase(null), null)
	assert.equal(normalizeDatabase(undefined), null)

	const entries = parseGameControllerDB(DB_TEXT)
	const fromEntries = parseMappingDatabase(entries)
	assert.equal(fromEntries.rows.length, 2)
	assert.equal(parseMappingDatabase({ entries }).rows.length, 2)
	assert.equal(parseMappingDatabase({ database: DB_TEXT }).rows.length, 2)

	const customEntries = [
		{
			guid: "03000000AAAA0000BBBB000000000000",
			name: "Map String Pad",
			platform: "Windows",
			mapping: "a:b0,leftx:a0",
		},
		{
			guid: "03000000AAAA0000BBBB000000000001",
			name: "Mapping Object Pad",
			platform: "Linux",
			mapping: { a: "b1", leftx: "a1", platform: "ignored" },
		},
		{
			guid: "03000000AAAA0000BBBB000000000002",
			name: "Tokens Pad",
			tokens: { a: "b2", leftx: "a2", crc: "1234" },
		},
	]
	const customCompact = parseMappingDatabase(customEntries)
	assert.equal(customCompact.rows.length, 3)
	assert.equal(customCompact.maps.includes("a:b0,leftx:a0"), true)
	assert.equal(customCompact.maps.includes("a:b1,leftx:a1"), true)
	assert.equal(customCompact.maps.includes("a:b2,leftx:a2"), true)

	const resolved = resolveSdlMapping(
		asJsonText,
		parseGamepadId("Wireless Controller (Vendor: 054c Product: 05c4)"),
		"Windows",
	)
	assert.equal(resolved.source, "sdl-guid")
	assert.equal(resolved.mapping.a.index, 1)
})

test("parseMappingDatabase rejects malformed inputs with helpful errors", () => {
	assert.throws(() => parseMappingDatabase("   "), /empty/)
	assert.throws(() => parseMappingDatabase("{bad json"), /Invalid controller database JSON/)
	assert.throws(() => parseMappingDatabase("not a controller mapping at all"), /No valid controller mappings/)
	assert.throws(() => parseMappingDatabase(42), /Unsupported controller database format/)
	assert.throws(() => parseMappingDatabase({ unknown: true }), /Unsupported controller database format/)
	assert.throws(
		() => parseMappingDatabase({ type: "my pad", match: "My Pad" }),
		/looks like a controller definition/,
	)
	assert.throws(
		() => parseMappingDatabase([{ guid: "not-a-guid", name: "Bad", mapping: "a:b0" }]),
		/Controller entry/,
	)
	assert.throws(() => parseMappingDatabase([{ guid: "03000000000000000000000000000000", name: "", mapping: "a:b0" }]), /non-empty name/)
	assert.throws(
		() =>
			parseMappingDatabase([
				{ guid: "03000000000000000000000000000000", name: "Bad Tokens", tokens: { a: 5 } },
			]),
		/SDL token string/,
	)
	assert.throws(
		() =>
			parseMappingDatabase([
				{ guid: "03000000000000000000000000000000", name: "Bad Mapping", mapping: 42 },
			]),
		/mapping must be an SDL mapping string or token object/,
	)
	assert.throws(
		() => parseMappingDatabase([{ guid: "03000000000000000000000000000000", name: "No Mapping" }]),
		/must define mapString, mapping, or tokens/,
	)

	const valid = generateCompactDatabase(DB_TEXT)
	assert.throws(
		() => parseMappingDatabase({ ...valid, platforms: undefined }),
		/Compact controller database must contain a "platforms" array/,
	)
	assert.throws(() => parseMappingDatabase({ ...valid, platforms: [1] }), /platforms must be strings/)
	assert.throws(() => parseMappingDatabase({ ...valid, names: [1] }), /names must be strings/)
	assert.throws(() => parseMappingDatabase({ ...valid, maps: [1] }), /maps must be strings/)
	assert.throws(() => parseMappingDatabase({ ...valid, meta: [] }), /meta must be an object/)
	assert.throws(
		() => parseMappingDatabase({ ...valid, rows: [["bad-guid", 0, 0, 0]] }),
		/invalid GUID/,
	)
	assert.throws(
		() => parseMappingDatabase({ ...valid, rows: [[valid.rows[0][0], 99, 0, 0]] }),
		/invalid name index/,
	)
	assert.throws(
		() => parseMappingDatabase({ ...valid, rows: [[valid.rows[0][0], 0, 99, 0]] }),
		/invalid platform index/,
	)
	assert.throws(
		() => parseMappingDatabase({ ...valid, rows: [[valid.rows[0][0], 0, 0, 99]] }),
		/invalid mapping index/,
	)
	assert.throws(
		() => parseMappingDatabase({ ...valid, rows: [["03000000000000000000000000000000", 0, 0]] }),
		/must be a \[guid, nameIndex, platformIndex, mapIndex\] tuple/,
	)
})

test("parseControllerDefinitions accepts JS, JSON, wrappers and single definitions", () => {
	const json = JSON.stringify({
		controllers: [
			{
				type: "json pad",
				match: "JSON Pad",
				mapping: {
					a: { type: "button", index: 0 },
					leftStickX: { type: "axis", index: 0 },
					lt: { type: "axis", index: 1, mode: "trigger", min: -1, max: 1 },
				},
				extraButtons: { turbo: 4 },
				details: { manufacturer: "Acme" },
			},
		],
	})
	const parsed = parseControllerDefinitions(json)
	assert.equal(parsed.length, 1)
	assert.equal(parsed[0].type, "json pad")
	assert.equal(parsed[0].match, "JSON Pad")
	assert.equal(parsed[0].mapping.a.type, "button")
	assert.deepEqual(parsed[0].mapping.lt, { type: "axis", index: 1, mode: "trigger", min: -1, max: 1 })
	assert.deepEqual(parsed[0].extraButtons, { turbo: 4 })
	assert.deepEqual(parsed[0].details, { manufacturer: "Acme" })

	const feature = () => ({})
	const jsDefinition = {
		type: "js pad",
		match: /JS Pad/i,
		mapping: { b: { type: "button", index: 1 } },
		features: feature,
	}
	assert.deepEqual(parseControllerDefinitions(jsDefinition), [jsDefinition])
	assert.deepEqual(parseControllerDefinitions([jsDefinition]), [jsDefinition])
	assert.deepEqual(parseControllerDefinitions({ definitions: [jsDefinition] }), [jsDefinition])
	assert.deepEqual(parseControllerDefinitions([]), [])
	assert.deepEqual(parseControllerDefinitions(null), [])
	assert.deepEqual(parseControllerDefinitions(undefined), [])
})

test("parseControllerDefinitions rejects malformed definitions", () => {
	const valid = { type: "pad", match: "Pad", mapping: { a: { type: "button", index: 0 } } }
	assert.throws(() => parseControllerDefinitions("nope"), /Definitions must be an array/)
	assert.throws(() => parseControllerDefinitions("   "), /Definitions must be an array/)
	assert.throws(() => parseControllerDefinitions("{bad"), /Invalid controller definitions JSON/)
	assert.throws(() => parseControllerDefinitions(12), /Definitions must be an array/)
	assert.throws(() => parseControllerDefinitions([null]), /must be an object/)
	assert.throws(() => parseControllerDefinitions([{ match: "Pad" }]), /type must be a non-empty string/)
	assert.throws(() => parseControllerDefinitions([{ type: "", match: "Pad" }]), /type must be a non-empty string/)
	assert.throws(() => parseControllerDefinitions([{ type: "pad" }]), /match must be a string or RegExp/)
	assert.throws(() => parseControllerDefinitions([{ type: "pad", match: "" }]), /match must not be empty/)
	assert.throws(() => parseControllerDefinitions([{ type: "pad", match: 5 }]), /match must be a string or RegExp/)
	assert.throws(() => parseControllerDefinitions([{ ...valid, mapping: [] }]), /mapping must be an object/)
	assert.throws(
		() => parseControllerDefinitions([{ ...valid, mapping: { nope: { type: "button", index: 0 } } }]),
		/unknown canonical input/,
	)
	assert.throws(
		() => parseControllerDefinitions([{ ...valid, mapping: { a: { type: "button", index: -1 } } }]),
		/mapping "a" is invalid/,
	)
	assert.throws(() => parseControllerDefinitions([{ ...valid, extraButtons: [] }]), /extraButtons must be an object/)
	assert.throws(
		() => parseControllerDefinitions([{ ...valid, extraButtons: { turbo: -1 } }]),
		/non-negative integer/,
	)
	assert.throws(() => parseControllerDefinitions([{ ...valid, details: [] }]), /details must be an object/)
	assert.throws(() => parseControllerDefinitions([{ ...valid, features: "nope" }]), /features must be a function/)
	assert.throws(() => parseControllerDefinitions([{ ...valid, unresolved: {} }]), /unresolved must be an array/)
})

test("createLuxPad loads custom databases from TXT, compact JSON and entries", () => {
	const id = "Wireless Controller (Vendor: 054c Product: 05c4)"
	for (const database of [DB_TEXT, JSON.stringify(parseMappingDatabase(DB_TEXT)), parseMappingDatabase(DB_TEXT), parseGameControllerDB(DB_TEXT)]) {
		const setup = setupPad({ database, platform: "Windows" })
		const gamepad = setup.addGamepad(
			makeGamepad({ id, mapping: "", buttonCount: 7, axisCount: 4 }),
		)
		setButton(gamepad, 1, true)
		setup.advance()
		const controller = setup.lux.controllers[0]
		assert.equal(controller.type, "PS4 Controller")
		assert.equal(controller.mappingSource, "sdl-guid")
		assert.equal(controller.buttons.a, true)
	}
})

test("createLuxPad loads custom definitions from JSON and arrays", () => {
	const definitions = JSON.stringify([
		{
			type: "json custom",
			match: "Custom Pad",
			mapping: {
				a: { type: "button", index: 0 },
				b: { type: "button", index: 1 },
				leftStickX: { type: "axis", index: 0 },
			},
			extraButtons: { turbo: 3 },
		},
	])
	const setup = setupPad({ database: null, definitions, platform: "Windows" })
	const gamepad = setup.addGamepad(makeGamepad({ id: "Custom Pad", mapping: "", buttonCount: 4, axisCount: 2 }))
	setButton(gamepad, 0, true)
	setButton(gamepad, 3, true)
	setup.advance()
	const controller = setup.lux.controllers[0]
	assert.equal(controller.type, "json custom")
	assert.equal(controller.mappingSource, "builtin")
	assert.equal(controller.buttons.a, true)
	assert.equal(controller.buttons.b, false)
	assert.equal(controller.buttons.turbo, true)
})

test("setDatabase accepts custom JSON database strings at runtime", () => {
	const setup = setupPad({ database: null })
	const gamepad = setup.addGamepad(
		makeGamepad({
			id: "Wireless Controller (Vendor: 054c Product: 05c4)",
			mapping: "",
			buttonCount: 7,
			axisCount: 4,
		}),
	)
	setButton(gamepad, 1, true)
	setup.advance()
	const controller = setup.lux.controllers[0]
	assert.equal(controller.mappingSource, "fallback")
	assert.equal(controller.buttons.a, false)
	setup.lux.setDatabase(JSON.stringify(parseMappingDatabase(DB_TEXT)))
	assert.equal(controller.mappingSource, "sdl-guid")
	assert.equal(controller.type, "PS4 Controller")
	assert.equal(controller.buttons.a, true)
	setup.lux.setDatabase(null)
	assert.equal(controller.mappingSource, "fallback")
})
