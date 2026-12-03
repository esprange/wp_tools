<?php
/**
 * Theme update functions.
 *
 * @package WP_Tools
 */
namespace WP_Tools;

use WP_Error;

/**
 * Offers updates of a self-hosted theme in the WordPress updates dashboard.
 *
 * Usage in the functions.php of the theme:
 *   new \WP_Tools\ThemeUpdate( wp_get_theme( basename( __DIR__ ) )->get( 'Version' ), basename( __DIR__ ), 'https://example.com/my-theme.json' );
 *
 * The json file contains: version, download_url, homepage and optionally requires and requires_php.
 * The zip file must contain a single top-level folder; it is renamed to the theme slug when its name differs.
 *
 * Note: WordPress only loads functions.php of the active theme (and its parent), so only the active theme
 * receives updates this way.
 */
class ThemeUpdate {

	use RemoteRelease;

	/**
	 * Constructor
	 *
	 * @param string $version    The installed version of the theme.
	 * @param string $slug       The theme slug, i.e. the directory name of the theme (the stylesheet).
	 * @param string $remote_url The url of the json file with the release information.
	 */
	public function __construct(
		private string $version,
		private string $slug,
		private string $remote_url,
	) {
		add_filter( 'pre_set_site_transient_update_themes', [ $this, 'theme_check_update' ] );
		add_filter( 'site_transient_update_themes', [ $this, 'theme_filter_stale_update' ] );
		add_filter( 'upgrader_source_selection', [ $this, 'fix_source_directory' ], 10, 4 );
	}

	/**
	 * Add the theme to the update transient when a newer version is available.
	 *
	 * @param mixed $transient The themes update transient.
	 * @return mixed
	 */
	public function theme_check_update( mixed $transient ): mixed {
		if ( ! is_object( $transient ) || empty( $transient->checked ) ) {
			return $transient;
		}
		$release = $this->fetch_newer_release( $this->version, $this->remote_url );
		if ( $release ) {
			// Theme updates are arrays, unlike plugin updates which are objects.
			$transient->response[ $this->slug ] = [
				'theme'        => $this->slug,
				'new_version'  => $release->version,
				'url'          => $release->homepage ?? '',
				'package'      => $release->download_url,
				'requires'     => $release->requires ?? '',
				'requires_php' => $release->requires_php ?? '',
			];
		} else {
			unset( $transient->response[ $this->slug ] );
		}
		return $transient;
	}

	/**
	 * Remove old update-info from the transient, e.g. after the theme is updated by uploading a zip file.
	 *
	 * @param mixed $transient The update_themes transient.
	 * @return mixed
	 */
	public function theme_filter_stale_update( mixed $transient ): mixed {
		if ( ! is_object( $transient ) || ! isset( $transient->response[ $this->slug ]['new_version'] ) ) {
			return $transient;
		}
		if ( ! version_compare( $this->version, $transient->response[ $this->slug ]['new_version'], '<' ) ) {
			unset( $transient->response[ $this->slug ] );
		}
		return $transient;
	}

	/**
	 * Make sure the extracted theme folder has the name of the theme slug, whatever the folder in the zip is called.
	 * Otherwise WordPress would install the update as a new theme next to the existing one.
	 *
	 * @param string|WP_Error $source        The path of the extracted top-level folder.
	 * @param string          $remote_source The path of the working directory the zip is extracted in.
	 * @param mixed           $upgrader      Unused.
	 * @param array           $hook_extra    Extra args from WP_Upgrader.
	 * @return string|WP_Error
	 * @noinspection PhpUnusedParameterInspection
	 */
	public function fix_source_directory( string|WP_Error $source, string $remote_source, mixed $upgrader, array $hook_extra = [] ): string|WP_Error {
		global $wp_filesystem;

		if ( is_wp_error( $source ) || ( $hook_extra['theme'] ?? '' ) !== $this->slug ) {
			return $source;
		}
		if ( untrailingslashit( $source ) === untrailingslashit( $remote_source ) ) {
			return new WP_Error( 'wpt_theme_zip', 'The theme zip file must contain a single top-level folder.' );
		}
		$new_source = trailingslashit( $remote_source ) . $this->slug . '/';
		if ( trailingslashit( $source ) === $new_source ) {
			return $source;
		}
		if ( ! $wp_filesystem->move( $source, $new_source, true ) ) {
			return new WP_Error( 'wpt_theme_rename', 'Could not rename the extracted theme folder.' );
		}
		return $new_source;
	}
}
