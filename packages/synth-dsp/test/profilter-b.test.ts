import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error untyped Faust helper
import faust2wasmFiles from "@grame/faustwasm/src/faust2wasmFiles.js";
import { openInstance, parameterList, type FaustMetaJson } from "../scripts/facts.ts";
import { run, SR } from "../../synth/test/profilter-lab.ts";
import { transfer } from "../src/profilter-equations.mjs";
// @ts-expect-error JS generator
import { source } from "../scripts/profilter-source.mjs";
// @ts-expect-error JS generator
import { tables } from "../scripts/vowel-source.mjs";
const dir = path.resolve(import.meta.dirname,"../../../apps/web/public/wam/profilter");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),"pf-b-"));
afterAll(() => fs.rmSync(tmp,{ recursive:true,force:true }));
let legacyMeta: FaustMetaJson;
beforeAll(async () => {
  await faust2wasmFiles(path.join(import.meta.dirname,"fixtures/profilter-v0.1.0.dsp"),tmp,["-ftz","2"],true);
  legacyMeta = JSON.parse(fs.readFileSync(path.join(tmp,"dsp-meta.json"),"utf8"));
});
const meta = JSON.parse(fs.readFileSync(path.join(dir,"dsp-meta.json"),"utf8")) as FaustMetaJson;
function open(params: Record<string,number>, old=false) {
  const m = old ? legacyMeta : meta;
  const o = openInstance(fs.readFileSync(path.join(old?tmp:dir,old?"dsp-module.wasm":"dsp-module-shared.wasm")),m);
  const names = new Map(parameterList(m).map(p => [p.name,p.index]));
  const set = (name:string,value:number) => o.set(names.get(name)!,value);
  for (const [n,v] of Object.entries(params)) set(n,v);
  return { ...o,set };
}
const signal = (c:number,n:number) => 0.12*Math.sin(2*Math.PI*(c?719:233)*n/SR)+0.08*Math.sin(2*Math.PI*1109*n/SR);
function render(params: Record<string,number>, blocks=128, old=false, edits: Record<number, Record<string,number>> = {}) {
  const o=open(params,old), out=[new Float32Array(blocks*128),new Float32Array(blocks*128)];
  for(let b=0;b<blocks;b++) {
    for (const [name,value] of Object.entries(edits[b] ?? {})) o.set(name,value);
    for(let c=0;c<2;c++) for(let i=0;i<128;i++) o.input(c)[i]=signal(c,b*128+i);
    o.compute(); for(let c=0;c<2;c++) out[c]!.set(o.output(c),b*128);
  }
  return out;
}
const hash = (x: Float32Array[]) => x.reduce((h,c)=>h.update(Buffer.from(c.buffer,c.byteOffset,c.byteLength)),createHash("sha256")).digest("hex");
const input = Array.from({length:2},(_,c)=>Float32Array.from({length:SR},(_,n)=>signal(c,n)));
const maxStep = (x:Float32Array,a=0,b=x.length) => { let m=0; for(let n=Math.max(1,a);n<b;n++) m=Math.max(m,Math.abs(x[n]!-x[n-1]!)); return m; };
describe("Pro Filter Stage B+",()=>{
  it("keeps v0.1.0 audio and IDs, with only appended choices",()=>{
    const d=JSON.parse(fs.readFileSync(path.join(dir,"descriptor.json"),"utf8"));
    expect(d.version).toBe("0.2.0");
    expect(d.compatibleVersions).toEqual(["0.1.0"]);
    for(const old of parameterList(legacyMeta)) {
      const p=parameterList(meta).find(p=>p.name===old.name)!;
      expect({...p,index:0,max:old.max}).toEqual({...old,index:0});
      expect(p.max).toBeGreaterThanOrEqual(old.max);
    }
    for(const character of [0,1]) for(const type of [0,1,2,3,4]) for(const slope of [0,1]) {
      const p={character,type,slope,reso:0.7,cutoff:830,drive:6,spread:0.6,mix:0.73,level:-3};
      expect(hash(render(p)),`${character}/${type}/${slope}`).toBe(hash(render(p,128,true)));
    }
  });
  it("keeps existing songs' stepped automation and mix-to-dry fades bit-identical", () => {
    const params = { cutoff:830, reso:0.7, spread:0.6, drive:6 };
    const edits = { 8:{type:2}, 16:{character:1}, 24:{slope:0}, 32:{cutoff:3000}, 40:{mix:0}, 80:{mix:1}, 96:{type:1} };
    expect(hash(render(params,128,false,edits))).toBe(hash(render(params,128,true,edits)));
  });
  it("keeps generated equations and the shared numeric tables current",()=>{
    expect(fs.readFileSync(path.join(import.meta.dirname,"../dsp/profilter.dsp"),"utf8")).toBe(source());
    expect(fs.readFileSync(path.join(import.meta.dirname,"../dsp/vowel.lib"),"utf8")).toContain(tables());
  });
  it("has deterministic engine goldens for all new types and polarities",()=>{
    const goldens: Record<string,string>={};
    for(const [name,p] of Object.entries({comb:{type:5},negative:{type:5,comb_polarity:1},formant:{type:6,vowel_a:0,vowel_b:2,morph:0.43},phaser:{type:7}})) {
      const params={reso:0.65,cutoff:1250,spread:0.4,...p};
      const ref=run(input,params);
      for(const chunk of [37,100,512,1000]) expect(hash(run(input,params,{chunk}))).toBe(hash(ref));
      goldens[name]=hash(ref);
    }
    const file=path.join(import.meta.dirname,"goldens/profilter-b.json");
    if(process.env.UPDATE_GOLDENS==="1") fs.writeFileSync(file,JSON.stringify(goldens,null,2)+"\n");
    expect(JSON.parse(fs.readFileSync(file,"utf8"))).toEqual(goldens);
  });
  it("is exactly dry in every mode/type at mix 0, including nonunity level",()=>{
    for(const stereo_mode of [0,1,2]) for(let type=0;type<8;type++) {
      const y=render({type,stereo_mode,mix:0,level:12,drive:24,reso:1},4);
      for(let c=0;c<2;c++) expect(y[c]).toEqual(Float32Array.from({length:512},(_,n)=>signal(c,n)));
    }
  });
  it("leaves the unprocessed M/S component at unity even with output gain",()=>{
    for(const stereo_mode of [1,2]) {
      const bypassComponent = Float32Array.from({length:SR},(_,n)=>0.15*Math.sin(n/71));
      const x=[bypassComponent,Float32Array.from(bypassComponent,v=>stereo_mode===1?-v:v)];
      const dry=run(x,{}, {filter:false}), wet=run(x,{type:6,stereo_mode,level:12,spread:0.4});
      for(let c=0;c<2;c++) expect(hash([wet[c]!])).toBe(hash([dry[c]!]));
    }
  });
  it("the single vowel and A/B endpoints agree; the midpoint differs",()=>{
    const a=render({type:6,vowel:3}), aa=render({type:6,vowel_a:3,morph:0});
    const b=render({type:6,vowel:2}), bb=render({type:6,vowel_a:3,vowel_b:2,morph:1});
    expect(hash(a)).toBe(hash(aa)); expect(hash(b)).toBe(hash(bb));
    expect(hash(render({type:6,vowel_a:3,vowel_b:2,morph:0.5}))).not.toBe(hash(a));
  });
  it("has no NaN, infinity or denormal during 60-second extreme impulse tails",()=>{
    for(const type of [0,1,2,3,4,5,6,7]) for(const cutoff of [20,20000]) for(const character of type<3?[0,1]:[0]) for(const comb_polarity of type===5?[0,1]:[0]) {
      const o=open({type,cutoff,character,comb_polarity,reso:1,drive:24,spread:1,level:12,morph:1,vowel_b:4});
      let bad=0, peak=0;
      for(let n=0;n<Math.ceil(60*SR/128);n++) {
        for(let c=0;c<2;c++) { o.input(c).fill(0); if(n===0) o.input(c)[0]=c? -1:1; }
        o.compute();
        for(let c=0;c<2;c++) for(const v of o.output(c)) { if(!Number.isFinite(v)||(v!==0&&Math.abs(v)<1.17549435e-38)) bad++; peak=Math.max(peak,Math.abs(v)); }
      }
      expect(bad,`${type}/${character}/${cutoff}/${comb_polarity}`).toBe(0); expect(peak).toBeLessThan(9);
    }
  },120000);
  it("switches types, slopes, M/S and vowel/morph without a step",()=>{
    const x=Float32Array.from({length:SR},(_,n)=>0.05*Math.sin(2*Math.PI*211*n/SR));
    for(const [param,values] of Object.entries({type:[0,1,2,3,4,5,6,7],slope:[2],stereo_mode:[1,2],vowel_a:[4],vowel_b:[3],morph:[1]})) for(const value of values) {
      const y=run(x,{type:param==='type'?0:6,reso:0.6,cutoff:1200},{events:[{frame:24000,param,value}]})[0]!;
      const baseline=Math.max(maxStep(y,12000,23000),maxStep(y,30000,45000));
      expect(maxStep(y,23000,30000),`${param} ${value}`).toBeLessThan(2.5*baseline+0.002);
    }
  });
  it("new-type response curves match low-level impulse renders", () => {
    for (const params of [{type:5,comb_polarity:0},{type:5,comb_polarity:1},{type:6,vowel_a:1,vowel_b:4,morph:0.37},{type:7}]) {
      const p = {...params, cutoff:1250, reso:0.4};
      const o = open(p), ir = new Float32Array(16384);
      for (let b=0; b<128; b++) {
        o.input(0).fill(0); o.input(1).fill(0);
        if (b===0) o.input(0)[0]=0.001;
        o.compute(); ir.set(o.output(0),b*128);
      }
      for (const hz of [100,330,700,1250,2700,6500,12000]) {
        let re=0, im=0;
        for (let n=0; n<ir.length; n++) { re+=ir[n]!*Math.cos(2*Math.PI*hz*n/SR); im-=ir[n]!*Math.sin(2*Math.PI*hz*n/SR); }
        const expected = transfer(p,hz);
        expect(20*Math.log10(Math.hypot(re,im)/0.001),`${params.type} ${hz}`).toBeCloseTo(20*Math.log10(Math.hypot(...expected)),2);
      }
    }
  });
  it("the LP and HP 6 dB taps match the TPT one-pole transfer",()=>{
    for(const type of [0,1]) {
      const o=open({type,slope:2,cutoff:1000,reso:0.2}), ir=new Float32Array(8192);
      for(let b=0;b<64;b++) {o.input(0).fill(0);o.input(1).fill(0);if(b===0)o.input(0)[0]=0.001;o.compute();ir.set(o.output(0),b*128);}
      for(const hz of [100,500,1000,5000,12000]) {
        let re=0,im=0;for(let n=0;n<ir.length;n++){re+=ir[n]!*Math.cos(2*Math.PI*hz*n/SR);im-=ir[n]!*Math.sin(2*Math.PI*hz*n/SR);}
        const expected=transfer({type,slope:2,cutoff:1000},hz);
        expect(20*Math.log10(Math.hypot(re,im)/0.001)).toBeCloseTo(20*Math.log10(Math.hypot(...expected)),2);
      }
    }
  });
});
