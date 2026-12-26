# Shared footer Apache setup

The files in `../shared/footer/` are the single source of truth for the
Adovasio footer. Apache exposes them through the same internal URL namespace on
all six vhosts and expands the two SSI directives embedded in each HTML page.

This is a one-time server setup. Footer HTML, CSS, JavaScript, project data, and
image changes under the `Main-Site` checkout are read directly on the next
request and do not require changes or deployments in the consumer repositories.

## Install

1. Edit the six `Define` paths at the top of
   `adovasio-shared-footer.conf` so they point to the live Git checkouts.
2. Enable the required Apache modules:

   ```sh
   sudo a2enmod alias filter headers include mime
   ```

3. Symlink the tracked configuration into Apache and enable it:

   ```sh
   sudo ln -s /absolute/path/to/Main-Site/apache/adovasio-shared-footer.conf \
     /etc/apache2/conf-available/adovasio-shared-footer.conf
   sudo a2enconf adovasio-shared-footer
   sudo apachectl configtest
   sudo systemctl reload apache2
   ```

If the destination symlink already exists, leave it in place. Do not copy the
configuration into each vhost.

## Verify on the VM

Run these checks after the one-time install:

```sh
curl -fsS https://adovasio.com/ | grep -F 'data-shared-footer'
curl -fsS https://index.adovasio.com/ | grep -F 'data-shared-footer'
curl -fsS https://soc.adovasio.com/ | grep -F 'data-shared-footer'
curl -fsS https://time.adovasio.com/ | grep -F 'data-shared-footer'
curl -fsS https://tools.adovasio.com/ | grep -F 'data-shared-footer'
curl -fsS https://connect.adovasio.com/ | grep -F 'data-shared-footer'
```

The browser response must contain the expanded `<footer>` and must not contain
the literal `<!--#include ... -->` directive. A request to
`/_adovasio-shared/footer/footer.css` on any of the six hosts should return the
same canonical file.

## Security and caching

`IncludesNOEXEC` allows SSI file inclusion but disables SSI command and CGI
execution. SSI response validators are disabled because a shared include can
change without changing the consumer HTML file. The HTML and stable shared URLs
are sent with `Cache-Control: no-cache, must-revalidate`, so future Main-Site
pulls are not hidden behind stale browser or proxy cache versions.

## Reverse-proxied HTML consumers

The directory blocks in `adovasio-shared-footer.conf` enable SSI for static HTML
served from the registered document roots. A site whose HTML comes from an upstream
application, such as the standalone Next.js server for Convert, must additionally do
the following in that site's virtual host:

1. Exclude `/_adovasio-shared/` before its catch-all `ProxyPass` so these global
   aliases continue to serve the canonical files.
2. Configure the upstream application to return uncompressed HTML so `mod_include`
   can expand it. Convert disables Next's built-in compression and leaves final
   response compression to Apache.
3. Apply the `INCLUDES` output filter only to HTML page responses and exclude API,
   framework-asset, and shared-asset paths.
4. Retain `IncludesNOEXEC`, the `filter-errordocs` environment flag, disabled SSI
   validators, and `Cache-Control: no-cache, must-revalidate` for expanded HTML.

The consumer application should emit the canonical SSI directive rather than fetch
or copy the fragment. Its integration must account for client hydration because
Apache expands the response after application rendering. The reviewed Convert example
is `infra/proxy/apache.conf.example` in the Convert repository.

## Network access denial page

The normal Main-Site checkout update publishes `restricted.html` at
`https://adovasio.com/restricted.html`. The file contains its own styles, font,
and images. It has no SSI or script dependencies.

To use the page for Apache-generated 403 responses, add the following inside
each **restricted** virtual host that shares the Main-Site checkout. Keep the
exact location exception after broader access rules so Apache can serve the
error document even when the original request is denied.

```apache
ErrorDocument 403 /restricted.html
AliasMatch "^/restricted\.html$" "${ADOVASIO_MAIN_ROOT}/restricted.html"
<LocationMatch "^/restricted\.html$">
    Require all granted
</LocationMatch>
```

For a catch-all reverse proxy, place `ProxyPassMatch "^/restricted\.html$" "!"`
before the proxy mapping. On a separate server, deploy the same file into the
vhost's document root and omit the alias. Keep the `ErrorDocument` target local
to preserve the 403 status and the original URL for **Try Again**.

Scripts can remain disabled. If the vhost restricts inline styles, run
`node tests/verify-restricted.mjs` from the repository root for the current
style hash. The embedded assets use `data:` for `img-src` and `font-src`.
After a configuration change, check the Apache configuration and reload it.
Verify that a denied request to a nested path returns 403 with the branded
page and no `Location` header. A direct request for the file should return 200.
