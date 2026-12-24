function mountScholarLens(root) {
  if (!root || root.dataset.ready) return;
  root.dataset.ready="1";
  const api=Zotero.ScholarLensSettings;
  const field=name=>root.querySelector("#sl-"+name);
  const [source,endpoint,model,language,custom,key,save,status]=
    "source endpoint model language custom key save status".split(" ").map(field);
  const presets=[api.defaults,{endpoint:"https://api.openai.com/v1/chat/completions",model:"gpt-4o-mini"}];
  const current=api.read();
  const index=presets.findIndex(p=>p.endpoint===current.endpoint);
  source.selectedIndex=index<0?2:index;
  endpoint.value=current.endpoint;
  model.value=current.model;
  language.value=current.language;
  if (!language.value) {
    language.value="自定义";
    custom.value=current.language;
  }
  language.onchange=()=>{ custom.hidden=language.value!=="自定义"; };
  language.onchange();
  function refresh() {
    key.value="";
    endpoint.readOnly=source.selectedIndex!==2;
    key.placeholder=api.has(endpoint.value.trim())?"已加密保存，留空沿用":"可稍后在阅读器输入";
    status.textContent="";
  }
  refresh();
  endpoint.oninput=refresh;
  source.onchange=()=>{
    const preset=presets[source.selectedIndex];
    endpoint.value=preset?.endpoint||"";
    model.value=preset?.model||"";
    refresh();
  };
  save.onclick=async()=>{
    save.disabled=true;
    try {
      await api.save({endpoint:endpoint.value.trim(),model:model.value.trim(),
        language:custom.hidden?language.value:custom.value.trim()},key.value.trim());
      endpoint.value=api.read().endpoint;
      refresh();
      status.textContent="已保存。重新划词即可使用。";
    } catch {
      status.textContent="保存失败，请检查 HTTPS 地址（不含账号、查询参数或片段）、模型、语言名称和系统密钥库。";
    } finally { save.disabled=false; }
  };
}
function onScholarLensLoad(event) {
  if (event.target.id!=="sl-config") return;
  document.removeEventListener("load",onScholarLensLoad,true);
  mountScholarLens(event.target);
}
document.addEventListener("load",onScholarLensLoad,true);
