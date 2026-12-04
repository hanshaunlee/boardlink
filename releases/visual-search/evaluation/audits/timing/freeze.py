from pathlib import Path
import subprocess,json
p=Path(__file__).resolve().parent
cache=p/'cache'
def join(name,parts):
    listing=cache/f'{name}.txt'
    listing.write_text(''.join("file '"+f+"'\n" for f in parts))
    dest=cache/f'{name}.mp4'
    subprocess.run(['ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',str(listing),'-c','copy',str(dest)],check=True)
    return str(dest)
bike=join('bike',[f'stunts-{i:02}.mp4' for i in range(7,14)])
repeat=join('repeat',['snow-03.mp4','snow-10.mp4','snow-11.mp4','snow-12.mp4','snow-13.mp4','snow-03.mp4'])
cases=[
['powder','positive','snow',3.34,'snow',[.19,.03,.69,.92]],
['gloves','positive','snow',7.46,'snow',[.08,.12,.77,.82]],
['snowball','positive','snow',9.33,'snow',[.02,.13,.76,.78]],
['wood','positive','snow',12.71,'snow',[.14,.06,.76,.86]],
['dog','positive','snow',22.74,'snow',[0,0,1,1]],
['trail','positive','bike',1.39,'bike',[.12,.08,.77,.85]],
['turn','positive','bike',2.79,'bike',[.09,.10,.84,.82]],
['jump','positive','bike',4.61,'bike',[0,0,1,1]],
['landing','positive','bike',6.82,'bike',[.11,.12,.76,.80]],
['chase','positive','bike',12.46,'bike',[.15,.08,.71,.88]],
['absent-snow','absent','snow',7.46,'bike',[.08,.12,.77,.82]],
['absent-trail','absent','bike',1.39,'snow',[.12,.08,.77,.85]],
['absent-bike-angle','absent','bike',4.61,'bike',[0,0,1,1],[8,13]],
['absent-dog-shot','absent','snow',22.74,'snow',[0,0,1,1],[0,14]],
['repeat-insert','ambiguous','repeat',.87,'repeat',[.08,.12,.77,.82]]]
j={'sources':{'snow':'cache/snow.mp4','bike':'cache/bike.mp4','repeat':'cache/repeat.mp4'},'rules':'Time hit = accepted top peak within 2s. Record spatial IoU, abstentions, negative false alarms, repeated intervals. Positive uses one sample even if query centers fall between samples. Combined policy fixed by developer before this freeze.','cases':cases}
(p/'queries.json').write_text(json.dumps(j,indent=2))
