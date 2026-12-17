import { DIGITAL_INPUTS, isDigitalInput } from "../input/canonical.js"
import { cloneBinding } from "../input/bindings.js"
import { evalDigital, evaluateInput, getDPad, getStick, readRawButton } from "../input/evaluate.js"
import { normalizeDefinitions, resolveControllerDescriptor } from "../input/resolve.js"
import { normalizeDatabase } from "../sdl/database.js"
import { readGamepads } from "./snapshot.js"
import { setControllerInternal } from "./internal.js"
import { abortError, deepEqual } from "../utils.js"

function createCache() {
	return {
		mapping: null,
		buttons: new Map(),
		triggers: new Map(),
		sticks: new Map(),
		dPad: null,
		dPadReady: false,
		justPressed: new Map(),
		justReleased: new Map(),
	}
}

function createControllerProxy(state, context) {
	const { sample, isDestroyed } = context
	const views = {}

	const ensureFresh = () => {
		if (!isDestroyed()) sample(false)
		return state
	}

	const getMapping = () => {
		if (state.cache.mapping) return state.cache.mapping
		const mapping = { ...state.baseMapping }
		for (const [name, binding] of Object.entries(state.overrides)) {
			if (binding === null) delete mapping[name]
			else mapping[name] = binding
		}
		state.cache.mapping = mapping
		return mapping
	}

	const getUnresolved = () => {
		if (!state.descriptor.unresolved || state.descriptor.unresolved.length === 0) return []
		const mapping = getMapping()
		return state.descriptor.unresolved.filter(item => {
			if (Object.prototype.hasOwnProperty.call(state.overrides, item.input)) return false
			const binding = mapping[item.input]
			return !binding || binding.type === "hat"
		})
	}

	const cloneMapping = mapping => {
		const copy = {}
		for (const [name, binding] of Object.entries(mapping ?? {})) copy[name] = cloneBinding(binding)
		return copy
	}

	const readButton = property => {
		ensureFresh()
		if (isDigitalInput(property)) {
			if (!state.cache.buttons.has(property))
				state.cache.buttons.set(property, evalDigital(getMapping()[property], state.currentRaw))
			return state.cache.buttons.get(property)
		}
		const extra = state.descriptor.extraButtons
		if (extra && Object.prototype.hasOwnProperty.call(extra, property)) {
			if (!state.cache.buttons.has(property)) {
				const index = extra[property]
				state.cache.buttons.set(property, readRawButton(state.currentRaw, index).pressed)
			}
			return state.cache.buttons.get(property)
		}
		return undefined
	}

	const getButtonsView = () => {
		if (views.buttons) return views.buttons
		const extra = state.descriptor.extraButtons
		const keys = [...DIGITAL_INPUTS, ...(extra ? Object.keys(extra) : [])]
		const target = {}
		for (const key of keys) {
			Object.defineProperty(target, key, {
				enumerable: true,
				configurable: true,
				get() {
					return readButton(key)
				},
			})
		}
		views.buttons = new Proxy(target, {
			get(proxyTarget, property) {
				if (typeof property === "symbol" || property === "then") return undefined
				if (property === "toJSON")
					return () => Object.fromEntries(keys.map(key => [key, readButton(key)]))
				return readButton(property)
			},
			has(proxyTarget, property) {
				if (property === "toJSON") return true
				if (isDigitalInput(property)) return true
				return !!extra && Object.prototype.hasOwnProperty.call(extra, property)
			},
			ownKeys() {
				return keys
			},
			getOwnPropertyDescriptor(proxyTarget, property) {
				return Reflect.getOwnPropertyDescriptor(target, property)
			},
		})
		return views.buttons
	}

	const readTrigger = property => {
		ensureFresh()
		if (!state.cache.triggers.has(property))
			state.cache.triggers.set(property, evaluateInput(property, getMapping(), state.currentRaw))
		return state.cache.triggers.get(property)
	}

	const getTriggersView = () => {
		if (views.triggers) return views.triggers
		const target = {}
		for (const key of ["lt", "rt"]) {
			Object.defineProperty(target, key, {
				enumerable: true,
				configurable: true,
				get() {
					return readTrigger(key)
				},
			})
		}
		views.triggers = new Proxy(target, {
			get(proxyTarget, property) {
				if (typeof property === "symbol" || property === "then") return undefined
				if (property === "toJSON") return () => ({ lt: readTrigger("lt"), rt: readTrigger("rt") })
				if (property === "lt" || property === "rt") return readTrigger(property)
				return undefined
			},
			has(proxyTarget, property) {
				return property === "toJSON" || property === "lt" || property === "rt"
			},
			ownKeys() {
				return ["lt", "rt"]
			},
			getOwnPropertyDescriptor(proxyTarget, property) {
				return Reflect.getOwnPropertyDescriptor(target, property)
			},
		})
		return views.triggers
	}

	const readStick = side => {
		ensureFresh()
		if (!state.cache.sticks.has(side))
			state.cache.sticks.set(side, getStick(getMapping(), state.currentRaw, side, context.deadzone))
		return state.cache.sticks.get(side)
	}

	const getSticksView = () => {
		if (views.sticks) return views.sticks
		const target = {}
		for (const key of ["left", "right"]) {
			Object.defineProperty(target, key, {
				enumerable: true,
				configurable: true,
				get() {
					return readStick(key)
				},
			})
		}
		views.sticks = new Proxy(target, {
			get(proxyTarget, property) {
				if (typeof property === "symbol" || property === "then") return undefined
				if (property === "toJSON") return () => ({ left: readStick("left"), right: readStick("right") })
				if (property === "left" || property === "right") return readStick(property)
				return undefined
			},
			has(proxyTarget, property) {
				return property === "toJSON" || property === "left" || property === "right"
			},
			ownKeys() {
				return ["left", "right"]
			},
			getOwnPropertyDescriptor(proxyTarget, property) {
				return Reflect.getOwnPropertyDescriptor(target, property)
			},
		})
		return views.sticks
	}

	const getDPadValue = () => {
		if (state.cache.dPadReady) return state.cache.dPad
		state.cache.dPad = getDPad(getMapping(), state.currentRaw)
		state.cache.dPadReady = true
		return state.cache.dPad
	}

	const getEdgeView = kind => {
		if (views[kind]) return views[kind]
		views[kind] = new Proxy(
			{},
			{
				get(target, property) {
					if (typeof property === "symbol" || property === "then") return undefined
					ensureFresh()
					const extra = state.descriptor.extraButtons
					const isExtra = !!extra && Object.prototype.hasOwnProperty.call(extra, property)
					if (!isDigitalInput(property) && !isExtra) return undefined
					const cacheMap = kind === "justPressed" ? state.cache.justPressed : state.cache.justReleased
					if (!cacheMap.has(property)) {
						let current
						let previous
						if (isExtra) {
							const index = extra[property]
							current = readRawButton(state.currentRaw, index).pressed
							previous = readRawButton(state.prevRaw, index).pressed
						} else {
							const binding = getMapping()[property]
							current = evalDigital(binding, state.currentRaw)
							previous = evalDigital(binding, state.prevRaw)
						}
						cacheMap.set(property, kind === "justPressed" ? current && !previous : !current && previous)
					}
					return cacheMap.get(property)
				},
				has(target, property) {
					return isDigitalInput(property)
				},
				ownKeys() {
					return [...DIGITAL_INPUTS]
				},
				getOwnPropertyDescriptor(target, property) {
					if (isDigitalInput(property)) return { enumerable: true, configurable: true }
					return undefined
				},
			},
		)
		return views[kind]
	}

	const getRawButtonsView = () => {
		if (views.rawButtons) return views.rawButtons
		views.rawButtons = new Proxy(
			{},
			{
				get(target, property) {
					if (typeof property === "symbol") {
						if (property === Symbol.iterator) {
							ensureFresh()
							const buttons = state.currentRaw?.buttons ?? []
							return buttons[Symbol.iterator].bind(buttons)
						}
						return undefined
					}
					if (property === "then") return undefined
					ensureFresh()
					if (property === "length") return state.currentRaw?.buttons?.length ?? 0
					const index = Number(property)
					if (Number.isInteger(index) && index >= 0) return state.currentRaw?.buttons?.[index]
					return undefined
				},
				ownKeys() {
					ensureFresh()
					const buttons = state.currentRaw?.buttons ?? []
					return buttons.map((_, index) => String(index))
				},
				getOwnPropertyDescriptor(target, property) {
					const index = Number(property)
					if (!Number.isInteger(index) || index < 0) return undefined
					ensureFresh()
					if (index < (state.currentRaw?.buttons?.length ?? 0))
						return { enumerable: true, configurable: true }
					return undefined
				},
				has(target, property) {
					const index = Number(property)
					if (!Number.isInteger(index) || index < 0) return false
					ensureFresh()
					return index < (state.currentRaw?.buttons?.length ?? 0)
				},
			},
		)
		return views.rawButtons
	}

	const getRawAxesView = () => {
		if (views.rawAxes) return views.rawAxes
		views.rawAxes = new Proxy(
			{},
			{
				get(target, property) {
					if (typeof property === "symbol") {
						if (property === Symbol.iterator) {
							ensureFresh()
							const axes = state.currentRaw?.axes ?? []
							return axes[Symbol.iterator].bind(axes)
						}
						return undefined
					}
					if (property === "then") return undefined
					ensureFresh()
					if (property === "length") return state.currentRaw?.axes?.length ?? 0
					const index = Number(property)
					if (Number.isInteger(index) && index >= 0) return state.currentRaw?.axes?.[index]
					return undefined
				},
				ownKeys() {
					ensureFresh()
					const axes = state.currentRaw?.axes ?? []
					return axes.map((_, index) => String(index))
				},
				getOwnPropertyDescriptor(target, property) {
					const index = Number(property)
					if (!Number.isInteger(index) || index < 0) return undefined
					ensureFresh()
					if (index < (state.currentRaw?.axes?.length ?? 0))
						return { enumerable: true, configurable: true }
					return undefined
				},
				has(target, property) {
					const index = Number(property)
					if (!Number.isInteger(index) || index < 0) return false
					ensureFresh()
					return index < (state.currentRaw?.axes?.length ?? 0)
				},
			},
		)
		return views.rawAxes
	}

	const getRawView = () => {
		if (views.raw) return views.raw
		views.raw = new Proxy(
			{},
			{
				get(target, property) {
					if (typeof property === "symbol" || property === "then") return undefined
					ensureFresh()
					const raw = state.currentRaw
					if (!raw) return property === "connected" ? false : undefined
					if (property === "buttons") return getRawButtonsView()
					if (property === "axes") return getRawAxesView()
					return raw[property]
				},
				has(target, property) {
					if (typeof property === "symbol") return false
					ensureFresh()
					return !!state.currentRaw && property in state.currentRaw
				},
				ownKeys() {
					ensureFresh()
					if (!state.currentRaw) return []
					return Object.keys(state.currentRaw)
				},
				getOwnPropertyDescriptor(target, property) {
					ensureFresh()
					if (!state.currentRaw || !(property in state.currentRaw)) return undefined
					return { enumerable: true, configurable: true }
				},
			},
		)
		return views.raw
	}

	const featureObject = state.descriptor.features
		? state.descriptor.features({
				state,
				sample: () => sample(false),
				getRaw: () => state.currentRaw,
				getRawControllers: () => context.getRawControllers(),
			})
		: null
	state.featureObject = featureObject

	const clamp01 = value => (value < 0 ? 0 : value > 1 ? 1 : value)
	const getActuator = () => {
		const raw = state.currentRaw
		if (!raw) return null
		return raw.vibrationActuator ?? raw.hapticActuators?.[0] ?? null
	}
	const getSupportedEffects = actuator => {
		if (!actuator) return []
		if (Array.isArray(actuator.effects)) return [...actuator.effects]
		if (typeof actuator.playEffect === "function") return ["dual-rumble"]
		if (typeof actuator.pulse === "function") return ["dual-rumble"]
		return []
	}
	const normalizeRumbleParams = params => {
		const source = params && typeof params === "object" ? params : {}
		const result = {
			startDelay: Number.isFinite(source.startDelay) ? Math.max(0, source.startDelay) : 0,
			duration: Number.isFinite(source.duration) ? Math.max(0, source.duration) : 200,
			strongMagnitude: clamp01(Number.isFinite(source.strongMagnitude) ? source.strongMagnitude : 0.5),
			weakMagnitude: clamp01(Number.isFinite(source.weakMagnitude) ? source.weakMagnitude : 0.5),
		}
		if (Number.isFinite(source.leftTrigger)) result.leftTrigger = clamp01(source.leftTrigger)
		if (Number.isFinite(source.rightTrigger)) result.rightTrigger = clamp01(source.rightTrigger)
		return result
	}
	const playHaptics = async (effectType = "dual-rumble", params = {}) => {
		ensureFresh()
		const actuator = getActuator()
		if (!actuator) return false
		const normalized = normalizeRumbleParams(params)
		if (typeof actuator.playEffect === "function") {
			if (!getSupportedEffects(actuator).includes(effectType)) return false
			const result = await actuator.playEffect(effectType, normalized)
			return result !== false
		}
		if (typeof actuator.pulse === "function" && effectType === "dual-rumble") {
			const result = await actuator.pulse(normalized.strongMagnitude, normalized.duration)
			return result !== false
		}
		return false
	}
	const stopHaptics = async () => {
		ensureFresh()
		const actuator = getActuator()
		if (!actuator) return false
		if (typeof actuator.reset === "function") {
			await actuator.reset()
			return true
		}
		if (typeof actuator.playEffect === "function" && getSupportedEffects(actuator).includes("dual-rumble")) {
			await actuator.playEffect("dual-rumble", {
				startDelay: 0,
				duration: 1,
				strongMagnitude: 0,
				weakMagnitude: 0,
			})
			return true
		}
		return false
	}
	const hapticsView = {
		get supported() {
			ensureFresh()
			const actuator = getActuator()
			return !!actuator && getSupportedEffects(actuator).length > 0
		},
		get effects() {
			ensureFresh()
			return getSupportedEffects(getActuator())
		},
		play: playHaptics,
		stop: stopHaptics,
	}
	const rumble = params => playHaptics("dual-rumble", params)

	const getControllerName = () => state.descriptor.fingerprint?.name || state.descriptor.details?.name || ""
	const baseProperties = new Set([
		"id",
		"index",
		"connected",
		"type",
		"name",
		"fingerprint",
		"fingerprintKey",
		"platform",
		"mappingSource",
		"baseMappingSource",
		"mapping",
		"unresolvedInputs",
		"details",
		"buttons",
		"triggers",
		"sticks",
		"dPad",
		"justPressed",
		"justReleased",
		"raw",
		"haptics",
		"rumble",
	])

	const buildSnapshot = () => {
		ensureFresh()
		const mapping = getMapping()
		const buttons = {}
		for (const name of DIGITAL_INPUTS)
			buttons[name] = evalDigital(mapping[name], state.currentRaw)
		if (state.descriptor.extraButtons) {
			for (const [name, index] of Object.entries(state.descriptor.extraButtons))
				buttons[name] = readRawButton(state.currentRaw, index).pressed
		}
		const triggers = {
			lt: evaluateInput("lt", mapping, state.currentRaw),
			rt: evaluateInput("rt", mapping, state.currentRaw),
		}
		const sticks = {
			left: getStick(mapping, state.currentRaw, "left", context.deadzone),
			right: getStick(mapping, state.currentRaw, "right", context.deadzone),
		}
		const dPad = getDPad(mapping, state.currentRaw)
		const raw = state.currentRaw
			? {
					index: state.currentRaw.index,
					id: state.currentRaw.id,
					mapping: state.currentRaw.mapping,
					connected: state.currentRaw.connected,
					timestamp: state.currentRaw.timestamp,
					buttons: state.currentRaw.buttons.map(button => ({
						pressed: button.pressed,
						value: button.value,
					})),
					axes: [...state.currentRaw.axes],
				}
			: null
		return {
			id: state.gamepadId,
			index: state.index,
			connected: state.connected,
			type: state.descriptor.type,
			name: getControllerName(),
			fingerprint: state.descriptor.fingerprint,
			fingerprintKey: state.descriptor.fingerprintKey,
			platform: state.descriptor.platform,
			mappingSource: Object.keys(state.overrides).length > 0 ? "user" : state.descriptor.source,
			baseMappingSource: state.descriptor.source,
			mapping: cloneMapping(mapping),
			unresolvedInputs: getUnresolved(),
			details: { ...state.descriptor.details },
			buttons,
			triggers,
			sticks,
			dPad,
			raw,
			haptics: {
				supported: !!getActuator() && getSupportedEffects(getActuator()).length > 0,
				effects: getSupportedEffects(getActuator()),
			},
		}
	}
	const toJSON = () => buildSnapshot()

	const readProperty = property => {
		if (property === "toJSON") return toJSON
		ensureFresh()
		switch (property) {
			case "id":
				return state.gamepadId
			case "index":
				return state.index
			case "connected":
				return state.connected
			case "type":
				return state.descriptor.type
			case "name":
				return getControllerName()
			case "fingerprint":
				return state.descriptor.fingerprint
			case "fingerprintKey":
				return state.descriptor.fingerprintKey
			case "platform":
				return state.descriptor.platform
			case "mappingSource":
				return Object.keys(state.overrides).length > 0 ? "user" : state.descriptor.source
			case "baseMappingSource":
				return state.descriptor.source
			case "mapping":
				return cloneMapping(getMapping())
			case "unresolvedInputs":
				return getUnresolved()
			case "details":
				return { ...state.descriptor.details }
			case "buttons":
				return getButtonsView()
			case "triggers":
				return getTriggersView()
			case "sticks":
				return getSticksView()
			case "dPad":
				return getDPadValue()
			case "justPressed":
				return getEdgeView("justPressed")
			case "justReleased":
				return getEdgeView("justReleased")
			case "raw":
				return getRawView()
			case "haptics":
				return hapticsView
			case "rumble":
				return rumble
			default: {
				if (featureObject && Object.prototype.hasOwnProperty.call(featureObject, property))
					return featureObject[property]
				return undefined
			}
		}
	}

	const featureKeys = featureObject ? Object.keys(featureObject) : []
	const target = {}
	for (const property of [...baseProperties, ...featureKeys]) {
		Object.defineProperty(target, property, {
			enumerable: true,
			configurable: true,
			get() {
				return readProperty(property)
			},
		})
	}
	Object.defineProperty(target, "toJSON", {
		value: toJSON,
		enumerable: false,
		configurable: true,
	})

	const proxy = new Proxy(target, {
		get(proxyTarget, property) {
			if (typeof property === "symbol") {
				if (property === Symbol.toStringTag) return "LuxController"
				if (property === Symbol.for("nodejs.util.inspect.custom")) return () => buildSnapshot()
				return undefined
			}
			if (property === "then") return undefined
			return readProperty(property)
		},
		has(proxyTarget, property) {
			if (typeof property === "symbol") return false
			if (property === "toJSON" || baseProperties.has(property)) return true
			return !!featureObject && Object.prototype.hasOwnProperty.call(featureObject, property)
		},
		ownKeys() {
			return [...baseProperties, ...featureKeys]
		},
		getOwnPropertyDescriptor(proxyTarget, property) {
			if (typeof property === "symbol") return undefined
			if (property === "toJSON")
				return { enumerable: false, configurable: true, value: toJSON, writable: false }
			if (baseProperties.has(property) || featureKeys.includes(property)) {
				const descriptor = Reflect.getOwnPropertyDescriptor(target, property)
				if (descriptor) return descriptor
			}
			return undefined
		},
	})

	const internal = {
		state,
		sample(force = true) {
			return sample(force)
		},
		getRaw: () => state.currentRaw,
		getRawControllers: () => context.getRawControllers(),
		getMapping: () => cloneMapping(getMapping()),
		getBaseMapping: () => cloneMapping(state.baseMapping),
		getOverrides: () => cloneMapping(state.overrides),
		getFingerprint: () => state.descriptor.fingerprint,
		getFingerprintKey: () => state.descriptor.fingerprintKey,
		getDeviceInfo: () => {
			const info = {
				id: state.gamepadId,
				name: state.descriptor.fingerprint?.name || state.descriptor.details?.name || "",
				type: state.descriptor.type,
				platform: state.descriptor.platform,
				fingerprint: state.descriptor.fingerprintKey,
			}
			if (state.descriptor.fingerprint?.vendor) info.vendor = state.descriptor.fingerprint.vendor
			if (state.descriptor.fingerprint?.product) info.product = state.descriptor.fingerprint.product
			return info
		},
		setOverride(name, binding) {
			state.overrides[name] = binding === null ? null : cloneBinding(binding)
			bumpState(state)
		},
		removeOverride(name) {
			if (!Object.prototype.hasOwnProperty.call(state.overrides, name)) return false
			delete state.overrides[name]
			bumpState(state)
			return true
		},
		resetOverrides() {
			state.overrides = {}
			bumpState(state)
		},
		replaceOverrides(overrides) {
			const next = {}
			for (const [name, binding] of Object.entries(overrides ?? {})) {
				next[name] = binding === null ? null : cloneBinding(binding)
			}
			state.overrides = next
			bumpState(state)
		},
		get deadzone() {
			return context.deadzone
		},
	}
	setControllerInternal(proxy, internal)
	return proxy
}

