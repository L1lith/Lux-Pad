import { createLuxPad as createBaseLuxPad } from "./pad/createPad.js"

export function createLuxPad(options = {}) {
	const normalized =
		typeof options === "object" && options !== null && !Array.isArray(options) ? options : {}
	return createBaseLuxPad({
		...normalized,
		standardMapping: normalized.standardMapping === true,
	})
}

export { createLuxPad as createMappingFreeLuxPad }
export {
	ALL_CANONICAL_INPUTS,
	ANALOG_INPUTS,
	DIGITAL_INPUTS,
	STICK_AXIS_INPUTS,
	TRIGGER_INPUTS,
	STANDARD_MAPPING,
	isCanonicalInput,
	inputKind,
} from "./input/canonical.js"
export { bindingError, bindingsConflict, isBinding, normalizeBinding } from "./input/bindings.js"
export { evaluateInput } from "./input/evaluate.js"
export { normalizeDefinitions } from "./input/resolve.js"
export { parseControllerDefinitions } from "./controllers/definitions.js"
export {
	SDL_TO_CANONICAL,
	parseSDLToken,
	parseMappingString,
	parseGameControllerDB,
	generateCompactDatabase,
} from "./sdl/parser.js"
export {
	parseMappingDatabase,
	serializeMappingDatabase,
	normalizeDatabase,
} from "./sdl/database.js"
export {
	createFingerprint,
	detectPlatform,
	normalizeControllerName,
	parseGamepadId,
	resolveSdlMapping,
} from "./sdl/matcher.js"
export { createActionMapping, mapController, mapActions } from "./actions/actions.js"
export { createRemapSession } from "./remap/capture.js"
export {
	PROFILE_VERSION,
	profileErrors,
	assertValidProfile,
	createProfile,
	parseProfile,
	serializeProfile,
	applyProfile,
	createProfileStore,
} from "./remap/profile.js"
export { deepEqual } from "./utils.js"
