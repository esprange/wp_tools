/* eslint no-console: 0 */
import { exec } from 'node:child_process';
import { series } from 'gulp';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'basic-ftp';
import dotenv from 'dotenv';
import fs from 'fs';
import { checkPsr4Case } from '../tools/check-psr4-case.js';

dotenv.config();

const isBeta = process.argv.includes( '--beta' );
const isAlpha = process.argv.includes( '--alpha' );

// Read package.json
const packagePath = resolve( './package.json' );
const packageContent = readFileSync( packagePath, 'utf8' );
const packageJson = JSON.parse( packageContent );

// Function to increment minor version in package.json
function incrementVersion( cb ) {
	try {
		// Split version into parts
		const currentVersion = packageJson.version;
		const versionParts = currentVersion.split( '.' );
		const major = parseInt( versionParts[ 0 ] );
		const minor = parseInt( versionParts[ 1 ] );
		const patch = parseInt( versionParts[ 2 ] );

		// Increment patch version
		const newPatch = patch + 1;
		let newVersion = `${ major }.${ minor }.${ newPatch }`;
		if ( isBeta ) {
			newVersion += '-beta';
		}
		if ( isAlpha ) {
			newVersion += '-alpha';
		}

		// Update package.json
		packageJson.version = newVersion;
		writeFileSync(
			packagePath,
			JSON.stringify( packageJson, null, 2 ) + '\n'
		);

		console.log(
			`Version updated from ${ currentVersion } to ${ newVersion }`
		);

		// Update plugin.php header
		updatePluginHeader( newVersion );

		// Update plugin version
		updatePluginVersionFile( newVersion );

		// Update plugin readme
		updateReadme( newVersion );
		cb();
	} catch ( error ) {
		console.error( 'Error updating version:', error );
		cb( error );
	}
}

