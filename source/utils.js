export function deepEqual(a, b) {
	if (Object.is(a, b)) return true
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
	if (Array.isArray(a) !== Array.isArray(b)) return false
	if (Array.isArray(a)) {
		if (a.length !== b.length) return false
		for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false
		return true
	}
	const aKeys = Object.keys(a)
	const bKeys = Object.keys(b)
	if (aKeys.length !== bKeys.length) return false
	for (const key of aKeys) {
		if (!Object.prototype.hasOwnProperty.call(b, key)) return false
		if (!deepEqual(a[key], b[key])) return false
	}
	return true
}

export function abortError(message = "The operation was aborted") {
	const error = new Error(message)
	error.name = "AbortError"
	return error
}
