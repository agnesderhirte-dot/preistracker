const S={robots:"/robots.txt",pla:"/de/products/pla-basic-filament",petg:"/de/products/petg-basic",hf:"/de/products/petg-hf",coll:"/de/collections/bambu-lab-3d-printer-filament",mini:"/de/products/a1-mini",p1s:"/de/products/p1s",abs:"/de/products/abs-filament",silk:"/de/products/pla-silk-upgrade"};
module.exports=async(q,r)=>{
  const p=S[q.query.s]; if(!p) return r.status(400).send("s?");
  const x=await fetch("https://eu.store.bambulab.com"+p,{headers:{"User-Agent":"preistracker-privat/1.0","Accept-Language":"de-DE"}});
  const t=await x.text(); let o=x.status+" "+x.url+" "+t.length+"\n";
  if(q.query.re){const re=new RegExp(q.query.re,"gi");let m,n=0;const w=+(q.query.w||150);while((m=re.exec(t))&&n++<+(q.query.n||15))o+="@"+m.index+": "+t.slice(Math.max(0,m.index-w),m.index+w).replace(/\s+/g," ")+"\n---\n";}
  else o+=t.slice(+(q.query.a||0),+(q.query.a||0)+ +(q.query.l||3000));
  r.setHeader("content-type","text/plain; charset=utf-8");r.send(o);
};
