import { ALL_CANONICAL_INPUTS, isCanonicalInput } from "../input/canonical.js"
import { bindingError, bindingsConflict, cloneBinding, normalizeBinding } from "../input/bindings.js"
import { readRawAxis } from "../input/evaluate.js"
import { getControllerInternal } from "../pad/internal.js"
import { abortError } from "../utils.js"
import { createProfile, parseProfile } from "./profile.js"

function ignoredBy(binding, ignored) {
	for (const candidate of ignored) {
		if (!candidate) continue
		if (candidate.type === binding.type && candidate.index === binding.index) {
			if (binding.type !== "axis") return true
			if (candidate.sign === undefined || binding.sign === undefined || candidate.sign === binding.sign) return true
		}
	}
	return false
}

function schedulePoll(callback, pollInterval, options) {
	const raf =
		(typeof options.requestAnimationFrame === "function" && options.requestAnimationFrame) ||
		(typeof globalThis.requestAnimationFrame === "function"
			? globalThis.requestAnimationFrame.bind(globalThis)
			: null)
	if (raf) {
		let cancelled = false
		let handle = raf(() => {
			if (!cancelled) callback()
		})
		return () => {
			cancelled = true
			const cancel =
				(typeof options.cancelAnimationFrame === "function" && options.cancelAnimationFrame) ||
				(typeof globalThis.cancelAnimationFrame === "function"
					? globalThis.cancelAnimationFrame.bind(globalThis)
					: null)
			if (cancel) cancel(handle)
		}
	}
	const timer = setTimeout(callback, pollInterval)
	return () => clearTimeout(timer)
}

