FROM nginx:1.27-alpine@sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10
COPY gateway/nginx.conf /etc/nginx/nginx.conf
COPY gateway/backups /srv/backups
COPY gateway/app-config /srv/app-config
COPY web /usr/share/nginx/html
RUN mkdir -p /srv/media && chown 1000:1000 /srv/media && chown -R nginx:nginx /var/cache/nginx
USER nginx
EXPOSE 8080 8081 8082
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=6 CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
