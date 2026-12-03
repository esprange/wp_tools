# wp_tools

Shared tooling for self-hosted WordPress plugins and themes.

- `src/PluginUpdate.php`: offers plugin updates from a remote json file in the WordPress updates dashboard.
- `src/ThemeUpdate.php`: the same for themes.
- `gulp/build.js`: plugin build (version bump, composer, zip, FTP upload).
- `tools/release-theme.js`: theme release (version bump, composer, zip, FTP upload).

On production sites, only stable versions (x.y.z) are offered as update; alpha and beta versions are not.

## Backward compatibility

A plugin and a theme on the same site can each include wp_tools as a composer dependency, possibly in different
versions. Both register their own composer autoloader, and the autoloader registered first (the plugin's, because
plugins load before the theme) supplies every `WP_Tools\` class it has. A class from one copy can therefore end up
using a class or trait from the other copy.

That is why changes within a major version must be backward compatible:

- Only add: new classes, new methods, new optional parameters (with a default value) at the end.
- Do not rename, remove or change the signature or behaviour of existing public or protected methods, constructors,
  traits and their (private) methods, or constants.
- Do not change the format of the remote json files in a way older versions cannot read.

A change that breaks this rule needs a new major version (2.0.0), and all plugins and themes used on the same site
must then move to that version together.
