import { parseGameControllerDB, parseMappingString } from "./parser.js"

const databaseIndexes = new WeakMap()

export function detectPlatform(navigatorImpl) {
	const candidates = [
		navigatorImpl?.userAgentData?.platform,
		navigatorImpl?.platform,
		navigatorImpl?.userAgent,
	]
		.filter(value => typeof value === "string")
		.join(" ")
	if (!candidates) return ""
	if (/iphone|ipad|ipod|ios/i.test(candidates)) return "iOS"
	if (/android/i.test(candidates)) return "Android"
	if (/mac\s*os|macos|macintosh|macintel|macppc|mac68k|\bmac\b/i.test(candidates)) return "Mac OS X"
	if (/win/i.test(candidates)) return "Windows"
	if (/linux|x11|cros/i.test(candidates)) return "Linux"
	return ""
}

export function normalizeControllerName(name) {
	return String(name ?? "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "")
}

export function parseGamepadId(id) {
	const rawId = String(id ?? "")
	let vendor = null
	let product = null
	const patterns = [
		/Vendor:\s*(?:0x)?([0-9a-f]{4})\s+Product:\s*(?:0x)?([0-9a-f]{4})/i,
		/vendor[=:]\s*(?:0x)?([0-9a-f]{4}).*?product[=:]\s*(?:0x)?([0-9a-f]{4})/i,
		/^([0-9a-f]{4})-([0-9a-f]{4})-/i,
	]
	for (const pattern of patterns) {
		const match = pattern.exec(rawId)
		if (match) {
			vendor = match[1].toLowerCase()
			product = match[2].toLowerCase()
			break
		}
	}
	let name = rawId
	name = name.replace(/\([^)]*(?:vendor:|product:|standard gamepad|xinput)[^)]*\)/gi, " ")
	name = name.replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, "")
	name = name.replace(/\s+/g, " ").trim()
	const normalizedName = normalizeControllerName(name)
	return { rawId, name, normalizedName, vendor, product }
}

export function createFingerprint(fingerprint, platform = "") {
	const platformKey = platform || "any"
	if (fingerprint.vendor && fingerprint.product)
		return `vp:${fingerprint.vendor}:${fingerprint.product}:${platformKey}`
	return `name:${fingerprint.normalizedName || "unknown"}:${platformKey}`
}

function guidVendorProduct(guid) {
	if (typeof guid !== "string" || guid.length < 20) return null
	const vendor = guid.slice(10, 12) + guid.slice(8, 10)
	const product = guid.slice(18, 20) + guid.slice(16, 18)
	return { vendor: vendor.toLowerCase(), product: product.toLowerCase() }
}

function getDatabaseIndex(database) {
	if (!database) return null
	const canCache = typeof database === "object"
	if (canCache && databaseIndexes.has(database)) return databaseIndexes.get(database)
	let rows = []
	if (typeof database === "string") {
		rows = parseGameControllerDB(database).map(entry => ({
			guid: entry.guid,
			name: entry.name,
			platform: entry.platform,
			mapString: entry.mapString,
		}))
	} else if (Array.isArray(database)) {
		rows = database
			.map(entry => {
				if (!entry || typeof entry !== "object") return null
				const guid = String(entry.guid ?? "").toLowerCase()
				if (!/^[0-9a-f]{32}$/.test(guid)) return null
				return {
					guid,
					name: String(entry.name ?? ""),
					platform: String(entry.platform ?? ""),
					mapString:
						typeof entry.mapString === "string"
							? entry.mapString
							: entry.mapping && typeof entry.mapping === "string"
								? entry.mapping
								: "",
				}
			})
			.filter(Boolean)
	} else if (Array.isArray(database.rows) && Array.isArray(database.maps)) {
		const { rows: compactRows, names, maps, platforms } = database
		rows = compactRows.map(row => ({
			guid: row[0],
			name: names[row[1]] ?? "",
			platform: platforms?.[row[2]] ?? "",
			mapString: maps[row[3]] ?? "",
		}))
	} else {
		throw new Error("Unsupported controller database format")
	}
	const index = {
		rows,
		byGuid: new Map(),
		byVendorProduct: new Map(),
		byName: new Map(),
		parsedMaps: new Map(),
	}
	for (const row of rows) {
		if (!index.byGuid.has(row.guid)) index.byGuid.set(row.guid, [])
		index.byGuid.get(row.guid).push(row)
		const vendorProduct = guidVendorProduct(row.guid)
		if (vendorProduct) {
			const key = `${vendorProduct.vendor}:${vendorProduct.product}`
			if (!index.byVendorProduct.has(key)) index.byVendorProduct.set(key, [])
			index.byVendorProduct.get(key).push(row)
		}
		const nameKey = normalizeControllerName(row.name)
		if (nameKey) {
			if (!index.byName.has(nameKey)) index.byName.set(nameKey, [])
			index.byName.get(nameKey).push(row)
		}
	}
	if (canCache) databaseIndexes.set(database, index)
	return index
}

function pickRow(candidates, platform, fingerprint) {
	if (!candidates || candidates.length === 0) return null
	const platformMatches = platform ? candidates.filter(row => row.platform === platform) : []
	const pool = platformMatches.length > 0 ? platformMatches : candidates
	const nameMatches = fingerprint.normalizedName
		? pool.filter(row => normalizeControllerName(row.name) === fingerprint.normalizedName)
		: []
	return (nameMatches.length > 0 ? nameMatches : pool)[0] ?? null
}

function parseRowMapping(index, row) {
	if (index.parsedMaps.has(row.mapString)) return index.parsedMaps.get(row.mapString)
	const parsed = parseMappingString(row.mapString)
	index.parsedMaps.set(row.mapString, parsed)
	return parsed
}

export function resolveSdlMapping(database, fingerprint, platform = "") {
	const index = getDatabaseIndex(database)
	if (!index) return null
	let row = null
	let source = null
	if (fingerprint.vendor && fingerprint.product) {
		const key = `${fingerprint.vendor}:${fingerprint.product}`
		row = pickRow(index.byVendorProduct.get(key), platform, fingerprint)
		if (row) source = "sdl-guid"
	}
	if (!row && fingerprint.normalizedName) {
		row = pickRow(index.byName.get(fingerprint.normalizedName), platform, fingerprint)
		if (row) source = "sdl-name"
	}
	if (!row) return null
	const parsed = parseRowMapping(index, row)
	if (!parsed.mapping || Object.keys(parsed.mapping).length === 0) return null
	return {
		mapping: parsed.mapping,
		unresolved: parsed.unresolved,
		unsupportedKeys: parsed.unsupportedKeys,
		type: row.name,
		source,
		details: {
			name: row.name,
			guid: row.guid,
			platform: row.platform,
		},
	}
}

export function getDatabaseRows(database) {
	return getDatabaseIndex(database)?.rows ?? []
}
