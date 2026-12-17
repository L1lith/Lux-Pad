import { isCanonicalInput } from "../input/canonical.js"
import { bindingError } from "../input/bindings.js"

function validateDefinition(definition, index = 0) {
	const label = index === null ? "Controller definition" : `Controller definition ${index}`
	if (typeof definition !== "object" || definition === null || Array.isArray(definition))
		throw new Error(`${label} must be an object`)
	if (typeof definition.type !== "string" || definition.type.length === 0)
		throw new Error(`${label} type must be a non-empty string`)
	if (definition.match instanceof RegExp) {
		// RegExp matches are supported for JS definitions.
	} else if (typeof definition.match === "string") {
		if (definition.match.length === 0) throw new Error(`${label} match must not be empty`)
	} else {
		throw new Error(`${label} match must be a string or RegExp`)
	}
	if (definition.mapping !== undefined) {
		if (
			typeof definition.mapping !== "object" ||
			definition.mapping === null ||
			Array.isArray(definition.mapping)
		)
			throw new Error(`${label} mapping must be an object`)
		for (const [input, binding] of Object.entries(definition.mapping)) {
			if (!isCanonicalInput(input))
				throw new Error(`${label} mapping contains unknown canonical input "${input}"`)
			const error = bindingError(binding)
			if (error) throw new Error(`${label} mapping "${input}" is invalid: ${error}`)
		}
	}
	if (definition.extraButtons !== undefined) {
		if (
			typeof definition.extraButtons !== "object" ||
			definition.extraButtons === null ||
			Array.isArray(definition.extraButtons)
		)
			throw new Error(`${label} extraButtons must be an object`)
		for (const [name, index] of Object.entries(definition.extraButtons)) {
			if (!Number.isInteger(index) || index < 0)
				throw new Error(`${label} extraButtons "${name}" must map to a non-negative integer index`)
		}
	}
	if (
		definition.details !== undefined &&
		(typeof definition.details !== "object" || definition.details === null || Array.isArray(definition.details))
	)
		throw new Error(`${label} details must be an object`)
	if (definition.features !== undefined && typeof definition.features !== "function")
		throw new Error(`${label} features must be a function`)
	if (definition.unresolved !== undefined && !Array.isArray(definition.unresolved))
		throw new Error(`${label} unresolved must be an array`)
	return definition
}

export function parseControllerDefinitions(input) {
	if (input === null || input === undefined) return []
	let value = input
	if (typeof value === "string") {
		const trimmed = value.trim()
		if (trimmed.length === 0) throw new Error("Definitions must be an array, a single definition, or JSON")
		if (!trimmed.startsWith("{") && !trimmed.startsWith("["))
			throw new Error("Definitions must be an array, a single definition, or an object with a definitions/controllers array")
		try {
			value = JSON.parse(trimmed)
		} catch (error) {
			throw new Error(`Invalid controller definitions JSON: ${error.message}`)
		}
	}
	if (Array.isArray(value)) return value.map((definition, index) => validateDefinition(definition, index))
	if (typeof value === "object") {
		if (Array.isArray(value.definitions)) return parseControllerDefinitions(value.definitions)
		if (Array.isArray(value.controllers)) return parseControllerDefinitions(value.controllers)
		if (Object.prototype.hasOwnProperty.call(value, "type") || Object.prototype.hasOwnProperty.call(value, "match"))
			return [validateDefinition(value, null)]
	}
	throw new Error(
		"Definitions must be an array, a single definition, or an object with a definitions/controllers array",
	)
}
