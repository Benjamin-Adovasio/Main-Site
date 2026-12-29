# Shared footer Apache setup

The files in `../shared/footer/` are the single source of truth for the
Adovasio footer. Apache exposes them through the same internal URL namespace on
all six vhosts and expands the two SSI directives embedded in each HTML page.

This is a one-time server setup. Footer HTML, CSS, JavaScript, project data, and
image changes under the `Main-Site` checkout are read directly on the next
request and do not require changes or deployments in the consumer repositories.

For the separate Cloud domain and its www host, see the [Adovasio Cloud integration guide](../SHARED-FOOTER-INTEGRATION.md).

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

## Website inquiries

The contact form posts JSON to `/api/inquiry` on the main HTTPS origin. The browser
shows success only after a successful HTTP response containing `accepted: true`.
This means the configured SMTP relay accepted the message. It cannot confirm
inbox delivery. Direct email and the original booking link remain available.
Without JavaScript the form explicitly offers an email draft.

### Server setup

Use Apache 2.4 with `mod_alias`, `mod_authz_core`, and `mod_cgid` (or `mod_cgi`
on prefork). The executable uses Python 3 with SQLite and TLS from the standard
library. The public pages remain static with the existing footer SSI. No CGI
execution is enabled inside SSI or the document root.

On Debian/Ubuntu with the existing `ADOVASIO_MAIN_ROOT` definition, run the
following **on staging first**, from the repository root. Adjust the web server
account and group if they differ from `www-data`.

```sh
sudo a2enmod cgid
sudo install -d -m 0755 /opt/adovasio-inquiry
sudo install -m 0755 server/inquiry.cgi /opt/adovasio-inquiry/inquiry.cgi
sudo install -m 0644 server/inquiry.py /opt/adovasio-inquiry/inquiry.py
sudo install -d -o root -g www-data -m 0750 /etc/adovasio
sudo install -d -o www-data -g www-data -m 0700 /var/lib/adovasio-inquiry
sudoedit /etc/adovasio/inquiry.env
sudo chown root:www-data /etc/adovasio/inquiry.env
sudo chmod 0640 /etc/adovasio/inquiry.env
```

The wrapper sources this root-owned file as POSIX shell assignments and exports
them only for this CGI process. Keep it outside Git and the document root. Quote
values safely and never make this file writable by the Apache user. Use a mail
account allowed to send as the configured sender. The destination is fixed to
`info@adovasio.com`, with the visitor's validated address in Reply-To only.

```sh
INQUIRY_ORIGINS='https://adovasio.com https://www.adovasio.com'
INQUIRY_CATALOG='/var/www/portal/assets/data/services.json'
INQUIRY_DB='/var/lib/adovasio-inquiry/attempts.sqlite3'
SMTP_HOST='replace-with-relay-host'
SMTP_PORT='587'
SMTP_USER='replace-with-account'
SMTP_PASSWORD='replace-with-secret'
SMTP_FROM='replace-with-authorized-sender-address'
```

Set the catalog path to the active checkout. Use the exact staging origin while
testing. Configure a **non-delivering SMTP sink** with trusted STARTTLS and
authentication for staging. The endpoint requires STARTTLS before login. It
will not fall back to plaintext or implicit TLS. Allow outbound SMTP to the relay.
Only include origins that actually serve the form.

Inside the main HTTPS VirtualHost, include the following before any catch-all
proxy or rewrite. Adjust the path if the checkout differs. With a catch-all
proxy, exclude `/api/inquiry` from proxying first. Leave `/api/time` and all
restricted service vhosts unchanged.

```apache
Include "/var/www/portal/apache/inquiry.conf"
```

Run `sudo apachectl configtest` and reload Apache after successful validation.
Check that GET on `/api/inquiry` returns 405, that the public `/server/inquiry.py`
path is denied and that an empty JSON POST from the staging origin returns 400.
Verify a valid submission against the sink and then a refused delivery. Failure
must leave the visitor's text intact. Reinstall the two server files after any
backend change. Update the private environment and point at the authorized relay
only for an approved release. For rollback restore the prior checkout, CGI files
and vhost configuration together, then validate and reload.

### Abuse controls and data

The endpoint checks the Origin, method, media type, payload size, honeypot, field
limits and registered choices. It accepts up to five valid attempts per source
address and 100 overall per 15 minutes. SQLite contains only address digests and
timestamps. Expired entries are removed on the next valid attempt. The handler
never logs message bodies or SMTP credentials. If behind a reverse proxy, verify
that Apache's REMOTE_ADDR represents the visitor using only trusted proxy
configuration. The endpoint ignores client-supplied forwarding headers.

Service names, context prompts, printed references, application choices and
server fields live in `assets/data/services.json`. Keep existing campaign IDs
stable. Add an application with a unique name, category and description. The
icon and detail page are optional. Server drafts stay in per-tab session storage
and are removed on confirmed submission. No inquiry text goes into a campaign
URL. Public live apps and tools from `assets/data/projects.json` appear on the
development page. Add a `screens` array of local image paths for a preview.

### Local verification

There is no production build step. Run the following from the checkout.

```sh
node tests/verify-restricted.mjs
node tests/verify-shared-footer.mjs
python3 -B -m unittest discover -s tests -v
node tests/serve-shared-footer-fixtures.mjs
```

In another terminal run `node tests/verify-services.cjs` with Playwright,
Chromium and WebKit installed for development. Use NODE_PATH for an external
Playwright installation and WEBKIT_EXECUTABLE for a custom WebKit launcher.
The fixture serves local pages at http://adovasio.localhost:8765/ and expands
the SSI fragments. The browser suite intercepts all submissions. Python tests
mock SMTP. Neither suite needs live credentials. The static fixture does not
supply the production clock API or mail endpoint.
