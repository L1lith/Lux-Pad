import { valid } from "sandhands"
import { isCanonicalInput } from "../input/canonical.js"
import { bindingError, cloneBinding } from "../input/bindings.js"
import { getControllerInternal } from "../pad/internal.js"

export const PROFILE_VERSION = 1

const PROFILE_FORMAT = {
	version: Number,
	device: Object,
	overrides: Object,
}

const DEVICE_FORMAT = {
	id: String,
	name: String,
	type: String,
	platform: String,
	fingerprint: String,
}

export function profileErrors(profile) {
	const errors = []
	if (typeof profile !== "object" || profile === null || Array.isArray(profile)) {
		return ["Profile must be an object"]
	}
	if (!valid(profile, PROFILE_FORMAT, { strict: false })) {
		errors.push("Profile must contain version, device and overrides")
		return errors
	}
	if (profile.version !== PROFILE_VERSION) errors.push(`Unsupported profile version: ${profile.version}`)
	if (typeof profile.device !== "object" || profile.device === null || Array.isArray(profile.device)) {
		errors.push("Profile device must be an object")
	} else {
		if (!valid(profile.device, DEVICE_FORMAT, { strict: false, allOptional: true }))
			errors.push("Profile device fields have invalid types")
		for (const key of ["vendor", "product"]) {
			if (profile.device[key] !== undefined && profile.device[key] !== null && typeof profile.device[key] !== "string")
				errors.push(`Profile device.${key} must be a string or null`)
		}
		if (typeof profile.device.fingerprint !== "string" || profile.device.fingerprint.length === 0)
			errors.push("Profile device.fingerprint must be a non-empty string")
	}
	if (typeof profile.overrides !== "object" || profile.overrides === null || Array.isArray(profile.overrides)) {
		errors.push("Profile overrides must be an object")
	} else {
		for (const [input, binding] of Object.entries(profile.overrides)) {
			if (!isCanonicalInput(input)) {
				errors.push(`Unknown canonical input in profile: ${input}`)
				continue
			}
			const error = bindingError(binding)
			if (error) errors.push(`${input}: ${error}`)
		}
	}
	return errors
}

export function assertValidProfile(profile) {
	const errors = profileErrors(profile)
	if (errors.length > 0) throw new Error(`Invalid profile: ${errors.join("; ")}`)
	return profile
}

export function createProfile(device, overrides = {}) {
	const profile = {
		version: PROFILE_VERSION,
		device: { ...device },
		overrides: {},
	}
	for (const [input, binding] of Object.entries(overrides)) {
		profile.overrides[input] = binding === null ? null : cloneBinding(binding)
	}
	assertValidProfile(profile)
	return profile
}

export function parseProfile(input) {
	let value = input
	if (typeof input === "string") {
		try {
			value = JSON.parse(input)
		} catch (error) {
			throw new Error("Invalid profile JSON")
		}
	}
	assertValidProfile(value)
	const device = {}
	for (const key of ["id", "name", "type", "vendor", "product", "platform", "fingerprint"]) {
		if (value.device[key] !== undefined && value.device[key] !== null) device[key] = value.device[key]
	}
	const overrides = {}
	for (const [name, binding] of Object.entries(value.overrides)) {
		overrides[name] = binding === null ? null : { ...binding }
	}
	return { version: PROFILE_VERSION, device, overrides }
}

export function serializeProfile(profile) {
	return JSON.stringify(parseProfile(profile))
}

export function applyProfile(controller, profile) {
	const internal = getControllerInternal(controller)
	if (!internal) throw new Error("Expected a Lux controller proxy")
	const normalized = parseProfile(profile)
	internal.replaceOverrides(normalized.overrides)
	return normalized
}

function emptyStore() {
	return { version: 1, profiles: {} }
}

export function createProfileStore(options = {}) {
	const key = options.key ?? "lux-pad-profiles"
	const storage = options.storage ?? globalThis.localStorage
	if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function")
		throw new Error("Profile storage requires getItem and setItem methods")
	const readStore = () => {
		const raw = storage.getItem(key)
		if (!raw) return emptyStore()
		try {
			const parsed = JSON.parse(raw)
			if (parsed && parsed.version === 1 && typeof parsed.profiles === "object" && parsed.profiles !== null)
				return { version: 1, profiles: { ...parsed.profiles } }
		} catch (error) {
			// Corrupt storage falls back to an empty store.
		}
		return emptyStore()
	}
	const writeStore = store => {
		storage.setItem(key, JSON.stringify(store))
	}
	const save = profile => {
		const normalized = parseProfile(profile)
		const store = readStore()
		store.profiles[normalized.device.fingerprint] = normalized
		writeStore(store)
		return normalized
	}
	const load = fingerprint => {
		if (typeof fingerprint !== "string" || fingerprint.length === 0) return null
		const store = readStore()
		const profile = store.profiles[fingerprint]
		if (!profile) return null
		try {
			return parseProfile(profile)
		} catch (error) {
			return null
		}
	}
	const loadForController = controller => {
		const internal = getControllerInternal(controller)
		if (!internal) return null
		return load(internal.getFingerprintKey())
	}
	const remove = fingerprint => {
		const store = readStore()
		if (!Object.prototype.hasOwnProperty.call(store.profiles, fingerprint)) return false
		delete store.profiles[fingerprint]
		writeStore(store)
		return true
	}
	const list = () => {
		const store = readStore()
		const profiles = []
		for (const profile of Object.values(store.profiles)) {
			try {
				profiles.push(parseProfile(profile))
			} catch (error) {
				// Skip invalid entries.
			}
		}
		return profiles
	}
	const clear = () => writeStore(emptyStore())
	return { save, load, loadForController, remove, list, clear, key }
}
