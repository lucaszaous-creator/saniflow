"""Empacota código de implantação e verifica hashes, sem executar Docker/deploy."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile
import io

def digest(data): return hashlib.sha256(data).hexdigest()
def allowed(name):
    path=PurePosixPath(name)
    if path.is_absolute() or '..' in path.parts or '\\' in name: return False
    if re.search(r'(\.env(?!\.example$)|\.(key|pem|p12|jks|keystore|dump|db)$)',name,re.I): return False
    return name in ('api/package.json','api/package-lock.json','api/Dockerfile') or any(name.startswith(prefix) for prefix in ('api/src/','site/','infra/deploy/','infra/operacao/','infra/supabase/migrations/')) and not name.startswith('site/test/')

def package(root,output):
    root=root.resolve();output=output.resolve()
    names=subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z'],cwd=root).decode('utf-8').split('\0')
    files=[]
    for name in sorted(set(filter(allowed,names))):
        path=root/name
        if not path.is_file() or path.is_symlink() or root not in path.resolve().parents: raise ValueError('Arquivo irregular no pacote.')
        data=path.read_bytes()
        if re.search(rb'(?:sk_live_|rk_live_|sb_secret_)[A-Za-z0-9]{20,}',data): raise ValueError('Possível credencial embutida. Pacote recusado.')
        files.append((name,data))
    if not files: raise ValueError('Nenhum arquivo de implantação.')
    manifest={'revision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root).decode().strip(),'workingTreeDirty':bool(subprocess.check_output(['git','status','--porcelain'],cwd=root)),'scope':'source bundle; no credentials, deployment or runtime dependencies','files':[{'path':name,'sha256':digest(data),'bytes':len(data)} for name,data in files]}
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open('xb') as stream,tarfile.open(fileobj=stream,mode='w:gz') as archive:
        for name,data in files+[('manifest.json',(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n').encode())]:
            info=tarfile.TarInfo(name);info.size=len(data);info.mode=0o600;archive.addfile(info,io.BytesIO(data))
    return manifest

def verify(path):
    with tarfile.open(path,'r:gz') as archive:
        members=archive.getmembers()
        if len(members)>10000 or len({x.name for x in members})!=len(members): raise ValueError('Pacote duplicado ou excessivo.')
        for member in members:
            if not member.isfile() or (member.name!='manifest.json' and not allowed(member.name)) or member.size>64*1024*1024: raise ValueError('Entrada inválida.')
        raw=archive.extractfile('manifest.json').read(2*1024*1024+1)
        if len(raw)>2*1024*1024: raise ValueError('Manifesto excessivo.')
        manifest=json.loads(raw)
        expected=manifest['files']
        if len({x['path'] for x in expected})!=len(expected) or {x['path'] for x in expected}!={x.name for x in members if x.name!='manifest.json'}: raise ValueError('Acervo não coincide.')
        for item in expected:
            data=archive.extractfile(item['path']).read()
            if len(data)!=item['bytes'] or digest(data)!=item['sha256']: raise ValueError('Hash inválido.')
        return {'ok':True,'files':len(expected),'revision':manifest['revision'],'workingTreeDirty':manifest['workingTreeDirty'],'sha256':digest(Path(path).read_bytes())}

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path);parser.add_argument('--verify',type=Path);args=parser.parse_args()
    try:
        if args.verify: result=verify(args.verify)
        elif args.output: package(Path(__file__).resolve().parents[1],args.output);result=verify(args.output)
        else: parser.error('Use --output ou --verify.')
        print(json.dumps(result,ensure_ascii=False))
    except Exception:
        print(json.dumps({'ok':False,'erro':'Pacote recusado; revise acervo, destino, manifesto e hashes.'},ensure_ascii=False));raise SystemExit(1)
