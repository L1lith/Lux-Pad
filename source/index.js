import { createLuxPad as createBaseLuxPad } from "./pad/createPad.js"
import { normalizeDefinitions } from "./input/resolve.js"
import { BUILTIN_DEFINITIONS } from "./controllers/builtins.js"
import { SDL_DATABASE, SDL_DB_META } from "./sdl/generated.js"

export function createLuxPad(options = {}) {
	const normalized =
		typeof options === "object" && options !== null && !Array.isArray(options) ? options : {}
	const customDefinitions = normalizeDefinitions(normalized.definitions)
	const database = normalized.database !== undefined ? normalized.database : SDL_DATABASE
	return createBaseLuxPad({
		...normalized,
		database,
		definitions: [...customDefinitions, ...BUILTIN_DEFINITIONS],
	})
}

export { createLuxPad as createCoreLuxPad } from "./core.js"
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
export { normalizeDefinitions } from "./input/resolve.js"
export { BUILTIN_DEFINITIONS } from "./controllers/builtins.js"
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
