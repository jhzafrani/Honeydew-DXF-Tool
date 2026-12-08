// Copyright (c) 2026 Paradise Lingerie Inc. All rights reserved.
// Regression: some pattern CADs (98909 cami, 2026-12-08) put each piece in a BLOCK but draw the
// curved parts of the cut and sew lines as SPLINE, keep the cut line as loose LINE + SPLINE
// segments (no closed POLYLINE), and store name / size / fabric in MTEXT "COMMENT:Piece Name: …".
// Before v38 the block parser dropped SPLINE and MTEXT: only straight fragments drew, pieces were
// named by block number with no size, and no piece had a cut polygon (fill, Measure, Nest, SA, Sew).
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

// --- synthetic file in the cami's shape: unpadded group codes inside the block, a base point
//     away from the origin, INSERT at 0,0. Outline = bottom LINE + right LINE + top SPLINE (a
//     clamped cubic arch) + left LINE, all on layer 1, none closed on its own.
const NL="\n", g=(c,v)=>c+NL+v+NL;
const line=(lay,x1,y1,x2,y2)=>g("0","LINE")+g("8",lay)+g("10",x1)+g("20",y1)+g("11",x2)+g("21",y2);
const spline=(lay,cps)=>g("0","SPLINE")+g("100","AcDbEntity")+g("8",lay)+g("100","AcDbSpline")+g("70","8")+g("71","3")
  +g("72",String(cps.length+4))+g("73",String(cps.length))+g("74","0")
  +[0,0,0,0].concat(cps.length>4?[0.5]:[]).concat([1,1,1,1]).map(k=>g("40",k)).join("")
  +cps.map(([x,y])=>g("10",x)+g("20",y)+g("30","0")).join("");
const mtext=s=>g("0","MTEXT")+g("8","6")+g("10","0")+g("20","0")+g("1",s);
const text=s=>g("0","TEXT")+g("8","1")+g("10","0")+g("20","0")+g("1",s);
const SIZES=[["S",0],["M",10]];          // grade: each size 10 mm wider to the right
let blocksTxt="", entsTxt="";
SIZES.forEach(([sz,gr],k)=>{
  const R=200+gr, name=String(13+k);
  blocksTxt+=g("  0","BLOCK")+g("  8","1")+g("  2",name)+g(" 70","64")+g(" 10","500.0")+g(" 20","-300.0")
    +line("1",0,0,R,0)+line("1",R,0,R,100)
    +spline("1",[[R,100],[R*0.75,180],[R*0.5,200],[R*0.25,180],[0,100]])
    +line("1",0,100,0,0)
    +line("14",10,10,R-10,10)+spline("14",[[R-10,95],[R*0.66,170],[R*0.33,170],[10,95]])
    +line("3",R/2,20,R/2,90)
    +mtext("COMMENT:Piece Name: 前身片")+mtext("COMMENT:Size: "+sz)+mtext("COMMENT:FABRIC: 面料1")
    +mtext("Keep flat")
    +text("Annotation:")+text("Quantity: 1")+text("Category: 0")
    +g("0","ENDBLK");
  entsTxt+=g("  0","INSERT")+g("  8","1")+g("  2",name)+g(" 10","0.000000")+g(" 20","0.000000");
});
const SYN=g("  0","SECTION")+g("  2","BLOCKS")+blocksTxt+g("  0","ENDSEC")
  +g("  0","SECTION")+g("  2","ENTITIES")+entsTxt+g("  0","ENDSEC")+g("  0","EOF");
const enc=s=>new TextEncoder().encode(s);   // UTF-8 here; the app decodes GBK, so test names via ASCII meta only

const cutOf=p=>p.geo.find(x=>x.layer==="1"&&x.type==="poly");
const gap=vs=>Math.hypot(vs[0][0]-vs.at(-1)[0], vs[0][1]-vs.at(-1)[1]);
const area=vs=>{ let a=0; for(let i=0;i<vs.length-1;i++) a+=vs[i][0]*vs[i+1][1]-vs[i+1][0]*vs[i][1]; return Math.abs(a)/2; };

