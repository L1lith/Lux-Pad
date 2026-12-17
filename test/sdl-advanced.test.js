import test from "node:test"
import assert from "node:assert/strict"
import {
	SDL_DATABASE,
	SDL_DB_META,
	SDL_TO_CANONICAL,
	parseSDLToken,
	parseMappingString,
	parseGameControllerDB,
	generateCompactDatabase,
	parseGamepadId,
	createFingerprint,
	detectPlatform,
	normalizeControllerName,
	resolveSdlMapping,
} from "../source/index.js"

test("parseSDLToken handles whitespace, hats and malformed tokens", () => {
	assert.deepEqual(parseSDLToken(" b0 ").binding, { type: "button", index: 0 })
	assert.deepEqual(parseSDLToken("h1.4").binding, { type: "hat", index: 1, direction: 4 })
	assert.deepEqual(parseSDLToken("h0").binding, { type: "hat", index: 0, direction: 0 })
	assert.ok(parseSDLToken("h0.1").unsupported)
	assert.match(parseSDLToken("m0").error, /Unsupported SDL token kind/)
	assert.match(parseSDLToken("b").error, /Unsupported SDL token/)
	assert.match(parseSDLToken("a1.2.3").error, /Unsupported SDL token/)
	assert.match(parseSDLToken("B0").error, /Unsupported SDL token/)
	assert.match(parseSDLToken(12).error, /Token must be a string/)
})

test("parseMappingString handles unknown keys, malformed entries and raw key mode", () => {
	assert.deepEqual(parseMappingString(""), { mapping: {}, unresolved: [], unsupportedKeys: [] })
	assert.deepEqual(parseMappingString(null), { mapping: {}, unresolved: [], unsupportedKeys: [] })
	const parsed = parseMappingString(
		"a:b0,platform:Windows,unknownkey:a1,malformed,leftx:a0,lefttrigger:a2~,a:zzz",
	)
	assert.deepEqual(parsed.mapping.a, { type: "button", index: 0 })
	assert.deepEqual(parsed.mapping.leftStickX, { type: "axis", index: 0 })
	assert.deepEqual(parsed.mapping.lt, { type: "axis", index: 2, invert: true, mode: "trigger" })
	assert.ok(parsed.unsupportedKeys.includes("unknownkey"))
	assert.ok(parsed.unsupportedKeys.includes("a:zzz"))
	const rawKeys = parseMappingString("leftx:a0,lefttrigger:a1", { canonical: false })
	assert.deepEqual(rawKeys.mapping.leftx, { type: "axis", index: 0 })
	assert.deepEqual(rawKeys.mapping.lefttrigger, { type: "axis", index: 1 })
	assert.equal(SDL_TO_CANONICAL.leftshoulder, "lb")
})

test("parseGameControllerDB parses comments, platforms and ignores bad rows", () => {
	assert.throws(() => parseGameControllerDB(null), /must be a string/)
	const entries = parseGameControllerDB(
		[
			"# comment",
			"",
			"   ",
			"not-a-guid,Broken,a:b0,",
			"030000004c050000c405000000010000,PS4 Controller,a:b0,crc:1234,type:gamecontroller,leftx:a0,platform:Linux,",
			"030000004c050000c405000000020000,PS4 Controller 2,b:b1,",
		].join("\n"),
	)
	assert.equal(entries.length, 2)
	assert.equal(entries[0].guid, "030000004c050000c405000000010000")
	assert.equal(entries[0].name, "PS4 Controller")
	assert.equal(entries[0].platform, "Linux")
	assert.equal(entries[0].mapString, "a:b0,leftx:a0")
	assert.equal(entries[0].tokens.leftx, "a0")
	assert.equal(entries[0].tokens.crc, undefined)
	assert.equal(entries[1].platform, "")
	assert.equal(entries[1].mapString, "b:b1")
})

