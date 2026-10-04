#!/usr/bin/env python3
"""Inspeciona o AAB real, sem extrair arquivos ou ler credenciais de assinatura.

O manifesto é XmlNode protobuf (AOSP tools/aapt2/Resources.proto), não o XML
intermediário do build. Este leitor usa somente campos públicos dessa estrutura.
Não substitui a validação de políticas/identidade feita pelo Play Console.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import zipfile

ANDROID = "http://schemas.android.com/apk/res/android"


def varint(data, position):
    value = 0
    for shift in range(0, 70, 7):
        if position >= len(data):
            raise ValueError("Protobuf truncado.")
        byte = data[position]
        position += 1
        value |= (byte & 127) << shift
        if not byte & 128:
            return value, position
    raise ValueError("Varint inválido.")


def fields(data):
    result = {}
    position = 0
    while position < len(data):
        key, position = varint(data, position)
        field, wire = key >> 3, key & 7
        if field == 0:
            raise ValueError("Campo protobuf inválido.")
        if wire == 0:
            value, position = varint(data, position)
        elif wire == 2:
            size, position = varint(data, position)
            if size > len(data) - position:
                raise ValueError("Protobuf truncado.")
            value = data[position:position + size]
            position += size
        elif wire in (1, 5):
            size = 8 if wire == 1 else 4
            if position + size > len(data):
                raise ValueError("Protobuf truncado.")
            value = data[position:position + size]
            position += size
        else:
            raise ValueError("Wire protobuf não suportado.")
        result.setdefault(field, []).append(value)
    return result


def string(message, field):
    return message.get(field, [b""])[0].decode("utf-8")


def node(data, depth=0):
    if depth > 64:
        raise ValueError("Manifesto excede profundidade permitida.")
    parsed = fields(data)
    if 1 not in parsed:
        return None
    element = fields(parsed[1][0])
    attributes = {}
    for attribute in element.get(4, []):
        attr = fields(attribute)
        value = string(attr, 3)
        # AAPT pode omitir o texto original e conservar somente Item/Primitive.
        if not value and 6 in attr:
            item = fields(attr[6][0])
            if 7 in item:
                primitive = fields(item[7][0])
                if 8 in primitive:
                    value = "true" if primitive[8][0] else "false"
                elif 6 in primitive:
                    value = str(primitive[6][0])
                elif 7 in primitive:
                    value = str(primitive[7][0])
            elif 2 in item:
                value = string(fields(item[2][0]), 1)
        attributes[(string(attr, 1), string(attr, 2))] = value
    return {
        "name": string(element, 3), "attributes": attributes,
        "children": [child for child in
                     (node(raw, depth + 1) for raw in element.get(5, [])) if child],
    }


def attribute(element, name, namespace=ANDROID):
    return element["attributes"].get((namespace, name))


def only_child(element, name):
    matches = [item for item in element["children"] if item["name"] == name]
    if len(matches) != 1:
        raise ValueError(f"Manifesto precisa conter exatamente um {name}.")
    return matches[0]


def inspect(bundle, expected_package, expected_version, require_signed, java_home=None):
    bundle = Path(bundle).resolve(strict=True)
    if bundle.stat().st_size > 512 * 1024 * 1024:
        raise ValueError("AAB maior que o limite de inspeção local de 512 MiB.")
    with zipfile.ZipFile(bundle) as archive:
        names = archive.namelist()
        if len(set(names)) != len(names):
            raise ValueError("AAB contém entradas duplicadas.")
        required = ["BundleConfig.pb", "base/manifest/AndroidManifest.xml", "base/resources.pb"]
        if not all(name in names for name in required) or "base/dex/classes.dex" not in names:
            raise ValueError("AAB incompleto: configuração, recursos, manifesto ou DEX ausentes.")
        info = archive.getinfo("base/manifest/AndroidManifest.xml")
        if info.file_size > 4 * 1024 * 1024:
            raise ValueError("Manifesto maior que o limite de inspeção.")
        corrupt = archive.testzip()
        if corrupt:
            raise ValueError("Falha na integridade CRC do AAB.")
        manifest = node(archive.read(info))
        if manifest is None or manifest["name"] != "manifest":
            raise ValueError("Manifesto protobuf inválido.")
        sdk = only_child(manifest, "uses-sdk")
        app = only_child(manifest, "application")
        package = attribute(manifest, "package", "")
        version_code = int(attribute(manifest, "versionCode"))
        if package != expected_package:
            raise ValueError("applicationId do AAB difere da identidade esperada.")
        if version_code != expected_version:
            raise ValueError("versionCode do AAB difere do valor esperado.")
        if attribute(app, "debuggable") not in (None, "false"):
            raise ValueError("AAB release não pode permitir depuração.")
        if attribute(app, "allowBackup") != "false":
            raise ValueError("AAB permite backup de dados locais que deveriam permanecer excluídos.")
        if attribute(app, "usesCleartextTraffic") not in (None, "false") or attribute(app, "networkSecurityConfig"):
            raise ValueError("AAB contém configuração de rede local inesperada.")
        signature_blocks = [name for name in names if name.upper().startswith("META-INF/")
                            and name.upper().endswith((".RSA", ".DSA", ".EC"))]
        signed = bool(signature_blocks)
    if require_signed and not signed:
        raise ValueError("AAB sem assinatura: não pode ser enviado ao Google Play.")
    verified = False
    if signed:
        home = java_home or os.environ.get("JAVA_HOME")
        if not home:
            raise ValueError("JAVA_HOME é necessário para verificar a assinatura existente.")
        command = Path(home) / "bin" / ("jarsigner.exe" if os.name == "nt" else "jarsigner")
        process = subprocess.run([str(command), "-J-Duser.language=en", "-J-Duser.country=US",
                                  "-verify", str(bundle)], capture_output=True, text=True, timeout=60)
        output = (process.stdout + process.stderr).lower()
        if process.returncode != 0 or "jar verified." not in output or "unsigned entries" in output:
            raise ValueError("A assinatura JAR do AAB não passou na verificação criptográfica completa.")
        verified = True
    return {
        "artifact": bundle.name, "bytes": bundle.stat().st_size,
        "sha256": hashlib.sha256(bundle.read_bytes()).hexdigest(),
        "applicationId": package, "versionCode": version_code,
        "versionName": attribute(manifest, "versionName"),
        "minSdk": int(attribute(sdk, "minSdkVersion")),
        "targetSdk": int(attribute(sdk, "targetSdkVersion")),
        "debuggable": False, "allowBackup": False,
        "localNetworkConfiguration": False, "zipIntegrity": "passed",
        "manifestSource": "base/manifest/AndroidManifest.xml (AAB protobuf)",
        "signed": signed, "signatureCryptographicallyVerified": verified,
        "playIdentityConfirmed": False, "productionEndpointsVerified": False,
        "uploadedToPlay": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("aab", type=Path)
    parser.add_argument("--package", default="br.com.bopra")
    parser.add_argument("--version-code", type=int, default=1)
    parser.add_argument("--require-signed", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    try:
        report = inspect(args.aab, args.package, args.version_code, args.require_signed)
        encoded = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
        if args.output:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            args.output.write_text(encoded, encoding="utf-8")
        print(encoded, end="")
        return 0
    except (ValueError, OSError, zipfile.BadZipFile, subprocess.SubprocessError, TypeError) as error:
        print(f"Inspeção recusada: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
