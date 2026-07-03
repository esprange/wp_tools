/**
 * Re-export so consumers can import either gulpfile.js or build.js.
 */
export {
	default,
	incrementVersion,
	deploy,
	checkNamespaces,
	cleanBuildDir,
} from "./build.js";
