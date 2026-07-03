/**
 * Entry point for @esprange/wp_tools.
 * Exposes init(config) so projects can configure and use the shared build.
 */
const path = require( "path" );

let buildConfig = {};

module.exports = {
	init( config ) {
		buildConfig = { ...config };
		// Ensure gulp runs in the project directory, not wp_tools
		process.env.PROJECT_ROOT = path.resolve( config.src || ".", ".." );
		process.env.BUILD_DIR = path.resolve( config.dist || "./build" );
		return this;
	},
	getConfig() {
		return buildConfig;
	},
};
