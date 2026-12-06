import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {access,mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';

const maximumBytes=1024*1024*1024;
const maximumSeconds=3*60*60;
const tokenHeader='x-boardlink-session';
const builtPage=new URL('../dist/index.html',import.meta.url);

function send(response,status,body) {
  if(response.destroyed||response.writableEnded)return;
  response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  response.end(JSON.stringify(body));
}

function run(command,args,signal,timeout,readStderr=false) {
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    const child=spawn(command,args,{stdio:['ignore','pipe','pipe'],signal,timeout,windowsHide:true});
    let output='',failure;
    child.stdout.on('data',chunk=>{if(output.length<4096)output+=chunk.toString();});
    child.stderr.on('data',chunk=>{if(readStderr)output=(output+chunk.toString()).slice(-4096);});
    child.once('error',error=>{failure=error;});
    // Wait for the child and its file handles before deleting the upload.
    child.once('close',code=>{
      if(failure){reject(failure);return;}
      if(code===0){resolve(output);return;}
      reject(new Error('The local media tool could not read the recording.'));
    });
  });
}

function limitUpload() {
  let bytes=0;
  return new Transform({
    transform(chunk,encoding,callback) {
      bytes+=chunk.length;
      if(bytes>maximumBytes) callback(Object.assign(new Error('Choose a recording smaller than 1 GB.'),{status:413}));
      else callback(null,chunk);
    }
  });
}

async function transcribe(request,{whisper,model,ffmpeg,ffprobe},signal) {
  const directory=await mkdtemp(join(tmpdir(),'boardlink-audio-'));
  const input=join(directory,'recording'), audio=join(directory,'audio.wav'), result=join(directory,'captions');
  try {
    await pipeline(request,limitUpload(),createWriteStream(input,{mode:0o600}),{signal});
    const duration=Number((await run(ffprobe,['-v','error','-show_entries','format=duration',
      '-of','default=noprint_wrappers=1:nokey=1',input],signal,15000)).trim());
    if(!Number.isFinite(duration)||duration<=0||duration>maximumSeconds) {
      throw Object.assign(new Error('Choose a video with a known duration of up to three hours.'),{status:422});
    }
    await run(ffmpeg,['-nostdin','-v','error','-i',input,'-vn','-ac','1','-ar','16000',
      '-af','aresample=async=1:first_pts=0','-c:a','pcm_s16le',audio],signal,120000);
    if((await stat(audio)).size<3200) throw new Error('The recording did not contain enough audio to transcribe.');
    const profile=await run(ffmpeg,['-nostdin','-hide_banner','-i',audio,'-af','volumedetect','-f','null','-'],
      signal,120000,true);
    const peak=Number(profile.match(/max_volume:\s*(-?[\d.]+) dB/)?.[1]);
    if(peak<-60) throw new Error('The audio is silent.');
    await run(whisper,['-m',model,'-f',audio,'-t','4','-ng','-l','auto','-osrt','-of',result],
      signal,Math.max(60000,Math.ceil(duration*1000)));
    const captions=(await readFile(result+'.srt','utf8')).trim();
    if(!captions) throw new Error('The local model found no readable speech.');
    return captions;
  } finally {
    await rm(directory,{recursive:true,force:true});
  }
}

export async function startCompanion({
  whisper=process.env.BOARDLINK_WHISPER,
  model=process.env.BOARDLINK_ASR_MODEL,
  ffmpeg=process.env.BOARDLINK_FFMPEG||'ffmpeg',
  ffprobe=process.env.BOARDLINK_FFPROBE||'ffprobe'
}={}) {
  if(!whisper||!model) throw new Error('Set BOARDLINK_WHISPER to the whisper-cli executable and BOARDLINK_ASR_MODEL to a local model file.');
  await Promise.all([access(whisper),access(model)]);
  const secret=randomBytes(24).toString('hex');
  const html=(await readFile(builtPage,'utf8'))
    .replace("connect-src 'none'","connect-src 'self'")
    .replace('<head>','<head>\n<meta id="localSession" name="boardlink-local-session" content="'+secret+'">');
  let busy=false,origin;
  const server=createServer(async(request,response)=>{
    if(request.headers.host!==origin.slice('http://'.length)){
      send(response,403,{error:'Open BoardLink using the local address printed by the launcher.'});
      return;
    }
    if(request.method==='GET'&&request.url==='/') {
      response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
      response.end(html);
      return;
    }
    if(request.method!=='POST'||request.url!=='/api/captions'){
      send(response,404,{error:'No such local endpoint.'});
      return;
    }
    if(request.headers.origin!==origin||request.headers[tokenHeader]!==secret) {
      send(response,403,{error:'This request must come from the current local BoardLink session.'});
      return;
    }
    if(Number(request.headers['content-length'])>maximumBytes){
      send(response,413,{error:'Choose a recording smaller than 1 GB.'});
      return;
    }
    if(busy){
      send(response,409,{error:'One local transcription is already running.'});
      return;
    }
    busy=true;
    const job=new AbortController(),time=performance.now();
    const cancel=()=>{if(!response.writableEnded)job.abort();};
    response.on('close',cancel);
    try {
      const captions=await transcribe(request,{whisper,model,ffmpeg,ffprobe},job.signal);
      send(response,200,{captions,elapsedMs:Math.round(performance.now()-time)});
    } catch(error) {
      if(!job.signal.aborted) send(response,error.status??422,{error:error.message});
    } finally {
      response.removeListener('close',cancel);
      busy=false;
    }
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  origin='http://127.0.0.1:'+server.address().port;
  return {origin,close:()=>new Promise(resolve=>server.close(resolve))};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try {
    const {origin}=await startCompanion();
    console.log('Open BoardLink at '+origin);
  } catch(error) {
    console.error(error.message);
    process.exitCode=1;
  }
}
