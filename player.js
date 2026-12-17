"use strict";
/* Speech is optional. Never send text to a remote voice or use a default voice
   whose locality is unknown. Generation checks invalidate stale callbacks. */
class LocalSpeech {
  constructor(host,onFailure) {
    this.host=host; this.onFailure=onFailure; this.enabled=true;
    this.serial=0; this.active=0; this.failed=false;
  }
  voice(){
    try {
      const choices=this.host.speechSynthesis.getVoices().filter(v=>v.localService===true&&/^zh[-_]/i.test(v.lang)&&!/yue|hant[-_]hk|zh[-_]hk/i.test(v.lang));
      return choices.find(v=>/^zh[-_](CN|Hans)/i.test(v.lang)) || choices[0];
    } catch { return undefined; }
  }
  ready(){return this.enabled&&!this.failed&&!!this.host.SpeechSynthesisUtterance&&!!this.voice();}
  say(text){
    if(!text||!this.ready())return false;
    const id=this.serial;
    let complete=false;
    const finish=(error=false)=>{
      if(id!==this.serial||complete)return;
      complete=true; this.active--;
      if(error&&!this.failed){this.failed=true;this.onFailure();}
    };
    this.active++;
    try{
      const u=new this.host.SpeechSynthesisUtterance(text);
      const local=this.voice();
      if(!local){finish(true);return false;}
      u.lang=local.lang; u.voice=local; u.rate=1;
      u.onend=()=>finish();u.onerror=()=>finish(true);
      this.host.speechSynthesis.speak(u);
      return true;
    }catch{finish(true);return false;}
  }
  cancel(){
    const pending=this.active;
    this.serial++; this.active=0;
    if(pending)try{this.host.speechSynthesis.cancel();}catch{}
  }
}
class Player {
  constructor(speaker,signals){
    this.speaker=speaker; this.signal=signals;
    this.state="idle";this.settings=Coach.prefs();this.pos=0;
  }
  get active(){ return this.state==="playing"||this.state==="paused"; }
  get running(){ return this.state==="playing"; }
  get item(){return this.plan?.items[this.pos];}
  setPlan(plan,pos=0){
    this.speaker.cancel();
    this.plan=plan;this.pos=pos;this.start=pos;this.state="idle";this.step=null;
    this.index=0;this.left=0;this.total=0;this.rows=[];this.reminder="";
    this.signal.draw(true);
  }
  begin(now,restore=null){
    if(!this.item||this.active)return;
    const point=Coach.checkpoint(restore,this.plan);
    this.start=point?.start??this.pos;
    this.pos=point?.pos??this.pos;
    this.state="playing";
    this.rows=Coach.steps(this.item,this.pos===this.start);
    this.enter(point?.index??0,now,point);
  }
  enter(index,now,point){
    this.index=index;
    this.step=Coach.makeStep(this.rows[index],this.settings);
    const {kind,text,ms}=this.step;
    this.total=point?.total??ms;
    this.left=point?.left??this.total;
    if(kind==="rest"&&point)this.step.text="组间休息 "+(this.total/1000)+" 秒。";
    this.reminder="";
    this.timed=["ready","timed","rest"].includes(kind);
    this.gap=(kind==="cue"||kind==="rep")?this.settings.gap:0;
    this.gapSet=point?.gapSet===true;
    this.speakStep(now);
    this.signal.draw(true);
    this.signal.save(this.snapshot());
  }
  speakStep(now) {
    this.speaker.cancel();
    this.previous=now;this.sinceSave=0;this.waitingForVoice=0;
    this.speaker.say(this.reminder||this.step.text);
    this.waitFirst=this.timed&&this.speaker.active>0;
  }
  snapshot(){
    if(!this.active)return null;
    return {start:this.start,pos:this.pos,index:this.index,left:Math.ceil(this.left),
      total:this.total,id:this.item.id,kind:this.step.kind,gapSet:this.gapSet};
  }
  pause(){
    if(!this.running)return;
    this.state="paused";this.speaker.cancel();
    this.signal.save(this.snapshot());this.signal.draw(true);
  }
  resume(now){
    if(this.state!=="paused")return;
    this.state="playing";this.speakStep(now);this.signal.draw(true);
  }
  tick(now){
    if(!this.running)return;
    const dt=Math.max(0,now-this.previous);
    this.previous=now;
    // Sleep, locked screens and suspended tabs never consume exercise time.
    if(dt>1500){this.pause();this.signal.stalled();return;}
    if(this.speaker.active){
      this.waitingForVoice+=dt;
      if(this.waitingForVoice>180000){this.pause();this.signal.voiceStalled();return;}
    }else this.waitingForVoice=0;
    if(this.waitFirst&&this.speaker.active)return;
    if(this.waitFirst&&this.step.kind==="ready"&&this.left===5000)this.speaker.say("5");
    this.waitFirst=false;
    const before=Math.ceil(this.left/1000);
    this.left=Math.max(0,this.left-dt);
    this.sinceSave+=dt;
    const seconds=Math.ceil(this.left/1000);
    if(before!==seconds&&this.timed){
      const cue=Coach.reminder(this.step,seconds,this.item);
      if(cue){this.reminder=cue;this.speaker.say(cue);}
    }
    if(this.sinceSave>=5000){this.sinceSave=0;this.signal.save(this.snapshot());}
    if(this.left>0||this.speaker.active){this.signal.draw(false);return;}
    if(!this.gapSet&&this.gap){
      this.gapSet=true;this.left=this.gap;this.total+=this.gap;
      this.signal.draw(false);return;
    }
    if(this.index+1<this.rows.length){this.enter(this.index+1,now);return;}
    this.signal.finishedItem();
    if(this.pos+1<this.plan.items.length){
      this.pos++;this.rows=Coach.steps(this.item,false);this.enter(0,now);return;
    }
    this.state="done";this.step=null;this.reminder="";
    this.signal.save(null);this.signal.draw(true);
  }
}