setTimeout(()=>{try{
  const w=dom.window, parse=w.__parseDXF;
  const r=parse(enc(SYN));
  if(r.pieces.length!==2) fail("expected 2 pieces, got "+r.pieces.length);

  r.pieces.forEach((p,k)=>{
    const [sz,gr]=SIZES[k], R=200+gr;
    if(p.meta.size!==sz) fail("size from MTEXT COMMENT:Size: expected "+sz+", got "+JSON.stringify(p.meta.size));
    if(p.meta.qty!=="1" || p.meta.category!=="0") fail("TEXT meta lost: "+JSON.stringify(p.meta));
    if(!p.meta.material) fail("FABRIC: should fill the material, got "+JSON.stringify(p.meta));
    const cut=cutOf(p);
    if(!cut) fail(sz+": no closed cut polygon built from the layer-1 LINE + SPLINE segments");
    if(!cut.closed || gap(cut.verts)>0.01) fail(sz+": cut polygon not closed (gap "+gap(cut.verts)+")");
    if(cut.verts.length<20) fail(sz+": cut polygon has "+cut.verts.length+" points: the SPLINE arch was not tessellated");
    const top=Math.max(...cut.verts.map(v=>v[1]));
    if(top<150) fail(sz+": the arch should rise well above y=100, top="+top);
    if(p.geo.some(x=>x.layer==="1"&&x.type==="line")) fail(sz+": layer-1 segments should be replaced by the one cut polygon");
    const a=area(cut.verts), box=R*100;
    if(!(a>box && a<R*200)) fail(sz+": cut area "+a.toFixed(0)+" not between the box ("+box+") and its bound ("+R*200+")");
    const sew=p.geo.filter(x=>x.layer==="14");
    if(sew.length!==2 || !sew.some(x=>x.type==="poly"&&x.verts.length>10)) fail(sz+": sew line SPLINE missing ("+sew.map(x=>x.type).join()+")");
    if(!p.geo.some(x=>x.layer==="3")) fail(sz+": layer-3 LINE missing");
    if(!p.labels.some(l=>l.str==="Keep flat")) fail(sz+": a plain MTEXT note should become a label");
    if(p.labels.some(l=>/COMMENT:|Piece Name|FABRIC/.test(l.str))) fail(sz+": metadata MTEXT leaked into labels");
  });
  console.log("  ok: SPLINE + LINE cut segments in a BLOCK close into one cut polygon per piece");
  console.log("  ok: MTEXT COMMENT: metadata fills size and material; TEXT meta kept; plain MTEXT = label");
  console.log("  ok: sew-line SPLINEs draw as polylines on layer 14");

  // the app's edge segmentation (Measures / Sew) must work on the rebuilt piece
  w.__setModel(r);
  const edges=w.__sew.pieceEdges(r.pieces[0]);
  if(edges.length<3) fail("edge segmentation failed on rebuilt piece ("+edges.length+" edges)");
  console.log("  ok: rebuilt piece segments into "+edges.length+" edges");
  // 前身片 / 后身片 (front / back body piece) read as Front / Back in the English view
  const tr=[["前身片","Front"],["后身片","Back"],["前片","Front"],["大身","Body"]].map(([z,e])=>[z,w.displayTerm(z),e]);
  tr.forEach(([z,got,want])=>{ if(got!==want) fail("EN term for "+z+": "+JSON.stringify(got)+" != "+want); });
  console.log("  ok: 前身片 / 后身片 translate to Front / Back");

  // control: a block whose layer-1 segments do NOT close is left as it was (no invented outline)
  const open=g("  0","SECTION")+g("  2","BLOCKS")+g("  0","BLOCK")+g("  8","1")+g("  2","OPEN")
    +line("1",0,0,100,0)+line("1",100,0,100,50)+text("Piece Name: OPEN")+g("0","ENDBLK")+g("  0","ENDSEC")
    +g("  0","SECTION")+g("  2","ENTITIES")+g("  0","INSERT")+g("  8","1")+g("  2","OPEN")+g(" 10","0")+g(" 20","0")+g("  0","ENDSEC")+g("  0","EOF");
  const ro=parse(enc(open));
  if(ro.pieces.length!==1 || cutOf(ro.pieces[0]) || ro.pieces[0].geo.filter(x=>x.type==="line").length!==2) fail("open outline changed: "+JSON.stringify(ro.pieces[0].geo));
  console.log("  ok: layer-1 segments that do not close are left untouched");

  // optional: the real file that exposed this (not committed — vendor pattern)
  const dir=process.env.DXF_SAMPLES;
  if(dir){ const f="98909 cami pattern 2026.10.10.dxf", fp=path.join(dir,f);
    if(!fs.existsSync(fp)) console.log("  skip: "+fp+" not found");
    else {
      const rr=parse(new Uint8Array(fs.readFileSync(fp)));
      if(rr.pieces.length!==10) fail(f+": expected 10 pieces, got "+rr.pieces.length);
      const want=["XSA","SA","MA","LA","XLA"];
      const gb={}; rr.pieces.forEach(p=>{ (gb[p.meta.name]=gb[p.meta.name]||[]).push(p); });
      if(JSON.stringify(Object.keys(gb))!==JSON.stringify(["前身片","后身片"])) fail(f+": names "+Object.keys(gb).join(", "));
      Object.entries(gb).forEach(([n,ps])=>{
        if(ps.map(p=>p.meta.size).join()!==want.join()) fail(f+": "+n+" sizes "+ps.map(p=>p.meta.size).join());
        ps.forEach(p=>{ const c=cutOf(p); if(!c || gap(c.verts)>0.01) fail(f+": "+n+" "+p.meta.size+" has no closed cut polygon");
          if(p.meta.material!=="面料1") fail(f+": material "+p.meta.material); });
        const ar=ps.map(p=>area(cutOf(p).verts));
        for(let i=1;i<ar.length;i++) if(!(ar[i]>ar[i-1])) fail(f+": "+n+" cut area should grow with size: "+ar.map(a=>a.toFixed(0)).join(" < "));
      });
      w.__setModel(rr);
      rr.pieces.forEach(p=>{ if(w.__sew.pieceEdges(p).length<3) fail(f+": "+p.meta.name+" "+p.meta.size+" does not segment into edges"); });
      console.log("  ok: "+f+" → 前身片 + 后身片 × XSA–XLA, every piece closed, area grows with size, edges segment");
    } }
  console.log("PASS blocksplines");
  process.exit(0);
}catch(e){ fail(e.stack||e); }},300);
