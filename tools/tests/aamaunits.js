// Copyright (c) 2026 Paradise Lingerie Inc. All rights reserved.
// Regression: AAMA/ASTM pattern files state their unit in an ENTITIES TEXT "Units: ENGLISH" (inches)
// or "UNITS: METRIC" (mm) and leave the HEADER without $INSUNITS. Before v39 only $INSUNITS was read,
// so an inch file (74940-Tank, BOKE TECHNOLOGY, 2026-12-10) was taken as mm and every Measure,
// edge length and ruler read 25.4x too small (a ~2.6" strap showed as 0.103 in).
// The real file is checked too when DXF_SAMPLES points at the folder holding it.
const fs=require("fs"), path=require("path"); const {JSDOM}=require("jsdom");
const APP=path.join(__dirname,"..","..","apparel-dxf-viewer.html");
function makeCtx(){const h={measureText:t=>({width:6})};return new Proxy(h,{get:(t,k)=>(k in t)?t[k]:(()=>{}),set:()=>true});}
const dom=new JSDOM(fs.readFileSync(APP,"utf8"),{runScripts:"dangerously",pretendToBeVisual:true,beforeParse(w){
  w.HTMLCanvasElement.prototype.getContext=()=>makeCtx();
  w.Element.prototype.getBoundingClientRect=()=>({left:0,top:0,width:900,height:640,right:900,bottom:640});
  w.requestAnimationFrame=cb=>0; w.alert=()=>{}; w.TextDecoder=TextDecoder;
}});
function fail(m){console.error("FAIL:",m);process.exit(1);}

// AAMA shape: one BLOCK with a closed layer-1 POLYLINE 10 x 5 drawing units, INSERT at 0,0,
// unit TEXT in ENTITIES. headerVars = extra HEADER group pairs.
const NL="\r\n", g=(c,v)=>c+NL+v+NL;
function aama(unitText, headerVars){
  const vs=[[0,0],[10,0],[10,5],[0,5]];
  const poly=g("0","POLYLINE")+g("8","1")+g("66","1")+g("70","1")
    +vs.map(([x,y])=>g("0","VERTEX")+g("8","1")+g("10",x.toFixed(6))+g("20",y.toFixed(6))).join("")+g("0","SEQEND");
  const txt=s=>g("0","TEXT")+g("8","1")+g("10","0")+g("20","0")+g("40","0.196850")+g("1",s);
  return g("0","SECTION")+g("2","HEADER")+(headerVars||"")+g("0","ENDSEC")
    +g("0","SECTION")+g("2","BLOCKS")
    +g("0","BLOCK")+g("8","0")+g("2","P1-S")+g("70","64")+g("10","0")+g("20","0")
    +txt("Piece Name: P1")+txt("Size: S")+txt("Category: 1")+poly+g("0","ENDBLK")
    +g("0","ENDSEC")
    +g("0","SECTION")+g("2","ENTITIES")
    +txt("Style Name: T")+(unitText?txt(unitText):"")
    +g("0","INSERT")+g("8","1")+g("2","P1-S")+g("10","0")+g("20","0")
    +g("0","ENDSEC")+g("0","EOF");
}
const enc=s=>new TextEncoder().encode(s);
const widthOf=r=>{ const b=r.pieces[0].bbox; return b[2]-b[0]; };
const near=(a,b)=>Math.abs(a-b)<1e-6;

setTimeout(()=>{try{
  const parse=dom.window.__parseDXF;
  const cases=[
    ["Units: ENGLISH", null, 254, "in"],      // inches → mm base
    ["UNITS: ENGLISH", null, 254, "in"],      // case-insensitive
    ["UNITS: METRIC",  null, 10,  null],      // AAMA metric = mm: unscaled, and the display unit is left alone (as before)
    [null,             null, 10,  null],      // no unit stated → mm base untouched (unchanged behavior)
    // an explicit $INSUNITS wins over the text tag
    ["Units: ENGLISH", g("9","$INSUNITS")+g("70","4"), 10, "mm"],
  ];
  cases.forEach(([ut,hv,w,nu])=>{
    const r=parse(enc(aama(ut,hv)));
    if(r.pieces.length!==1) fail(ut+": expected 1 piece, got "+r.pieces.length);
    if(!near(widthOf(r),w)) fail(JSON.stringify(ut)+(hv?" + $INSUNITS":"")+": width expected "+w+" mm, got "+widthOf(r));
    if((r.nativeUnit||null)!==nu) fail(JSON.stringify(ut)+": nativeUnit expected "+nu+", got "+r.nativeUnit);
  });
  console.log("synthetic: ENGLISH scales x25.4 to in, METRIC stays mm, untagged unchanged, $INSUNITS wins");

  // Save DXF round trip on an inch file: annotations are written in mm (the model base), so reload
  // must not scale them by 25.4 again. A pinned 3" measure must still read 3" after reopening.
  const w=dom.window, src=enc(aama("Units: ENGLISH"));
  const r0=parse(src);
  const doc={rawBytes:src, model:r0, poms:[], seams:[],
    annotations:[{type:"measure", pts:[[0,0],[76.2,0]], note:"strap", category:"note", piece:0, author:"t", date:"2026-12-10"}]};
  const saved=w.buildAnnotatedDXF(doc);
  if(!saved) fail("buildAnnotatedDXF returned nothing");
  const r1=parse(saved);
  const a=r1.annotations.find(x=>x.type==="measure");
  if(!a) fail("measure annotation lost on reload");
  const len=Math.hypot(a.pts[1][0]-a.pts[0][0], a.pts[1][1]-a.pts[0][1]);
  if(!near(len,76.2)) fail("pinned 3 in measure reloads as "+(len/25.4).toFixed(3)+" in ("+len+" mm)");
  if(!near(widthOf(r1),254)) fail("saved inch file reloads at width "+widthOf(r1)+" mm");
  console.log("round trip: pinned 3 in measure on an inch file reloads as 3 in");

  const dir=process.env.DXF_SAMPLES;
  if(dir){
    const f=path.join(dir,"74940-Tank.dxf");
    if(fs.existsSync(f)){
      const r=parse(new Uint8Array(fs.readFileSync(f)));
      if(r.nativeUnit!=="in") fail("74940-Tank: nativeUnit expected in, got "+r.nativeUnit);
      r.pieces.forEach(p=>{ const h=(p.bbox[3]-p.bbox[1])/25.4;
        if(h<15||h>40) fail("74940-Tank "+p.meta.name+": height "+h.toFixed(2)+" in is not a tank body length"); });
      console.log("74940-Tank: "+r.pieces.map(p=>p.meta.name+" "+((p.bbox[2]-p.bbox[0])/25.4).toFixed(2)+" x "+((p.bbox[3]-p.bbox[1])/25.4).toFixed(2)+" in").join("; "));
    } else console.log("74940-Tank.dxf not in DXF_SAMPLES, real-file check skipped");
  }
  console.log("PASS aamaunits"); process.exit(0);
}catch(e){fail(e.stack||e);}},300);
