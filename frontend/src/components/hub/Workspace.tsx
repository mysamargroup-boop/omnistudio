"use client";
import React, { useEffect, useRef, useState } from "react";
import { X, CheckCircle, AlertCircle } from "lucide-react";
import { request } from "@/lib/session";
import SocialIcon from "@/components/social/SocialIcons";
import { useAuth } from "@/context/AuthContext";
import Spinner from "@/components/ui/Spinner";
import { Card } from "./ui";
import { Connection, Post } from "./types";

export function useConnect(reload: () => Promise<void>) {
  const [result,setResult] = useState<{ok:boolean; message:string; platform:string} | null>(null);
  const active = useRef<Window | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const target = useRef("");
  useEffect(() => {
    function receive(e: MessageEvent) {
      if (!active.current || e.source !== active.current || e.origin !== location.origin || e.data?.source !== "omnistudio-oauth") return;
      clearInterval(timer.current);
      active.current.close();
      active.current = null;
      setResult({ok: !!e.data.ok, message:e.data.message, platform:target.current});
      void reload().catch(()=>setResult({ok:false,message:"Refresh accounts to confirm the connection.",platform:target.current}));
    }
    window.addEventListener("message",receive);
    return () => { window.removeEventListener("message",receive); clearInterval(timer.current); };
  },[reload]);
  async function connect(platform:string) {
    clearInterval(timer.current);
    target.current=platform;
    setResult(null);
    const popup=window.open("about:blank","omnistudio-connect","width=620,height=740");
    active.current=popup;
    try {
      if(!popup) throw new Error("Allow popups for this site and try again.");
      const {url}=await request<{url:string}>("/api/social/connect/"+platform,"POST");
      if(active.current!==popup) return;
      popup.location.href=url;
      timer.current=window.setInterval(()=>{
        if(!popup.closed) return;
        clearInterval(timer.current);
        active.current=null;
        setResult({ok:false,platform,message:"Window closed before confirmation. Check your accounts or try again."});
        void reload().catch(()=>{});
      },900);
    } catch(e) {
      popup?.close();
      active.current=null;
      setResult({ok:false,platform,message:e instanceof Error ? e.message : "Please try again."});
    }
  }
  const feedback = result && <dialog ref={el=>{if(el&&!el.open) el.showModal()}} onCancel={()=>setResult(null)}
    aria-label="Connection result" className="m-auto w-[min(390px,90vw)] rounded-3xl border border-zinc-200 bg-[var(--bg-secondary)] text-inherit p-6 shadow-xl backdrop:bg-black/40">
    <button aria-label="Close" className="float-right cursor-pointer" onClick={()=>setResult(null)}><X size={20}/></button>
    <SocialIcon platform={result.platform.replace(/_(page|auto)$/,"")} size={36}/>
    <h2 className="my-3 flex items-center gap-2 text-lg font-bold">{result.ok ? <><CheckCircle className="text-emerald-600"/>Connected</> : <><AlertCircle className="text-rose-500"/>Connection failed</>}</h2>
    <p className="text-sm">{result.message}</p>
  </dialog>;
  return {connect,feedback};
}

export function Trend({data}:{data:{date:string;engagement:number}[]}) {
  if(!data.length) return <p className="text-sm">No activity in this period.</p>;
  const max=Math.max(1,...data.map(d=>d.engagement));
  const points=data.map((d,i)=>({x:data.length===1?300:12+576*i/(data.length-1),y:142-130*d.engagement/max,...d}));
  const line=points.map(p=>p.x+","+p.y).join(" ");
  return <div>
    <svg role="img" aria-label={"Trend: "+data.map(p=>p.date+" "+p.engagement).join(", ")} viewBox="0 0 600 156" className="w-full max-h-60 text-emerald-600">
      {[12,44,77,109,142].map(y=><path key={y} d={"M12 "+y+"h576"} stroke="currentColor" opacity=".18" strokeDasharray="4 5"/>)}
      {points.length>1&&<><polygon points={"12,142 "+line+" 588,142"} fill="currentColor" opacity=".08"/><polyline points={line} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/></>}
      {points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r="4" fill="currentColor"><title>{p.date} · {p.engagement}</title></circle>)}
    </svg>
    <div className="flex justify-between text-xs text-zinc-500"><span>{data[0].date}</span><b>Peak {max===1&&!data.some(d=>d.engagement)?0:max}</b><span>{data[data.length-1].date}</span></div>
  </div>;
}

export function Activity({account,posts}:{account:Connection;posts:Post[]}) {
  const {can}=useAuth();
  const allowed=can("social.analytics");
  const [metrics,setMetrics]=useState<Record<string,number>|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    if(!allowed||account.platform==="linkedin")return;
    let current=true;
    request<{metrics:Record<string,number>}>("/api/social/connections/"+account.id+"/metrics")
      .then(data=>{if(current)setMetrics(data.metrics||{})})
      .catch(e=>{if(current)setError(e.message)});
    return ()=>{current=false};
  },[account.id,account.platform,allowed]);
  const own=posts.filter(p=>p.targets.includes(account.id));
  const trend=Array.from({length:14},(_,i)=>{
    const day=new Date(); day.setDate(day.getDate()-13+i);
    return {date:day.toLocaleDateString(undefined,{month:"short",day:"numeric"}),engagement:own.filter(p=>p.status==="published"&&new Date(p.published_at||p.scheduled_at).toDateString()===day.toDateString()).length};
  });
  return <Card title={<><SocialIcon platform={account.platform} size={26}/>{account.name}</>} hint="Publishing activity · latest 500 workspace posts · status across all targets">
    {allowed && account.platform!=="linkedin" && (error?<p className="text-xs text-amber-600">{error}</p>:!metrics?<Spinner label="Loading channel metrics…"/>:
      <div className="flex flex-wrap gap-8 rounded-xl bg-emerald-500/10 p-4">{Object.entries(metrics).map(([label,value])=>
        <div key={label} className="text-xs">{label}<b className="mt-1 block text-2xl">{value.toLocaleString()}</b></div>)}</div>)}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{["published","scheduled","failed","partial"].map(k=>
      <div key={k} className="rounded-xl bg-zinc-500/5 p-3 text-xs capitalize">{k}<strong className="block text-xl">{own.filter(p=>p.status===k).length}</strong></div>)}</div>
    <h3 className="text-sm font-semibold">Published posts · 14 days</h3>
    <Trend data={trend}/>
    {allowed&&(account.platform==="instagram"||account.platform==="youtube")&&<a className="text-sm font-bold text-emerald-600" href={"/insights?account="+encodeURIComponent(account.id)}>Open full analytics →</a>}
  </Card>;
}
