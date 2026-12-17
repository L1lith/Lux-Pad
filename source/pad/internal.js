const controllerInternals = new WeakMap()

export function setControllerInternal(controller, internal) {
	controllerInternals.set(controller, internal)
}

export function getControllerInternal(controller) {
	return controllerInternals.get(controller) ?? null
}
