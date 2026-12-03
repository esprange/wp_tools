<?php
/**
 * Fetch release information of a plugin or theme from a remote json file.
 *
 * @package WP_Tools
 */
namespace WP_Tools;

/**
 * Shared by PluginUpdate and ThemeUpdate.
 */
trait RemoteRelease {

	/**
	 * Fetch the release json and return it when it is newer than the installed version.
	 *
	 * On production, only stable versions (x.y.z without suffix) are offered, alpha and beta versions are ignored.
	 *
	 * @param string $installed_version The currently installed version.
	 * @param string $remote_url        The url of the json file.
	 * @return object|null The release info (version, download_url, homepage, requires, requires_php, ...) or null.
	 */
	private function fetch_newer_release( string $installed_version, string $remote_url ): ?object {
		$remote = wp_remote_get(
			$remote_url,
			[
				'timeout' => 10,
				'headers' => [ 'Accept' => 'application/json' ],
			]
		);
		if ( is_wp_error( $remote ) || 200 !== wp_remote_retrieve_response_code( $remote ) ) {
			return null;
		}

		$release = json_decode( wp_remote_retrieve_body( $remote ) );
		if ( ! is_object( $release ) || empty( $release->version ) || empty( $release->download_url ) ) {
			return null;
		}

		if ( 'production' === wp_get_environment_type() && 1 !== preg_match( '/^\d+(\.\d+)*$/', $release->version ) ) {
			return null; // Production should not check for alpha or beta versions.
		}

		return version_compare( $installed_version, $release->version, '<' ) ? $release : null;
	}
}
