// Caddy padrão, sem módulos extras. Compilado aqui só para usar um Go e um
// golang.org/x/net corrigidos antes de a imagem oficial ser republicada.
package main

import (
	caddycmd "github.com/caddyserver/caddy/v2/cmd"

	_ "github.com/caddyserver/caddy/v2/modules/standard"
)

func main() {
	caddycmd.Main()
}
