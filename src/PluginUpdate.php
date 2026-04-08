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
	 * Site transient key prefix used to indicate an upgrade is in progress.
	 */
	private const UPGRADING_TRANSIENT_PREFIX = 'wpt_plugin_upgrading__';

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
		private int $upgrade_delay_seconds = 2,
        ) {
		// Mark plugin as "upgrading" during the replace-files window so other requests can bail early.
		add_filter( 'upgrader_pre_install', [ $this, 'before_install' ], accepted_args: 2 );
		add_filter( 'upgrader_post_install', [ $this, 'after_install' ], accepted_args: 2 );

	    add_action( 'upgrader_process_complete', [ $this, 'after_update' ], accepted_args: 2 );
        add_filter( 'pre_set_site_transient_update_plugins', [ $this, 'plugin_check_update' ] );
	    add_filter( 'site_transient_update_plugins', [ $this, 'plugin_filter_stale_update' ] );
    }

	/**
	 * Returns true if this plugin is currently being upgraded by WP_Upgrader.
	 *
	 * Intended usage in the plugin bootstrap file:
	 * - if ( ( new \WP_Tools\PluginUpdate(...) )->is_upgrading() ) { return; }
	 */
	public function is_upgrading(): bool {
		return (bool) get_site_transient( $this->get_upgrading_transient_key() );
	}

	/**
	 * Set the upgrading flag just before WordPress starts replacing plugin files.
	 *
	 * @param bool|mixed $response Unused.
	 * @param array      $hook_extra Extra args from WP_Upgrader.
	 * @return mixed
	 * @noinspection PhpUnusedParameterInspection
	 */
	public function before_install( mixed $response, array $hook_extra ): mixed {
		if ( $this->is_target_plugin_upgrade( $hook_extra ) ) {
			set_site_transient( $this->get_upgrading_transient_key(), time(), 10 * MINUTE_IN_SECONDS );
		}
		return $response;
	}

	/**
	 * Clear upgrading flag after files have been installed.
	 *
	 * @param bool|mixed $response Unused.
	 * @param array      $hook_extra Extra args from WP_Upgrader.
	 * @return mixed
	 * @noinspection PhpUnusedParameterInspection
	 */
	public function after_install( mixed $response, array $hook_extra ): mixed {
		if ( $this->is_target_plugin_upgrade( $hook_extra ) ) {
			delete_site_transient( $this->get_upgrading_transient_key() );
		}
		return $response;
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
						// Ensure the upgrading flag is cleared even if post-install did not run.
						delete_site_transient( $this->get_upgrading_transient_key() );

						// Schedule upgrade to run in a fresh PHP session to avoid opcode cache issues.
						if ( ! wp_next_scheduled( $this->upgrade_action ) ) {
							wp_schedule_single_event(
								time() + max( 1, $this->upgrade_delay_seconds ),
								$this->upgrade_action
							);
						}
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

	/**
	 * @param array $hook_extra Extra args from WP_Upgrader.
	 * @return bool
	 */
	private function is_target_plugin_upgrade( array $hook_extra ): bool {
		// Expected shapes:
		// - ['plugin' => 'my-plugin/my-plugin.php']
		// - ['plugins' => ['my-plugin/my-plugin.php', ...]]
		$plugin  = $hook_extra['plugin'] ?? null;
		$plugins = $hook_extra['plugins'] ?? null;

		if ( is_string( $plugin ) ) {
			return $plugin === $this->basename;
		}
		if ( is_array( $plugins ) ) {
			return in_array( $this->basename, $plugins, true );
		}
		return false;
	}

	/**
	 * Get the transient key.
	 *
	 * @return string
	 */
	private function get_upgrading_transient_key(): string {
		return self::UPGRADING_TRANSIENT_PREFIX . md5( $this->basename );
	}
}