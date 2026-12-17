import { STANDARD_MAPPING } from "../input/canonical.js"
import { readRawAxis, readRawButton } from "../input/evaluate.js"

const button = index => ({ type: "button", index })
const analogButton = index => ({ type: "button", index, analog: true })
const axis = index => ({ type: "axis", index })
const legacyHatAxis = (index, direction) => ({ type: "legacyHatAxis", index, direction })

function wiiStick(raw, xIndex, yIndex, deadzone) {
	let x = readRawAxis(raw, xIndex)
	let y = readRawAxis(raw, yIndex)
	if (Math.abs(x) <= deadzone) x = 0
	if (Math.abs(y) <= deadzone) y = 0
	return { x, y }
}

function createWiiRemoteFeatures(context) {
	const wiiRegex = /Mayflash Wiimote/i
	const nunchuck = new Proxy(
		{},
		{
			get(target, property) {
				if (typeof property === "symbol" || property === "then") return undefined
				context.sample()
				const raw = context.getRaw()
				if (property === "Z") return readRawButton(raw, 6).pressed
				if (property === "C") return readRawButton(raw, 7).pressed
				if (property === "stick") return wiiStick(raw, 0, 1, 0.1)
				return undefined
			},
			has(target, property) {
				return property === "Z" || property === "C" || property === "stick"
			},
			ownKeys() {
				return ["Z", "C", "stick"]
			},
			getOwnPropertyDescriptor(target, property) {
				if (property === "Z" || property === "C" || property === "stick")
					return { enumerable: true, configurable: true }
				return undefined
			},
		},
	)
	const aim = new Proxy(
		{},
		{
			get(target, property) {
				if (typeof property === "symbol" || property === "then") return undefined
				context.sample()
				const raw = context.getRaw()
				if (property === "x" || property === "y" || property === "aiming") {
					let x = readRawAxis(raw, 2)
					let y = readRawAxis(raw, 5)
					const deadzone = 0.01
					if (Math.abs(x) < deadzone) x = 0
					if (Math.abs(y) < deadzone) y = 0
					const aiming = x !== 0 || y !== 0
					if (property === "x") return x
					if (property === "y") return y
					return aiming
				}
				return undefined
			},
			has(target, property) {
				return property === "x" || property === "y" || property === "aiming"
			},
			ownKeys() {
				return ["x", "y", "aiming"]
			},
			getOwnPropertyDescriptor(target, property) {
				if (property === "x" || property === "y" || property === "aiming")
					return { enumerable: true, configurable: true }
				return undefined
			},
		},
	)
	const featureObject = {}
	Object.defineProperty(featureObject, "playerNumber", {
		enumerable: true,
		get() {
			context.sample()
			const rawControllers = context.getRawControllers()
			const wiiRemotes = rawControllers.filter(raw => raw && wiiRegex.test(raw.id))
			const raw = context.getRaw()
			if (wiiRemotes.length === 4) {
				const index = wiiRemotes.findIndex(candidate => candidate.index === raw?.index)
				if (index >= 0) return 4 - index
			}
			return "unknown"
		},
	})
	featureObject.nunchuck = nunchuck
	featureObject.aim = aim
	return featureObject
}

export const BUILTIN_DEFINITIONS = Object.freeze([
	Object.freeze({
		type: "xbox 360",
		match: /(XInput STANDARD GAMEPAD|Xbox 360.*Controller)/i,
		mapping: STANDARD_MAPPING,
		details: Object.freeze({ manufacturer: "Microsoft" }),
	}),
	Object.freeze({
		type: "nintendo switch gamecube pro",
		match: /(Fight Pad Pro.*Nintendo Switch|Nintendo Switch.*Fight Pad Pro)/i,
		mapping: Object.freeze({
			a: button(2),
			b: button(1),
			x: button(3),
			y: button(0),
			lb: button(4),
			rb: button(5),
			lt: analogButton(6),
			rt: analogButton(7),
			back: button(8),
			start: button(9),
			ls: button(10),
			rs: button(11),
			guide: button(12),
			misc1: button(13),
			leftStickX: axis(0),
			leftStickY: axis(1),
			rightStickX: axis(2),
			rightStickY: axis(6),
			dpadUp: legacyHatAxis(9, "up"),
			dpadDown: legacyHatAxis(9, "down"),
			dpadLeft: legacyHatAxis(9, "left"),
			dpadRight: legacyHatAxis(9, "right"),
		}),
	}),
	Object.freeze({
		type: "wii remote",
		match: /Mayflash Wiimote/i,
		mapping: Object.freeze({
			a: button(2),
			b: button(3),
			back: button(4),
			start: button(5),
			guide: button(11),
			dpadUp: legacyHatAxis(9, "up"),
			dpadDown: legacyHatAxis(9, "down"),
			dpadLeft: legacyHatAxis(9, "left"),
			dpadRight: legacyHatAxis(9, "right"),
		}),
		extraButtons: Object.freeze({ "1": 0, "2": 1, "-": 4, "+": 5, Home: 11 }),
		details: Object.freeze({ manufacturer: "Mayflash" }),
		features: createWiiRemoteFeatures,
	}),
])
