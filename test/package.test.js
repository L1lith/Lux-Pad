import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import * as core from "../source/core.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.join(__dirname, "..")
const packageData = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"))

test("package manifest is ready for publishing", () => {
	assert.equal(packageData.name, "lux-pad")
	assert.match(packageData.version, /^\d+\.\d+\.\d+$/)
	assert.equal(packageData.type, "module")
	assert.equal(packageData.private, undefined)
	assert.equal(packageData.license, "MIT")
	assert.equal(packageData.main, "./dist/index.js")
	assert.equal(packageData.module, "./dist/index.js")
	assert.equal(packageData.unpkg, "./dist/lux-pad.min.js")
	assert.equal(packageData.jsdelivr, "./dist/lux-pad.min.js")
	assert.equal(packageData.exports["."], "./dist/index.js")
	assert.equal(packageData.exports["./core"], "./dist/core.js")
	assert.equal(packageData.exports["./custom"], "./dist/custom.js")
	assert.equal(packageData.exports["./package.json"], "./package.json")
	assert.equal(packageData.sideEffects, false)
	assert.equal(packageData.publishConfig.access, "public")
	assert.ok(packageData.engines.node.length > 0)
	assert.ok(packageData.dependencies.sandhands)
	assert.ok(packageData.devDependencies.esbuild)
	assert.ok(packageData.devDependencies.vite)
	for (const file of ["dist", "README.md", "LICENSE", "THIRD_PARTY_NOTICES.md"]) {
		assert.ok(packageData.files.includes(file), `files should include ${file}`)
	}
	assert.match(packageData.repository.url, /Lux-Pad/)
	assert.match(packageData.homepage, /Lux-Pad/)
	assert.match(packageData.bugs.url, /Lux-Pad/)
	assert.ok(packageData.keywords.includes("gamepad"))
})

test("publish scripts guard tests and build artifacts", () => {
	assert.equal(packageData.scripts.prepublishOnly, "npm test")
	assert.equal(packageData.scripts.prepack, "npm run build")
	assert.match(packageData.scripts.build, /scripts\/build\.js/)
	assert.match(packageData.scripts["update-db"], /scripts\/update-sdl-db\.js/)
	assert.equal(packageData.scripts.verify, "npm test && npm run build")
	assert.match(packageData.scripts["test:coverage"], /--experimental-test-coverage/)
	assert.equal(packageData.scripts.test, "node --test")
	assert.ok(packageData.scripts.dev)
})

test("required publishing files exist and notices contain attribution", () => {
	for (const file of [
		"LICENSE",
		"README.md",
		"THIRD_PARTY_NOTICES.md",
		"scripts/build.js",
		"scripts/update-sdl-db.js",
		"source/index.js",
		"source/core.js",
		"source/custom.js",
		"source/sdl/database.js",
		"source/controllers/definitions.js",
		"vite.config.js",
	]) {
		assert.ok(fs.existsSync(path.join(rootDir, file)), `${file} should exist`)
	}
	const buildScript = fs.readFileSync(path.join(rootDir, "scripts/build.js"), "utf8")
	assert.match(buildScript, /source\/custom\.js/)
	assert.match(buildScript, /dist\/custom\.js|"custom\.js"/)
	const customSource = fs.readFileSync(path.join(rootDir, "source/custom.js"), "utf8")
	assert.doesNotMatch(customSource, /sdl\/generated\.js/)
	assert.doesNotMatch(customSource, /controllers\/builtins\.js/)
	const customSourceDeps = [
		fs.readFileSync(path.join(rootDir, "source/pad/createPad.js"), "utf8"),
		fs.readFileSync(path.join(rootDir, "source/input/resolve.js"), "utf8"),
		fs.readFileSync(path.join(rootDir, "source/sdl/matcher.js"), "utf8"),
	].join("\n")
	assert.doesNotMatch(customSourceDeps, /controllers\/builtins\.js|sdl\/generated\.js/)
	const license = fs.readFileSync(path.join(rootDir, "LICENSE"), "utf8")
	assert.match(license, /MIT License/)
	assert.match(license, /L1lith/)
	const notices = fs.readFileSync(path.join(rootDir, "THIRD_PARTY_NOTICES.md"), "utf8")
	assert.match(notices, /SDL_GameControllerDB/)
	assert.match(notices, /zlib/)
	assert.match(notices, /Sam Lantinga/)
	const readme = fs.readFileSync(path.join(rootDir, "README.md"), "utf8")
	assert.match(readme, /npm install lux-pad/)
	assert.match(readme, /createLuxPad/)
	assert.match(readme, /toJSON/)
	assert.match(readme, /Manual remapping/)
	assert.match(readme, /npm publish/)
	assert.match(readme, /lux-pad\/custom/)
	assert.match(readme, /parseMappingDatabase/)
	assert.match(readme, /parseControllerDefinitions/)
})

test("core entry point works without bundling the SDL database", () => {
	assert.equal(Object.prototype.hasOwnProperty.call(core, "SDL_DATABASE"), false)
	const navigator = {
		platform: "Win32",
		getGamepads: () => [],
	}
	const lux = core.createLuxPad({ navigator, window: null })
	assert.equal(lux.controllers.length, 0)
})
