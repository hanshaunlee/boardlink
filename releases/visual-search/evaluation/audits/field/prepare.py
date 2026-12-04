from pathlib import Path
import json, subprocess
here=Path(__file__).resolve().parent
config=json.loads((here/'queries.json').read_text())
cache=here/'cache'; cache.mkdir(exist_ok=True)
def run(*args):
    subprocess.run(['ffmpeg','-v','error','-threads','4','-y',*map(str,args)],check=True)
def shape(path):
    out=subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',str(path)])
    return list(map(int,out.decode().strip().strip(',').split(',')))
meta={}
def source_path(path):
    return Path(path) if Path(path).is_absolute() else here/path
for key,path in config['sources'].items():
    path=source_path(path)
    w,h=shape(path)
    fw,fh=round(w*256/max(w,h)),round(h*256/max(w,h))
    meta[key]=[fw,fh]
    run('-i',path,'-vf',f'fps=1:round=up,scale={fw}:{fh}','-f','rawvideo','-pix_fmt','rgba',cache/f'{key}.rgba')
for ident,kind,src,t,_,crop,*args in config['cases']:
    path=source_path(config['sources'][src])
    w,h=shape(path)
    x,y,cw,ch=[round(a*b) for a,b in zip(crop,[w,h,w,h])]
    jpg=cache/f'{ident}.jpg'
    run('-ss',t,'-i',path,'-frames:v',1,'-vf',f'crop={cw}:{ch}:{x}:{y},scale=180:-2','-q:v',10,jpg)
    meta[ident]=shape(jpg)
    run('-i',jpg,'-frames:v',1,'-f','rawvideo','-pix_fmt','rgba',cache/f'{ident}.rgba')
(cache/'meta.json').write_text(json.dumps(meta))
