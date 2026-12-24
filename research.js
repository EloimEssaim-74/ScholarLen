function splitPaper(text, limit=4500) {
  const chunks=[];
  let remaining=text.trim();
  while (remaining.length>limit) {
    const boundary=Math.max(remaining.lastIndexOf("\n",limit),remaining.lastIndexOf(" ",limit));
    let end=boundary>limit/2 ? boundary : limit;
    if (/[\uD800-\uDBFF]/.test(remaining[end-1])) end--;
    chunks.push(remaining.slice(0,end).trim());
    remaining=remaining.slice(end).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

function openWorkspace({win,attachment,core,katex,extract,settings,getSecret,openSettings,storage}) {
  const doc=win.document;
  const panel=doc.createXULElement("panel");
  panel.setAttribute("noautohide","true");
  const root=doc.createElementNS("http://www.w3.org/1999/xhtml","div");
  root.style.cssText="box-sizing:border-box;width:min(900px,85vw);max-height:76vh;overflow:auto;padding:16px;background:Canvas;color:CanvasText;font:14px/1.55 sans-serif";
  panel.appendChild(root);
  function add(tag,text,parent=root) {
    const node=doc.createElementNS(root.namespaceURI,tag);
    node.textContent=text;
    parent.appendChild(node);
    return node;
  }
  function button(label,action,parent=root) {
    const node=add("button",label,parent);
    node.type="button";
    node.onclick=action;
    return node;
  }
  add("h2","ScholarLens · 论文研读");
  add("p",attachment.getField("title"));
  const bar=add("div","");
  const status=add("p","正在提取 PDF 文本…");
  status.setAttribute("role","status");
  const segment=add("select","");
  segment.setAttribute("aria-label","原文片段");
  const columns=add("div","");
  columns.style.cssText="display:grid;grid-template-columns:1fr 1fr;gap:16px";
  const source=add("div","",columns), translation=add("div","",columns);
  for (const region of [source,translation]) {
    region.tabIndex=0;
    region.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;overflow:auto;max-height:48vh";
  }
  const report=add("div","");
  report.style.cssText=source.style.cssText;
  let chunks=[], record={}, active, storageKey="", loaded=false, closed=false;
  function close() {
    closed=true;
    active?.abort();
    panel.remove();
  }
  panel.addEventListener("popuphidden",close,{once:true});
  const render=()=>{
    const index=Number(segment.value);
    source.textContent=chunks[index]||"";
    core.renderMath(translation,record["翻译:"+index]||"尚未翻译此段",win,katex);
  };
  segment.onchange=render;
  const actions=[];
  for (const mode of ["全文翻译","论文速读","结构分析","直觉讲解","推导讲解","实现讲解"]) {
    const action=button(mode,()=>run(mode),bar);
    action.disabled=true;
    actions.push(action);
  }
  button("暂停",()=>active?.abort(),bar);
  button("设置",openSettings,bar);
  button("关闭",close,bar);

  async function run(mode) {
    if (!loaded || active || closed) return;
    const config=settings();
    const controller=new win.AbortController();
    active=controller;
    const signal=controller.signal;
    try {
      const id=await storage.key(JSON.stringify([2,attachment.libraryID,attachment.key,config,chunks]));
      if (id!==storageKey) {
        record=await storage.read(id);
        storageKey=id;
        render();
      }
      signal.throwIfAborted();
      if (record[mode]) {
        core.renderMath(report,record[mode],win,katex);
        status.textContent="已载入本地报告。";
        return;
      }
      if (mode==="全文翻译" && chunks.every((_,index)=>record["翻译:"+index])) {
        status.textContent="已载入完整译文。";
        return;
      }
      const length=chunks.reduce((sum,chunk)=>sum+chunk.length,0);
      if (!win.confirm(mode+"可能发送该 PDF 的文本（"+chunks.length+" 段，约 "+length+
        " 字符）至 "+config.endpoint+"，服务商可能计费。继续？")) return;
      if (JSON.stringify(settings())!==JSON.stringify(config)) throw Error("设置已改变，请重试。");
      const key=await getSecret();
      if (!key) throw Error("请先在设置中保存 API Key，或在划词翻译中启用会话密钥。");
      async function request(cacheID,text,task) {
        signal.throwIfAborted();
        if (record[cacheID]) return record[cacheID];
        const timeout=win.setTimeout(()=>controller.abort(),120000);
        try {
          const result=await core.translate(text,key,win,signal,()=>{},task,[],config);
          signal.throwIfAborted();
          record[cacheID]=result;
          await storage.write(id,record);
          return result;
        } finally { win.clearTimeout(timeout); }
      }
      const summaries=[];
      for (const [index,chunk] of chunks.entries()) {
        status.textContent=mode+" · "+(index+1)+" / "+chunks.length;
        if (mode==="全文翻译") {
          await request("翻译:"+index,chunk,"翻译");
          if (Number(segment.value)===index) render();
        } else {
          const evidence="原文片段 "+(index+1)+"\n"+chunk;
          summaries.push(await request("提取:"+index,evidence,"研读提取"));
        }
      }
      if (mode!=="全文翻译") {
        let evidence=summaries.map((summary,i)=>"[片段 "+(i+1)+"] "+summary).join("\n\n");
        for (let level=0;evidence.length>5500;level++) {
          if (level===8) throw Error("摘要仍超出输入限制，请缩小论文范围后重试。");
          const reduced=[];
          for (const [i,group] of splitPaper(evidence).entries()) {
            status.textContent=mode+" · 正在合并分段证据";
            reduced.push(await request("合并:"+level+":"+i,group,"研读压缩"));
          }
          evidence=reduced.join("\n\n");
        }
        core.renderMath(report,await request(mode,evidence,mode),win,katex);
      }
      status.textContent=mode+"完成。通过片段选择框对照原文。";
    } catch(e) {
      if (!closed) status.textContent=signal.aborted?"任务已暂停，可重新点击以继续。":
        /[\u4e00-\u9fff]/.test(e.message)?"任务中断 · "+e.message:"任务中断，请检查接口或本地缓存权限。";
    } finally { active=null; }
  }
  doc.documentElement.appendChild(panel);
  panel.openPopup(doc.documentElement,"overlap",42,82,false,false);
  Promise.resolve().then(extract).then(({text,extractedPages,totalPages})=>{
    if (closed) return;
    chunks=splitPaper(text||"");
    if (!chunks.length) throw Error();
    for (const [i,chunk] of chunks.entries()) {
      const label=chunk.slice(0,45).replace(/\s+/g," ");
      add("option","片段 "+(i+1)+" · "+label,segment).value=i;
    }
    render();
    loaded=true;
    for (const action of actions) action.disabled=false;
    status.textContent="已提取 "+chunks.length+" 段，可按段浏览。"+
      (extractedPages<totalPages?"PDF 只提取了部分页面。":"");
  }).catch(()=>{
    if (!closed) status.textContent="没有可提取的文本。请检查附件，扫描件需先完成 OCR。";
  });
  return {remove:close};
}

if (typeof module!=="undefined") module.exports={splitPaper};
