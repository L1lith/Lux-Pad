import { createLuxPad as createBaseLuxPad } from "./pad/createPad.js"
import { SDL_DATABASE, SDL_DB_META } from "./sdl/generated.js"

export function createLuxPad(options = {}) {
	if (options && typeof options === "object" && !Array.isArray(options) && options.database !== undefined)
		return createBaseLuxPad(options)
	return createBaseLuxPad({ ...(options && typeof options === "object" ? options : {}), database: SDL_DATABASE })
}

export { createBaseLuxPad as createCoreLuxPad }
export { SDL_DATABASE, SDL_DB_META }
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
export { BUILTIN_DEFINITIONS } from "./controllers/builtins.js"
export {
	SDL_TO_CANONICAL,
	parseSDLToken,
	parseMappingString,
	parseGameControllerDB,
	generateCompactDatabase,
} from "./sdl/parser.js"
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
