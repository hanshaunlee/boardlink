"""Build a local, reproducible perturbation suite from installed iMovie clips.

Only derived scalar results and the selection manifest are intended for sharing.
"""
import argparse
import hashlib
import io
import json
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance

CATEGORIES = {
    "development": ["Pets", "FamilyComedy", "Expedition", "FilmNoir"],
    "heldout": ["Holiday", "Narrative", "Adventure", "EpicDrama"],
}

def decode(path):
    return subprocess.run([
        "ffmpeg", "-v", "error", "-nostdin", "-threads", "1", "-i", str(path),
        "-an", "-vf", "scale=256:144:force_original_aspect_ratio=decrease,pad=256:144:(ow-iw)/2:(oh-ih)/2,fps=8",
        "-f", "rawvideo", "-pix_fmt", "rgba", "-",
    ], check=True, stdout=subprocess.PIPE).stdout

def shots(root, category):
    rows=[]
    for path in sorted((root/category).glob("Movie-*.mov"))[:10]:
        data=decode(path)
        count=len(data)//(256*144*4)
        if count>=8:
            rows.append((path.name,data,count))
    return rows

def image_of(data,index):
    step=256*144*4
    return Image.frombytes("RGBA",(256,144),data[index*step:(index+1)*step]).convert("RGB")

def transformations(image):
    crop=image.crop((38,21,224,128))
    yield "full",image
    yield "crop",crop
    yield "small-crop",image.crop((93,36,163,95))
    yield "dim",ImageEnhance.Brightness(ImageEnhance.Color(crop).enhance(.72)).enhance(.72)
    yield "washed",ImageEnhance.Brightness(ImageEnhance.Contrast(crop).enhance(.72)).enhance(1.16)
    changed=crop.copy()
    ImageDraw.Draw(changed).rectangle((0,75,82,106),fill=(25,27,28))
    yield "overlay",changed

def encode(img):
    output=io.BytesIO()
    img.save(output,format="JPEG",quality=58)
    img=Image.open(io.BytesIO(output.getvalue())).convert("RGBA")
    return img.tobytes()

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("output",type=Path)
    ap.add_argument("--split",choices=CATEGORIES,required=True)
    ap.add_argument("--movies",type=Path,default=Path("/Applications/iMovie.app/Contents/Resources/Trailers/PreviewMovies"))
    options=ap.parse_args()
    output=options.output
    output.mkdir(parents=True,exist_ok=True)
    config={"split":options.split,"fps":8,"width":256,"height":144,"sets":[]}
    categories=CATEGORIES[options.split]
    images={}
    for category in categories:
        samples=shots(options.movies,category)
        offset=0
        rows=[]
        with (output/(category+".rgba")).open("wb") as destination:
            for name,data,count in samples:
                destination.write(data)
                rows.append({"file":name,"start":offset,"end":offset+count-1})
                offset+=count
        cases=[]
        for index,(name,data,count) in enumerate(samples):
            for quantile in (.29,.68):
                frame=round((count-1)*quantile)
                image=image_of(data,frame)
                for mode,transformed in transformations(image):
                    key=category+"-"+str(index)+"-"+str(frame)+"-"+mode
                    (output/(key+".rgba")).write_bytes(encode(transformed))
                    cases.append({"id":key,"mode":mode,"frame":rows[index]["start"]+frame,
                                  "shot":index,"width":transformed.width,"height":transformed.height})
        images[category]=cases
        config["sets"].append({"category":category,"frames":offset,"shots":rows,"queries":cases.copy()})
    for index, item in enumerate(config["sets"]):
        other=images[categories[(index+1)%len(categories)]]
        item["queries"] += [dict(case,shot=None,frame=None) for case in other if case["mode"] in ("full","crop","dim")]
    manifest=json.dumps(config,indent=2)+"\n"
    (output/"manifest.json").write_text(manifest)
    print(options.split,hashlib.sha256(manifest.encode()).hexdigest(),flush=True)

if __name__ == "__main__":
    main()