test("generateCompactDatabase deduplicates names, platforms, mappings and merges meta", () => {
	const empty = generateCompactDatabase("", { source: "test" })
	assert.equal(empty.rows.length, 0)
	assert.equal(empty.names.length, 0)
	assert.equal(empty.maps.length, 0)
	assert.equal(empty.platforms.length, 0)
	assert.equal(empty.meta.rows, 0)
	assert.equal(empty.meta.source, "test")
	assert.equal(empty.meta.license, "zlib")

	const text = [
		"030000004c050000c405000000010000,PS4 Controller,a:b0,platform:Windows,",
		"030000004c050000c405000000020000,PS4 Controller,a:b0,platform:Windows,",
		"030000004c050000c405000000030000,PS4 Controller,a:b1,platform:Linux,",
	].join("\n")
	const compact = generateCompactDatabase(text, { test: true })
	assert.equal(compact.rows.length, 3)
	assert.equal(compact.names.length, 1)
	assert.equal(compact.maps.length, 2)
	assert.equal(compact.platforms.length, 2)
	assert.equal(compact.meta.rows, 3)
	assert.equal(compact.meta.uniqueMappings, 2)
	assert.equal(compact.meta.test, true)
	assert.deepEqual(compact.rows[0], [
		"030000004c050000c405000000010000",
		0,
		0,
		0,
	])
})

test("detectPlatform handles common platform strings", () => {
	assert.equal(detectPlatform({ platform: "Win32" }), "Windows")
	assert.equal(detectPlatform({ platform: "MacIntel" }), "Mac OS X")
	assert.equal(detectPlatform({ platform: "Linux x86_64" }), "Linux")
	assert.equal(detectPlatform({ platform: "X11; Linux x86_64" }), "Linux")
	assert.equal(detectPlatform({ platform: "CrOS x86_64" }), "Linux")
	assert.equal(detectPlatform({ platform: "iPhone" }), "iOS")
	assert.equal(detectPlatform({ userAgent: "Mozilla/5.0 (Linux; Android 14)" }), "Android")
	assert.equal(detectPlatform({ userAgentData: { platform: "macOS" }, platform: "Linux" }), "Mac OS X")
	assert.equal(detectPlatform({}), "")
	assert.equal(detectPlatform(null), "")
})

test("parseGamepadId, normalizeControllerName and createFingerprint cover browser id formats", () => {
	const chrome = parseGamepadId("Scuf Controller (STANDARD GAMEPAD Vendor: 054c Product: 05c4)")
	assert.equal(chrome.vendor, "054c")
	assert.equal(chrome.product, "05c4")
	assert.equal(chrome.name, "Scuf Controller")
	assert.equal(chrome.rawId, "Scuf Controller (STANDARD GAMEPAD Vendor: 054c Product: 05c4)")

	const generic = parseGamepadId("USB Gamepad (Vendor: 0079 Product: 0006)")
	assert.equal(generic.vendor, "0079")
	assert.equal(generic.product, "0006")
	assert.equal(generic.name, "USB Gamepad")

	const assignment = parseGamepadId("vendor=045e product=028e Controller")
	assert.equal(assignment.vendor, "045e")
	assert.equal(assignment.product, "028e")

	const firefox = parseGamepadId("045E-028E-Xbox 360 Controller")
	assert.equal(firefox.vendor, "045e")
	assert.equal(firefox.product, "028e")
	assert.equal(firefox.name, "Xbox 360 Controller")

	const plain = parseGamepadId("Nintendo Switch Pro Controller")
	assert.equal(plain.vendor, null)
	assert.equal(plain.product, null)
	assert.equal(plain.name, "Nintendo Switch Pro Controller")
	assert.equal(plain.normalizedName, "nintendoswitchprocontroller")

	const empty = parseGamepadId(undefined)
	assert.equal(empty.rawId, "")
	assert.equal(empty.normalizedName, "")
	assert.equal(normalizeControllerName("  PS4 Controller! "), "ps4controller")
	assert.equal(createFingerprint(chrome, "Windows"), "vp:054c:05c4:Windows")
	assert.equal(createFingerprint(plain, ""), "name:nintendoswitchprocontroller:any")
})