function bumpState(state) {
	state.version++
	state.cache = createCache()
}

export function createLuxPad(options = {}) {
	if (typeof options !== "object" || options === null) options = {}
	const navigatorImpl = options.navigator ?? globalThis.navigator
	if (!navigatorImpl || typeof navigatorImpl.getGamepads !== "function")
		throw new Error("Your browser does not support the Gamepad API.")
	const windowImpl = options.window ?? globalThis.window ?? null
	let database = normalizeDatabase(options.database ?? null)
	const definitions = normalizeDefinitions(options.definitions)
	const standardMapping = options.standardMapping !== false
	const sampleInterval =
		Number.isFinite(options.sampleInterval)
			? Math.max(0, options.sampleInterval)
			: Number.isFinite(options.refreshRate)
				? Math.max(0, options.refreshRate)
				: 16
	const deadzone = Number.isFinite(options.deadzone) ? options.deadzone : 0.12
	if (deadzone < 0 || deadzone >= 1) throw new Error("Deadzone must be between 0 and 1")
	const now =
		typeof options.now === "function"
			? options.now
			: () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now())
	const platformOption = typeof options.platform === "string" ? options.platform : ""

	const controllerStates = new Map()
	const snapshot = {
		raw: null,
		time: -Infinity,
		gamepads: [],
		initialized: false,
	}
	const listeners = {
		controller: [],
		connect: [],
		controllerDisconnected: [],
		disconnect: [],
	}
	const subscribers = new Set()
	let destroyed = false
	let frameLoop = null
	let frameLoopIsInterval = false
	let frameRequest = null

	const listControllers = () =>
		[...controllerStates.values()].sort((a, b) => a.index - b.index).map(state => state.proxy)

	const safeEmit = (eventName, value) => {
		for (const listener of [...listeners[eventName]]) {
			try {
				listener(value)
			} catch (error) {
				if (typeof console !== "undefined" && console.error) console.error(error)
			}
		}
	}

	const emitConnect = controller => {
		safeEmit("controller", controller)
		safeEmit("connect", controller)
	}

	const emitDisconnect = controller => {
		safeEmit("controllerDisconnected", controller)
		safeEmit("disconnect", controller)
	}

	const context = {
		deadzone,
		isDestroyed: () => destroyed,
		getRawControllers: () => snapshot.gamepads,
		sample: (force = false) => sample(force),
	}

	const createState = raw => {
		const descriptor = resolveControllerDescriptor({
			gamepad: raw,
			database,
			definitions,
			platform: platformOption,
			navigatorImpl,
			standardMapping,
		})
		const state = {
			index: raw.index,
			gamepadId: raw.id,
			descriptor,
			baseMapping: descriptor.mapping,
			overrides: {},
			currentRaw: raw,
			prevRaw: raw,
			version: 1,
			connected: true,
			cache: createCache(),
			featureObject: null,
			proxy: null,
		}
		state.proxy = createControllerProxy(state, context)
		return state
	}

	const sample = (force = false, sampleOptions = {}) => {
		if (destroyed) return snapshot
		const currentTime = now()
		const age = currentTime - snapshot.time
		if (!force && snapshot.raw !== null && age >= 0 && age < sampleInterval) return snapshot
		const gamepads = readGamepads(navigatorImpl)
		const wasInitialized = snapshot.initialized
		snapshot.raw = gamepads
		snapshot.time = currentTime
		snapshot.gamepads = gamepads
		snapshot.initialized = true
		const byIndex = new Map(gamepads.map(gamepad => [gamepad.index, gamepad]))
		for (const [index, state] of [...controllerStates.entries()]) {
			const next = byIndex.get(index)
			if (!next || next.id !== state.gamepadId) {
				controllerStates.delete(index)
				state.connected = false
				state.currentRaw = null
				state.prevRaw = null
				bumpState(state)
				if (wasInitialized || sampleOptions.emitConnect) emitDisconnect(state.proxy)
			}
		}
		for (const raw of gamepads) {
			const existing = controllerStates.get(raw.index)
			if (!existing) {
				const state = createState(raw)
				controllerStates.set(raw.index, state)
				if (wasInitialized || sampleOptions.emitConnect) emitConnect(state.proxy)
			} else if (existing.gamepadId === raw.id) {
				existing.prevRaw = existing.currentRaw
				existing.currentRaw = raw
				existing.connected = true
				bumpState(existing)
			}
		}
		return snapshot
	}

	const getEffectiveControllers = () => {
		sample(false)
		return listControllers()
	}

	const findControllers = (search = null, controllers = null) => {
		const pool = controllers === null ? getEffectiveControllers() : controllers
		if (search === null || search === undefined) return pool.slice()
		if (typeof search !== "object" || Array.isArray(search))
			throw new Error("Search must be an object or null")
		const queries = Object.entries(search)
		return pool.filter(controller => {
			if (!controller) return false
			return queries.every(([property, value]) => deepEqual(controller[property], value))
		})
	}

	const findController = (search = null, controllers = null) =>
		findControllers(search, controllers)[0] ?? null

	const addEventListener = (eventName, callback) => {
		if (!Object.prototype.hasOwnProperty.call(listeners, eventName))
			throw new Error("Invalid Event Name")
		if (typeof callback !== "function") throw new Error("Callback must be a function")
		const list = listeners[eventName]
		if (!list.includes(callback)) list.push(callback)
		return () => removeEventListener(eventName, callback)
	}

	const removeEventListener = (eventName, callback) => {
		if (!Object.prototype.hasOwnProperty.call(listeners, eventName))
			throw new Error("Invalid Event Name")
		if (typeof callback !== "function") throw new Error("Callback must be a function")
		const list = listeners[eventName]
		const index = list.indexOf(callback)
		if (index >= 0) list.splice(index, 1)
	}

	const waitForController = (search = null, waitOptions = {}) => {
		const timeout = waitOptions.timeout ?? 30000
		const signal = waitOptions.signal ?? null
		if (signal?.aborted) return Promise.reject(abortError())
		const existing = findController(search)
		if (existing) return Promise.resolve(existing)
		return new Promise((resolve, reject) => {
			let settled = false
			let timer = null
			const cleanup = () => {
				removeEventListener("controller", onController)
				if (timer !== null) clearTimeout(timer)
				if (signal && onAbort) signal.removeEventListener("abort", onAbort)
			}
			const finishResolve = controller => {
				if (settled) return
				settled = true
				cleanup()
				resolve(controller)
			}
			const finishReject = error => {
				if (settled) return
				settled = true
				cleanup()
				reject(error)
			}
			const onController = controller => {
				const match = findController(search, [controller])
				if (match) finishResolve(match)
			}
			const onAbort = signal
				? () => finishReject(abortError())
				: null
			addEventListener("controller", onController)
			if (signal && onAbort) signal.addEventListener("abort", onAbort, { once: true })
			if (Number.isFinite(timeout) && timeout > 0) {
				timer = setTimeout(() => {
					const error = new Error(
						`Timed out after ${timeout / 1000} seconds (this can be configured)`,
					)
					error.name = "TimeoutError"
					finishReject(error)
				}, timeout)
			}
		})
	}

	const tickSubscribers = () => {
		if (destroyed) return
		sample(true)
		const controllers = listControllers()
		for (const callback of [...subscribers]) {
			try {
				callback(controllers)
			} catch (error) {
				if (typeof console !== "undefined" && console.error) console.error(error)
			}
		}
	}

	const startFrameLoop = () => {
		if (frameLoop !== null || destroyed) return
		const raf =
			(typeof options.requestAnimationFrame === "function" && options.requestAnimationFrame) ||
			(windowImpl && typeof windowImpl.requestAnimationFrame === "function"
				? windowImpl.requestAnimationFrame.bind(windowImpl)
				: typeof globalThis.requestAnimationFrame === "function"
					? globalThis.requestAnimationFrame.bind(globalThis)
					: null)
		if (raf) {
			frameLoopIsInterval = false
			const step = () => {
				if (subscribers.size === 0 || destroyed) {
					frameLoop = null
					frameRequest = null
					return
				}
				tickSubscribers()
				frameRequest = raf(step)
				frameLoop = frameRequest
			}
			frameRequest = raf(step)
			frameLoop = frameRequest
		} else {
			frameLoopIsInterval = true
			frameLoop = setInterval(tickSubscribers, Math.max(1, sampleInterval || 16))
		}
	}

	const stopFrameLoop = () => {
		if (frameLoop === null) return
		if (frameLoopIsInterval) clearInterval(frameLoop)
		else {
			const cancel =
				(typeof options.cancelAnimationFrame === "function" && options.cancelAnimationFrame) ||
				(windowImpl && typeof windowImpl.cancelAnimationFrame === "function"
					? windowImpl.cancelAnimationFrame.bind(windowImpl)
					: typeof globalThis.cancelAnimationFrame === "function"
						? globalThis.cancelAnimationFrame.bind(globalThis)
						: null)
			if (cancel) cancel(frameRequest ?? frameLoop)
		}
		frameLoop = null
		frameRequest = null
	}

	const subscribe = callback => {
		if (typeof callback !== "function") throw new Error("Callback must be a function")
		subscribers.add(callback)
		if (subscribers.size === 1) startFrameLoop()
		return () => {
			subscribers.delete(callback)
			if (subscribers.size === 0) stopFrameLoop()
		}
	}

	const handleGamepadEvent = () => {
		if (destroyed) return
		sample(true, { emitConnect: true })
		if (typeof queueMicrotask === "function") {
			queueMicrotask(() => {
				if (!destroyed) sample(true, { emitConnect: true })
			})
		}
	}

	if (windowImpl && typeof windowImpl.addEventListener === "function") {
		windowImpl.addEventListener("gamepadconnected", handleGamepadEvent)
		windowImpl.addEventListener("gamepaddisconnected", handleGamepadEvent)
	}

	const destroy = () => {
		if (destroyed) return
		destroyed = true
		stopFrameLoop()
		subscribers.clear()
		for (const list of Object.values(listeners)) list.length = 0
		if (windowImpl && typeof windowImpl.removeEventListener === "function") {
			windowImpl.removeEventListener("gamepadconnected", handleGamepadEvent)
			windowImpl.removeEventListener("gamepaddisconnected", handleGamepadEvent)
		}
		for (const state of controllerStates.values()) {
			state.connected = false
			state.currentRaw = null
			state.prevRaw = null
			bumpState(state)
		}
		controllerStates.clear()
	}

	const setDatabase = nextDatabase => {
		database = normalizeDatabase(nextDatabase)
		for (const state of controllerStates.values()) {
			const raw = state.currentRaw
			if (!raw) continue
			const descriptor = resolveControllerDescriptor({
				gamepad: raw,
				database,
				definitions,
				platform: platformOption,
				navigatorImpl,
				standardMapping,
			})
			state.descriptor = descriptor
			state.baseMapping = descriptor.mapping
			bumpState(state)
		}
	}

	return {
		get controllers() {
			return getEffectiveControllers()
		},
		getControllers: getEffectiveControllers,
		findControllers,
		findController,
		waitForController,
		addEventListener,
		removeEventListener,
		on: addEventListener,
		off: removeEventListener,
		onController: callback => addEventListener("controller", callback),
		onGamepad: callback => addEventListener("controller", callback),
		subscribe,
		refresh: () => sample(true),
		setDatabase,
		destroy,
		get destroyed() {
			return destroyed
		},
		get sampleInterval() {
			return sampleInterval
		},
		get deadzone() {
			return deadzone
		},
	}
}
