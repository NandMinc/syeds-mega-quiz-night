FROM node:24-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4700 DATA_DIR=/data
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY shared shared
COPY server server
COPY site site
# The host runs this as 568:568 with a read-only filesystem. Only /data is written to.
RUN mkdir /data && chown 568:568 /data
VOLUME /data
USER 568:568
EXPOSE 4700
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/healthz`).then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/main.js"]