export function createRemapSession(controller, options = {}) {
	const internal = getControllerInternal(controller)
	if (!internal) throw new Error("Expected a Lux controller proxy")
	const pollInterval = Number.isFinite(options.pollInterval) ? Math.max(1, options.pollInterval) : 16

	const captureNext = captureOptions => {
		const config = captureOptions ?? {}
		const threshold = Number.isFinite(config.threshold) ? config.threshold : 0.5
		const timeout = Number.isFinite(config.timeout) ? config.timeout : 0
		const signal = config.signal ?? null
		const ignored = Array.isArray(config.ignore) ? config.ignore : []
		if (signal?.aborted) return Promise.reject(abortError())
		internal.sample(true)
		const baseline = internal.getRaw()
		if (!baseline) return Promise.reject(new Error("Controller is not connected"))
		return new Promise((resolve, reject) => {
			let settled = false
			let cancelPoll = null
			let timer = null
			const cleanup = () => {
				if (cancelPoll) cancelPoll()
				cancelPoll = null
				if (timer !== null) clearTimeout(timer)
				timer = null
				if (signal && onAbort) signal.removeEventListener("abort", onAbort)
			}
			const finishResolve = binding => {
				if (settled) return
				settled = true
				cleanup()
				resolve(binding)
			}
			const finishReject = error => {
				if (settled) return
				settled = true
				cleanup()
				reject(error)
			}
			const onAbort = signal ? () => finishReject(abortError()) : null
			if (signal && onAbort) signal.addEventListener("abort", onAbort, { once: true })
			if (timeout > 0) {
				timer = setTimeout(() => {
					const error = new Error(`Timed out after ${timeout / 1000} seconds waiting for input`)
					error.name = "TimeoutError"
					finishReject(error)
				}, timeout)
			}
			const poll = () => {
				if (settled) return
				internal.sample(true)
				const raw = internal.getRaw()
				if (!raw) {
					finishReject(new Error("Controller disconnected while waiting for input"))
					return
				}
				const baseButtons = baseline.buttons ?? []
				const rawButtons = raw.buttons ?? []
				const buttonCount = Math.max(baseButtons.length, rawButtons.length)
				for (let index = 0; index < buttonCount; index++) {
					const current = rawButtons[index] ?? { pressed: false, value: 0 }
					const base = baseButtons[index] ?? { pressed: false, value: 0 }
					if (current.pressed && !base.pressed) {
						const binding = { type: "button", index }
						if (!ignoredBy(binding, ignored)) {
							finishResolve(binding)
							return
						}
					}
				}
				const baseAxes = baseline.axes ?? []
				const rawAxes = raw.axes ?? []
				const axisCount = Math.max(baseAxes.length, rawAxes.length)
				let best = null
				for (let index = 0; index < axisCount; index++) {
					const current = readRawAxis(raw, index)
					const base = readRawAxis(baseline, index)
					const delta = Math.abs(current - base)
					const baselineActive = Math.abs(base) >= threshold * 0.75
					const active = Math.abs(current) >= threshold
					if (!active) continue
					if (baselineActive && Math.sign(current) === Math.sign(base) && delta < threshold) continue
					if (delta < Math.min(0.25, threshold * 0.5)) continue
					const candidate = {
						type: "axis",
						index,
						sign: current >= 0 ? 1 : -1,
						value: current,
					}
					if (ignoredBy(candidate, ignored)) continue
					if (!best || Math.abs(current) > Math.abs(best.value)) best = candidate
				}
				if (best) {
					finishResolve({ type: "axis", index: best.index, sign: best.sign })
					return
				}
				cancelPoll = schedulePoll(poll, pollInterval, options)
			}
			cancelPoll = schedulePoll(poll, pollInterval, options)
		})
	}

	const bindingForCanonical = (input, rawBinding, bindOptions = {}) => {
		if (!isCanonicalInput(input)) throw new Error(`Unknown canonical input: ${String(input)}`)
		const error = bindingError(rawBinding)
		if (error) throw new Error(error)
		const binding = normalizeBinding(rawBinding, input)
		if (bindOptions.min !== undefined) binding.min = bindOptions.min
		if (bindOptions.max !== undefined) binding.max = bindOptions.max
		return binding
	}

	const bindCanonical = (input, binding, bindOptions = {}) => {
		if (!isCanonicalInput(input)) throw new Error(`Unknown canonical input: ${String(input)}`)
		if (binding === null) {
			internal.setOverride(input, null)
			return { input, binding: null, conflicts: [] }
		}
		const error = bindingError(binding)
		if (error) throw new Error(error)
		const normalized = normalizeBinding(binding, input)
		const onConflict = bindOptions.onConflict ?? "replace"
		const mapping = internal.getMapping()
		const conflicts = ALL_CANONICAL_INPUTS.filter(
			other => other !== input && bindingsConflict(normalized, mapping[other]),
		)
		if (conflicts.length > 0 && onConflict === "error")
			throw new Error(`Binding conflicts with: ${conflicts.join(", ")}`)
		if (conflicts.length > 0 && onConflict !== "keep") {
			const previousBinding = mapping[input] ? cloneBinding(mapping[input]) : null
			conflicts.forEach((conflict, index) => {
				if (onConflict === "swap" && index === 0) internal.setOverride(conflict, previousBinding)
				else internal.setOverride(conflict, null)
			})
		}
		internal.setOverride(input, normalized)
		return { input, binding: cloneBinding(normalized), conflicts }
	}

	const captureAndBind = async (input, captureOptions = {}) => {
		const rawBinding = await captureNext(captureOptions)
		const binding = bindingForCanonical(input, rawBinding, captureOptions)
		const result = bindCanonical(input, binding, captureOptions)
		return { ...result, rawBinding }
	}

	const unbindCanonical = input => {
		if (!isCanonicalInput(input)) throw new Error(`Unknown canonical input: ${String(input)}`)
		internal.setOverride(input, null)
		return { input, binding: null }
	}

	const resetCanonical = input => {
		if (!isCanonicalInput(input)) throw new Error(`Unknown canonical input: ${String(input)}`)
		return internal.removeOverride(input)
	}

	const toProfile = () => createProfile(internal.getDeviceInfo(), internal.getOverrides())

	const applyProfileToSession = profile => {
		const normalized = parseProfile(profile)
		internal.replaceOverrides(normalized.overrides)
		return normalized
	}

	const runRemapWizard = async (targets, wizardOptions = {}) => {
		if (!Array.isArray(targets)) throw new Error("Remap targets must be an array")
		const results = []
		for (let index = 0; index < targets.length; index++) {
			const target = targets[index]
			const input = typeof target === "string" ? target : target?.input
			if (!isCanonicalInput(input)) throw new Error(`Unknown remap target: ${String(input)}`)
			const label = typeof target === "object" && target?.label ? target.label : input
			if (typeof wizardOptions.onProgress === "function")
				wizardOptions.onProgress({ phase: "capture", input, label, index, total: targets.length })
			try {
				const bound = await captureAndBind(input, wizardOptions)
				results.push(bound)
				if (typeof wizardOptions.onBound === "function") wizardOptions.onBound(bound)
			} catch (error) {
				if (error?.name === "TimeoutError" && wizardOptions.skipOnTimeout) {
					const skipped = { input, skipped: true }
					results.push(skipped)
					if (typeof wizardOptions.onBound === "function") wizardOptions.onBound(skipped)
					continue
				}
				throw error
			}
		}
		return results
	}

	return {
		controller,
		captureNext,
		bindingForCanonical,
		bindCanonical,
		captureAndBind,
		unbindCanonical,
		resetCanonical,
		resetAll: () => internal.resetOverrides(),
		getBindings: () => internal.getMapping(),
		getOverrides: () => internal.getOverrides(),
		toProfile,
		applyProfile: applyProfileToSession,
		runRemapWizard,
	}
}
