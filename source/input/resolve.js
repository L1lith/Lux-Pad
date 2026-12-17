import { STANDARD_MAPPING } from "./canonical.js"
import { createFingerprint, detectPlatform, parseGamepadId, resolveSdlMapping } from "../sdl/matcher.js"
import { BUILTIN_DEFINITIONS } from "../controllers/builtins.js"

function matchesDefinition(definition, id) {
	if (!definition || typeof definition !== "object") return false
	const { match } = definition
	if (typeof match === "string") return match.length > 0 && String(id).includes(match)
	if (match instanceof RegExp) {
		match.lastIndex = 0
		return match.test(String(id))
	}
	return false
}

function validateDefinition(definition) {
	if (typeof definition !== "object" || definition === null)
		throw new Error("Controller definition must be an object")
	if (typeof definition.type !== "string" || definition.type.length === 0)
		throw new Error("Controller definition type must be a string")
	if (
		typeof definition.match !== "string" &&
		!(definition.match instanceof RegExp)
	)
		throw new Error("Controller definition match must be a string or RegExp")
	return definition
}

export function resolveControllerDescriptor({
	gamepad,
	database = null,
	definitions = BUILTIN_DEFINITIONS,
	platform = "",
	navigatorImpl = null,
}) {
	const fingerprint = parseGamepadId(gamepad.id)
	const detectedPlatform = platform || detectPlatform(navigatorImpl)
	const fingerprintKey = createFingerprint(fingerprint, detectedPlatform)
	const allDefinitions = [...definitions]
	const builtin = allDefinitions.find(definition => matchesDefinition(definition, gamepad.id)) || null
	const common = {
		fingerprint,
		fingerprintKey,
		platform: detectedPlatform,
		features: builtin?.features ?? null,
		extraButtons: builtin?.extraButtons ?? null,
	}
	if (gamepad.mapping === "standard") {
		return {
			...common,
			mapping: STANDARD_MAPPING,
			source: "standard",
			type: builtin?.type ?? "standard gamepad",
			details: { name: fingerprint.name, ...(builtin?.details ?? {}) },
			unresolved: [],
			unsupportedKeys: [],
		}
	}
	const sdl = resolveSdlMapping(database, fingerprint, detectedPlatform)
	if (sdl) {
		const mapping = { ...sdl.mapping }
		let unresolved = [...sdl.unresolved]
		if (builtin?.mapping) {
			const unresolvedNames = new Set(unresolved.map(item => item.input))
			for (const [name, binding] of Object.entries(builtin.mapping)) {
				if (!(name in mapping) || unresolvedNames.has(name)) {
					mapping[name] = binding
					unresolved = unresolved.filter(item => item.input !== name)
				}
			}
		}
		return {
			...common,
			mapping,
			source: sdl.source,
			type: builtin?.type ?? sdl.type,
			details: { ...sdl.details, ...(builtin?.details ?? {}) },
			unresolved,
			unsupportedKeys: sdl.unsupportedKeys,
		}
	}
	if (builtin && builtin.mapping) {
		return {
			...common,
			mapping: builtin.mapping,
			source: "builtin",
			type: builtin.type,
			details: builtin.details ? { name: fingerprint.name, ...builtin.details } : { name: fingerprint.name },
			unresolved: builtin.unresolved ?? [],
			unsupportedKeys: [],
		}
	}
	return {
		...common,
		mapping: {},
		source: "fallback",
		type: "unknown",
		details: { name: fingerprint.name },
		unresolved: [],
		unsupportedKeys: [],
	}
}

export function normalizeDefinitions(definitions) {
	if (!definitions) return BUILTIN_DEFINITIONS
	if (!Array.isArray(definitions)) throw new Error("Definitions must be an array")
	return definitions.map(validateDefinition)
}

export { BUILTIN_DEFINITIONS }
