# Proxy do deploy: a imagem oficial do Caddy com o binário recompilado.
# Motivo: caddy:2.11.7-alpine saiu com Go 1.26.8 e golang.org/x/net v0.59.0,
# reprovados pelo Trivy (CVE-2026-78667, CVE-2026-78669, CVE-2026-97031), e
# Go 1.26.9 depois reprovado por CVE-2026-111943 (corrigido em 1.26.10),
# go-jose/v4 v4.1.5 reprovado por CVE-2026-116587 (corrigido em v4.1.6),
# golang.org/x/net v0.60.0 reprovado por CVE-2026-78661 (corrigido em v0.62.0), e
# com brotli/curl do Alpine já corrigidos no repositório (apk upgrade).
# Quando a imagem oficial trouxer as correções, volte a usá-la diretamente.
FROM golang:1.26.10-alpine@sha256:a2012b4a1d1f9f7e9f44e0d39b805a901e856b1dd80b4e6ee4338db547050308 AS build
ENV CGO_ENABLED=0
WORKDIR /src
COPY main.go .
# O download dos módulos tenta até 3 vezes: uma queda de rede do proxy de
# módulos ou do sum.golang.org não derruba o build. Se as 3 falharem, o
# go build seguinte falha por falta de módulos.
RUN go mod init bopra.example/proxy \
 && for tentativa in 1 2 3; do \
      go get github.com/caddyserver/caddy/v2@v2.11.7 golang.org/x/net@v0.63.0 github.com/go-jose/go-jose/v4@v4.1.6 \
      && go mod tidy && go mod download && break; \
      echo "download dos módulos falhou (tentativa $tentativa de 3)"; sleep 15; \
    done \
 && go build -trimpath -ldflags='-s -w' -o /out/caddy .

FROM caddy:2.11.7-alpine@sha256:eb4d35b7452d1ab6171fbdbe8d9275b2301dad6dad92115d91e19fb9b24d510f
RUN apk upgrade --no-cache
COPY --from=build /out/caddy /usr/bin/caddy
RUN setcap cap_net_bind_service=+ep /usr/bin/caddy && caddy version