test("resolveSdlMapping selects platform, vendor/product, name and handles empty rows", () => {
	const text = [
		"030000004c050000c405000000010000,PS4 Controller,a:b0,platform:Windows,",
		"050000004c050000c405000000020000,PS4 Controller,a:b1,leftx:a2,platform:Linux,",
		"03000000aaaa0000bbbb000000030000,Unique Pad,b:b2,foo:b9,platform:Windows,",
		"03000000cccc0000dddd000000040000,Empty Pad,platform:Windows,",
	].join("\n")
	const compact = generateCompactDatabase(text)
	const fingerprint = parseGamepadId("Wireless Controller (Vendor: 054c Product: 05c4)")
	const windows = resolveSdlMapping(compact, fingerprint, "Windows")
	assert.equal(windows.source, "sdl-guid")
	assert.equal(windows.mapping.a.index, 0)
	assert.equal(windows.details.platform, "Windows")
	const linux = resolveSdlMapping(compact, fingerprint, "Linux")
	assert.equal(linux.source, "sdl-guid")
	assert.equal(linux.mapping.a.index, 1)
	assert.equal(linux.mapping.leftStickX.index, 2)
	const fallbackPlatform = resolveSdlMapping(compact, fingerprint, "Mac OS X")
	assert.equal(fallbackPlatform.mapping.a.index, 0)

	const byName = resolveSdlMapping(
		compact,
		parseGamepadId("Unique Pad"),
		"Windows",
	)
	assert.equal(byName.source, "sdl-name")
	assert.equal(byName.mapping.b.index, 2)
	assert.deepEqual(byName.unsupportedKeys, ["foo"])

	assert.equal(resolveSdlMapping(compact, parseGamepadId("Unknown Pad"), "Windows"), null)
	assert.equal(resolveSdlMapping(compact, parseGamepadId("Empty Pad"), "Windows"), null)
	assert.equal(resolveSdlMapping(null, fingerprint, "Windows"), null)
	assert.equal(resolveSdlMapping(compact, parseGamepadId(""), ""), null)

	const parsedEntries = parseGameControllerDB(text)
	const fromEntries = resolveSdlMapping(parsedEntries, fingerprint, "Windows")
	assert.equal(fromEntries.source, "sdl-guid")
	const fromText = resolveSdlMapping(text, fingerprint, "Linux")
	assert.equal(fromText.source, "sdl-guid")
	assert.equal(fromText.mapping.a.index, 1)
})

test("bundled SDL database is structurally valid", () => {
	assert.equal(SDL_DATABASE, SDL_DATABASE)
	assert.ok(SDL_DB_META.rows > 2000)
	assert.equal(SDL_DB_META.rows, SDL_DATABASE.rows.length)
	assert.equal(SDL_DB_META.uniqueMappings, SDL_DATABASE.maps.length)
	assert.equal(new Set(SDL_DATABASE.maps).size, SDL_DATABASE.maps.length)
	assert.equal(new Set(SDL_DATABASE.names).size, SDL_DATABASE.names.length)
	assert.ok(SDL_DATABASE.platforms.includes("Windows"))
	assert.ok(SDL_DATABASE.platforms.includes("Linux"))
	assert.ok(SDL_DATABASE.platforms.includes("Mac OS X"))
	assert.ok(SDL_DATABASE.names.includes("PS4 Controller"))
	assert.ok(SDL_DATABASE.names.includes("Xbox 360 Controller"))
	assert.equal(SDL_DB_META.license, "zlib")
	assert.match(SDL_DB_META.source, /SDL_GameControllerDB/)

	for (let index = 0; index < SDL_DATABASE.rows.length; index++) {
		const [guid, nameIndex, platformIndex, mapIndex] = SDL_DATABASE.rows[index]
		assert.match(guid, /^[0-9a-f]{32}$/, `row ${index} guid`)
		assert.ok(Number.isInteger(nameIndex) && nameIndex >= 0 && nameIndex < SDL_DATABASE.names.length)
		assert.ok(Number.isInteger(platformIndex) && platformIndex >= 0 && platformIndex < SDL_DATABASE.platforms.length)
		assert.ok(Number.isInteger(mapIndex) && mapIndex >= 0 && mapIndex < SDL_DATABASE.maps.length)
	}
})
