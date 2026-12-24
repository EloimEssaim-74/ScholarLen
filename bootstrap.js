var core = {}, sessionKey = "", panel = null, active = null, cache = new Map();
var mathScope = {}, pendingSelection = null, keyRevision = 0, research = {}, paperPanel;
const quoteDrafts = new Map();
const drafts = new Map();
let vaultPref="extensions.scholarLens.encryptedKey";
const autoPref="extensions.scholarLens.autoTranslate";
const profilePref="extensions.scholarLens.profile";
const paneID="scholarlens-settings";
const defaults={endpoint:"https://api.deepseek.com/v1/chat/completions",model:"deepseek-flash",language:"简体中文"};
var profile={...defaults};
function openSettings() {
  return Zotero.Utilities.Internal.openPreferences(paneID);
}
function validated({endpoint,model,language}) {
  const url=new (Zotero.getMainWindow().URL)(endpoint);
  if (url.protocol!=="https:" || url.username || url.password || /[?#]/.test(url.href) ||
      !model || model.length>150 || !/^[\p{L}\p{M} ()\-]{1,48}$/u.test(language)) throw Error("配置无效");
  return {endpoint:url.href,model,language};
}
function keyName(endpoint) {
  return "extensions.scholarLens.encryptedKey"+(endpoint===defaults.endpoint?"":"."+encodeURIComponent(endpoint));
}
async function saveProfile(input,secret) {
  const next=validated(input);
  const changed=next.endpoint!==profile.endpoint;
  const pref=keyName(next.endpoint);
  const revision=++keyRevision;
  if (secret) {
    const encrypted=await Zotero.OSKeyStore.encrypt(secret);
    if (!encrypted || encrypted===secret || !Zotero.OSKeyStore.isEncrypted(encrypted) || revision!==keyRevision) throw Error();
    Zotero.Prefs.set(pref,encrypted,true);
  }
  if (changed) Zotero.Prefs.set(autoPref,false,true);
  Zotero.Prefs.set(profilePref,JSON.stringify(next),true);
  closePanel();
  cache.clear();
  if (changed || secret) sessionKey="";
  profile=next;
  vaultPref=pref;
}
function cancelSelection() {
  if (pendingSelection) pendingSelection.win.clearTimeout(pendingSelection.id);
  pendingSelection=null;
}
async function getSecret() {
  if (sessionKey) return sessionKey;
  const value=Zotero.Prefs?.get(vaultPref,true);
  if (!value) return "";
  if (!Zotero.OSKeyStore?.isEncrypted(value)) throw Error("密钥不可用");
  return Zotero.OSKeyStore.decrypt(value);
}
async function remember(secret) {
  const revision=++keyRevision;
  const encrypted=await Zotero.OSKeyStore.encrypt(secret);
  if (revision!==keyRevision || !encrypted || encrypted===secret ||
      !Zotero.OSKeyStore.isEncrypted(encrypted)) throw Error("保存失败");
  Zotero.Prefs.set(vaultPref,encrypted,true);
  sessionKey=secret;
  cache.clear();
}
function install() {}
function uninstall() {}

async function startup({id, rootURI}) {
  await Zotero.initializationPromise;
  Services.scriptloader.loadSubScript(rootURI+"core.js",core);
  try { Services.scriptloader.loadSubScript(rootURI+"vendor/dist/katex.min.js",mathScope); }
  catch { Zotero.logError?.(new Error("ScholarLens: KaTeX unavailable")); }
  Zotero.Reader.registerEventListener("renderTextSelectionPopup", onSelect, id);
  Zotero.Reader.registerEventListener("renderSidebarAnnotationHeader", onAnnotation, id);
  Services.scriptloader.loadSubScript(rootURI+"research.js",research);
  Zotero.Reader.registerEventListener("renderToolbar",onPaperToolbar,id);
  if (!Zotero.PreferencePanes) return;
  const stored=Zotero.Prefs.get(profilePref,true);
  try {
    if (stored) profile=validated(JSON.parse(stored));
  } catch { Zotero.Prefs.set(autoPref,false,true); }
  vaultPref=keyName(profile.endpoint);
  const bridge=Zotero.ScholarLensSettings={
    read:()=>({...profile}), defaults, save:saveProfile,
    has:endpoint=>!!Zotero.Prefs.get(keyName(endpoint),true)
  };
  await Zotero.PreferencePanes.register({id:paneID,pluginID:id,label:"ScholarLens",
    src:"settings.xhtml",scripts:["settings.js"]});
  if (!stored && !Zotero.Prefs.get(profilePref+".shown",true)) {
    Promise.resolve(Zotero.uiReadyPromise).then(async()=>{
      if (Zotero.ScholarLensSettings!==bridge) return;
      await openSettings();
      Zotero.Prefs.set(profilePref+".shown",true,true);
    }).catch(()=>Zotero.logError(new Error("ScholarLens: 请手动打开设置")));
  }
}

function onPaperToolbar({doc,reader,append}) {
  const attachment=reader?._item;
  if (!attachment?.isPDFAttachment()) return;
  const button=doc.createElement("button");
  button.textContent="SL 研读";
  button.onclick=()=>{
    paperPanel?.remove();
    const win=Zotero.getMainWindow();
    paperPanel=research.openWorkspace({win,attachment,core,katex:mathScope.katex,
      extract:()=>Zotero.PDFWorker.getFullText(attachment.id,null,true),
      settings:()=>({...profile}),getSecret,openSettings,
      storage:{
        async key(text) {
          const digest=await win.crypto.subtle.digest("SHA-256",new win.TextEncoder().encode(text));
          return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
        },
        async read(id) {
          const path=PathUtils.join(Zotero.DataDirectory.dir,"scholarlens-"+id+".json");
          return (await IOUtils.exists(path)) ? IOUtils.readJSON(path) : {};
        },
        write(id,record) {
          const path=PathUtils.join(Zotero.DataDirectory.dir,"scholarlens-"+id+".json");
          return IOUtils.writeJSON(path,record,{tmpPath:path+".tmp"});
        }
      }});
  };
  append(button);
}

function onAnnotation(event) {
  onSelect(event,true);
}

function onSelect({doc, params, append, reader}, sidebar=false) {
  if (!sidebar) cancelSelection();
  const text = params.annotation?.text?.trim();
  if (!text) return;
  const button = doc.createElement("button");
  button.textContent = sidebar ? "SL" : "SL 直译";
  button.title = sidebar ? "打开研读面板" : "有可用密钥时点击即向 "+profile.endpoint+" 发送选文和匹配术语（按量计费）";
  button.style.cssText = "width:auto;padding:4px 9px;color:#08786c;font-weight:600";
  button.onclick = event => {
    event?.stopPropagation();
    openPanel(text,reader?._item,params.annotation,sidebar,sidebar ? null : {doc,button});
  };
  append(button);
  if (!sidebar && text.length<=6000 && Zotero.Prefs?.get(autoPref,true) &&
      !panel?.hasDraft?.()) {
    const win=Zotero.getMainWindow();
    const id=win.setTimeout(()=>{
      pendingSelection=null;
      if (button.isConnected && !panel?.hasDraft?.())
        openPanel(text,reader?._item,params.annotation,false,{doc,button});
    },550);
    pendingSelection={win,id};
  }
}

function closePanel() {
  cancelSelection();
  active?.abort();
  active = null;
  const previous = panel;
  panel = null;
  previous?.cleanup?.();
  previous?.remove();
}

const saving = new Set();
function quoteHTML(attachment, annotation, sidebar, data) {
  if (!attachment?.parentID || !attachment.isPDFAttachment())
    throw Error("请使用有父条目的 PDF。");
  const lib = Zotero.Libraries.get(attachment.libraryID);
  if (!lib.editable) throw Error("该文库不可写。");
  const path = lib.libraryType==="user" ? "library" : "groups/"+lib.groupID;
  const index = annotation.position?.pageIndex;
  const page = Number.isInteger(index) && index>=0 ? index+1 : null;
  const query = page ? ["page="+page] : [];
  if (sidebar && annotation.id) query.push("annotation="+annotation.id);
  const link = "zotero://open-pdf/"+path+"/items/"+attachment.key+(query.length?"?"+query.join("&"):"");
  const location = page ? "PDF 第 "+page+" 页" : "PDF · 页码待核";
  return core.noteHTML({...data,link,location},mathScope.katex);
}
async function saveNote(attachment, annotation, sidebar, data, quotes=[]) {
  const html = [...new Set([...quotes,quoteHTML(attachment,annotation,sidebar,data)])].join("<hr>");
  if (saving.has(html)) return "正在保存同一条笔记";
  saving.add(html);
  try {
    const note = new Zotero.Item("note");
    note.libraryID = attachment.libraryID;
    note.parentID = attachment.parentID;
    note.setNote(html);
    await note.saveTx();
    return note;
  } finally { saving.delete(html); }
}

function enableSelection(node,doc,editable=false) {
  node.style.cssText+=";cursor:text;user-select:text!important;-moz-user-select:text!important";
  if (editable) return;
  node.tabIndex=0;
  node.addEventListener("keydown",event=>{
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey ||
        event.key.toLowerCase()!=="a") return;
    event.preventDefault();
    event.stopPropagation();
    doc.getSelection().selectAllChildren(node);
  });
}

