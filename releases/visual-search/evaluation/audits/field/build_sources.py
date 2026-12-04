from pathlib import Path
import json,subprocess as sp,shutil
root=Path(__file__).resolve().parent
cache=root/'cache'
cache.mkdir(exist_ok=True)
base=Path('/Applications/iMovie.app/Contents/Resources/Trailers/PreviewMovies')
sources={}
provenance={}
for role,genre in [('sports','Sports'),('travel','Expedition')]:
    pieces=[]
    for i,p in enumerate(sorted((base/genre).glob('Movie-*.mov'))[:14]):
        f=cache/f'{role}-{i:02}.mp4'
        sp.run(['ffmpeg','-v','error','-y','-i',str(p),'-map','0:v:0','-an','-vf','fps=24,scale=480:270','-pix_fmt','yuv420p','-c:v','libx264','-crf','18',str(f)],check=True)
        duration=float(sp.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(f)]))
        if not duration: raise ValueError(p)
        pieces.append((f,p,duration))
    listing=cache/f'{role}.txt'
    listing.write_text(''.join("file '"+f.name+"'\n" for f,_,_ in pieces))
    dest=cache/f'{role}.mp4'
    sp.run(['ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',str(listing),'-c','copy',str(dest)],check=True)
    sources[role]=str(dest)
    provenance[role]=[(str(p),dur) for _,p,dur in pieces]
    print(role,[(p.name,round(sum(q[2] for q in pieces[:i]),2),round(t,2)) for i,(_,p,t) in enumerate(pieces)])
sources['widgets']='/System/Library/CoreServices/NotificationCenter.app/Contents/Resources/mac_widgets-edu_full.mov'
sources['control']='/System/Library/CoreServices/ControlCenter.app/Contents/Resources/BentoGalleryIntroduction.mov'
for key,path in sources.items():
    sp.run(['ffmpeg','-v','error','-i',path,'-an','-f','null','-'],check=True)
    sp.run(['ffmpeg','-v','error','-y','-i',path,'-vf','fps=1,scale=128:72,tile=5x10','-frames:v','1',str(cache/f'{key}.jpg')],check=True)
(root/'sources.json').write_text(json.dumps(sources,indent=2))
(root/'provenance.json').write_text(json.dumps(provenance,indent=2))
