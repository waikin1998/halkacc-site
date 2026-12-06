from pathlib import Path
import json, shutil, subprocess
source=Path('source');target=Path('_site')
if target.exists():shutil.rmtree(target)
target.mkdir()
files=subprocess.check_output(['git','ls-files','-z'],cwd=source).decode().split('\0')
for name in files:
 if not name or name.startswith(('.git/','.github/','backend/')):continue
 p=source/name
 if p.is_symlink():raise RuntimeError('Symlink is not supported')
 out=target/name;out.parent.mkdir(parents=True,exist_ok=True)
 if p.suffix in {'.html','.js','.css','.json','.txt','.xml'}:
  s=p.read_text();s=s.replace('/digital-mall/','/').replace(r'\/digital-mall\/',r'\/');out.write_text(s)
 else:shutil.copyfile(p,out)
for p in target.rglob('*.html'):
 if '<base href="/">' not in p.read_text():raise RuntimeError('Incorrect root base: '+str(p))
revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=source,text=True).strip()
(target/'release.json').write_text(json.dumps({'source':'waikin1998/digital-mall','commit':revision,'domain':'halkacc.com'}))
(target/'.nojekyll').touch()
print('Built existing storefront for halkacc.com from '+revision)