function openPanel(text, attachment, annotation={}, sidebar=false, anchor=null) {
  if (panel?.hasDraft?.() && !Zotero.getMainWindow().confirm("尚有未保存的输入，放弃并切换选文？")) return;
  closePanel();
  const win = Zotero.getMainWindow(), doc = anchor?.doc || win.document;
  const box = panel = anchor ? doc.createElement("div") : doc.createXULElement("panel");
  if (anchor) {
    const trigger=anchor.button;
    const popup=trigger.closest(".selection-popup");
    const width=popup?.style.maxWidth;
    if (popup) popup.style.maxWidth="min(464px, 94vw)";
    trigger.hidden=true;
    trigger.after(box);
    box.style.cssText="display:block;min-width:0;max-width:100%;width:min(420px,84vw)";
    const observer=new win.MutationObserver(()=>{
      if (panel===box && (!box.isConnected || !trigger.isConnected)) closePanel();
    });
    observer.observe(doc.documentElement,{childList:true,subtree:true});
    box.cleanup=()=>{
      observer.disconnect();
      trigger.hidden=false;
      if (popup) popup.style.maxWidth=width;
    };
  } else {
    box.setAttribute("noautohide", "true");
    box.addEventListener("popuphidden", () => {
      if (panel === box) closePanel();
    });
    doc.documentElement.appendChild(box);
  }
  function el(tag, label, style="") {
    const node = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    node.textContent = label;
    node.style.cssText = style;
    return node;
  }
  const wrap = el("div","","background:#f8fafc;color:#173548;padding:18px;width:510px;max-width:78vw;font:14px/1.65 sans-serif");
  box.appendChild(wrap);
  for (const name of ["pointerdown","pointerup","mousedown","mouseup","click","dblclick",
                      "selectstart","dragstart","keydown","keypress","keyup","copy","cut","paste"]) {
    wrap.addEventListener(name,event=>{
      if (event.key!=="Escape") event.stopPropagation();
    });
  }
  const row = el("div","","display:flex;gap:7px;align-items:center;flex-wrap:wrap");
  if (anchor) {
    wrap.style.width="100%";
    wrap.style.boxSizing="border-box";
    wrap.style.padding="10px";
    wrap.style.borderRadius="8px";
    wrap.style.textAlign="left";
    wrap.style.whiteSpace="normal";
  }
  wrap.style.maxHeight = anchor ? "min(46vh,440px)" : "78vh";
  wrap.style.overflow = "auto";
  const title = el("strong","ScholarLens","flex:1;font-size:14px");
  const button = (label,fn) => {
    const b = el("button",label,"width:auto;height:auto;border:0;border-radius:6px;background:#106960;color:white;padding:5px 8px;cursor:pointer;font:12px/1.4 sans-serif");
    b.onclick = fn;
    return b;
  };
  const status = el("div","选择模式开始，或直接整理本地批注。","margin:10px 0;color:#456178");
  const notice = el("div","直译、解释、分析发送选文和匹配术语至 "+profile.endpoint+"，按量计费。外部翻译沿用 Translate 的服务。","font-size:12px;color:#475569");
  const comment = annotation.comment || "";
  const results = {};
  const personal = el("textarea","","width:100%;box-sizing:border-box;min-height:56px");
  // Keep the native edit default while shielding the PDF and popup shortcuts.
  for (const event of ["keydown","keypress","keyup"]) {
    personal.addEventListener(event,e=>{
      if (e.key==="Backspace" || e.key==="Delete") e.stopPropagation();
    });
  }
  personal.placeholder = "我的思考 · 行内 $x^2$，独立公式 $$\\frac{a}{b}$$";
  const previewNote=el("div","","white-space:pre-wrap;overflow-wrap:anywhere;padding:8px;border-left:3px solid #89bcb7;max-height:22vh;overflow:auto;user-select:text");
  function updatePreview(){
    previewNote.hidden=!personal.value;
    if (!previewNote.hidden) core.renderMath(previewNote,personal.value,doc.defaultView||win,mathScope.katex);
  }
  const draftID=JSON.stringify([attachment?.libraryID,attachment?.key,annotation.position?.pageIndex,text]);
  personal.value=drafts.get(draftID)||"";
  updatePreview();
  personal.addEventListener("input",()=>{
    updatePreview();
    if (personal.value) drafts.set(draftID,personal.value);
    else drafts.delete(draftID);
  });
  const editor = el("textarea","","width:100%;box-sizing:border-box;min-height:90px");
  const termPref="extensions.scholarLens.terms"+(profile.language===defaults.language?"":"."+encodeURIComponent(profile.language));
  editor.value = Zotero.Prefs?.get(termPref,true) || "";
  editor.placeholder = "每行 原词=译法，按目标语言分别保存";
  const details = el("details","");
  const hit = el("summary","","cursor:pointer;color:#106960");
  let terms = core.glossary(editor.value,text);
  function refresh() { hit.textContent = "管理术语 · "+(terms.join("，") || "无自定义匹配"); }
  refresh();
  details.append(hit,editor,button("保存术语",()=>{
    try {
      const next = core.glossary(editor.value,text);
      Zotero.Prefs.set(termPref,editor.value,true);
      if (JSON.stringify(next)!==JSON.stringify(terms)) {
        stop();
        for (const k of Object.keys(results)) delete results[k];
        updateSummary();
      }
      terms=next;
      refresh();
      status.textContent="术语已保存。匹配变化时请重新生成。";
    } catch(e) { status.textContent=e.message; }
  }));
  const key = el("input","","width:100%;box-sizing:border-box;padding:8px;margin-bottom:8px");
  key.type = "password";
  key.autocomplete = "off";
  key.placeholder = sessionKey ? "留空沿用本次密钥" : "输入 API Key";
  let savedPersonal="";
  box.hasDraft=()=>Boolean(key.value || (personal.value||"")!==savedPersonal ||
    editor.value!==(Zotero.Prefs?.get(termPref,true)||""));
  const settings=el("details","");
  const label=el("summary","","cursor:pointer;font-weight:600;color:#106960");
  const auto=button("",()=>{
    const enabled=!!Zotero.Prefs.get(autoPref,true);
    if (!enabled && !win.confirm("开启后，每次在阅读器选中文字停留 550 毫秒，将自动向 "+profile.endpoint+" 发送选文与匹配术语并计费。此设置跨重启保留。确认开启？")) return;
    cancelSelection();
    Zotero.Prefs.set(autoPref,!enabled,true);
    syncLabel();
  });
  function syncLabel() {
    const saved=!!Zotero.Prefs?.get(vaultPref,true);
    const enabled=!!Zotero.Prefs?.get(autoPref,true);
    label.textContent=profile.model+" → "+profile.language+" · "+(saved?"已加密保存":sessionKey?"会话密钥":"配置密钥")+
      (enabled?" · 自动发送已开":" · 点击直译");
    auto.textContent=enabled?"关闭自动发送":"开启划词自动发送";
    settings.open=!saved && !sessionKey;
  }
  syncLabel();
  const controls=el("div","","display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px");
  controls.append(button("加密记住",async()=>{
    const secret=key.value.trim();
    if (!secret) { status.textContent="请先输入新密钥"; return; }
    stop();
    try {
      await remember(secret);
      key.value="";
      syncLabel();
      status.textContent="已加密保存，点击发送并翻译试用。";
    } catch { status.textContent="系统密钥库不可用或保存已取消，未写入明文。"; }
  }),auto,button("忘记密钥",()=>{
    ++keyRevision;
    stop();
    cancelSelection();
    key.value=sessionKey="";
    cache.clear();
    Zotero.Prefs.set(autoPref,false,true);
    Zotero.Prefs.clear(vaultPref,true);
    syncLabel();
    status.textContent="已忘记密钥并关闭自动发送。";
  }));
  settings.append(label,key,controls);
  const output = el("div","","white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;max-height:35vh;overflow:auto;font-size:16px");
  const preview = el("div",text,"max-height:11vh;overflow:auto;color:#516477;margin:10px 0;border-left:3px solid #89bcb7;padding-left:10px");
  const actions = el("div","","display:flex;gap:8px;margin-top:14px");
  let rawOutput="", showSource=false;
  for (const node of [preview,output,previewNote]) enableSelection(node,doc);
  for (const node of [personal,editor,key]) enableSelection(node,doc,true);
  let deferred=false,dragging=false;
  function selecting() {
    const selection=doc.getSelection?.();
    return dragging || (selection && !selection.isCollapsed && output.contains(selection.anchorNode));
  }
  function finishSelection() {
    if (deferred && !selecting()) show(rawOutput);
  }
  function release() {
    dragging=false;
    finishSelection();
  }
  output.addEventListener("pointerdown",()=>{dragging=true;});
  doc.addEventListener?.("pointerup",release,true);
  doc.addEventListener?.("pointercancel",release,true);
  doc.addEventListener?.("selectionchange",finishSelection);
  const cleanup=box.cleanup;
  box.cleanup=()=>{
    doc.removeEventListener?.("pointerup",release,true);
    doc.removeEventListener?.("pointercancel",release,true);
    doc.removeEventListener?.("selectionchange",finishSelection);
    cleanup?.();
  };
  const toggle=button("查看 LaTeX",()=>{
    showSource=!showSource;
    toggle.textContent=showSource?"渲染公式":"查看 LaTeX";
    show(rawOutput);
  });
  function show(value) {
    rawOutput=value;
    deferred=!!selecting();
    if (deferred) return;
    if (showSource) output.textContent=value;
    else core.renderMath(output,value,doc.defaultView || win,mathScope.katex);
  }
  function stop() {
    deferred=false;
    active?.abort();
    active = null;
    status.textContent = "已停止";
    rawOutput=output.textContent = "";
  }
  const cacheKey = mode=>JSON.stringify([mode,text,terms]);
  const summary = el("div","","font-size:12px;color:#475569");
  function updateSummary() {
    summary.textContent = "将新建子笔记 · 选文、已有批注、心得"+Object.keys(results).map(k=>"、"+k).join("");
  }
  updateSummary();
  async function run(mode="翻译") {
    stop();
    const id = cacheKey(mode);
    if (!key.value.trim() && cache.has(id)) {
      show(results[mode] = cache.get(id));
      updateSummary();
      status.textContent = "会话缓存 · 未发起请求";
      return;
    }
    const request = active = new win.AbortController();
    let secret=key.value.trim();
    if (!secret) {
      try { secret=await getSecret(); }
      catch { if (active===request) { active=null; settings.open=true; status.textContent="密钥解锁失败，请重新输入。"; } return; }
    }
    if (active!==request) return;
    key.value = "";
    if (!secret) { active=null; settings.open=true; status.textContent = "请先输入密钥"; return; }
    const timer = win.setTimeout(()=>request.abort(),90000);
    status.textContent = "正在"+mode+"…";
    try {
      const result = await core.translate(text,secret,win,request.signal, part=>{
        if (active !== request) return;
        const previous=rawOutput;
        rawOutput=part;
        const first=output.firstChild;
        if (first?.nodeType===3 && first===output.lastChild && first.data===previous && part.startsWith(previous)) {
          first.appendData(part.slice(previous.length));
        } else if (!selecting()) output.textContent=part;
      },mode,terms,profile);
      if (active !== request || request.signal.aborted) return;
      sessionKey = secret;
      syncLabel();
      if (cache.size >= 80) cache.delete(cache.keys().next().value);
      cache.set(id,result);
      results[mode]=result;
      updateSummary();
      show(result);
      status.textContent = mode+"完成 · 请对照原文核查公式与数字";
    } catch (e) {
      if (active !== request) return;
      output.textContent = "";
      status.textContent = request.signal.aborted ? "请求超时" :
        /[\u4e00-\u9fff]/.test(e.message) && !(e instanceof SyntaxError) ? e.message : "连接或响应异常，请重试。";
    } finally {
      win.clearTimeout(timer);
      if (active === request) active = null;
    }
  }
  row.append(title,button("设置",openSettings),button(anchor?"收起":"关闭",()=>{
    if (!box.hasDraft() || win.confirm("关闭面板？心得草稿仅保留在本次会话，其他未保存输入会丢失。")) closePanel();
  }));
  actions.style.flexWrap="wrap";
  actions.append(button("发送并翻译",()=>run()),button("公式解释",()=>run("公式解释")),
    button("论文分析",()=>run("论文分析")));
  if (Zotero.PDFTranslate?.api?.translate) {
    actions.append(button("外部翻译 · Translate",async()=>{
      stop();
      const request = active = new win.AbortController();
      status.textContent="等待 Translate 服务，停止仅忽略外部结果。";
      try {
        const task = await Zotero.PDFTranslate.api.translate(text,{pluginID:"scholarlens@elesm.local"});
        if (active !== request) return;
        if (task?.status!=="success" || !task.result?.trim()) throw Error();
        show(results["Translate 译文"]=task.result);
        updateSummary();
        status.textContent="Translate 译文已加入笔记草稿";
      } catch {
        if (active===request) status.textContent="外部翻译失败，请检查 Translate 的服务配置。";
      } finally { if (active===request) active=null; }
    }));
  }
  actions.append(button("停止",stop),toggle);
  settings.append(button("清除会话缓存",()=>{
    stop(); sessionKey = ""; key.value = ""; cache.clear();
    for (const k of Object.keys(results)) delete results[k];
    updateSummary();
    key.placeholder = "输入 API Key";
    syncLabel();
    status.textContent = "会话已清除，已加密保存的密钥请用「忘记密钥」删除。";
  }));
  const saved = new Map();
  const quoteKey=attachment?.parentID && JSON.stringify([attachment.libraryID,attachment.parentID]);
  const snapshot=()=>({text,comment,results:{...results},personal:personal.value,terms});
  const queueStatus=el("div","");
  const updateQueue=()=>{queueStatus.textContent="待保存引用 "+(quoteDrafts.get(quoteKey)?.size||0)+" 段";};
  updateQueue();
  const collect=button("收集本段引用",()=>{
    if (active) { status.textContent="请先等待生成完成或停止。"; return; }
    try {
      const data=snapshot();
      const quote=quoteHTML(attachment,annotation,sidebar,data);
      if (!quoteDrafts.has(quoteKey)) quoteDrafts.set(quoteKey,new Set());
      quoteDrafts.get(quoteKey).add(quote);
      savedPersonal=data.personal;
      updateQueue();
    } catch(e) { status.textContent=e.message; }
  });
  const clearQuotes=button("清空已收集引用",()=>{
    if (win.confirm("清空这篇论文尚未保存的引用？")) { quoteDrafts.delete(quoteKey); updateQueue(); }
  });
  const openBetter=el("input","");
  openBetter.type="checkbox";
  const betterLabel=el("label","用 Better Notes 打开（可选）");
  betterLabel.prepend?.(openBetter);
  betterLabel.hidden=!Zotero.BetterNotes?.hooks?.onOpenNote;
  const save = button("保存并打开笔记",async()=>{
    if (active) { status.textContent="请先等待生成完成或停止。"; return; }
    const data=snapshot(), queue=quoteDrafts.get(quoteKey);
    const quotes=[...(queue||[])];
    const signature=JSON.stringify([data,quotes]);
    save.disabled=true;
    try {
      const note=saved.get(signature) || await saveNote(attachment,annotation,sidebar,data,quotes);
      if (typeof note==="string") { status.textContent=note; return; }
      saved.set(signature,note);
      if (queue && quoteDrafts.get(quoteKey)===queue) {
        for (const quote of quotes) queue.delete(quote);
        if (!queue.size) quoteDrafts.delete(quoteKey);
      }
      saved.set(JSON.stringify([data,[]]),note);
      updateQueue();
      if (drafts.get(draftID)===data.personal) drafts.delete(draftID);
      savedPersonal=data.personal||"";
      status.textContent="已保存到论文下，未修改原批注。";
      try {
        if (openBetter.checked && Zotero.BetterNotes?.hooks?.onOpenNote)
          await Zotero.BetterNotes.hooks.onOpenNote(note.id,"tab");
        else if (win.ZoteroPane.viewItems) await win.ZoteroPane.viewItems([note]);
        else await win.ZoteroPane.selectItem(note.id);
      } catch { status.textContent="已保存，请在父条目下打开笔记。"; }
    } catch(e) { status.textContent="未保存，请检查 PDF 父条目和文库写入权限。"; }
    finally { save.disabled=false; }
  });
  function fold(name, ...children) {
    const section=el("details","");
    section.append(el("summary",name,"cursor:pointer;color:#106960;font-weight:600"),...children);
    return section;
  }
  const notes=fold("笔记与心得",personal,previewNote,summary,collect,clearQuotes,queueStatus,betterLabel,save);
  if (comment) notes.appendChild(el("div","已有批注："+comment,"white-space:pre-wrap;overflow-wrap:anywhere"));
  notes.open=sidebar || !!personal.value;
  settings.append(notice);
  status.style.margin="5px 0";
  status.style.fontSize="12px";
  actions.style.marginTop="6px";
  output.style.maxHeight="none";
  wrap.append(row,output,status,actions,notes,fold("查看原文",preview),details,settings);
  if (!anchor) box.openPopup(win.document.documentElement,"overlap",40,65,false,false);
  if (!sidebar && (sessionKey || Zotero.Prefs?.get(vaultPref,true) || cache.has(cacheKey("翻译")))) run();
}

function shutdown() {
  paperPanel?.remove();
  quoteDrafts.clear();
  delete Zotero.ScholarLensSettings;
  drafts.clear();
  ++keyRevision;
  Zotero.Reader.unregisterEventListener("renderTextSelectionPopup",onSelect);
  Zotero.Reader.unregisterEventListener("renderSidebarAnnotationHeader",onAnnotation);
  Zotero.Reader.unregisterEventListener("renderToolbar",onPaperToolbar);
  closePanel();
  cache.clear();
  sessionKey = "";
}
