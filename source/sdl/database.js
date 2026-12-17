import { compactEntries, parseGameControllerDB } from "./parser.js"

const validatedCompactDatabases = new WeakSet()
const GUID_PATTERN = /^[0-9a-f]{32}$/

function normalizeTokenMap(tokens, label) {
	if (typeof tokens !== "object" || tokens === null || Array.isArray(tokens))
		throw new Error(`${label} tokens must be an object of SDL token strings`)
	const parts = []
	for (const [key, value] of Object.entries(tokens)) {
		if (key === "platform" || key === "crc" || key === "type") continue
		if (typeof value !== "string")
			throw new Error(`${label} token "${key}" must be an SDL token string`)
		parts.push(`${key}:${value}`)
	}
	return parts.join(",")
}

function normalizeEntry(entry, index) {
	const label = `Controller entry ${index}`
	if (typeof entry !== "object" || entry === null || Array.isArray(entry))
		throw new Error(`${label} must be an object`)
	const guid = String(entry.guid ?? "").toLowerCase()
	if (!GUID_PATTERN.test(guid)) throw new Error(`${label} has an invalid GUID (expected 32 hex characters)`)
	if (typeof entry.name !== "string" || entry.name.length === 0)
		throw new Error(`${label} must have a non-empty name`)
	let mapString = ""
	if (typeof entry.mapString === "string") {
		mapString = entry.mapString
	} else if (typeof entry.mapping === "string") {
		mapString = entry.mapping
	} else if (entry.mapping !== undefined) {
		if (typeof entry.mapping !== "object" || entry.mapping === null || Array.isArray(entry.mapping))
			throw new Error(`${label} mapping must be an SDL mapping string or token object`)
		mapString = normalizeTokenMap(entry.mapping, label)
	} else if (entry.tokens !== undefined) {
		mapString = normalizeTokenMap(entry.tokens, label)
	} else if (typeof entry.mapString !== "string" && typeof entry.mapping !== "string") {
		throw new Error(`${label} must define mapString, mapping, or tokens`)
	}
	return {
		guid,
		name: entry.name,
		platform: typeof entry.platform === "string" ? entry.platform : "",
		mapString,
	}
}

function validateCompactDatabase(database) {
	if (validatedCompactDatabases.has(database)) return database
	for (const key of ["platforms", "names", "maps", "rows"]) {
		if (!Array.isArray(database[key]))
			throw new Error(`Compact controller database must contain a "${key}" array`)
	}
	if (!database.platforms.every(value => typeof value === "string"))
		throw new Error("Compact controller database platforms must be strings")
	if (!database.names.every(value => typeof value === "string"))
		throw new Error("Compact controller database names must be strings")
	if (!database.maps.every(value => typeof value === "string"))
		throw new Error("Compact controller database maps must be strings")
	for (let index = 0; index < database.rows.length; index++) {
		const row = database.rows[index]
		const label = `Compact controller database row ${index}`
		if (!Array.isArray(row) || row.length !== 4)
			throw new Error(`${label} must be a [guid, nameIndex, platformIndex, mapIndex] tuple`)
		if (!GUID_PATTERN.test(String(row[0]).toLowerCase())) throw new Error(`${label} has an invalid GUID`)
		if (!Number.isInteger(row[1]) || row[1] < 0 || row[1] >= database.names.length)
			throw new Error(`${label} has an invalid name index`)
		if (!Number.isInteger(row[2]) || row[2] < 0 || row[2] >= database.platforms.length)
			throw new Error(`${label} has an invalid platform index`)
		if (!Number.isInteger(row[3]) || row[3] < 0 || row[3] >= database.maps.length)
			throw new Error(`${label} has an invalid mapping index`)
	}
	if (database.meta !== undefined && (typeof database.meta !== "object" || database.meta === null || Array.isArray(database.meta)))
		throw new Error("Compact controller database meta must be an object")
	validatedCompactDatabases.add(database)
	return database
}

export function normalizeDatabase(input) {
	if (input === null || input === undefined) return null
	let value = input
	if (typeof value === "string") {
		const trimmed = value.trim()
		if (trimmed.length === 0) throw new Error("Controller database input is empty")
		if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
			try {
				value = JSON.parse(trimmed)
			} catch (error) {
				throw new Error(`Invalid controller database JSON: ${error.message}`)
			}
		} else {
			const entries = parseGameControllerDB(value)
			if (entries.length === 0)
				throw new Error("No valid controller mappings found in GameControllerDB text")
			return compactEntries(entries, { source: "custom" })
		}
	}
	if (Array.isArray(value)) {
		const entries = value.map(normalizeEntry)
		return compactEntries(entries, { source: "custom" })
	}
	if (typeof value === "object" && value !== null) {
		if (Array.isArray(value.rows) && Array.isArray(value.maps) && Array.isArray(value.names))
			return validateCompactDatabase(value)
		if (Array.isArray(value.entries)) return normalizeDatabase(value.entries)
		if (Object.prototype.hasOwnProperty.call(value, "database")) return normalizeDatabase(value.database)
		if (typeof value.type === "string" && value.match !== undefined)
			throw new Error(
				"Controller database input looks like a controller definition; pass definitions with the definitions option or parseControllerDefinitions instead",
			)
	}
	throw new Error(
		"Unsupported controller database format. Expected GameControllerDB text, compact JSON ({ platforms, names, maps, rows }), or an entries array.",
	)
}

export function parseMappingDatabase(input) {
	return normalizeDatabase(input)
}

export function serializeMappingDatabase(input, space = 0) {
	const database = normalizeDatabase(input)
	return JSON.stringify(database, null, space > 0 ? space : undefined)
}
