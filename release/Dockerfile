# Serves one Octave Web release on port 8080, as a non-root user, with a read-only root filesystem allowed.
# Build it beside the archive:
#   cp octave-web-TAG.tar.gz release/ && docker build --build-arg ARCHIVE=octave-web-TAG.tar.gz release
# It needs no setting. To pass /api to jellyscale without an ingress, set JELLYSCALE_ADDRESS (see start.sh).
FROM nginx/nginx-unprivileged:1.30.9-alpine-slim@sha256:169b069632fc542f6cee7a4bc7df2c50c27364faa26df14a0fbff44ea2092607
ARG ARCHIVE
ADD ${ARCHIVE} /srv/
COPY nginx.conf octave.conf jellyscale.conf.template /etc/nginx/
COPY --chmod=755 start.sh /usr/local/bin/octave-web
USER root
# Each "Name: value" line of the release's headers becomes an add_header, sent with errors too.
# The base image's start-up scripts and sample site go: the configuration is complete here.
# The pinned base predates Alpine's busybox fix; the exact version keeps rebuilds identical.
RUN apk add --no-cache busybox=1.37.0-r32 \
 && sed -E 's/^([^:]+): (.*)$/add_header \1 "\2" always;/' /srv/octave-web/headers > /etc/nginx/octave-headers.conf \
 && rm -rf /docker-entrypoint.sh /docker-entrypoint.d /etc/nginx/conf.d /etc/nginx/templates \
 && mkdir -p /var/cache/nginx/client_temp /var/cache/nginx/proxy_temp /var/cache/nginx/fastcgi_temp \
    /var/cache/nginx/uwsgi_temp /var/cache/nginx/scgi_temp \
 && chown -R 101:0 /var/cache/nginx
USER 101
ENTRYPOINT ["/usr/local/bin/octave-web"]
