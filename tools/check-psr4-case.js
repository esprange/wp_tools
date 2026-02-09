/**
 * Check PSR-4 namespace and filename case-sensitivity issues.
 * Reads namespace prefixes and base paths from the target project's composer.json
 * (at projectRoot/composer.json — the project using this tool, e.g. kleistad).
 * By default only autoload.psr-4 is checked; autoload-dev is skipped so test
 * classes using the PHPUnit convention (e.g. class Test_Cursus in TestCursus.php)
 * are not flagged.
 *
 * Usage as module: checkPsr4Case(projectRoot); or checkPsr4Case(projectRoot, { includeDev: true });
 * Usage as CLI:    node check-psr4-case.js [project-root] [--dev]
 *   project-root: path to directory containing composer.json (default: process.cwd())
 *   --dev:        also check autoload-dev.psr-4 (e.g. tests/)
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';

/**
 * Run the PSR-4 case check. Throws an Error with message if any issues found.
 * @param {string} projectRoot - path to directory containing composer.json (the project root, e.g. kleistad)
 * @param {{ includeDev?: boolean }} [options] - includeDev: true to also check autoload-dev (default: false, so tests are skipped)
 */
export function checkPsr4Case( projectRoot, options = {} ) {
	const root = resolve(
		( typeof projectRoot === 'string' ? projectRoot : process.cwd() ).replace(
			/[/\\]+$/,
			''
		)
	);
	const composerPath = join( root, 'composer.json' );
	if ( ! existsSync( composerPath ) ) {
		throw new Error( `composer.json not found at: ${ composerPath }` );
	}

	let composer;
	try {
		composer = JSON.parse( readFileSync( composerPath, 'utf8' ) );
	} catch ( e ) {
		throw new Error( `Invalid JSON in composer.json: ${ e.message }` );
	}

	const sections = options.includeDev
		? [ 'autoload', 'autoload-dev' ]
		: [ 'autoload' ];
	const psr4Entries = [];
	for ( const section of sections ) {
		const psr4 = composer[ section ]?.[ 'psr-4' ];
		if ( psr4 && typeof psr4 === 'object' ) {
			for ( const [ prefix, pathOrPaths ] of Object.entries( psr4 ) ) {
				const paths = Array.isArray( pathOrPaths )
					? pathOrPaths
					: [ pathOrPaths ];
				for ( const p of paths ) {
					psr4Entries.push( [ prefix, p ] );
				}
			}
		}
	}
	if ( psr4Entries.length === 0 ) {
		throw new Error( 'No PSR-4 autoload entries found in composer.json.' );
	}

	/** Recursively list .php files under dir. */
	function listPhpFiles( dir, baseDir, list = [] ) {
		const entries = readdirSync( dir, { withFileTypes: true } );
		for ( const ent of entries ) {
			const full = join( dir, ent.name );
			if ( ent.isDirectory() ) {
				listPhpFiles( full, baseDir, list );
			} else if ( ent.isFile() && ent.name.endsWith( '.php' ) ) {
				list.push( relative( baseDir, full ) );
			}
		}
		return list;
	}

	/** Strip comments and string literals so we don't match inside them (like PHP token_get_all). */
	function stripCommentsAndStrings( content ) {
		let out = '';
		let i = 0;
		const len = content.length;
		while ( i < len ) {
			if ( content.slice( i, i + 2 ) === '//' ) {
				i += 2;
				while ( i < len && content[ i ] !== '\n' ) i++;
				continue;
			}
			if ( content.slice( i, i + 2 ) === '/*' ) {
				i += 2;
				while ( i < len - 1 && content.slice( i, i + 2 ) !== '*/' ) i++;
				i += 2;
				continue;
			}
			const ch = content[ i ];
			if ( ch === '"' || ch === "'" ) {
				const q = ch;
				out += ' ';
				i++;
				while ( i < len ) {
					if ( content[ i ] === '\\' ) {
						i += 2;
						continue;
					}
					if ( content[ i ] === q ) {
						i++;
						break;
					}
					i++;
				}
				continue;
			}
			out += ch;
			i++;
		}
		return out;
	}

	/** Extract namespace from PHP file content (first declaration). */
	function getNamespace( content ) {
		const code = stripCommentsAndStrings( content );
		const m = code.match( /\bnamespace\s+([\w\\]+)\s*[;{]/ );
		return m ? m[ 1 ].trim() : '';
	}

	/** Extract first non-anonymous class name from PHP file content. */
	function getClassName( content ) {
		const code = stripCommentsAndStrings( content );
		const re = /(?<!new\s)class\s+(\w+)/g;
		const m = re.exec( code );
		return m ? m[ 1 ] : '';
	}

	const errors = [];

	for ( const [ prefix, pathValue ] of psr4Entries ) {
		const pathStr = typeof pathValue === 'string' ? pathValue : String( pathValue );
		const normalizedPrefix =
			prefix.trim().replace( /\\+$/, '' ) + ( prefix.trim() ? '\\' : '' );
		const baseDir = join( root, ...pathStr.replace( /[/\\]+$/, '' ).split( '/' ) );
		if ( ! existsSync( baseDir ) || ! statSync( baseDir ).isDirectory() ) {
			continue;
		}

		const relPaths = listPhpFiles( baseDir, baseDir );
		for ( const relPath of relPaths ) {
			const filePath = join( baseDir, relPath );
			const content = readFileSync( filePath, 'utf8' );
			const namespace = getNamespace( content );
			const className = getClassName( content );

			if ( ! namespace || ! className ) {
				continue;
			}

			if (
				normalizedPrefix &&
				!( namespace + '\\' ).startsWith( normalizedPrefix )
			) {
				continue;
			}

			const subNamespace = namespace.slice( normalizedPrefix.length );
			const expectedPath = join(
				...subNamespace.split( '\\' ).filter( Boolean ),
				className + '.php'
			);
			const expectedFullPath = join( baseDir, expectedPath );

			try {
				const realFile = resolve( filePath );
				const realExpected = resolve( expectedFullPath );
				if ( realFile !== realExpected ) {
					errors.push( {
						file: relPath,
						namespace,
						class: className,
						expected: expectedPath,
					} );
				}
			} catch {
				errors.push( {
					file: relPath,
					namespace,
					class: className,
					expected: expectedPath,
				} );
			}
		}
	}

	if ( errors.length > 0 ) {
		const lines = errors.map(
			( err ) =>
				`- ${ err.file } declares ${ err.namespace }\\${ err.class } but should be ${ err.expected }`
		);
		throw new Error( 'Case-sensitivity mismatches found:\n' + lines.join( '\n' ) );
	}
}

// CLI: when run directly, run the check and exit
const isMain = process.argv[ 1 ]?.endsWith( 'check-psr4-case.js' );
if ( isMain ) {
	const args = process.argv.slice( 2 ).filter( ( a ) => a !== '--dev' );
	const includeDev = process.argv.includes( '--dev' );
	const projectRoot = args[ 0 ]
		? resolve( args[ 0 ].replace( /[/\\]+$/, '' ) )
		: process.cwd();
	try {
		checkPsr4Case( projectRoot, { includeDev } );
		console.log( '✅ No PSR-4 case issues found.' );
	} catch ( e ) {
		console.error( e.message );
		process.exit( 1 );
	}
}
