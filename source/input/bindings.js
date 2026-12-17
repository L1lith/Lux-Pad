import { valid } from "sandhands"
import { inputKind } from "./canonical.js"

const BINDING_TYPES = new Set(["button", "axis", "hat", "legacyHatAxis"])

const BINDING_FORMAT = {
	type: String,
	index: Number,
	sign: Number,
	invert: Boolean,
	threshold: Number,
	analog: Boolean,
	mode: String,
	min: Number,
	max: Number,
}

export function bindingError(binding) {
	if (binding === null || binding === undefined) return null
	if (typeof binding !== "object" || Array.isArray(binding)) return "Binding must be an object or null"
	if (!valid(binding, BINDING_FORMAT, { strict: false, allOptional: true }))
		return "Binding has invalid field types"
	if (!BINDING_TYPES.has(binding.type)) return `Unknown binding type: ${String(binding.type)}`
	if (!Number.isInteger(binding.index) || binding.index < 0) return "Binding index must be a non-negative integer"
	if (binding.sign !== undefined && binding.sign !== 1 && binding.sign !== -1) return "Binding sign must be 1 or -1"
	if (binding.threshold !== undefined && (!Number.isFinite(binding.threshold) || binding.threshold < 0 || binding.threshold > 1))
		return "Binding threshold must be a number between 0 and 1"
	if (binding.min !== undefined && !Number.isFinite(binding.min)) return "Binding min must be finite"
	if (binding.max !== undefined && !Number.isFinite(binding.max)) return "Binding max must be finite"
	if (binding.min !== undefined && binding.max !== undefined && binding.min === binding.max)
		return "Binding min and max must differ"
	if (
		binding.direction !== undefined &&
		typeof binding.direction !== "string" &&
		typeof binding.direction !== "number"
	)
		return "Binding direction must be a string or number"
	return null
}

export function isBinding(binding) {
	return typeof binding === "object" && binding !== null && bindingError(binding) === null
}

export function normalizeBinding(binding, targetInput) {
	if (binding === null || binding === undefined) return null
	const error = bindingError(binding)
	if (error) throw new Error(error)
	const kind = inputKind(targetInput)
	const result = { type: binding.type, index: binding.index }
	if (binding.type === "button") {
		if (kind === "trigger" || kind === "stickAxis") result.analog = true
		return result
	}
	if (binding.type === "axis") {
		if (kind === "digital") {
			result.sign = binding.sign === -1 ? -1 : 1
			result.threshold = binding.threshold ?? 0.5
			if (binding.invert) result.invert = true
			return result
		}
		if (binding.analog) result.analog = true
		if (binding.mode) result.mode = binding.mode
		if (binding.invert || binding.sign === -1) result.invert = true
		if (kind === "trigger") result.mode = "trigger"
		if (binding.min !== undefined) result.min = binding.min
		if (binding.max !== undefined) result.max = binding.max
		return result
	}
	if (binding.type === "legacyHatAxis") {
		result.direction = binding.direction
		return result
	}
	result.direction = binding.direction
	return result
}

export function bindingsConflict(a, b) {
	if (!a || !b) return false
	if (a.type !== b.type) return false
	if (a.type === "hat" || a.type === "legacyHatAxis") {
		if (a.index !== b.index) return false
		if (a.direction === undefined || b.direction === undefined) return true
		return String(a.direction) === String(b.direction)
	}
	if (a.type === "button") return a.index === b.index
	if (a.type === "axis") {
		if (a.index !== b.index) return false
		if (a.sign === undefined || b.sign === undefined) return true
		return a.sign === b.sign
	}
	return false
}

export function cloneBinding(binding) {
	return binding ? { ...binding } : binding
}
