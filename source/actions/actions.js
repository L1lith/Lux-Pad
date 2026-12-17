import {
	ACTION_STICK_ALIASES,
	isCanonicalInput,
	isDigitalInput,
	isStickAxisInput,
	isTriggerInput,
} from "../input/canonical.js"

const ACTION_MAPPING_MARK = Symbol("luxPad.actionMapping")

function normalizeActionInputs(value) {
	if (typeof value === "string") return [value]
	if (Array.isArray(value) && value.every(entry => typeof entry === "string")) return [...value]
	throw new Error("Action mappings must be an input name or an array of input names")
}

export function createActionMapping(definition) {
	if (typeof definition !== "object" || definition === null || Array.isArray(definition))
		throw new Error("Action mapping must be an object")
	const entries = Object.entries(definition)
	if (entries.length === 0) throw new Error("Action mapping must contain at least one action")
	const normalized = {}
	for (const [action, value] of entries) {
		if (!action) throw new Error("Action names must be non-empty strings")
		const inputs = normalizeActionInputs(value)
		if (inputs.length === 0) throw new Error(`Action "${action}" must map to at least one input`)
		for (const input of inputs) {
			if (!isCanonicalInput(input) && !Object.prototype.hasOwnProperty.call(ACTION_STICK_ALIASES, input))
				throw new Error(`Unknown input "${input}" in action "${action}"`)
		}
		normalized[action] = Object.freeze(inputs)
	}
	Object.defineProperty(normalized, ACTION_MAPPING_MARK, { value: true, enumerable: false })
	return Object.freeze(normalized)
}

function evaluatedInput(controller, input) {
	if (Object.prototype.hasOwnProperty.call(ACTION_STICK_ALIASES, input)) return controller.sticks[input === "leftStick" ? "left" : "right"]
	if (isDigitalInput(input)) return controller.buttons[input]
	if (isTriggerInput(input)) return controller.triggers[input]
	if (isStickAxisInput(input)) {
		const side = input.startsWith("left") ? "left" : "right"
		const axis = input.endsWith("X") ? "x" : "y"
		return controller.sticks[side][axis]
	}
	return false
}

function actionValue(controller, inputs) {
	if (inputs.length === 1) return evaluatedInput(controller, inputs[0])
	if (inputs.every(isTriggerInput)) {
		let max = 0
		for (const input of inputs) {
			const value = controller.triggers[input]
			if (value > max) max = value
		}
		return max
	}
	for (const input of inputs) {
		const value = evaluatedInput(controller, input)
		if (typeof value === "boolean" && value) return true
		if (typeof value === "number" && Math.abs(value) > 0.5) return true
		if (value && typeof value === "object" && Math.hypot(value.x ?? 0, value.y ?? 0) > 0.2) return true
	}
	return false
}

export function mapController(controller, definition) {
	if (typeof controller !== "object" || controller === null)
		throw new Error("Expected a Lux controller")
	const mapping = definition?.[ACTION_MAPPING_MARK] ? definition : createActionMapping(definition)
	const actions = new Proxy(
		{},
		{
			get(target, property) {
				if (typeof property === "symbol" || property === "then") return undefined
				if (!Object.prototype.hasOwnProperty.call(mapping, property)) return undefined
				return actionValue(controller, mapping[property])
			},
			has(target, property) {
				return Object.prototype.hasOwnProperty.call(mapping, property)
			},
			ownKeys() {
				return Object.keys(mapping)
			},
			getOwnPropertyDescriptor(target, property) {
				if (Object.prototype.hasOwnProperty.call(mapping, property))
					return { enumerable: true, configurable: true }
				return undefined
			},
		},
	)
	return new Proxy(
		{},
		{
			get(target, property) {
				if (typeof property === "symbol" || property === "then") return undefined
				if (property === "actions") return actions
				if (property === "controller" || property === "luxController") return controller
				return controller[property]
			},
			has(target, property) {
				return property === "actions" || property in controller
			},
			ownKeys() {
				return [...new Set([...Reflect.ownKeys(controller), "actions"])]
			},
			getOwnPropertyDescriptor(target, property) {
				if (property === "actions") return { enumerable: true, configurable: true }
				return Object.getOwnPropertyDescriptor(controller, property)
			},
		},
	)
}

export const mapActions = mapController
