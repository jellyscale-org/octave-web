# Serves one Octave Web release on port 8080, as any non-root user, with a read-only root filesystem allowed.
# Build it beside the archive:
#   cp octave-web-TAG.tar.gz release/ && docker build --build-arg ARCHIVE=octave-web-TAG.tar.gz release
# It needs no setting. To pass /api to jellyscale without an ingress, set JELLYSCALE_ADDRESS (see Caddyfile).
FROM docker.io/library/caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS caddy

# Runs on the build machine's own platform, so an arm64 image needs no emulation.
FROM --platform=$BUILDPLATFORM docker.io/library/caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS headers
ARG ARCHIVE
ADD ${ARCHIVE} /srv/
# Each "Name: value" line of the release's headers becomes a header directive; a brace or backtick could start
# a placeholder or end the value. Each is also set again as the reply is written, because Go drops
# Cache-Control from a 416.
RUN ! grep -q '[{}`]' /srv/octave-web/headers \
 && sed -E 's/^([^:]+): (.*)$/header \1 `\2`\nheader >\1 `\2`/' /srv/octave-web/headers > /octave-headers.caddy

# No shell and no package manager: only the CA certificates, the time zone data and a nonroot user.
FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5
ARG ARCHIVE
ADD ${ARCHIVE} /srv/
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY --from=headers /octave-headers.caddy /etc/caddy/octave-headers.caddy
COPY Caddyfile /etc/caddy/Caddyfile
# Caddy keeps a lock and an instance id in its data directory; /dev/shm stays writable under a read-only root,
# in Docker and Kubernetes.
ENV XDG_CONFIG_HOME=/dev/shm XDG_DATA_HOME=/dev/shm
USER 65532
ENTRYPOINT ["/usr/bin/caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
