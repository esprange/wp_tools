/* eslint no-console: 0 */
/**
 * Release a theme: bump the version, create the zip and publish it for the theme updater (src/ThemeUpdate.php).
 *
 * Usage (from the theme directory): node ./node_modules/@esprange/wp_tools/tools/release-theme.js [--alpha|--beta] [--no-deploy]
 *
 * Without --alpha or --beta the new version is stable (x.y.z), whatever the suffix of the current version.
 *
 * Configuration in package.json of the theme:
 *   "wpTools": { "themeRelease": {
 *       "styleFile": "style.css",        file with the Version: header (default assets/css/style.scss)
 *       "zipScript": "create-zip",       npm script that creates <name>.zip (default create-zip)
 *       "updateJson": "my-theme.json"    release info for ThemeUpdate (default <name>.json)
 *   } }
 *
 * When the theme has a composer.json (e.g. for esprange/wp-tools), the zip is created with only the production
 * dependencies in vendor/ (optimized autoloader), afterwards the dev dependencies are restored, like the plugin build.
 *
 * When the update json exists, its version (and tested, if WordPress is in composer.lock) is updated and
 * the zip and json are uploaded with FTP, using FTP_HOST, FTP_USER, FTP_PASSWORD, FTP_PATH and FTP_SECURE from .env.
 */
const { execSync } = require( 'node:child_process' );
const { existsSync, readFileSync, writeFileSync } = require( 'node:fs' );
const { basename, resolve } = require( 'node:path' );

function readJson( filePath ) {
	return JSON.parse( readFileSync( filePath, 'utf8' ) );
}

function writeJson( filePath, data ) {
	writeFileSync( filePath, JSON.stringify( data, null, 2 ) + '\n' );
}

function parseVersion( version ) {
	const match = version.match( /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/ );
	if ( ! match ) {
		throw new Error(
			`Unsupported version format "${ version }". Expected x.y.z or x.y.z-suffix.`
		);
	}

	return {
		major: Number( match[ 1 ] ),
		minor: Number( match[ 2 ] ),
		patch: Number( match[ 3 ] ),
		suffix: match[ 4 ] ?? '',
	};
}

function getNextVersion( currentVersion ) {
	const { major, minor, patch } = parseVersion( currentVersion );
	let nextSuffix = '';

	// Like the plugin build (gulp/build.js): a stable version unless --alpha or --beta is given.
	if ( process.argv.includes( '--alpha' ) ) {
		nextSuffix = '-alpha';
	} else if ( process.argv.includes( '--beta' ) ) {
		nextSuffix = '-beta';
	}

	return `${ major }.${ minor }.${ patch + 1 }${ nextSuffix }`;
}

function updateVersionInFile( filePath, version ) {
	const absolutePath = resolve( filePath );
	const original = readFileSync( absolutePath, 'utf8' );
	const updated = original.replace(
		/(Version:\s*)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/,
		`$1${ version }`
	);

	if ( updated === original ) {
		throw new Error( `Could not update Version header in ${ filePath }.` );
	}

	writeFileSync( absolutePath, updated );
	console.log( `Updated version header in ${ filePath } to ${ version }` );
}

function run( command ) {
	console.log( `Running "${ command }"` );
	execSync( command, {
		cwd: process.cwd(),
		stdio: 'inherit',
	} );
}

function createZip( zipScript ) {
	if ( ! existsSync( 'composer.json' ) ) {
		run( `npm run ${ zipScript }` );
		return;
	}
	run( 'composer install --no-dev --optimize-autoloader' );
	try {
		run( `npm run ${ zipScript }` );
	} finally {
		run( 'composer install' );
	}
}

function getTestedWordPressVersion() {
	if ( ! existsSync( 'composer.lock' ) ) {
		return null;
	}
	const lock = readJson( 'composer.lock' );
	const wpPackage = [ ...( lock.packages ?? [] ), ...( lock[ 'packages-dev' ] ?? [] ) ].find(
		( p ) => p.name === 'johnpbloch/wordpress'
	);
	return wpPackage ? wpPackage.version.replace( /^v/, '' ) : null;
}