// Function to update plugin header
function updatePluginHeader( version ) {
	try {
		const pluginPath = resolve( `./${ packageJson.name }.php` );
		let pluginContent = readFileSync( pluginPath, 'utf8' );

		// Update version in plugin header comment
		pluginContent = pluginContent.replace(
			/(Version:\s*)\d+\.\d+\.\d+[^\s]*/,
			`$1${ version }`
		);

		// Update PLUGIN_VERSION constant
		pluginContent = pluginContent.replace(
			/(const\s+PLUGIN_VERSION\s*=\s*')\d+\.\d+\.\d+[^']*('\s*;)/,
			`$1${ version }$2`
		);
		writeFileSync( pluginPath, pluginContent );
		console.log( `Plugin header updated to version ${ version }` );
	} catch ( error ) {
		console.error( 'Error updating plugin header:', error );
		throw error;
	}
}

function updatePluginVersionFile( version ) {
	try {
		const fileVersionPath = resolve( `./${ packageJson.name }.json` );
		const fileVersionContent = readFileSync( fileVersionPath, 'utf8' );
		const fileVersionJson = JSON.parse( fileVersionContent );
		fileVersionJson.version = version;

		writeFileSync(
			fileVersionPath,
			JSON.stringify( fileVersionJson, null, 2 ) + '\n'
		);
		console.log( `Plugin version file updated to version ${ version }` );
	} catch ( error ) {
		console.error( 'Error updating version file:', error );
		throw error;
	}
}

function updateReadme( version ) {
	try {
		const readmePath = resolve( './README.md' );
		let readmeContent = readFileSync( readmePath, 'utf8' );

		readmeContent = readmeContent.replace(
			/(\*\*Stable tag:\*\*\s*)([\d.]+[^\s]*)/,
			`$1${ version }`
		);
		writeFileSync( readmePath, readmeContent );
		console.log( `Readme updated to ${ version }` );
	} catch ( error ) {
		console.error( 'Error updating readme:', error );
		throw error;
	}
}

// Function to install the plugin delivery vendor dependencies.
function composerInstall( cb ) {
	exec(
		'composer install --no-autoloader --no-dev --verbose',
		function ( err, stdout, stderr ) {
			console.log( stdout );
			console.error( stderr );
			cb( err );
		}
	);
}

// Function to install the dev dependencies.
function composerRestoreDev( cb ) {
	exec(
		'composer install --verbose',
		function ( err, stdout, stderr ) {
			console.log( stdout );
			console.error( stderr );
			cb( err );
		}
	);
}


function cleanBuildDir( cb ) {
	const buildDir = process.env.BUILD_DIR || resolve( './build' );
	try {
		if ( existsSync( buildDir ) ) {
			rmSync( buildDir, { recursive: true, force: true } );
			console.log( `Cleaned build directory: ${ buildDir }` );
		} else {
			console.log( `Build directory does not exist: ${ buildDir }` );
		}
		cb();
	} catch ( error ) {
		console.error( 'Error cleaning build directory:', error );
		cb( error );
	}
}

function checkNamespaces( cb ) {
	const projectRoot = process.env.PROJECT_ROOT || process.cwd();
	try {
		checkPsr4Case( projectRoot );
		console.log( '✅ No PSR-4 case issues found.' );
		cb();
	} catch ( err ) {
		console.error( err.message );
		cb( err );
	}
}

// Function to run the npm-script.
function npmBuild( cb ) {
	exec( 'npm run build', function ( err, stdout, stderr ) {
		console.log( stdout );
		console.error( stderr );
		cb( err );
	} );
}

function composerOptimize( cb ) {
	exec(
		'composer dump-autoload --optimize --no-dev',
		function ( err, stdout, stderr ) {
			console.log( stdout );
			console.error( stderr );
			cb( err );
		}
	);
}

// Function to run another npm script
function npmZip( cb ) {
	exec( 'npm run plugin-zip', function ( err, stdout, stderr ) {
		// console.log(stdout);
		console.error( stderr );
		cb( err );
	} );
}

function updateJson( cb ) {
	const lock = JSON.parse( fs.readFileSync( 'composer.lock', 'utf8' ) );

	const wpPackage = lock.packages.find(
		( p ) => p.name === 'johnpbloch/wordpress'
	);
	if ( ! wpPackage ) {
		throw new Error( 'WordPress not found in composer.lock' );
	}
	const wpVersion = wpPackage.version.replace( /^v/, '' );

	const updateJsonPath = `./${ packageJson.name }.json`;
	const updateJsonObj = JSON.parse(
		fs.readFileSync( updateJsonPath, 'utf8' )
	);

	updateJsonObj.tested = wpVersion;

	fs.writeFileSync(
		updateJsonPath,
		JSON.stringify( updateJsonObj, null, 2 )
	);
	console.log( `✅ update JSON: tested = ${ wpVersion }` );

	cb();
}

function getFtpSecureOption() {
	const v = ( process.env.FTP_SECURE ?? '' ).toLowerCase();
	if ( v === 'false' || v === '0' || v === 'no' || v === '' ) {
		return false;
	}
	if ( v === 'implicit' ) {
		return 'implicit';
	}
	// true, 1, yes, explicit, or any other truthy value → use TLS (explicit)
	return true;
}

async function uploadFiles() {
	const client = new Client();
	try {
		await client.access( {
			host: process.env.FTP_HOST,
			user: process.env.FTP_USER,
			password: process.env.FTP_PASSWORD,
			secure: getFtpSecureOption(),
		} );
		await client.send( 'TYPE I' ); // Binary mode for zip
		await client.uploadFrom(
			`./${ packageJson.name }.zip`,
			`${ process.env.FTP_PATH }${ packageJson.name }.zip`
		);
		await client.send( 'TYPE A' ); // Back to ASCII for JSON
		await client.uploadFrom(
			`./${ packageJson.name }.json`,
			`${ process.env.FTP_PATH }${ packageJson.name }.json`
		);
		console.log( 'Files uploaded' );
	} catch ( err ) {
		console.error( 'FTP error:', err );
	} finally {
		client.close();
	}
}

function deploy( cb ) {
	updateJson( cb );
	return uploadFiles();
}

// Export the default task or series of tasks
export default series(
	cleanBuildDir,
	incrementVersion,
	composerInstall,
	checkNamespaces,
	npmBuild,
	composerOptimize,
	npmZip,
	deploy,
	composerRestoreDev
);

// Export individual tasks for flexibility
export { incrementVersion, deploy, checkNamespaces, cleanBuildDir };
