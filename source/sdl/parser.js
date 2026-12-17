export const SDL_TO_CANONICAL = Object.freeze({
	a: "a",
	b: "b",
	x: "x",
	y: "y",
	leftshoulder: "lb",
	rightshoulder: "rb",
	lefttrigger: "lt",
	righttrigger: "rt",
	back: "back",
	start: "start",
	guide: "guide",
	leftstick: "ls",
	rightstick: "rs",
	dpup: "dpadUp",
	dpdown: "dpadDown",
	dpleft: "dpadLeft",
	dpright: "dpadRight",
	leftx: "leftStickX",
	lefty: "leftStickY",
	rightx: "rightStickX",
	righty: "rightStickY",
	paddle1: "paddle1",
	paddle2: "paddle2",
	paddle3: "paddle3",
	paddle4: "paddle4",
	touchpad: "touchpad",
	misc1: "misc1",
	misc2: "misc2",
	misc3: "misc3",
	misc4: "misc4",
})

const TOKEN_PATTERN = /^([+-]?)([abhm])(\d+)(?:\.(\d+))?(~?)$/

export function parseSDLToken(token) {
	if (typeof token !== "string") return { error: "Token must be a string" }
	const match = TOKEN_PATTERN.exec(token.trim())
	if (!match) return { error: `Unsupported SDL token: ${token}` }
	const [, sign, kind, rawIndex, rawHatDirection, inverted] = match
	const index = Number(rawIndex)
	if (kind === "b") return { binding: { type: "button", index } }
	if (kind === "a") {
		if (sign === "+" || sign === "-")
			return { binding: { type: "axis", index, sign: sign === "+" ? 1 : -1, threshold: 0.5 } }
		const binding = { type: "axis", index }
		if (inverted === "~") binding.invert = true
		return { binding }
	}
	if (kind === "h") {
		return {
			binding: { type: "hat", index, direction: rawHatDirection === undefined ? 0 : Number(rawHatDirection) },
			unsupported: "Hats are not exposed by the browser Gamepad API",
		}
	}
	return { error: `Unsupported SDL token kind: ${token}` }
}

export function parseMappingString(mapString, options = {}) {
	const mapping = {}
	const unresolved = []
	const unsupportedKeys = []
	if (typeof mapString !== "string" || mapString.length === 0) return { mapping, unresolved, unsupportedKeys }
	const pieces = mapString.split(",")
	for (const piece of pieces) {
		if (!piece) continue
		const separator = piece.indexOf(":")
		if (separator < 0) continue
		const sdlKey = piece.slice(0, separator)
		const token = piece.slice(separator + 1)
		if (sdlKey === "platform") continue
		const canonicalName = options.canonical === false ? sdlKey : SDL_TO_CANONICAL[sdlKey]
		if (!canonicalName) {
			unsupportedKeys.push(sdlKey)
			continue
		}
		const parsed = parseSDLToken(token)
		if (parsed.error || !parsed.binding) {
			unsupportedKeys.push(`${sdlKey}:${token}`)
			continue
		}
		const binding = { ...parsed.binding }
		if ((canonicalName === "lt" || canonicalName === "rt") && binding.type === "axis") binding.mode = "trigger"
		mapping[canonicalName] = binding
		if (parsed.unsupported) {
			unresolved.push({ input: canonicalName, token, reason: parsed.unsupported })
		}
	}
	return { mapping, unresolved, unsupportedKeys }
}

export function parseGameControllerDB(text) {
	if (typeof text !== "string") throw new Error("GameControllerDB data must be a string")
	const entries = []
	const lines = text.split(/\r?\n/)
	for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
		const rawLine = lines[lineNumber].trim()
		if (!rawLine || rawLine.startsWith("#")) continue
		const fields = rawLine.split(",")
		if (fields.length < 2) continue
		const guid = fields[0].trim().toLowerCase()
		if (!/^[0-9a-f]{32}$/.test(guid)) continue
		const name = fields[1].trim()
		let platform = ""
		const tokens = {}
		const mapParts = []
		for (let i = 2; i < fields.length; i++) {
			const field = fields[i].trim()
			if (!field) continue
			const separator = field.indexOf(":")
			if (separator < 0) continue
			const key = field.slice(0, separator)
			const value = field.slice(separator + 1)
			if (key === "platform") {
				platform = value
				continue
			}
			if (key === "crc" || key === "type") continue
			tokens[key] = value
			mapParts.push(field)
		}
		entries.push({ guid, name, platform, tokens, mapString: mapParts.join(",") })
	}
	return entries
}

export function compactEntries(entries, meta = {}) {
	const platforms = []
	const platformIndex = new Map()
	const names = []
	const nameIndex = new Map()
	const maps = []
	const mapIndex = new Map()
	const rows = []
	for (const entry of entries) {
		if (!platformIndex.has(entry.platform)) {
			platformIndex.set(entry.platform, platforms.length)
			platforms.push(entry.platform)
		}
		if (!nameIndex.has(entry.name)) {
			nameIndex.set(entry.name, names.length)
			names.push(entry.name)
		}
		if (!mapIndex.has(entry.mapString)) {
			mapIndex.set(entry.mapString, maps.length)
			maps.push(entry.mapString)
		}
		rows.push([
			entry.guid,
			nameIndex.get(entry.name),
			platformIndex.get(entry.platform),
			mapIndex.get(entry.mapString),
		])
	}
	return {
		meta: {
			rows: rows.length,
			uniqueMappings: maps.length,
			...meta,
		},
		platforms,
		names,
		maps,
		rows,
	}
}

export function generateCompactDatabase(text, meta = {}) {
	return compactEntries(parseGameControllerDB(text), {
		source: "https://github.com/mdqinc/SDL_GameControllerDB",
		format: "SDL 2.0.16",
		license: "zlib",
		...meta,
	})
}
