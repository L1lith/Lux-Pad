export const DIGITAL_INPUTS = Object.freeze([
	"a",
	"b",
	"x",
	"y",
	"lb",
	"rb",
	"back",
	"start",
	"guide",
	"ls",
	"rs",
	"dpadUp",
	"dpadDown",
	"dpadLeft",
	"dpadRight",
	"paddle1",
	"paddle2",
	"paddle3",
	"paddle4",
	"touchpad",
	"misc1",
	"misc2",
	"misc3",
	"misc4",
])

export const TRIGGER_INPUTS = Object.freeze(["lt", "rt"])

export const STICK_AXIS_INPUTS = Object.freeze(["leftStickX", "leftStickY", "rightStickX", "rightStickY"])

export const ANALOG_INPUTS = Object.freeze([...TRIGGER_INPUTS, ...STICK_AXIS_INPUTS])

export const ALL_CANONICAL_INPUTS = Object.freeze([...DIGITAL_INPUTS, ...ANALOG_INPUTS])

const digitalSet = new Set(DIGITAL_INPUTS)
const triggerSet = new Set(TRIGGER_INPUTS)
const stickAxisSet = new Set(STICK_AXIS_INPUTS)
const canonicalSet = new Set(ALL_CANONICAL_INPUTS)

export const isDigitalInput = name => digitalSet.has(name)
export const isTriggerInput = name => triggerSet.has(name)
export const isStickAxisInput = name => stickAxisSet.has(name)
export const isCanonicalInput = name => canonicalSet.has(name)

export function inputKind(name) {
	if (digitalSet.has(name)) return "digital"
	if (triggerSet.has(name)) return "trigger"
	if (stickAxisSet.has(name)) return "stickAxis"
	return null
}

const button = index => Object.freeze({ type: "button", index })
const analogButton = index => Object.freeze({ type: "button", index, analog: true })
const axis = index => Object.freeze({ type: "axis", index })

export const STANDARD_MAPPING = Object.freeze({
	a: button(0),
	b: button(1),
	x: button(2),
	y: button(3),
	lb: button(4),
	rb: button(5),
	lt: analogButton(6),
	rt: analogButton(7),
	back: button(8),
	start: button(9),
	ls: button(10),
	rs: button(11),
	dpadUp: button(12),
	dpadDown: button(13),
	dpadLeft: button(14),
	dpadRight: button(15),
	guide: button(16),
	leftStickX: axis(0),
	leftStickY: axis(1),
	rightStickX: axis(2),
	rightStickY: axis(3),
})

export const STICK_INPUTS = Object.freeze(["leftStick", "rightStick"])

export const ACTION_STICK_ALIASES = Object.freeze({
	leftStick: { x: "leftStickX", y: "leftStickY" },
	rightStick: { x: "rightStickX", y: "rightStickY" },
})
