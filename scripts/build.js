import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.join(__dirname, "..")
const outputDir = path.join(rootDir, "dist")

fs.rmSync(outputDir, { recursive: true, force: true })
fs.mkdirSync(outputDir, { recursive: true })

const common = {
	bundle: true,
	platform: "browser",
	target: ["es2020"],
	logLevel: "info",
}

await Promise.all([
	build({
		...common,
		entryPoints: [path.join(rootDir, "source/index.js")],
		format: "esm",
		outfile: path.join(outputDir, "index.js"),
	}),
	build({
		...common,
		entryPoints: [path.join(rootDir, "source/core.js")],
		format: "esm",
		outfile: path.join(outputDir, "core.js"),
	}),
	build({
		...common,
		entryPoints: [path.join(rootDir, "source/custom.js")],
		format: "esm",
		outfile: path.join(outputDir, "custom.js"),
	}),
	build({
		...common,
		entryPoints: [path.join(rootDir, "source/index.js")],
		format: "iife",
		globalName: "Lux",
		outfile: path.join(outputDir, "lux_bundle.js"),
	}),
	build({
		...common,
		minify: true,
		entryPoints: [path.join(rootDir, "source/index.js")],
		format: "iife",
		globalName: "Lux",
		outfile: path.join(outputDir, "lux-pad.min.js"),
	}),
])

console.log("Built dist/index.js, dist/core.js, dist/custom.js, dist/lux_bundle.js and dist/lux-pad.min.js")
