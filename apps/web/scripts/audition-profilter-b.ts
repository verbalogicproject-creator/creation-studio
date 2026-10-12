// Offline engine audition and measurements; no server, browser or external assets.
// node --import tsx apps/web/scripts/audition-profilter-b.ts <writable output folder>
import fs from "node:fs";
import path from "node:path";
import { chainOf, decodeWav, Song } from "@creation-studio/synth";
import { factoryPresets, renderSongToFile } from "@creation-studio/synth/node";
const dir = process.argv[2] ?? "artifacts/profilter-b/auditions";
fs.mkdirSync(dir,{recursive:true});
const acid = JSON.parse(fs.readFileSync(new URL("../public/sounds/acid/acid-classic.json",import.meta.url),"utf8"));
const riff = [57,57,69,57,60,57,72,57,55,55,67,55,64,60,62,57];
const notes = (right: boolean) => Array.from({length:64},(_,i)=>({id:`n${i}`,pitch:riff[(i+(right?3:0))%16]!,start:i*0.25,duration:right?0.19:0.22,velocity:i%4===0?0.9:0.65,slide:i%8===7,accent:i%4===0}));
function song(params: Record<string,number>,bypass=false) {
  return Song.parse({schemaVersion:2,id:"pf-b-audition",title:"Pro Filter B+ solo stereo Acid melody",created:"2026-10-12",updated:"2026-10-12",seed:731,tempo:[{beat:0,bpm:145}],
    channels:[false,true].map((right)=>({id:right?"right":"left",name:right?"Acid right":"Acid left",kind:"instrument",solo:true,pan:right?0.7:-0.7,volDb:-15,
      instrument:chainOf([{id:"acid",module:acid.module,state:{params:acid.params,data:{}}}])})),
    patterns:[{id:"riff",kind:"midi",name:"Solo melody",lengthBeats:16,notes:{left:notes(false),right:notes(true)}}],
    lanes:[{id:"melody",blocks:[{id:"riff",pattern:"riff",start:0,length:16}]}],
    master:{volDb:0,inserts:chainOf([{id:"filter",module:{id:"profilter",version:"0.2.0"},state:{params,data:{}},bypass}])}});
}
function render(params: Record<string,number>,name: string,bypass=false) {
  const file=path.join(dir,`${name}.wav`);
  renderSongToFile(song(params,bypass),file,{from:0,to:16,tailSeconds:1,format:"f32"});
  return {file,...decodeWav(fs.readFileSync(file))};
}
const dry=render({},"bypass",true);
function metrics(channels:Float32Array[],reference:Float32Array[]) {
  let power=0,peak=0,difference=0,base=0,maxStep=0;const frames=channels[0]!.length;
  for(let c=0;c<2;c++)for(let n=0;n<frames;n++) {
    const x=channels[c]![n]!,ref=reference[c]![n]!;
    if(!Number.isFinite(x))throw new Error("nonfinite audition");
    power+=x*x;peak=Math.max(peak,Math.abs(x));difference+=(x-ref)**2;base+=ref*ref;
    if(n)maxStep=Math.max(maxStep,Math.abs(x-channels[c]![n-1]!));
  }
  return {rmsDb:20*Math.log10(Math.sqrt(power/(2*frames))),peakDb:20*Math.log10(peak),differenceRmsDb:20*Math.log10(Math.sqrt(difference/(2*frames))),differencePercent:100*Math.sqrt(difference/base),rmsChangeDb:10*Math.log10(power/base),maxStep};
}
const presets=factoryPresets().filter(p=>p.module.id==="profilter"&&(p.params.type??0)>=5);
if(presets.length!==6)throw new Error(`Expected six Stage B+ presets, got ${presets.length}`);
const rows=presets.map(p=>{const wet=render(p.params,p.id);return {id:p.id,name:p.name,params:p.params,file:wet.file,...metrics(wet.channels,dry.channels)};});
// An audible engine-owned morph ride, using the existing song/patch-bay contract.
const rideSong = JSON.parse(JSON.stringify(song({type:6, vowel_a:0, vowel_b:2, cutoff:1000, reso:0.55, mix:1, level:2})));
rideSong.shapes = [{id:"morph-ride", lengthBeats:16, clock:{kind:"song",mode:"once",start:0}, layers:[{id:"vowel",points:[{beat:0,value:0},{beat:8,value:1},{beat:16,value:0}]}]}];
rideSong.connections = [{id:"morph", source:{kind:"shape",ref:"morph-ride",layer:"vowel",axis:"y"}, target:{kind:"insert",owner:"master",node:"filter",param:"morph"}, min:0,max:1,curve:"linear",mode:"set",enabled:true}];
const rideFile = path.join(dir,"vowel-a-i-a-ride.wav");
renderSongToFile(Song.parse(rideSong),rideFile,{from:0,to:16,tailSeconds:1,format:"f32"});
const ride = {file:rideFile,...metrics(decodeWav(fs.readFileSync(rideFile)).channels,dry.channels)};
const report={ride,source:"Two solo Acid melody voices, distinct 1/16 riffs, pan ±0.7, channel -15 dB; seed 731, 145 BPM, 4 bars + 1 s tail; EngineCore offline float32 stereo 48 kHz. No loudness normalization or limiter.",bypass:{file:dry.file,...metrics(dry.channels,dry.channels)},presets:rows};
fs.writeFileSync(path.join(dir,"measurements.json"),JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report,null,2));
