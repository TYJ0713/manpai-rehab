"use strict";
const Clips=(()=>{
  const DB="manpai-media-v1", STORE="media";
  let dbPromise;
  const volatile=new Map();
  function open(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
      const request=indexedDB.open(DB,1);
      request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
      request.onsuccess=()=>{
        const db=request.result;
        db.onversionchange=()=>{db.close();dbPromise=null;};resolve(db);
      };
      request.onerror=request.onblocked=()=>reject(new Error("本机媒体存储不可用。"));
    });
    return dbPromise;
  }
  async function tx(action,readonly=false){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const t=db.transaction(STORE,readonly?"readonly":"readwrite");
      const req=action(t.objectStore(STORE));
      t.oncomplete=()=>resolve(req?.result);
      t.onabort=t.onerror=()=>reject(new Error("操作未完成，浏览器可能没有足够空间。"));
    });
  }
  function type(blob){
    if(!blob?.size||blob.size>180*1024*1024)throw new Error("请选择非空且不超过 180 MB 的照片或视频。");
    if(/^image\/(jpeg|png|webp|gif|avif|heic|heif)$/i.test(blob.type.split(";")[0].trim())) return "photo";
    if(/^video\/(mp4|webm|quicktime|ogg|x-m4v)$/i.test(blob.type.split(";")[0].trim()))return "video";
    throw new Error("请使用常见图片格式（如 JPG 或 PNG）或视频格式（如 MP4）。");
  }
  async function put(key,file,persist){
    type(file);
    // A Blob, not File, avoids storing the original file name.
    const blob=file.slice(0,file.size,file.type);
    if(persist){
      try{await tx(s=>s.put(blob,key));volatile.delete(key);return true;}catch{}
    }
    volatile.set(key,blob);return false;
  }
  async function get(key){
    if(volatile.has(key))return volatile.get(key);
    try{return await tx(s=>s.get(key),true);}catch{return null;}
  }
  async function remove(key){
    volatile.delete(key);await tx(s=>s.delete(key));
  }
  async function clear(){
    volatile.clear();await tx(s=>s.clear());
  }
  return Object.freeze({type,put,get,remove,clear});
})();
