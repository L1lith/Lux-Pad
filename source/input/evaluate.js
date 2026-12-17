import { inputKind } from "./canonical.js"

const clamp = (value, min, max) => (value < min ? min : value > max ? max : value)

export function readRawButton(raw, index) {
	const button = raw?.buttons?.[index]
	if (!button) return { pressed: false, value: 0 }
	return {
		pressed: !!button.pressed,
		value: Number.isFinite(button.value) ? button.value : button.pressed ? 1 : 0,
	}
}

export function readRawAxis(raw, index) {
	const value = raw?.axes?.[index]
	return Number.isFinite(value) ? value : 0
}

function decodeLegacyHatAxis(rawValue) {
	let x, y
	if (rawValue >= 1.01) return { x: 0, y: 0 }
	if (rawValue <= -0.99 || Math.abs(rawValue) <= 0.15) x = 0
	else if (rawValue > 0) x = -1
	else x = 1
	if (rawValue > 1.01 || Math.abs(Math.abs(rawValue) - 0.7) <= 0.1 || Math.abs(rawValue + 0.4) <= 0.1) y = 0
	else if (Math.abs(rawValue) > 0.5) y = -1
	else y = 1
	return { x, y }
}

export function evalDigital(binding, raw) {
	if (!binding) return false
	switch (binding.type) {
		case "button":
			return readRawButton(raw, binding.index).pressed
		case "axis": {
			let value = readRawAxis(raw, binding.index)
			if (binding.invert) value = -value
			const threshold = binding.threshold ?? 0.5
			if (binding.sign === 1) return value >= threshold
			if (binding.sign === -1) return value <= -threshold
			return Math.abs(value) >= threshold
		}
		case "legacyHatAxis": {
			const value = readRawAxis(raw, binding.index)
			const point = decodeLegacyHatAxis(value)
			if (binding.direction === "left") return point.x === -1
			if (binding.direction === "right") return point.x === 1
			if (binding.direction === "up") return point.y === -1
			if (binding.direction === "down") return point.y === 1
			return false
		}
		case "hat":
			return false
		default:
			return false
	}
}

export function evalAnalog(binding, raw, kind) {
	if (!binding) return 0
	if (binding.type === "button") {
		const button = readRawButton(raw, binding.index)
		if (kind === "trigger") return clamp(button.value, 0, 1)
		return clamp(button.value, 0, 1)
	}
	if (binding.type !== "axis") return 0
	let value = readRawAxis(raw, binding.index)
	if (binding.invert) value = -value
	if (kind === "trigger") {
		if (binding.min !== undefined && binding.max !== undefined) {
			const span = binding.max - binding.min
			return clamp((value - binding.min) / span, 0, 1)
		}
		return clamp((value + 1) / 2, 0, 1)
	}
	if (binding.min !== undefined && binding.max !== undefined) {
		const min = Math.min(binding.min, binding.max)
		const max = Math.max(binding.min, binding.max)
		const center = (min + max) / 2
		const half = (max - min) / 2
		return half === 0 ? 0 : clamp((value - center) / half, -1, 1)
	}
	return clamp(value, -1, 1)
}

export function evaluateInput(name, mapping, raw) {
	if (!mapping) {
		return inputKind(name) === "digital" ? false : 0
	}
	const binding = mapping[name]
	const kind = inputKind(name)
	if (kind === "digital") return evalDigital(binding, raw)
	if (kind === "trigger") return evalAnalog(binding, raw, "trigger")
	if (kind === "stickAxis") return evalAnalog(binding, raw, "stickAxis")
	return undefined
}

export function applyRadialDeadzone(x, y, deadzone) {
	const dz = clamp(Number.isFinite(deadzone) ? deadzone : 0, 0, 0.99)
	const magnitude = Math.hypot(x, y)
	if (magnitude <= dz) return { x: 0, y: 0 }
	const scaled = clamp((magnitude - dz) / (1 - dz), 0, 1)
	const ratio = scaled / magnitude
	return { x: clamp(x * ratio, -1, 1), y: clamp(y * ratio, -1, 1) }
}

export function getStick(mapping, raw, side, deadzone) {
	const x = evalAnalog(mapping?.[`${side}StickX`], raw, "stickAxis")
	const y = evalAnalog(mapping?.[`${side}StickY`], raw, "stickAxis")
	return applyRadialDeadzone(x, y, deadzone)
}

export function getDPad(mapping, raw) {
	const left = evalDigital(mapping?.dpadLeft, raw)
	const right = evalDigital(mapping?.dpadRight, raw)
	const up = evalDigital(mapping?.dpadUp, raw)
	const down = evalDigital(mapping?.dpadDown, raw)
	return { x: (right ? 1 : 0) - (left ? 1 : 0), y: (down ? 1 : 0) - (up ? 1 : 0) }
}
