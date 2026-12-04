from pathlib import Path
import subprocess as sp,json
here=Path(__file__).resolve().parent
cache=here/'cache'; cache.mkdir(exist_ok=True)
base=Path('/Applications/iMovie.app/Contents/Resources/Trailers/PreviewMovies')
families=['Bollywood','FamilyComedy','Documentary','Expedition','Sports','Pets','FilmNoir','Action','Adventure','ComingOfAge','Retro','Scary','Travel','Superhero','Teen','Holiday','Romance','Narrative','Adrenaline','LoveStory','FairyTale']
files=[]
for family in families:
    files.extend(sorted((base/family).glob('Movie-*.mov')))
listing=cache/'sources.txt';listing.write_text(''.join("file '"+str(f)+"'\n" for f in files))
def ff(*args):
    sp.run(['ffmpeg','-nostdin','-v','error','-threads','4','-y',*map(str,args)],check=True)
gallery='/System/Library/CoreServices/ControlCenter.app/Contents/Resources/BentoGalleryIntroduction.mov'
lake='/System/Library/Desktop Pictures/.wallpapers/Tahoe Day/Tahoe Day.mov'
enc=['-an','-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-crf','18','-threads','4']
for name,path,start,count in [('brief',gallery,3.75,12),('long',lake,70,192)]:
    ff('-ss',start,'-i',path,'-vf','fps=24,scale=320:180,setsar=1','-frames:v',count,*enc,cache/(name+'.mp4'))
# Source files have varying stream time bases. Normalize each shot individually.
pieces=[]; total=0
for i,f in enumerate(files):
    piece=cache/f'fill-{i:04d}.mp4'
    ff('-i',f,'-map','0:v:0','-vf','fps=24,scale=320:180,setsar=1',*enc,piece)
    n=int(sp.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=nb_frames','-of','csv=p=0',str(piece)]))
    pieces.append((piece,n,str(f))); total+=n
    if total>=14400: break
if total<14400:raise RuntimeError('Insufficient source footage')
listing.write_text(''.join("file '"+str(f)+"'\n" for f,n,path in pieces))
ff('-f','concat','-safe','0','-i',listing,'-frames:v',14400,'-an','-c:v','copy',cache/'background.mp4')
(here/'filler-provenance.json').write_text(json.dumps([(path,n) for _,n,path in pieces],indent=2))
def frames(path):
    return int(sp.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=nb_frames','-of','csv=p=0',str(path)]))
assert frames(cache/'background.mp4')==14400
counts=[5049,12,5508,192,3639]
assert sum(counts)==14400
# Split only the background intervals used. Filter-level frame indices fix the insertion boundaries.
graph="[0:v]split=3[a][b][c];[a]trim=start_frame=0:end_frame=5049,setpts=N/(24*TB)[A];[b]trim=start_frame=5061:end_frame=10569,setpts=N/(24*TB)[B];[c]trim=start_frame=10761:end_frame=14400,setpts=N/(24*TB)[C];[A][1:v][B][2:v][C]concat=n=5:v=1:a=0,setpts=N/(24*TB)[out]"
ff('-i',cache/'background.mp4','-i',cache/'brief.mp4','-i',cache/'long.mp4','-filter_complex',graph,'-map','[out]',*enc,cache/'reel.mp4')
assert frames(cache/'reel.mp4')==14400
p=json.loads((here/'protocol.json').read_text());meta={}
for c in p['cases']:
    x,y,w,h=[round(s*f) for s,f in zip(c['crop'],[320,180,320,180])]
    jpg=cache/(c['id']+'.jpg')
    ff('-ss',c['time'],'-i',cache/'reel.mp4','-frames:v',1,'-vf',f'crop={w}:{h}:{x}:{y},scale=180:-2','-q:v',10,jpg)
    meta[c['id']]=list(map(int,sp.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','csv=p=0',str(jpg)]).decode().strip().split(',')))
    ff('-i',jpg,'-frames:v',1,'-f','rawvideo','-pix_fmt','rgba',cache/(c['id']+'.rgba'))
(cache/'meta.json').write_text(json.dumps(meta))
