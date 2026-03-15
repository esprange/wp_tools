<?php
/**
 * Plugin update functions.
 *
 * @package WP_Tools
 */
namespace WP_Tools;

/**
 * Plugin update functions.
 */
class PluginUpdate {

	/**
	 * Constructor
	 *
	 * @param string $version        The version of the plugin.
	 * @param string $basename       The plugin basename.
	 * @param string $remote_url     The url where the plugin zip file and json are stored.
	 * @param string $upgrade_action An optional action to execute after the update.
	 */
    public function __construct(
        private string $version,
        private string $basename,
        private string $remote_url,
	    private string $upgrade_action = '',
        ) {
	    add_action( 'upgrader_process_complete', [ $this, 'after_update' ], accepted_args: 2 );
        add_filter( 'pre_set_site_transient_update_plugins', [ $this, 'plugin_check_update' ] );
	    add_filter( 'site_transient_update_plugins', [ $this, 'plugin_filter_stale_update' ] );
    }

	/**
	 * After plugin update steps.
	 *
	 * @param mixed $upgrader_object Unused.
	 * @param array $options         The options.
	 * @return void
	 * @noinspection PhpUnusedParameterInspection
	 */
	public function after_update( mixed $upgrader_object, array $options ): void {
		if ( 'update' === $options['action'] && 'plugin' === $options['type'] ) {
			if ( ! empty( $options['plugins'] ) ) {
				foreach ( $options['plugins'] as $plugin ) {
					if ( $this->basename === $plugin && $this->upgrade_action ) {
						// Schedule upgrade to run in a fresh PHP session to avoid opcode cache issues.
						wp_schedule_single_event(
							time() + 10, // Small delay to ensure new files are loaded.
							$this->upgrade_action
						);
					}
				}
			}
		}
	}

    /**
     * Plugin updates
     *
     * @param object $transient The plugins update transient.
     * @return object
     */
    public function plugin_check_update( object $transient ): object {
        if ( empty( $transient->checked ) ) {
            return $transient;
        }
        $remote = wp_remote_get(
            $this->remote_url,
            [
                'timeout' => 10,
                'headers' => [ 'Accept' => 'application/json' ],
            ]
        );
        if ( is_wp_error( $remote ) || 200 !== wp_remote_retrieve_response_code( $remote ) ) {
            return $transient;
        }

        $response = json_decode( wp_remote_retrieve_body( $remote ) );
        if ( ! $response ) {
            return $transient;
        }

        if ( 'production' === wp_get_environment_type() && 1 !== preg_match( '/^\d+(\.\d+)*$/', $response->version ) ) {
            return $transient; // Production should not check for beta versions.
        }

        if ( version_compare( $this->version, $response->version, '<' ) ) {
            $transient->response[ $this->basename ] = (object) [
                'slug'         => dirname( $this->basename ),
                'plugin'       => $this->basename,
                'new_version'  => $response->version,
                'url'          => $response->homepage,
                'package'      => $response->download_url,
                'requires'     => $response->requires,
                'tested'       => $response->tested,
                'requires_php' => $response->requires_php,
            ];
        }

        return $transient;
    }

    /**
     * Remove old update-info from the transient.
     *
     * @param object|false $transient The update_plugins transient.
     * @return object|false
     */
    public function plugin_filter_stale_update( object|false $transient ): object|false {
        if ( false === $transient || ! isset( $transient->response[ $this->basename ] ) ) {
            return $transient;
        }

        $update_info = $transient->response[ $this->basename ];
        if ( isset( $update_info->new_version ) && ! version_compare( $this->version, $update_info->new_version, '<' ) ) {
            unset( $transient->response[ $this->basename ] );
        }

        return $transient;
    }
}