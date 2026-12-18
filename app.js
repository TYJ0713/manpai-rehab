"use strict";
(()=>{
  const $=id=>document.getElementById(id);
  const el=(tag,text,cls)=>{
    const e=document.createElement(tag);
    if(text!=null)e.textContent=text;
    if(cls)e.className=cls;
    return e;
  };
  function button(label,action,cls="link"){
    const b=el("button",label,cls);b.type="button";b.addEventListener("click",action);return b;
  }
  function icon(name){
    const ns="http://www.w3.org/2000/svg";
    const s=document.createElementNS(ns,"svg"), u=document.createElementNS(ns,"use");
    s.setAttribute("aria-hidden","true");u.setAttribute("href","#"+name);s.append(u);return s;
  }
  function display(id,show){$(id).hidden=!show;}
  function text(id,value){const n=$(id);if(n.textContent!==value)n.textContent=value;}
  let messageTimer;
  function notice(s,sticky=false){
    clearTimeout(messageTimer);messageTimer=null;text("message",s);display("message",true);
    if(!sticky)messageTimer=setTimeout(()=>display("message",false),7500);
  }
  const prefix="manpai.v1.";
  function load(key,def=null){
    try{return JSON.parse(localStorage.getItem(prefix+key))??def;}catch{return def;}
  }
  function store(key,value){
    try{
      if(value==null)localStorage.removeItem(prefix+key);
      else localStorage.setItem(prefix+key,JSON.stringify(value));
      return true;
    }catch{
      notice("浏览器无法写入。新改动可能只在本页有效，请导出计划并保管好原始素材。",true);return false;
    }
  }
  const uid=()=>"m"+Array.from(crypto.getRandomValues(new Uint32Array(3)),v=>v.toString(36)).join("");
  function download(data,name){
    const blob=new Blob([JSON.stringify(data,null,2)+"\n"],{type:"application/json"});
    const link=el("a");link.href=URL.createObjectURL(blob);link.download=name;
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  const now=()=>performance.now();
  const dateKey=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
  const settings=Coach.prefs(load("settings"));
  let page="home",demo=false,plan=null,base=[],space=uid(),revision=uid(),persistent=false;
  let recovery=null,log={},listKey="",historyDirty=true,tickTimer,lock,releasing=false,requesting=false;
  let mediaKey=null,mediaURL=null,mediaToken=0,mediaPlaying=false,mediaError=false,mediaRef=null,remoteVideo=false;
  let review=null,editing=-1,selectedFile=null,previewURL=null,changesBlocked=false,previewToken=0;
  const saved=load("plan");
  if(saved){
    try{
      plan=Coach.plan(saved.plan);
      if(!/^[a-zA-Z0-9_-]{1,32}$/.test(saved.space)||!/^[a-zA-Z0-9_-]{1,32}$/.test(saved.revision))throw new Error();
      space=saved.space; revision=saved.revision;
      const ids=plan.items.map(x=>x.id);
      base=Array.isArray(saved.base)&&saved.base.length===ids.length&&new Set(saved.base).size===ids.length&&saved.base.every(id=>ids.includes(id))?saved.base:ids;
      persistent=true;
      const point=load("point");
      if(point?.revision===revision)recovery=Coach.checkpoint(point.value,plan);
    }catch{plan=null;notice("本机计划无法读取。请重新导入之前导出的计划文件。",true);}
  }
  const rawLog=load("log",{});
  log=Object.fromEntries(Object.entries(rawLog).filter(([d,n])=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isSafeInteger(n)&&n>0).sort().slice(-90));
  const speech=new LocalSpeech(window,()=>notice("本地语音播放失败，本轮改用屏幕文字。可在设置中重试。"));
  speech.enabled=settings.voice;
  const player=new Player(speech,{
    draw:render,
    save:value=>{if(!demo&&persistent&&!changesBlocked)store("point",value?{revision,value}:null);},
    finishedItem:()=>{
      if(!demo&&settings.log&&!changesBlocked){
        const day=dateKey();log[day]=(log[day]||0)+1;log=Object.fromEntries(Object.entries(log).sort().slice(-90));
        historyDirty=true;store("log",log);
      }
    },
    stalled:()=>notice("页面暂时失去响应，已暂停，没有跳过口令。"),
    voiceStalled:()=>notice("设备语音没有响应，已暂停。请检查系统语音，或在设置中改用文字。",true)
  });
  player.settings=settings;
  function writePlan(p,pos=0){
    plan=p;revision=uid();recovery=null;listKey="";
    persistent=store("plan",plan?{plan,base,space,revision}:null);store("point",null);
    player.setPlan(plan,pos);
    if(page==="plan")renderPlan();
  }
  function mayChange(){
    if(changesBlocked){notice("其他页面已修改本机数据，请刷新后再操作。",true);return false;}
    if(demo||player.active){notice("请先退出演示或重置当前跟练，再编辑计划。");return false;}
    return true;
  }
  function canDiscard(){return !recovery||confirm("此操作会清除上一次未结束的跟练进度。继续吗？");}
  function setPage(id){
    if(id!==page&&messageTimer)display("message",false);
    if(player.running&&id!=="home")player.pause();
    if(id!=="home"){speech.cancel();closeEmbed();$("demo").pause();mediaPlaying=false;document.body.classList.remove("focus");text("focus","专注模式");}
    page=id;
    for(const k of ["Home","Plan","History","Guide"]){
      const active=k.toLowerCase()===page;
      const b=$("nav"+k);
      if(active)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
      if(k!=="Home")display(k.toLowerCase()+"Page",active);
    }
    display("welcome",id==="home"&&!player.item);
    display("welcomeFoot",id==="home"&&!player.item);
    display("practice",id==="home"&&!!player.item);
    if(id==="plan")renderPlan();
    if(id==="history")renderHistory();
    if(id==="guide")renderGuide();
    if(id==="home")render(true);
    window.scrollTo({top:0,behavior:"instant"});
  }
  for(const k of ["Home","Plan","History","Guide"])$("nav"+k).onclick=()=>setPage(k.toLowerCase());
  function requestScreen(){
    const wanted=player.running&&settings.wake&&document.visibilityState==="visible";
    if(wanted&&navigator.wakeLock&&!lock&&!requesting){
      requesting=true;
      navigator.wakeLock.request("screen").then(handle=>{
        if(!player.running||!settings.wake){handle.release().catch(()=>{});return;}
        lock=handle;
        handle.addEventListener("release",()=>{if(lock===handle)lock=null;});
      }).catch(()=>{}).finally(()=>requesting=false);
    }else if(!wanted&&lock&&!releasing){
      const old=lock;lock=null;releasing=true;
      old.release().catch(()=>{}).finally(()=>releasing=false);
    }
  }
  function transport(){
    if(player.running&&!tickTimer)tickTimer=setInterval(()=>player.tick(now()),80);
    if(!player.running&&tickTimer){clearInterval(tickTimer);tickTimer=null;}
    requestScreen();syncVideo();
  }
  function selectedItem(i){return player.plan.items[i];}
  function choose(i){
    if(player.active||!selectedItem(i))return;
    player.setPlan(player.plan,i);
    setPage("home");
  }
  function reorder(from,to){
    if(!mayChange()||from===to||!canDiscard())return;
    const items=Coach.move(plan.items,from,to);
    if(items===plan.items)return;
    const pos=items.indexOf(player.item);writePlan({...plan,items},pos);
    notice("已更新顺序，保留原先选中的起点。");
  }
  function handleDrag(b,row,i){
    let pointer=null,which=null;
    function clear(){
      row.classList.remove("dragged");
      if(which!=null)$("list").children[which]?.classList.remove("dropzone");
      pointer=null;which=null;
    }
    b.onpointerdown=e=>{
      if(!e.isPrimary||player.active||demo||e.button!==0)return;
      b.setPointerCapture(e.pointerId);pointer=e.pointerId;row.classList.add("dragged");
    };
    b.onpointermove=e=>{
      if(e.pointerId!==pointer)return;
      if(which!=null)$("list").children[which]?.classList.remove("dropzone");
      const target=document.elementFromPoint(e.clientX,e.clientY)?.closest("li.row");
      which=target?Number(target.dataset.index):null;
      if(which!=null)target.classList.add("dropzone");
      if(e.clientY<55)window.scrollBy(0,-9);else if(e.clientY>innerHeight-60)window.scrollBy(0,9);
    };
    b.onpointerup=e=>{
      if(e.pointerId!==pointer)return;
      const dest=which;clear();if(dest!=null&&dest!==i)reorder(i,dest);
    };
    b.onpointercancel=b.onlostpointercapture=clear;
  }
  function drawList(){
    const key=[revision,demo,player.pos,player.active,player.state==="done",player.start].join(":");
    if(key===listKey)return;
    listKey=key;
    const locked=player.active||demo;
    const items=player.plan.items, list=$("list");list.replaceChildren();
    items.forEach((item,i)=>{
      const row=el("li",null,"row");row.dataset.index=i;
      const selected=i===player.pos;
      const played=(player.active||player.state==="done")&&i>=player.start&&(i<player.pos||player.state==="done");
      row.classList.toggle("chosen",selected);
      row.classList.toggle("completed",played);
      const grip=button("",()=>{},"handle");
      grip.append(icon("drag"));grip.disabled=locked;grip.tabIndex=-1;grip.setAttribute("aria-label","拖动排序："+item.name);
      handleDrag(grip,row,i);
      const choice=button("",()=>choose(i),"choice");choice.disabled=player.active;
      if(selected)choice.setAttribute("aria-current","true");
      if(played)choice.append(icon("tick"));
      choice.append(document.createTextNode(item.name),el("small",Coach.quantity(item)+(played?" · 已播放":"")));
      row.append(grip,choice);
      for(const [key,j,label] of [["up",i-1,"上移"],["down",i+1,"下移"]]){
        const b=button("",()=>{
          reorder(i,j);list.children[j]?.querySelector(".choice")?.focus({preventScroll:true});
        },key);
        b.setAttribute("aria-label",label+item.name);b.append(icon(key));
        b.disabled=locked||!items[j];row.append(b);
      }
      list.append(row);
    });
    $("restore").disabled=locked;
    text("orderTip",locked?"跟练时锁定顺序，重置后可更换起点或排序。":"点选起点，按住手柄拖动排序，也可逐项上下移动。");
    text("count","共 "+items.length+" 项");
  }
  $("restore").onclick=()=>{
    if(!mayChange()||!canDiscard())return;
    const items=base.map(id=>plan.items.find(p=>p.id===id)).filter(Boolean);
    writePlan({...plan,items},items.indexOf(player.item));notice("已还原导入或添加时的顺序。");
  };
  function render(changed){
    const p=player.item;
    if(changed){showMedia(!p||demo?null:space+":"+p.id);transport();}
    if(!p)return;
    const s=player.step, kind=s?.kind, done=player.state==="done";
    const seconds=player.left/1000;
    const timed=kind==="ready"||kind==="rest"||kind==="timed";
    const rep=s?.rep||0;
    const whole=p.duration?1:p.reps*p.sets;
    const elapsed=player.total?1-player.left/player.total:0;
    let fraction=0;
    if(kind==="timed")fraction=elapsed;
    else if(kind==="finish"||done)fraction=1;
    else if(s?.set){
      const offset=(s.set-1)*p.reps;
      const finished=kind==="setDone"||kind==="rest"?p.reps:
        kind==="cue"?rep-1+(s.beat+elapsed)/4:kind==="rep"?rep:0;
      fraction=(offset+finished)/whole;
    }
    const percent=String(Math.max(0,Math.min(100,Math.floor(100*fraction))));
    $("progress").style.width=percent+"%";$("track").setAttribute("aria-valuenow",percent);
    text("clock",done?"✓":timed?Coach.time(seconds):rep?String(rep).padStart(2,"0"):kind==="setDone"||kind==="set"?String(s.set).padStart(2,"0"):kind==="finish"?"✓":"00:05");
    text("measure",done?"本轮已结束":timed?(kind==="rest"?"休息剩余":kind==="timed"?"计时剩余":"准备倒计时"):rep?"第 "+rep+" / "+p.reps+" 次":s?.set?"第 "+s.set+" / "+p.sets+" 组":kind==="finish"?"播放结束":"开始前准备");
    const cue=done?"本轮播放结束。":kind==="timed"&&player.reminder?player.reminder:
      (s?.text||p.side||"确认已选起点后开始。");
    text("cue",cue);
    if(!changed)return;
    const active=player.active;
    const labels={ready:"准备中",intro:"即将开始",timed:"计时中",set:"开始一组",cue:"跟练中",rep:"计次中",setDone:"组间过渡",rest:"休息中",finish:"本项结束"};
    const status=player.state==="paused"?"已暂停":done?"本轮结束":labels[kind]||"准备就绪";
    $("practice").querySelector(".hero").dataset.state=player.state==="paused"?"paused":kind||"idle";
    text("status",status);text("counter","第 "+(player.pos+1)+" / "+player.plan.items.length+" 项");
    text("name",p.name);text("dose",s?.set?"第 "+s.set+" / "+p.sets+" 组 · 每组 "+p.reps+" 次":Coach.quantity(p));
    text("hint",p.detail||p.side||"暂未添加额外说明。");
    text("originalNote",player.plan.notice||"");display("originalNote",!!player.plan.notice);
    text("cta",player.running?"暂停":active?"继续跟练":done?"再来一轮":"开始跟练");
    $("mainIcon").setAttribute("href",player.running?"#pause":"#play");
    $("restart").disabled=!active&&!done&&!recovery;
    $("read").disabled=player.running||!speech.ready();
    $("repeat").disabled=!speech.ready()||!s;
    $("add").disabled=$("remove").disabled=$("addSource").disabled=$("editSource").disabled=active||demo;
    display("movie",!demo);display("demoMode",demo);
    const speechLine=!settings.voice?"文字提示":speech.ready()?"本机普通话":"本机无可用普通话语音，改用文字";
    text("foot",speechLine+" · "+(p.duration?"按实际秒数计时":Coach.speedName(settings)+"节奏")+(player.plan.items[player.pos+1]?" · 下一项："+player.plan.items[player.pos+1].name:""));
    text("tempoLabel",Coach.speedName(settings));
    $("beats").replaceChildren();
    display("beats",!p.duration);
    if(!p.duration)for(let b=0;b<4;b++)$("beats").append(el("span","第 "+(b+1)+" 拍","beat"+(s?.beat===b?" current":"")));
    display("recovery",!!recovery&&!demo&&!active);
    if(recovery&&!demo){
      const q=plan.items[recovery.pos];
      const row=Coach.steps(q,recovery.start===recovery.pos)[recovery.index];
      text("recoveryText",q.name+" · "+(row.kind==="timed"||row.kind==="rest"?Coach.time(recovery.left/1000):row.set?"第 "+row.set+" 组"+(row.rep?" 第 "+row.rep+" 次":""):"准备阶段"));
    }
    drawList();
  }
  function toggle(){
    if(changesBlocked)return;
    if(player.running){player.pause();return;}
    if(player.active){player.resume(now());return;}
    if(!demo&&recovery&&!confirm("开始新的一轮会清除上次进度。要继续吗？"))return;
    recovery=null;
    if(player.state==="done")player.setPlan(player.plan,player.start);
    player.begin(now());
  }
  $("main").onclick=toggle;
  $("restart").onclick=()=>{
    if(player.running)player.pause();
    if((player.active||recovery)&&!confirm("结束本轮并清除断点？播放记录不受影响。"))return;
    if(!demo&&!changesBlocked)store("point",null);
    recovery=null;player.setPlan(player.plan,player.start);document.body.classList.remove("focus");text("focus","专注模式");
  };
  $("recover").onclick=()=>{if(recovery&&!changesBlocked){const point=recovery;recovery=null;player.begin(now(),point);}};
  $("forget").onclick=()=>{if(!changesBlocked&&canDiscard()){recovery=null;store("point",null);render(true);}};
  $("focus").onclick=()=>{
    const focused=document.body.classList.toggle("focus");
    text("focus",focused?"退出专注":"专注模式");window.scrollTo(0,0);
  };
  $("read").onclick=()=>{if(!player.running){speech.cancel();speech.say(player.item.detail||player.item.side||player.item.name);}};
  $("repeat").onclick=()=>{if(player.step){player.pause();speech.cancel();speech.say(player.reminder||player.step.text);}};
  $("tryDemo").onclick=()=>{
    demo=true;
    const test=Coach.plan({format:Coach.FORMAT,title:"播放器演示",items:[
      {id:"test",name:"四拍口令演示",side:"只听节奏，不需要做动作。",detail:"演示一句一拍。可试用暂停、续播和调整节奏。",sets:1,reps:1,cues:["这是第一拍。","现在是第二拍。","这是第三拍。","第四拍，演示结束。"]},
      {id:"clock",name:"倒计时演示",duration:10,side:"只展示计时效果。",detail:"切换到后台会自动暂停。",cues:["第一条提示。","第二条提示。","第三条提示。","第四条提示。"]}
    ]});
    player.setPlan(test);setPage("home");
  };
  $("exitDemo").onclick=()=>{demo=false;document.body.classList.remove("focus");text("focus","专注模式");display("message",false);player.setPlan(plan);setPage("home");};
  // Media is held in this browser only. A generation token prevents a late
  // IndexedDB response from showing the previous item's file on the next item.
  function resetPreview(photo,video,url){
    video.pause();video.removeAttribute("src");video.load();video.hidden=true;
    photo.removeAttribute("src");photo.hidden=true;
    if(url)URL.revokeObjectURL(url);
  }
  function closeEmbed(){
    if(!$("embedBox").hidden){$("embedBox").replaceChildren();display("embedBox",false);}
  }
  function updateSource(ref){
    mediaRef=ref||null;closeEmbed();remoteVideo=false;
    display("sourcePanel",!!ref);text("sourceStatus","");
    if(!ref)return;
    text("segmentLabel",ref.loop?"循环 "+ref.start+"–"+ref.end+" 秒 · "+(Math.round((ref.end-ref.start)*100)/100)+" 秒":"未启用片段循环");
    display("sourceNotes",!!ref.notes);text("sourceNotes",ref.notes);
    const a=$("sourceLink");a.removeAttribute("href");display("sourceLink",!!ref.url);
    if(ref.url)a.href=ref.url;
    display("loadSource",ref.kind==="youtube"||ref.kind==="video");
    text("loadSource",ref.kind==="youtube"?"播放 YouTube 片段":"播放直链视频");
    if(ref.kind==="link"&&ref.url)text("sourceStatus","该页面链接不提供可验证的内嵌播放器。打开原视频；如有授权的本机文件，可添加后循环。");
    $("movie").classList.add("hasclip");
  }
  function segment(v,jump=false){
    const ref=mediaRef, range=Coach.bounds(ref,v.duration);
    v.loop=!range;
    if(!ref?.loop)return;
    if(!range){
      if(Number.isFinite(v.duration)&&v.duration>0){v.pause();v.loop=false;text("sourceStatus","片段超出视频时长；请编辑起止时间。");}
      return;
    }
    if(range.end<ref.end)text("sourceStatus","片段终点已限制在视频实际时长 "+Math.round(range.end*100)/100+" 秒。");
    if(jump||v.currentTime>=range.end||v.currentTime<range.start-0.15)v.currentTime=range.start;
  }
  const demoVideo=$("demo");
  demoVideo.onloadedmetadata=()=>segment(demoVideo,true);
  demoVideo.ontimeupdate=()=>{if(!demoVideo.paused)segment(demoVideo);};
  demoVideo.onplay=()=>segment(demoVideo);
  demoVideo.onended=()=>{const range=Coach.bounds(mediaRef,demoVideo.duration);if(range){demoVideo.currentTime=range.start;demoVideo.play().catch(()=>{});}};
  function videoFrames(){
    if(!demoVideo.paused&&!demoVideo.hidden)segment(demoVideo);
    demoVideo.requestVideoFrameCallback(videoFrames);
  }
  if(demoVideo.requestVideoFrameCallback)demoVideo.requestVideoFrameCallback(videoFrames);
  $("loadSource").onclick=()=>{
    const ref=mediaRef;if(!ref?.url)return;
    closeEmbed();demoVideo.pause();
    if(ref.kind==="youtube"){
      const frame=el("iframe");frame.title="YouTube 动作示范";
      frame.setAttribute("sandbox","allow-scripts allow-presentation");
      frame.allow="autoplay; encrypted-media; fullscreen; picture-in-picture";
      frame.referrerPolicy="strict-origin-when-cross-origin";
      frame.src="youtube.html?"+new URLSearchParams({id:ref.id,start:ref.loop?ref.start:0,end:ref.loop?ref.end:""});
      $("embedBox").append(frame);display("embedBox",true);
      text("sourceStatus","外部播放器由 YouTube 提供。若限制嵌入，请打开原视频；跟练暂停或离开页面将关闭播放器。");
    }else if(ref.kind==="video"){
      resetPreview($("photo"),demoVideo,mediaURL);mediaURL=null;remoteVideo=true;mediaError=false;
      demoVideo.hidden=false;demoVideo.src=ref.url;display("empty",false);
      text("sourceStatus","正在访问外部视频来源；如果无法播放，请添加有权使用的本机视频。");
      demoVideo.onerror=()=>{if(remoteVideo){mediaError=true;text("sourceStatus","此直链不能播放。可打开原链接，或导入本机视频。");}};
      demoVideo.play().catch(()=>{});
    }
  };
  $("addSource").onclick=$("editSource").onclick=()=>{
    if(!mayChange()||!player.item)return;
    editItem(player.pos);$("referenceFields").open=true;
    $("editSourceURL").focus();
  };
  function syncVideo(){
    const v=$("demo");
    const play=page==="home"&&player.running&&["set","cue","rep","timed"].includes(player.step?.kind)&&settings.sync&&!v.hidden&&!mediaError;
    if(!play){
      if(page!=="home"||(!player.running&&player.active)||player.step?.kind==="rest")closeEmbed();
      if(mediaPlaying||(!player.running&&player.active)||page!=="home"||player.step?.kind==="rest")v.pause();
      mediaPlaying=false;return;
    }
    if(!mediaPlaying){
      mediaPlaying=true;v.muted=true;
      v.play().catch(()=>{if(!v.hidden&&player.running)notice("请点一下视频画面开始播放。");});
    }
  }
  async function showMedia(key,force=false){
    if(key===mediaKey&&!force)return;
    mediaKey=key;const token=++mediaToken;mediaPlaying=false;mediaError=false;
    const img=$("photo"),v=$("demo");
    resetPreview(img,v,mediaURL);mediaURL=null;v.loop=true;
    $("movie").classList.remove("hasclip");display("empty",true);
    updateSource(key?player.item?.reference:null);
    display("remove",false);text("addText","选素材");
    if(!key)return;
    const blob=await Clips.get(key);
    if(token!==mediaToken||!blob)return;
    let kind;
    try{kind=Clips.type(blob);}catch{return;}
    mediaURL=URL.createObjectURL(blob);
    const preview=kind==="photo"?img:v;
    preview.hidden=false;display("remove",true);display("empty",false);
    $("movie").classList.add("hasclip");text("addText","更换素材");
    preview.onerror=()=>{
      if(token!==mediaToken||!preview.hasAttribute("src"))return;
      mediaError=true;notice("此设备无法播放或显示该素材，请换用 JPG、PNG 或 H.264 编码的 MP4。",true);
    };
    preview.src=mediaURL;
    if(kind==="video")syncVideo();
  }
  async function attach(key,file){
    try{
      const kept=await Clips.put(key,file,persistent);
      if(!kept)notice("素材仅本次打开可用，浏览器无法保存副本。请保留原件。",true);
      if(mediaKey===key)await showMedia(key,true);
    }catch(e){notice(e.message,true);}
  }
  $("add").onclick=()=>{if(mayChange())$("file").click();};
  $("file").onchange=async()=>{
    const f=$("file").files[0];$("file").value="";
    if(!f||!mayChange()||!player.item)return;
    try{Clips.type(f);}catch(e){notice(e.message);return;}
    if(mediaURL&&!confirm("替换当前项目的本机素材？原始文件不受影响。"))return;
    await attach(space+":"+player.item.id,f);
  };
  $("remove").onclick=async()=>{
    if(!mayChange()||!confirm("移除此项目的本机素材副本？原始文件不受影响。"))return;
    const key=mediaKey;
    try{await Clips.remove(key);}catch{notice("无法确认已移除保存的副本，请在浏览器设置中检查本站数据。",true);}
    if(mediaKey===key)showMedia(key,true);
  };
  function renderPlan(){
    const locked=demo||player.active;
    text("planTitle",plan?.title||"我的计划");
    text("planHelp",locked?"跟练时不能更改计划。请先返回跟练页重置或退出演示。":"请按已有方案录入。可配合视频、截图或照片，手动填写动作和口令。");
    $("planExport").disabled=!plan;$("planImport").disabled=$("newItem").disabled=locked;
    const rows=$("planRows");rows.replaceChildren();
    if(!plan){rows.append(el("p","还没有项目。导入计划或添加第一项即可开始。","dim"));return;}
    plan.items.forEach((item,i)=>{
      const row=el("div",null,"item"),caption=el("div");
      caption.append(el("strong",item.name),el("p",Coach.quantity(item)));
      const actions=el("div",null,"itemActions");
      const start=button("从这里开始",()=>choose(i)),edit=button("编辑",()=>editItem(i)),remove=button("删除",()=>deleteItem(i),"link danger");
      for(const b of [start,edit,remove]){b.disabled=locked;b.setAttribute("aria-label",b.textContent+"："+item.name);actions.append(b);}
      row.append(caption,actions);rows.append(row);
    });
  }
  async function deleteItem(i){
    if(!mayChange())return;
    const p=plan.items[i];
    if(!confirm("删除这个项目及其本机素材副本？这也会清除未完成的断点。"))return;
    const oldKey=space+":"+p.id;
    const items=plan.items.filter((_,j)=>j!==i);base=base.filter(id=>id!==p.id);
    writePlan(items.length?{...plan,items}:null,Math.max(0,items.findIndex(q=>q.id===player.item.id)));
    try{await Clips.remove(oldKey);}catch{notice("项目已移除，浏览器无法确认素材副本是否已删除。",true);}
  }
  function editMode(){
    const timed=$("editMode").value==="time";
    display("timeField",timed);display("repsFields",!timed);
    $("editDuration").required=timed;$("editDuration").disabled=!timed;
    for(const k of ["editSets","editReps"]){$(k).disabled=timed;$(k).required=!timed;}
    text("cueLegend",timed?"每分钟提示（循环四条，可留空）":"每次四拍口令（必填）");
    for(let i=0;i<4;i++)$("line"+i).required=!timed;
  }
  for(let i=0;i<4;i++){
    const box=el("input");box.type="text";box.id="line"+i;box.maxLength=240;
    box.placeholder="第 "+(i+1)+" 条口令";box.setAttribute("aria-label",box.placeholder);box.autocomplete="off";$("cueFields").append(box);
  }
  $("editMode").onchange=editMode;
  function resetEditorFile(){
    ++previewToken;selectedFile=null;resetPreview($("editorPhoto"),$("editorVideo"),previewURL);previewURL=null;
    $("editorFile").value="";display("editorDetach",false);
    display("markTimes",false);text("editorAttachHint",editing>=0?"不选择新素材会保留已有副本。":"可选。仅本机预览，请手动填写计划内容。");
  }
  function editItem(i=-1){
    if(!mayChange())return;
    editing=i;const p=plan?.items[i];$("editor").reset();resetEditorFile();
    text("editTitle",p?"编辑项目":"添加项目");text("editError","");
    $("editName").value=p?.name??"";$("editMode").value=p?.duration?"time":"reps";
    $("editSide").value=p?.side??"";$("editDetail").value=p?.detail??"";
    const ref=p?.reference;$("referenceFields").open=!!ref;$("editSourceURL").value=ref?.url??"";$("editLoop").checked=ref?.loop??false;$("editStart").value=ref?.start??0;$("editEnd").value=ref?.end??5;$("editSourceNotes").value=ref?.notes??"";
    $("editSets").value=p?.sets??"";$("editReps").value=p?.reps??"";$("editDuration").value=p?.duration??"";
    for(let n=0;n<4;n++)$("line"+n).value=p?.cues[n]??"";
    editMode();$("edit").showModal();$("edit").scrollTop=0;
    if(p){const token=previewToken;
      Clips.get(space+":"+p.id).then(blob=>{
        if(!blob||token!==previewToken||!$("edit").open||selectedFile)return;
        let kind;try{kind=Clips.type(blob);}catch{return;}
        previewURL=URL.createObjectURL(blob);
        const preview=kind==="video"?$("editorVideo"):$("editorPhoto");
        preview.src=previewURL;preview.hidden=false;display("markTimes",kind==="video");
      });
    }
  }
  $("newItem").onclick=$("openCreate").onclick=()=>editItem();
  $("editClose").onclick=()=>$("edit").close();
  $("edit").onclose=resetEditorFile;
  $("editorAttach").onclick=()=>$("editorFile").click();
  $("editorDetach").onclick=resetEditorFile;
  $("editorFile").onchange=()=>{
    const file=$("editorFile").files[0];if(!file)return;
    resetEditorFile();text("editError","");
    try{
      const kind=Clips.type(file);selectedFile=file;previewURL=URL.createObjectURL(file);
      const v=kind==="photo"?$("editorPhoto"):$("editorVideo");
      v.onerror=()=>{if(selectedFile===file&&v.hasAttribute("src")){text("editError","无法预览，请换用 JPG、PNG 或 MP4。");resetEditorFile();}};
      v.src=previewURL;v.hidden=false;display("editorDetach",true);display("markTimes",kind==="video");if(kind==="video")$("referenceFields").open=true;
      text("editorAttachHint","仅保存本机副本，不会上传或分析素材。");
    }catch(e){text("editError",e.message);}
  };
  for(const which of ["Start","End"]){
    $("mark"+which).onclick=()=>{
      const v=$("editorVideo");if(v.hidden||!Number.isFinite(v.duration))return;
      $("edit"+which).value=String(Math.round(v.currentTime*100)/100);$("editLoop").checked=true;
    };
  }
  $("editor").onsubmit=async e=>{
    e.preventDefault();
    if(!mayChange())return;
    const old=plan?.items[editing];
    const timed=$("editMode").value==="time";
    const record={id:old?.id??uid(),name:$("editName").value.trim(),side:$("editSide").value.trim(),
      detail:$("editDetail").value.trim(),cues:Array.from({length:4},(_,i)=>$("line"+i).value.trim()||(timed?"又过了一分钟。":""))};
    if(timed)record.duration=Number($("editDuration").value);
    else{record.sets=Number($("editSets").value);record.reps=Number($("editReps").value);}
    try{
      const pasted=$("editSourceURL").value.trim();
      const url=pasted.match(/https?:\/\/[^\s<>"'，。！？；、]+/i)?.[0]||pasted;
      record.reference=Coach.reference({url,notes:$("editSourceNotes").value.trim(),loop:$("editLoop").checked,
        start:$("editStart").value===""?0:Number($("editStart").value),end:$("editEnd").value===""?5:Number($("editEnd").value)});
      const items=plan?.items.slice()??[];
      if(old)items[editing]=record;else items.push(record);
      const next=Coach.plan({format:Coach.FORMAT,title:plan?.title||"我的跟练计划",notice:plan?.notice||"",items});
      if(!canDiscard())return;
      const media=selectedFile;
      if(!old)base.push(record.id);
      $("edit").close();
      writePlan(next,old?editing:items.length-1);
      setPage("home");await showMedia(space+":"+record.id,true);if(persistent)notice("项目已保存在当前浏览器。");
      if(media)await attach(space+":"+record.id,media);
    }catch(err){text("editError",err.message);}
  };
  function openImport(){if(mayChange())$("jsonInput").click();}
  $("openImport").onclick=$("planImport").onclick=openImport;
  $("jsonInput").onchange=async()=>{
    const f=$("jsonInput").files[0];$("jsonInput").value="";review=null;
    if(!f||!mayChange())return;
    if(!f.size||f.size>Coach.MAX_SIZE){notice("请选择 256 KB 以内的计划 JSON 文件。");return;}
    try{
      const data=JSON.parse((await f.text()).replace(/^\uFEFF/,""));
      review=Coach.plan(data);
    }catch(e){notice(e instanceof SyntaxError?"无法识别 JSON 文件，请选择慢拍导出的计划。":e.message,true);return;}
    text("importHelp",review.title+" · 共 "+review.items.length+" 项。请核对内容及来源。点开可查看口令。");
    const rows=$("reviewRows");rows.replaceChildren();
    if(review.notice)rows.append(el("p",review.notice));
    review.items.forEach(item=>{
      const details=el("details",null,"reviewItem");
      details.append(el("summary",item.name+" · "+Coach.quantity(item)),el("p",item.side),el("p",item.detail));
      if(item.reference){details.append(el("p","视频资料："+(item.reference.url||"本机片段")+" · "+item.reference.notes));}
      item.cues.forEach((c,i)=>details.append(el("p",String(i+1)+". "+c)));rows.append(details);
    });
    text("replaceAlert",plan?"确认后将替换当前计划，清除其本机素材副本和进度。要保留原计划请先取消并导出。":"内容将保存在这个浏览器，不会上传或同步。");
    text("importConfirm",plan?"替换当前计划":"确认导入");
    $("review").showModal();
  };
  $("reviewClose").onclick=()=>$("review").close();
  $("review").onclose=()=>{review=null;$("reviewRows").replaceChildren();};
  $("importConfirm").onclick=async()=>{
    if(!review||!mayChange())return;
    const p=review;const hadPlan=!!plan;
    const ids=p.items.map(i=>i.id);const nextSpace=uid(), nextRevision=uid();
    // Never evict a previous plan if the replacement could not be persisted.
    const ok=store("plan",{plan:p,base:ids,space:nextSpace,revision:nextRevision});
    if(!ok&&hadPlan){text("replaceAlert","本机空间不足，未替换原计划。");return;}
    $("review").close();
    base=ids;space=nextSpace;revision=nextRevision;plan=p;persistent=ok;
    recovery=null;store("point",null);player.setPlan(plan);setPage("home");
    if(ok)notice("已导入 "+p.items.length+" 项，可从任意一项开始。");
    if(hadPlan)try{await Clips.clear();}catch{notice("计划已替换。无法确认旧素材已移除，请检查浏览器的本站数据。",true);}
  };
  $("planExport").onclick=$("dataExport").onclick=()=>{if(plan)download(plan,"manpai-plan.json");};
  function renderHistory(){
    $("exportLog").disabled=$("eraseLog").disabled=!Object.keys(log).length;
    if(!historyDirty&&$("chart").dataset.today===dateKey())return;
    historyDirty=false;$("chart").dataset.today=dateKey();
    const entries=Array.from({length:7},(_,i)=>{
      const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-6+i);
      return {key:dateKey(d),label:(d.getMonth()+1)+"/"+d.getDate(),value:log[dateKey(d)]||0};
    });
    const max=Math.max(1,...entries.map(x=>x.value));$("chart").replaceChildren();
    entries.forEach(({key,label,value},i)=>{
      const day=el("div",null,"day"),box=el("div",null,"barbox"),bar=el("div",null,"bar");
      day.setAttribute("aria-label",key+" 播放 "+value+" 项");bar.style.height=(100*value/max)+"%";
      bar.hidden=!value;box.append(bar);day.append(el("b",String(value)),box,el("small",i===6?"今天":label));$("chart").append(day);
    });
    const rows=$("logRows");rows.replaceChildren();
    if(!Object.keys(log).length)rows.append(el("p",settings.log?"播放完第一个项目后，这里会显示当天的播放数。":"记录功能已关闭，可在设置中开启。","dim"));
    for(const [day,n] of Object.entries(log).sort().reverse()){
      const row=el("div",null,"item");row.append(el("span",day),el("strong","播放了 "+n+" 项"));rows.append(row);
    }
  }
  $("exportLog").onclick=()=>download({format:"manpai.playback-summary.v1",days:log},"manpai-playback.json");
  $("eraseLog").onclick=()=>{
    if(confirm("清除本浏览器的播放记录？计划、进度和本机素材不受影响。")){
      if(store("log",null)){log={};historyDirty=true;renderHistory();}
    }
  };
  function filterGuide(){
    const q=$("guideFilter").value.trim().toLowerCase();
    let matches=0;
    for(const a of $("guideRows").children){
      a.hidden=!(a.textContent+" "+a.dataset.tags).toLowerCase().includes(q);
      if(!a.hidden)matches++;
    }
    display("guideEmpty",!matches);
  }
  $("guideFilter").oninput=filterGuide;
  function updateConsult(){
    const selected=plan?.items[Number($("consultItem").value)];
    text("consultPreview",selected?selected.name+" · "+Coach.quantity(selected)+"\n"+selected.detail:"");
  }
  $("consultItem").onchange=updateConsult;
  function renderGuide(){
    const selector=$("consultItem");selector.replaceChildren();display("consultItem",!!plan);
    plan?.items.forEach((p,i)=>{const opt=el("option",p.name);opt.value=String(i);selector.append(opt);});
    if(plan)selector.value=String(player.pos);
    updateConsult();filterGuide();
  }
  function suspend(){
    if(player.running)player.pause();
    speech.cancel();closeEmbed();$("demo").pause();$("editorVideo").pause();
    mediaPlaying=false;
  }
  $("settings").onclick=()=>{
    suspend();
    for(const key of ["voice","sync","wake","log"])$(key).checked=settings[key];
    for(const key of ["pace","gap","rest"])$(key).value=String(settings[key]);
    $("prefs").showModal();
  };
  $("close").onclick=()=>$("prefs").close();
  $("form").onsubmit=e=>{
    e.preventDefault();if(changesBlocked)return;
    const values={};
    for(const key of ["voice","sync","wake","log"])values[key]=$(key).checked;
    for(const key of ["pace","gap","rest"])values[key]=Number($(key).value);
    Object.assign(settings,Coach.prefs(values));
    speech.enabled=settings.voice;speech.failed=false;historyDirty=true;
    $("prefs").close();if(store("settings",settings))notice(player.active?"已保存，点继续跟练。新节奏从下一条口令生效。":"设置已保存。");
    if(page==="history")renderHistory();
    render(true);
  };
  $("privacy").onclick=()=>{suspend();$("dataExport").disabled=!plan;$("data").showModal();};
  $("dataClose").onclick=()=>$("data").close();
  $("eraseAll").onclick=async()=>{
    if(changesBlocked)return;
    if(!confirm("清除本浏览器中的计划、断点、素材、偏好和记录？此操作不可撤销，不会删除你的原始文件。"))return;
    $("data").close();suspend();changesBlocked=true;player.setPlan(null);demo=false;
    const ok=["point","plan","settings","log"].map(key=>store(key,null)).every(Boolean);
    let removed=true;
    try{await Clips.clear();}catch{removed=false;}
    if(ok&&removed){location.reload();return;}
    plan=null;recovery=null;log={};base=[];historyDirty=true;setPage("home");
    notice("无法确认所有本机副本均已清除。请在浏览器设置中清除本站数据后重新加载。",true);
  };
  window.addEventListener("storage",e=>{
    if(e.key===prefix+"plan"||e.key===prefix+"point"||e.key===null){
      changesBlocked=true;suspend();
      notice("另一标签页已更新或清除计划与进度。请刷新本页，以免覆盖。",true);
    }
  });
  document.addEventListener("visibilitychange",()=>{if(document.hidden)suspend();});
  window.addEventListener("pagehide",suspend);
  document.addEventListener("keydown",event=>{
    if(event.repeat||event.ctrlKey||event.altKey||event.metaKey||document.querySelector("dialog[open]"))return;
    if(event.key==="Escape"&&document.body.classList.contains("focus")){$("focus").click();return;}
    if(event.code==="Space"&&page==="home"&&player.item&&!event.target.closest("input,textarea,button,a,select,video,summary,[contenteditable]")){
      event.preventDefault();toggle();
    }
  });
  window.speechSynthesis?.addEventListener?.("voiceschanged",()=>render(true));
  player.setPlan(plan);setPage("home");
})();