function updateReleaseJson( updateJsonPath, version ) {
	const release = readJson( updateJsonPath );
	release.version = version;
	const tested = getTestedWordPressVersion();
	if ( tested ) {
		release.tested = tested;
	}
	for ( const key of [ 'download_url', 'homepage' ] ) {
		if ( ! release[ key ] ) {
			throw new Error( `${ updateJsonPath } must contain ${ key }.` );
		}
	}
	writeJson( updateJsonPath, release );
	console.log( `Updated ${ updateJsonPath } to version ${ version }${ tested ? `, tested = ${ tested }` : '' }` );
}

function getFtpSecureOption() {
	const v = ( process.env.FTP_SECURE ?? '' ).toLowerCase();
	if ( v === 'false' || v === '0' || v === 'no' || v === '' ) {
		return false;
	}
	if ( v === 'implicit' ) {
		return 'implicit';
	}
	return true;
}

async function uploadFiles( files ) {
	require( 'dotenv' ).config( { quiet: true } );
	for ( const key of [ 'FTP_HOST', 'FTP_USER', 'FTP_PASSWORD', 'FTP_PATH' ] ) {
		if ( ! process.env[ key ] ) {
			throw new Error( `${ key } is missing in .env, cannot upload the release.` );
		}
	}
	const { Client } = require( 'basic-ftp' );
	const client = new Client();
	try {
		await client.access( {
			host: process.env.FTP_HOST,
			user: process.env.FTP_USER,
			password: process.env.FTP_PASSWORD,
			secure: getFtpSecureOption(),
		} );
		// basic-ftp transfers in binary mode, so zip and json arrive unchanged.
		// The zip goes first, so the json never announces a version that cannot be downloaded yet.
		for ( const file of files ) {
			await client.uploadFrom( file, `${ process.env.FTP_PATH }${ basename( file ) }` );
			console.log( `Uploaded ${ file }` );
		}
	} finally {
		client.close();
	}
}

async function main() {
	const packagePath = resolve( 'package.json' );
	const packageJson = readJson( packagePath );
	const config = packageJson.wpTools?.themeRelease ?? {};
	const styleFile = config.styleFile ?? 'assets/css/style.scss';
	const zipScript = config.zipScript ?? 'create-zip';
	const zipFile = `${ packageJson.name }.zip`;
	const updateJsonPath = config.updateJson ?? `${ packageJson.name }.json`;

	if ( zipScript === 'zip' ) {
		throw new Error(
			'zipScript cannot be "zip" because that would recursively call the release script.'
		);
	}

	if ( ! packageJson.version ) {
		throw new Error( 'package.json must contain a version field.' );
	}

	const currentVersion = packageJson.version;
	const nextVersion = getNextVersion( currentVersion );

	packageJson.version = nextVersion;
	writeJson( packagePath, packageJson );
	console.log( `Updated package.json version from ${ currentVersion } to ${ nextVersion }` );

	updateVersionInFile( styleFile, nextVersion );
	createZip( zipScript );

	if ( ! existsSync( updateJsonPath ) ) {
		console.log( `No ${ updateJsonPath }, release is not published for the theme updater.` );
		return;
	}
	updateReleaseJson( updateJsonPath, nextVersion );
	if ( process.argv.includes( '--no-deploy' ) ) {
		console.log( 'Skipping upload (--no-deploy).' );
		return;
	}
	if ( ! existsSync( zipFile ) ) {
		throw new Error( `${ zipFile } not found, the zip script must create it.` );
	}
	await uploadFiles( [ zipFile, updateJsonPath ] );
}

main().catch( ( error ) => {
	console.error( error.message );
	process.exit( 1 );
} );
