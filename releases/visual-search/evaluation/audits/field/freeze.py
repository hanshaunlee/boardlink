from pathlib import Path
import json
p=Path(__file__).resolve().parent
sources=json.loads((p/'sources.json').read_text())
sources={k:('cache/'+Path(v).name if k in ('sports','travel') else v) for k,v in sources.items()}
cases=[
['goalkeeper','positive','sports',.26,'sports',[.05,.03,.80,.94]],
['save','positive','sports',6.22,'sports',[.11,.12,.74,.76]],
['dribble','positive','sports',11.78,'sports',[.16,.11,.68,.84]],
['crowd','positive','sports',17.27,'sports',[0,0,1,1]],
['market','positive','travel',2.31,'travel',[.06,.06,.76,.85]],
['map','positive','travel',5.26,'travel',[.11,.15,.76,.74]],
['bus','positive','travel',7.72,'travel',[0,0,1,1]],
['hikers','positive','travel',14.67,'travel',[.13,.10,.78,.80]],
['gallery','positive','control',3.78,'control',[.21,.04,.78,.91]],
['widget','positive','widgets',4.28,'widgets',[.02,.04,.72,.75]],
['cross-sport','absent','sports',6.22,'travel',[.11,.12,.74,.76]],
['other-sports-shot','absent','sports',11.78,'sports',[.16,.11,.68,.84],[0,5]],
['other-market-shot','absent','travel',5.26,'travel',[.11,.15,.76,.74],[10,16]],
['other-ui','absent','widgets',4.28,'control',[.02,.04,.72,.75]],
['repeated-tray','ambiguous','control',8.42,'control',[.29,.15,.44,.72]],
['repeated-widgets','ambiguous','widgets',7.16,'widgets',[.01,.03,.40,.45]]]
(p/'queries.json').write_text(json.dumps(dict(sources=sources,cases=cases,rules='Positive top peak within 2s. Negative: no accepted interval. Ambiguous: report spans. Measure timing and box IoU. Frame index 1 Hz. JPEG quality scale 10 and width 180; extraction at native time.'),indent=2))
