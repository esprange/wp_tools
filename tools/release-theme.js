const { execSync } = require( 'node:child_process' );
const { readFileSync, writeFileSync } = require( 'node:fs' );
const { resolve } = require( 'node:path' );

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
	const { major, minor, patch, suffix } = parseVersion( currentVersion );
	let nextSuffix = suffix;

	if ( process.argv.includes( '--alpha' ) ) {
		nextSuffix = '-alpha';
	} else if ( process.argv.includes( '--beta' ) ) {
		nextSuffix = '-beta';
	} else if ( process.argv.includes( '--stable' ) ) {
		nextSuffix = '';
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

function runScript( scriptName ) {
	console.log( `Running npm script "${ scriptName }"` );
	execSync( `npm run ${ scriptName }`, {
		cwd: process.cwd(),
		stdio: 'inherit',
	} );
}

function main() {
	const packagePath = resolve( 'package.json' );
	const packageJson = readJson( packagePath );
	const config = packageJson.wpTools?.themeRelease ?? {};
	const styleFile = config.styleFile ?? 'assets/css/style.scss';
	const zipScript = config.zipScript ?? 'create-zip';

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
	runScript( zipScript );
}

try {
	main();
} catch ( error ) {
	console.error( error.message );
	process.exit( 1 );
}
