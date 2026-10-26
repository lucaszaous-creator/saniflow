# Proxy do deploy: a imagem oficial do Caddy com o binário recompilado.
# Motivo: caddy:2.11.7-alpine saiu com Go 1.26.8 e golang.org/x/net v0.59.0,
# reprovados pelo Trivy (CVE-2026-78667, CVE-2026-78669, CVE-2026-97031), e
# com brotli/curl do Alpine já corrigidos no repositório (apk upgrade).
# Quando a imagem oficial trouxer as correções, volte a usá-la diretamente.
FROM golang:1.26.9-alpine@sha256:3082400e369fa24d5fc60bca20edab3f6d604e0c5a690ec66b295eff4dd87ade AS build
ENV CGO_ENABLED=0
WORKDIR /src
COPY main.go .
RUN go mod init bopra.example/proxy \
 && go get github.com/caddyserver/caddy/v2@v2.11.7 golang.org/x/net@v0.60.0 \
 && go mod tidy \
 && go build -trimpath -ldflags='-s -w' -o /out/caddy .

FROM caddy:2.11.7-alpine@sha256:eb4d35b7452d1ab6171fbdbe8d9275b2301dad6dad92115d91e19fb9b24d510f
RUN apk upgrade --no-cache
COPY --from=build /out/caddy /usr/bin/caddy
RUN setcap cap_net_bind_service=+ep /usr/bin/caddy && caddy version
