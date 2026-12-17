import { createLuxPad } from "../source/index.js"

export function makeGamepad(options = {}) {
	const {
		index = 0,
		id = "Test Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)",
		mapping = "standard",
		buttonCount = 17,
		axisCount = 4,
	} = options
	const buttons = Array.from({ length: buttonCount }, () => ({ pressed: false, value: 0 }))
	const axes = Array.from({ length: axisCount }, () => 0)
	return {
		index,
		id,
		mapping,
		connected: true,
		buttons,
		axes,
		timestamp: 0,
	}
}

export function setButton(gamepad, index, pressed, value = pressed ? 1 : 0) {
	if (!gamepad.buttons[index]) gamepad.buttons[index] = { pressed: false, value: 0 }
	gamepad.buttons[index].pressed = !!pressed
	gamepad.buttons[index].value = value
}

export function setAxis(gamepad, index, value) {
	while (gamepad.axes.length <= index) gamepad.axes.push(0)
	gamepad.axes[index] = value
}

export function createMockWindow() {
	const listeners = new Map()
	return {
		addEventListener(type, callback) {
			if (!listeners.has(type)) listeners.set(type, [])
			listeners.get(type).push(callback)
		},
		removeEventListener(type, callback) {
			const list = listeners.get(type)
			if (!list) return
			const index = list.indexOf(callback)
			if (index >= 0) list.splice(index, 1)
		},
		dispatch(type, event) {
			for (const callback of [...(listeners.get(type) ?? [])]) callback(event)
		},
		listeners,
	}
}

export function setupPad(options = {}) {
	const state = {
		gamepads: [],
		time: 0,
		calls: 0,
	}
	const navigator = {
		platform: options.platform ?? "Win32",
		getGamepads() {
			state.calls++
			return state.gamepads
		},
	}
	const window = options.window === null ? null : createMockWindow()
	const { platform, window: ignoredWindow, ...padOptions } = options
	const lux = createLuxPad({
		navigator,
		window,
		now: () => state.time,
		sampleInterval: 16,
		...padOptions,
	})
	return {
		state,
		navigator,
		window,
		lux,
		advance(ms = 20) {
			state.time += ms
		},
		addGamepad(gamepad) {
			state.gamepads[gamepad.index] = gamepad
			return gamepad
		},
		removeGamepad(index) {
			delete state.gamepads[index]
		},
		readController(search = {}) {
			state.time += 20
			return lux.findController(search)
		},
	}
}
