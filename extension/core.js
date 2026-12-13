/* Shared catalogue and player helpers, adapted from the supplied UnCensored project. */
(function(root,factory){const v=factory();if(typeof module==='object'&&module.exports)module.exports=v;else Object.defineProperty(root,'FKBrowserCore',{value:v,configurable:true});})(globalThis,()=>{
  'use strict';
  const AUDIO=/^\/(?:Hazzz895\/FckCensorData|fcensor-data\/FkCensorData_(?:0[1-9]|[1-9][0-9]))\/(?:refs\/heads\/)?main\/tracks\/\d{1,20}$/;
  const EXTRA_AUDIO=/^\/(?:seuyh\/FckCensorDataAdditional|kotzillac\/FckCensorData|d1343243423234\/FckCensorData|S4YN3X\/FkCensorData|artikl95-source\/FckCensorData)\/(?:refs\/heads\/)?main\/tracks\/\d{1,20}$/;
  const synthetic=id=>/^6000000\d{8}$/.test(String(id));
  const id=v=>/^(\d{1,20})(?::\d{1,20})?$/.exec(String(v??''))?.[1]||'';
  const CATALOG_FILE = /^\/(?:Hazzz895\/FckCensorData|fcensor-data\/FkCensorData)\/refs\/heads\/main\/(?:list(?:_v2)?\.json|README\.md)$/;
  function allowedUrl(value) {
    if (typeof value !== 'string') return null;
    try {
      const url = new URL(value);
      if (url.origin !== 'https://raw.githubusercontent.com' || url.username || url.password ||
          url.href !== value || url.search || url.hash) return null;
      return CATALOG_FILE.test(url.pathname) || AUDIO.test(url.pathname) || EXTRA_AUDIO.test(url.pathname) ? url.href : null;
    } catch { return null; }
  }
  function audioUrl(value) {
    const url = allowedUrl(value);
    return Boolean(url && !CATALOG_FILE.test(new URL(url).pathname));
  }
  function legacyCatalog(data) {
    const result = new Map();
    if (!data?.tracks || typeof data.tracks !== 'object' || Array.isArray(data.tracks)) return result;
    for (const [key, target] of Object.entries(data.tracks)) {
      const url = typeof target === 'string' ? target : target?.url;
      if (id(key) === key && audioUrl(url)) result.set(key, record(key, url));
      if (result.size === 30000) break;
    }
    return result;
  }
  function cleanText(v){return typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,320):''}
  function artists(v){return cleanText(Array.isArray(v)?v.map(x=>typeof x==='string'?x:x?.name).filter(Boolean).join(', '):v)}
  function duration(v){const n=Number(v);return Number.isFinite(n)&&n>0&&n<=24*60*60*1000?Math.round(n):0}
  function record(key,url,meta={},d){return {id:key,url,title:cleanText(meta.title),artists:artists(meta.artists),durationMs:duration(d??meta.durationMs),synthetic:synthetic(key)}}
  function supplementalCatalog(list){
    const map=new Map();
    if(!Array.isArray(list))return map;
    for(const entry of list.slice(0,30000)){
      const key=String(entry?.id??'');
      if(!/^\d{1,20}$/.test(key)||typeof entry?.repo!=='string'||!/^[-A-Za-z0-9_]+\/[-A-Za-z0-9_]+$/.test(entry.repo))continue;
      const url='https://raw.githubusercontent.com/'+entry.repo+'/refs/heads/main/tracks/'+key;
      if(!EXTRA_AUDIO.test(new URL(url).pathname)||!audioUrl(url)||map.has(key))continue;
      map.set(key,record(key,allowedUrl(url),entry));
    }
    return map;
  }
  function v2Catalog(value){
    const map=new Map();
    if(!Array.isArray(value?.sources))return map;
    for(const src of value.sources.slice(0,200)){
      if(!src||!Array.isArray(src.tracksStorages))continue;
      const meta=src.tracks&&typeof src.tracks==='object'?src.tracks:{};
      function add(rawId,rawTarget,store,ms){
        const k=id(rawId),target=id(rawTarget);if(!k||!target||map.size>=30000&&!map.has(k))return;
        if(typeof store.urlTemplate!=='string'||(store.urlTemplate.match(/%%/g)||[]).length!==1)return;
        let url=store.urlTemplate.replace('%%',target);if(!/^https:\/\//.test(url))url='https://'+url;
        if(!audioUrl(url))return;
        const old=map.get(k), own=record(k,allowedUrl(url),meta[k]||{},ms);
        map.set(k,{...own,title:own.title||old?.title||'',artists:own.artists||old?.artists||'',durationMs:own.durationMs||old?.durationMs||0});
      }
      for(const store of src.tracksStorages.slice(0,512)){
        if(!store||typeof store!=='object')continue;
        if(Array.isArray(store.trackIds))for(const item of store.trackIds){const key=typeof item==='object'&&item?item.id:item;add(key,key,store,item?.durationMs)}
        if(store.tracks&&typeof store.tracks==='object'&&!Array.isArray(store.tracks))for(const [k,v] of Object.entries(store.tracks)){const target=typeof v==='object'&&v?v.id:v;add(k,target,store,v?.durationMs)}
      }
    }
    return map;
  }
  function decodedText(v){return cleanText(v.replace(/\\([\\[\]()*_|`])/g,'$1').replace(/&(?:amp|lt|gt|quot|apos|#39);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'"})[x]))}
  function markdownNames(body){
    const map=new Map();if(typeof body!=='string')return map;
    for(const line of body.split('\n')){
      if(!line.startsWith('|'))continue;
      const track=/\[([^\n]*?)\]\(https:\/\/music\.yandex\.ru\/track\/(\d{1,20})\)/.exec(line);
      if(!track)continue;
      // Track link is confined to its own table cell; image markdown is not a title.
      const title=decodedText(track[1].split('|').at(-1).trim());
      const performers=[...line.slice(track.index+track[0].length).matchAll(/\[([^\n]*?)\]\(https:\/\/music\.yandex\.ru\/artist\/\d{1,20}\)/g)].map(x=>decodedText(x[1]));
      if(title)map.set(track[2],{title,artists:artists(performers)});
    }
    for(const row of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
      const track=/<a\s+href="https:\/\/music\.yandex\.ru\/track\/(\d{1,20})"[^>]*>([^<]+)<\/a>/i.exec(row[1]);if(!track)continue;
      const performers=[...row[1].matchAll(/<a\s+href="https:\/\/music\.yandex\.ru\/artist\/\d{1,20}"[^>]*>([^<]+)<\/a>/gi)].map(x=>decodedText(x[1]));
      const title=decodedText(track[2]);if(title&&!map.has(track[1]))map.set(track[1],{title,artists:artists(performers)});
    }
    return map;
  }
  function mergeCatalog(legacy,v2,names=new Map(),extras=new Map()){
    const out=new Map();
    for(const [key,value] of legacy){const data=typeof value==='string'?{url:value}:value;if(!audioUrl(data?.url))continue;out.set(key,record(key,allowedUrl(data.url),data))}
    for(const [key,value] of v2){if(!audioUrl(value?.url))continue;const prev=out.get(key)||{};out.set(key,record(key,allowedUrl(value.url),{title:value.title||prev.title,artists:value.artists||prev.artists,durationMs:value.durationMs||prev.durationMs}))}
    for(const [key,value] of extras){if(!out.has(key)&&audioUrl(value?.url))out.set(key,record(key,allowedUrl(value.url),value))}
    for(const [key,value] of out){const n=names.get(key),e=extras.get(key);if(n||e)out.set(key,{...value,title:value.title||cleanText(n?.title)||cleanText(e?.title),artists:value.artists||artists(n?.artists)||artists(e?.artists)})}
    return out;
  }
  function searchNorm(v){return String(v??'').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim().slice(0,320)}
  const searchFields = new WeakMap();
  function searchIndex(records,query){
    const q=searchNorm(query), terms=q.split(' ').filter(Boolean);
    return records.map(r=>{
      if(!q)return r.synthetic&&r.title?{r,score:1}:null;
      if(r.id===q)return {r,score:10000};
      let fields = searchFields.get(r);
      if (!fields) {
        const title = searchNorm(r.title);
        const artist = searchNorm(r.artists);
        fields = { title, artist, full: title + ' ' + artist };
        searchFields.set(r, fields);
      }
      const { title, artist, full } = fields;
      if(!terms.every(t=>full.includes(t)))return null;
      const score=(title===q?1000:title.startsWith(q)?300:title.includes(q)?100:0)+(artist===q?180:artist.includes(q)?70:0)+terms.reduce((s,t)=>s+(title.includes(t)?10:0),0)+(r.synthetic?4:0);
      return r.title?{r,score}:null;
    }).filter(Boolean).sort((a,b)=>b.score-a.score||a.r.title.localeCompare(b.r.title,'ru')||a.r.id.localeCompare(b.r.id)).map(x=>x.r);
  }
  function audioType(b){if(!b||b.length<3)return '';if(b[0]===73&&b[1]===68&&b[2]===51)return 'audio/mpeg';if(b[0]===255&&(b[1]&224)===224&&(b[1]&6)!==0)return 'audio/mpeg';if(b[0]===255&&(b[1]&246)===240)return 'audio/aac';if(b.length>=4&&b[0]===102&&b[1]===76&&b[2]===97&&b[3]===67)return 'audio/flac';if(b.length>=8&&b[4]===102&&b[5]===116&&b[6]===121&&b[7]===112)return 'audio/mp4';if(b.length>=4&&b[0]===79&&b[1]===103&&b[2]===103&&b[3]===83)return 'audio/ogg';if(b.length>=12&&b[0]===82&&b[1]===73&&b[2]===70&&b[3]===70&&b[8]===87&&b[9]===65&&b[10]===86&&b[11]===69)return 'audio/wav';if(b.length>=4&&b[0]===26&&b[1]===69&&b[2]===223&&b[3]===163)return 'audio/webm';return ''}
  function infoField(o){return o&&typeof o==='object'&&!o.error?['fileInfo','downloadInfo'].find(k=>o[k]&&typeof o[k]==='object'):undefined}
  function batchField(o){return o&&typeof o==='object'&&!o.error?['fileInfos','downloadInfos'].find(k=>Array.isArray(o[k])):undefined}
  function isPlayable(o,key){return !!(o&&typeof o==='object'&&!o.error&&(!o.trackId||id(o.trackId)===id(key))&&(typeof o.url==='string'&&o.url||Array.isArray(o.urls)&&o.urls.some(u=>typeof u==='string'&&u)))}
  function codecForMime(mime){return mime==='audio/flac'?'flac':mime==='audio/mp4'||mime==='audio/aac'?'aac':mime==='audio/ogg'?'ogg':mime==='audio/wav'?'wav':mime==='audio/webm'?'webm':'mp3'}
  function replacement(old,key,url,mime='audio/mpeg'){return {trackId:old.trackId??String(key),realId:old.realId??String(key),codec:codecForMime(mime),bitrate:mime==='audio/flac'?1411:320,transport:'raw',quality:old.quality||'hq',gain:false,urls:[url],url}}
  function replaceSingle(o,key,url,mime='audio/mpeg'){const k=infoField(o);return k&&id(key)&&typeof url==='string'&&url.startsWith('blob:')&&isPlayable(o[k],key)?{...o,[k]:replacement(o[k],key,url,mime)}:o}
  function replaceBatch(o,map){const k=batchField(o);if(!k)return o;let changed=false;const result=o[k].map(entry=>{const key=id(entry?.trackId),val=map.get(key),url=typeof val==='string'?val:val?.url,mime=typeof val==='object'&&val?val.mime:'audio/mpeg';if(!url||!String(url).startsWith('blob:')||!isPlayable(entry,key))return entry;changed=true;return replacement(entry,key,url,mime)});return changed?{...o,[k]:result}:o}
  return Object.freeze({id,synthetic,allowedUrl,audioUrl,legacyCatalog,supplementalCatalog,v2Catalog,markdownNames,mergeCatalog,searchIndex,audioType,infoField,batchField,isPlayable,replaceSingle,replaceBatch});
});
