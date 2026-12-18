"use strict";
// Pure logic: no browser APIs, persistence, network, or exercise prescriptions.
const Coach = (() => {
  const FORMAT = "manpai.plan.v1";
  const MAX_SIZE = 256 * 1024;
  const defaults = {voice:true, sync:true, wake:true, pace:1.5, gap:0, rest:60, log:true};
  function prefs(input = {}) {
    const settings = {...defaults};
    for (const key of ["voice","sync","wake","log"]) {
      if (typeof input?.[key] === "boolean") settings[key] = input[key];
    }
    for (const [key, values] of Object.entries({pace:[1,4/3,1.5,2], gap:[0,500,1000,2000,3000], rest:[60,90,120,180]})) {
      if (values.includes(input?.[key])) settings[key] = input[key];
    }
    return settings;
  }
  function valid(ok, reason) { if (!ok) throw new Error(reason); }
  function field(s,n,optional=false) {
    valid(typeof s==="string" && (optional || s.trim()) && s.length<=n && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s),
      "请检查文字是否填写完整、长度是否超限。");
    return s;
  }
  function int(v,max,label) {
    valid(Number.isInteger(v) && v>0 && v<=max,label+"应为 1 到 "+max+" 的整数。"); return v;
  }
  // Optional source and time range; old v1 plans remain compatible.
  function reference(obj) {
    if (obj==null) return null;
    valid(typeof obj==="object" && !Array.isArray(obj),"视频资料格式错误。");
    const raw=field(obj.url??"",2048,true).trim(), notes=field(obj.notes??"",1200,true);
    let url="", kind="link", id="";
    if(raw){
      let u; try{u=new URL(raw.replace(/^http:\/\//i,"https://"));}catch{throw new Error("请粘贴有效的 HTTPS 视频链接。");}
      valid(u.protocol==="https:"&&!u.username&&!u.password,"只支持 HTTPS 视频链接，不接受账号或密码。");
      const host=u.hostname.toLowerCase(), path=u.pathname.split("/").filter(Boolean);
      if(host==="youtu.be") id=path[0]||"";
      else if(["youtube.com","www.youtube.com","m.youtube.com"].includes(host)){
        id=u.pathname==="/watch"?u.searchParams.get("v")||"":["shorts","embed","live"].includes(path[0])?path[1]||"":"";
      }
      if(/^[a-zA-Z0-9_-]{11}$/.test(id)){kind="youtube";url="https://www.youtube.com/watch?v="+id;}
      else {id="";url=u.href;kind=/\.(mp4|webm|mov|m4v|ogv)$/i.test(u.pathname)?"video":"link";}
    }
    const enabled=obj.loop===true, start=Number(obj.start??0), end=Number(obj.end??5);
    valid(Number.isFinite(start)&&Number.isFinite(end)&&start>=0&&end<=86400&&end-start>=0.25,
      "片段结束时间须比起点至少晚 0.25 秒，且不超过 24 小时。");
    if(!url&&!notes&&!enabled)return null;
    return {url,kind,id,notes,loop:enabled,start,end};
  }
  function bounds(ref,duration){
    if(!ref?.loop||!Number.isFinite(duration)||duration<=0)return null;
    const start=ref.start,end=Math.min(ref.end,duration);
    return start<end&&end-start>=0.25?{start,end}:null;
  }
  function item(obj) {
    valid(obj && typeof obj==="object" && /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(obj.id) && typeof obj.id==="string","项目编号不正确。");
    const row={id:obj.id,name:field(obj.name,60),side:field(obj.side??"",160,true),detail:field(obj.detail??"",1200,true)};
    valid(Array.isArray(obj.cues) && obj.cues.length===4,"每项应有四条完整口令。");
    row.cues=obj.cues.map(c=>field(c,240));
    if (obj.duration!=null) {
      valid(obj.sets==null && obj.reps==null,"请只设置时长，或只设置组数与次数。");
      row.duration=int(obj.duration,7200,"秒数");
    } else {
      row.reps=int(obj.reps,200,"次数"); row.sets=int(obj.sets,40,"组数");
      valid(row.sets*row.reps<=2000,"该项计次过多，请分开保存。");
    }
    const ref=reference(obj.reference);if(ref)row.reference=ref;
    return row;
  }
  function plan(obj) {
    valid(obj?.format===FORMAT && Array.isArray(obj.items),"请选择慢拍导出的计划 JSON。");
    valid(obj.items.length>0 && obj.items.length<=60,"计划应包含 1 到 60 项。");
    const items=obj.items.map(item);
    valid(new Set(items.map(i=>i.id)).size===items.length,"存在重复的项目编号。");
    const p={format:FORMAT,title:field(obj.title,60),notice:field(obj.notice??"",2400,true),items};
    valid(new TextEncoder().encode(JSON.stringify(p,null,2)).length+1<=MAX_SIZE,"计划文件过大，请拆成多份。");
    return p;
  }
  function time(seconds) {
    const n=Math.max(0,Math.ceil(seconds));
    return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
  }
  function quantity(p){return p.duration?time(p.duration):p.sets+" 组 × "+p.reps+" 次";}
  function move(items,from,to) {
    if (![from,to].every(i=>Number.isInteger(i)&&i>=0&&i<items.length)) return items;
    const copy=items.slice();
    copy.splice(to,0,copy.splice(from,1)[0]); return copy;
  }
  // At most one item's prompts live in memory. Speech must finish before advancing.
  // Numeric waits are minima, not deadlines that can interrupt speech or skip a cue.
  function steps(p,first) {
    const a=[];
    const put=(kind,text,ms=0,extra={})=>a.push({kind,text,ms,...extra});
    if(first) put("ready","准备开始。",5000);
    put("intro","接下来进行"+p.name+"。",1300);
    if(p.duration){
      put("timed",p.name+"开始。"+p.side,p.duration*1000);
    }else{
      for(let set=1;set<=p.sets;set++){
        put("set",p.name+"，第"+set+"组。"+p.side,1600,{set});
        for(let rep=1;rep<=p.reps;rep++){
          p.cues.forEach((text,beat)=>put("cue",text,2600,{set,rep,beat}));
          put("rep","第"+rep+"次完成。",1000,{set,rep});
        }
        put("setDone","第"+set+"组结束。",600,{set});
        if(set<p.sets) put("rest","",60000,{set});
      }
    }
    put("finish",p.name+"结束。",1000);
    return a;
  }
  function makeStep(row,settings) {
    const s={...row};
    if(s.kind==="rest"){ s.text="组间休息 "+settings.rest+" 秒。";s.ms=settings.rest*1000; }
    if(["cue","rep"].includes(s.kind)){ s.ms=Math.round(s.ms*settings.pace); }
    return s;
  }
  // Return at most one distinct reminder each time a whole second changes.
  function reminder(s,seconds,p) {
    if(seconds<1 || seconds>=s.ms/1000) return "";
    if(s.kind==="timed"){
      const elapsed=p.duration-seconds;
      return elapsed>0&&elapsed%60===0 ? p.cues[(elapsed/60-1)%4] : "";
    }
    if(s.kind==="rest" && (seconds===30 || seconds===10)) return "休息还剩"+seconds+"秒。";
    if((s.kind==="ready"||s.kind==="rest")&&seconds<=5) return String(seconds);
    return "";
  }
  function checkpoint(c,p) {
    if(!c||!p||!Number.isInteger(c.start)||!Number.isInteger(c.pos)||c.start<0||c.start>c.pos||c.pos>=p.items.length||!Number.isInteger(c.index)||c.index<0) return null;
    const row=steps(p.items[c.pos],c.start===c.pos)[c.index];
    if(!row||c.id!==p.items[c.pos].id||c.kind!==row.kind) return null;
    if(!Number.isInteger(c.left)||c.left<0||!Number.isInteger(c.total)||c.total<1||c.left>c.total) return null;
    if(c.kind==="rest" ? ![60000,90000,120000,180000].includes(c.total) : c.total>row.ms*2+3000) return null;
    return {start:c.start,pos:c.pos,index:c.index,left:c.left,total:c.total,id:c.id,kind:c.kind,gapSet:c.gapSet===true};
  }
  function speedName(s) {return ({1:"标准",1.5:"舒缓",2:"慢练"})[s.pace]||"0.75× 节奏";}
  return Object.freeze({FORMAT,MAX_SIZE,prefs,plan,item,reference,bounds,time,quantity,move,steps,makeStep,reminder,checkpoint,speedName});
})();
