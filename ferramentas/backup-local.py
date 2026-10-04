"""Backup PostgreSQL + acervo, cifrado e verificável. Não sobrescreve restaurações.

Credenciais PostgreSQL somente via PGHOST/PGPORT/PGUSER/PGPASSFILE (ou PGPASSWORD).
Requer Python 3, Node.js e binários PostgreSQL compatíveis. Ver manual de operação.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import tempfile
import zipfile

MAGIC = b'SANIBK1'
MAX_BYTES = 20 * 1024**3
MAX_FILES = 100_000
CRYPTO_JS = r"""
const fs=require('node:fs'),crypto=require('node:crypto');
const {pipeline}=require('node:stream/promises');
(async()=>{
 const [mode,src,dst,keypath]=process.argv.slice(1),key=fs.readFileSync(keypath);
 if(key.length!==32)throw Error('key');
 const magic=Buffer.from('SANIBK1');
 if(mode==='encrypt'){
   const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
   cipher.setAAD(magic);const fd=fs.openSync(dst,'wx');fs.writeSync(fd,Buffer.concat([magic,iv]));
   fs.closeSync(fd);
   await pipeline(fs.createReadStream(src),cipher,fs.createWriteStream(dst,{flags:'a'}));
   fs.appendFileSync(dst,cipher.getAuthTag());
 }else{
   const fd=fs.openSync(src,'r'),size=fs.fstatSync(fd).size,header=Buffer.alloc(19),tag=Buffer.alloc(16);
   if(size<35)throw Error('short');fs.readSync(fd,header,0,19,0);fs.readSync(fd,tag,0,16,size-16);fs.closeSync(fd);
   if(!header.subarray(0,7).equals(magic))throw Error('magic');
   const cipher=crypto.createDecipheriv('aes-256-gcm',key,header.subarray(7));
   cipher.setAAD(magic);cipher.setAuthTag(tag);
   await pipeline(fs.createReadStream(src,{start:19,end:size-17}),cipher,fs.createWriteStream(dst,{flags:'wx'}));
 }
})().catch(()=>{process.stderr.write('Falha de criptografia/autenticacao.\n');process.exitCode=1});
"""


def sha(path):
    with Path(path).open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def no_links(path):
    path = Path(path).absolute()
    for component in [path, *path.parents]:
        reparse = (component.exists() and os.name == 'nt' and
                   bool(component.lstat().st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT))
        if component.is_symlink() or reparse or (hasattr(component, 'is_junction') and component.is_junction()):
            raise ValueError('Links/junctions não são aceitos.')
    return path.resolve()


def inside(path, workspace):
    value = no_links(path)
    base = no_links(workspace)
    if not value.is_relative_to(base) or value == base:
        raise ValueError('Destino precisa estar dentro do workspace, em caminho próprio.')
    return value


def database_name(value):
    if not re.fullmatch(r'[a-z][a-z0-9_]{0,62}', value):
        raise ValueError('Nome de banco inválido: use letras minúsculas, números e underscore.')
    return value


def safe_name(value):
    parts = PurePosixPath(value).parts
    if not parts or value.startswith('/') or '\\' in value or ':' in value or '\0' in value:
        raise ValueError('Caminho de arquivo inválido.')
    if any(p in ('.', '..') or p.endswith((' ', '.')) or
           re.fullmatch(r'(?i)(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?', p) for p in parts):
        raise ValueError('Caminho de arquivo inseguro.')
    if str(PurePosixPath(value)) != value:
        raise ValueError('Caminho não normalizado.')
    return value


def run(command):
    result = subprocess.run([str(c) for c in command], capture_output=True,
                            env=os.environ.copy(), timeout=600)
    if result.returncode:
        # pg tools may print SQL/data/credentials: local caller receives only a bounded category.
        raise RuntimeError(f'{Path(command[0]).name} falhou (código {result.returncode}); nenhum dado restaurado foi publicado.')
    return result.stdout.decode('utf-8', errors='replace').strip()


def pg(bin_path, name):
    executable = no_links(bin_path) / (name + ('.exe' if os.name == 'nt' else ''))
    if not executable.is_file():
        raise ValueError('Binário PostgreSQL não encontrado.')
    return executable


def sql(bin_path, db, query):
    return run([pg(bin_path, 'psql'), '-X', '-w', '-d', database_name(db), '-At',
                '-v', 'ON_ERROR_STOP=1', '-c', query])


def crypt(mode, source, destination, key):
    key = no_links(key)
    if not key.is_file() or key.stat().st_size != 32:
        raise ValueError('A chave externa deve conter exatamente 32 bytes.')
    run(['node', '-e', CRYPTO_JS, mode, source, destination, key])


def inspect_zip(path):
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        if len(entries) > MAX_FILES or sum(i.file_size for i in entries) > MAX_BYTES:
            raise ValueError('Acervo excede os limites desta ferramenta.')
        names = [safe_name(i.filename) for i in entries]
        if len(set(n.casefold() for n in names)) != len(names):
            raise ValueError('Entradas duplicadas no acervo.')
        if any(i.is_dir() or stat.S_ISLNK(i.external_attr >> 16) for i in entries):
            raise ValueError('Entradas especiais não são aceitas.')
        if archive.getinfo('manifest.json').file_size > 16 * 1024**2:
            raise ValueError('Manifesto excessivamente grande.')
        manifest = json.loads(archive.read('manifest.json'))
        if manifest.get('format') != 1 or not isinstance(manifest.get('files'), dict):
            raise ValueError('Formato de manifesto não suportado.')
        expected = {'manifest.json', 'database.dump', *manifest['files']}
        if set(names) != expected:
            raise ValueError('Backup incompleto ou com arquivos não declarados.')
        for name, proof in manifest['files'].items():
            safe_name(name)
            if not name.startswith('blobs/') or not isinstance(proof, dict):
                raise ValueError('Arquivo fora do acervo.')
        for name, proof in {'database.dump': manifest['database_dump'], **manifest['files']}.items():
            if archive.getinfo(name).file_size != proof['bytes']:
                raise ValueError('Tamanho divergente do manifesto.')
            with archive.open(name) as stream:
                if hashlib.file_digest(stream, 'sha256').hexdigest() != proof['sha256']:
                    raise ValueError('Hash divergente: backup corrompido.')
        return manifest


def create(bin_path, database, blobs, output, workspace, key, writes_paused=False):
    database_name(database)
    if not writes_paused:
        raise ValueError('Pause os escritores de banco/acervo antes do backup e confirme --writes-paused.')
    output = inside(output, workspace)
    blobs = no_links(blobs)
    key = no_links(key)
    if output.exists() or not blobs.is_dir() or output.is_relative_to(blobs) or key.is_relative_to(blobs):
        raise ValueError('Saída existente/inserida no acervo ou chave inserida no acervo.')
    output.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix='backup-staging-', dir=no_links(workspace)))
    dump, archive = staging / 'database.dump', staging / 'backup.zip'
    try:
        run([pg(bin_path, 'pg_dump'), '-w', '-d', database, '-Fc', '--file', dump])
        manifest = {'format': 1, 'database': database, 'writes_paused': True,
                    'database_dump': {'sha256': sha(dump), 'bytes': dump.stat().st_size}, 'files': {}}
        with zipfile.ZipFile(archive, 'x', compression=zipfile.ZIP_DEFLATED) as target:
            target.write(dump, 'database.dump')
            for path in sorted(blobs.rglob('*')):
                no_links(path)
                if path.is_dir():
                    continue
                if not path.is_file():
                    raise ValueError('Acervo contém arquivo especial.')
                name = safe_name('blobs/' + path.relative_to(blobs).as_posix())
                before = (path.stat().st_size, path.stat().st_mtime_ns, sha(path))
                target.write(path, name)
                if before != (path.stat().st_size, path.stat().st_mtime_ns, sha(path)):
                    raise ValueError('Acervo mudou durante a cópia: reexecute com escritores pausados.')
                manifest['files'][name] = {'bytes': before[0], 'sha256': before[2]}
            target.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False))
        inspect_zip(archive)
        crypt('encrypt', archive, output, key)
        return {'archive_sha256': sha(output), 'archive_bytes': output.stat().st_size,
                'blob_files': len(manifest['files']), 'dump_sha256': manifest['database_dump']['sha256']}
    finally:
        for temporary in (dump, archive):
            temporary.unlink(missing_ok=True)
        staging.rmdir()


def restore(bin_path, database, backup, blobs, workspace, key):
    database_name(database)
    backup, key = no_links(backup), no_links(key)
    blobs = inside(blobs, workspace)
    if blobs.exists() or key.is_relative_to(blobs):
        raise ValueError('Destino de acervo já existe ou contém chave.')
    if sql(bin_path, 'postgres', f"select count(*) from pg_database where datname='{database}'") != '0':
        raise ValueError('Banco de destino já existe; restauração recusada.')
    staging = Path(tempfile.mkdtemp(prefix='restore-staging-', dir=no_links(workspace)))
    archive, dump = staging / 'backup.zip', staging / 'database.dump'
    try:
        crypt('decrypt', backup, archive, key)
        manifest = inspect_zip(archive)  # Authenticate and validate before any destination is created.
        with zipfile.ZipFile(archive) as source:
            with dump.open('xb') as target, source.open('database.dump') as data:
                shutil.copyfileobj(data, target)
            run([pg(bin_path, 'pg_restore'), '--list', dump])
            sql(bin_path, 'postgres', f'create database "{database}" template template0')
            run([pg(bin_path, 'pg_restore'), '-w', '-d', database, '--single-transaction',
                 '--exit-on-error', '--no-owner', dump])
            blobs.mkdir(parents=True, exist_ok=False)
            for name, proof in manifest['files'].items():
                target = inside(blobs / name.removeprefix('blobs/'), workspace)
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open('xb') as output, source.open(name) as data:
                    shutil.copyfileobj(data, output)
                if sha(target) != proof['sha256']:
                    raise RuntimeError('Acervo restaurado com hash divergente; não promova o destino.')
        # Promotion/application start stays separate and requires relational/object checks.
        return {'restored_database': database, 'blob_files': len(manifest['files']),
                'dump_sha256': manifest['database_dump']['sha256'], 'promotion': 'required-validation'}
    finally:
        for temporary in (dump, archive):
            temporary.unlink(missing_ok=True)
        staging.rmdir()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=['create', 'restore'])
    parser.add_argument('--bin', type=Path, required=True)
    parser.add_argument('--database', required=True)
    parser.add_argument('--blobs', type=Path, required=True)
    parser.add_argument('--archive', type=Path, required=True)
    parser.add_argument('--workspace', type=Path, required=True)
    parser.add_argument('--key-file', type=Path, required=True)
    parser.add_argument('--writes-paused', action='store_true')
    args = parser.parse_args()
    try:
        if args.operation == 'create':
            result = create(args.bin, args.database, args.blobs, args.archive, args.workspace,
                            args.key_file, args.writes_paused)
        else:
            result = restore(args.bin, args.database, args.archive, args.blobs, args.workspace, args.key_file)
        print(json.dumps(result))
        return 0
    except (ValueError, RuntimeError, OSError, zipfile.BadZipFile, KeyError) as error:
        print('Operação recusada/falhou: ' + str(error))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
