export function toSnapshot(gamepad, fallbackIndex = 0) {
	const buttons = Array.from(gamepad?.buttons ?? [], button => ({
		pressed: !!button?.pressed,
		value: Number.isFinite(button?.value) ? button.value : button?.pressed ? 1 : 0,
	}))
	const axes = Array.from(gamepad?.axes ?? [], value => (Number.isFinite(value) ? value : 0))
	return {
		index: Number.isInteger(gamepad?.index) ? gamepad.index : fallbackIndex,
		id: String(gamepad?.id ?? ""),
		mapping: String(gamepad?.mapping ?? ""),
		connected: gamepad?.connected !== false,
		buttons,
		axes,
		timestamp: Number.isFinite(gamepad?.timestamp) ? gamepad.timestamp : 0,
		vibrationActuator: gamepad?.vibrationActuator ?? gamepad?.hapticActuators?.[0] ?? null,
	}
}

export function readGamepads(navigatorImpl) {
	const rawList = navigatorImpl.getGamepads()
	const list = Array.from(rawList ?? [])
	const snapshots = []
	for (let i = 0; i < list.length; i++) {
		const gamepad = list[i]
		if (!gamepad || gamepad.connected === false) continue
		snapshots.push(toSnapshot(gamepad, i))
	}
	return snapshots
}
