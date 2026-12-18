"use strict";
(()=>{
  const status=document.getElementById("status"), replay=document.getElementById("replay");
  // The parent grants scripts, but NOT same-origin access. Never load a third-party
  // script here outside that sandbox, including direct navigation to this page.
  if(window.origin!=="null"||window.parent===window){
    status.textContent="请通过慢拍内的隔离播放器打开。";return;
  }
  const q=new URLSearchParams(location.search);
  const id=q.get("id")||"",start=Number(q.get("start")||0),end=q.get("end")?Number(q.get("end")):null;
  if(!/^[A-Za-z0-9_-]{11}$/.test(id)||!Number.isFinite(start)||start<0||
    (end!==null&&(!Number.isFinite(end)||end-start<0.25||end>86400))){
    status.textContent="片段参数有误。";return;
  }
  let player, failed=false, timer;
  const fail=()=>{failed=true;clearTimeout(timer);status.textContent="无法内嵌播放；请回到慢拍打开原视频或使用本机素材。";replay.disabled=true;};
  const clip=()=>({videoId:id,startSeconds:start,...(end!==null?{endSeconds:end}:{})});
  function play(){if(player&&!failed)player.loadVideoById(clip());}
  replay.onclick=play;
  window.onYouTubeIframeAPIReady=()=>{
    if(failed)return;
    player=new YT.Player("player",{width:"100%",height:200,videoId:id,playerVars:{playsinline:1,controls:1,start:Math.floor(start),...(end!==null?{end:Math.ceil(end)}:{})},
      events:{onReady:event=>{
        clearTimeout(timer);event.target.mute();event.target.cueVideoById(clip());
        replay.disabled=false;status.textContent=end===null?"可播放原视频。":"点播放后循环所选片段；平台关键帧可能造成少量偏差。";
      },onStateChange:e=>{if(e.data===YT.PlayerState.ENDED&&end!==null&&!failed)play();},onError:fail,onAutoplayBlocked:()=>{status.textContent="播放被浏览器阻止，请点击重播片段。";}}});
  };
  timer=setTimeout(fail,18000);
  const script=document.createElement("script");script.src="https://www.youtube.com/iframe_api";script.onerror=fail;document.head.append(script);
})();
