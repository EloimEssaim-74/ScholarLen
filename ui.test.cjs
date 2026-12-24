const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("paper reports reuse extracted evidence across modes and reopening",async()=>{
  const ctx=vm.createContext({});
  vm.runInContext(fs.readFileSync("research.js","utf8"),ctx);
  const nodes=[], cache=new Map(), calls=[];
  function element() {
    const node={style:{},value:"0",appendChild(){},setAttribute(){},addEventListener(){},
      openPopup(){},remove(){}};
    nodes.push(node);
    return node;
  }
  const document={createXULElement:element,createElementNS:element,documentElement:element()};
  let consents=0;
  const options={win:{document,AbortController,setTimeout,clearTimeout,confirm(){consents++;return true;}},
    attachment:{libraryID:1,key:"PDF00001",getField:()=>"Example"},
    extract:async()=>({text:"paper text"}),
    core:{renderMath(node,text){node.textContent=text;},async translate(text,_key,_win,_signal,_display,mode){
      calls.push(mode);
      return text;
    }},
    settings:()=>({endpoint:"https://example.org",language:"English"}),getSecret:async()=>"test",
    storage:{key:async value=>value,read:async id=>cache.get(id)||{},write:async(id,value)=>cache.set(id,{...value})}};
  async function launch(){
    const view=ctx.openWorkspace(options);
    await new Promise(resolve=>setImmediate(resolve));
    return view;
  }
  const click=label=>nodes.findLast(n=>n.textContent===label).onclick();
  const first=await launch();
  await click("论文速读");
  await click("结构分析");
  await click("全文翻译");
  first.remove();
  await launch();
  await click("论文速读");
  await click("全文翻译");
  assert.deepEqual(calls,["研读提取","论文速读","结构分析","翻译"]);
  assert.equal(consents,3);
});

test("select all stays in the focused block and leaves editing shortcuts native",()=>{
  const ctx=vm.createContext({});
  vm.runInContext(fs.readFileSync("bootstrap.js","utf8"),ctx);
  let selected,handler,prevented=0;
  const block={style:{cssText:""},addEventListener:(_,cb)=>handler=cb};
  ctx.enableSelection(block,{getSelection:()=>({selectAllChildren:n=>selected=n})});
  const event={ctrlKey:true,key:"c",preventDefault(){prevented++;},stopPropagation(){}};
  handler(event);
  assert.equal(prevented,0);
  handler({...event,key:"a"});
  assert.equal(selected,block);
  assert.equal(prevented,1);
  ctx.enableSelection({style:{cssText:""}},{},true);
});

test("first run, endpoint isolation and restart",async()=>{
  const prefs=new Map();
  let shown=0;
  async function boot(){
    const Zotero={getMainWindow:()=>({URL}),Reader:{registerEventListener(){}},
      PreferencePanes:{register:p=>assert.equal(p.src,"settings.xhtml")},
      Utilities:{Internal:{openPreferences:()=>shown++}},
      Prefs:{get:k=>prefs.get(k),set:(k,v)=>prefs.set(k,v)},
      OSKeyStore:{encrypt:async()=> "cipher",isEncrypted:v=>v==="cipher",decrypt:async()=>"fake-key"}};
    const ctx=vm.createContext({Zotero,Services:{scriptloader:{loadSubScript(){}}}});
    vm.runInContext(fs.readFileSync("bootstrap.js","utf8"),ctx);
    await ctx.startup({id:"test"});
    return ctx;
  }
  const ctx=await boot(),api=ctx.Zotero.ScholarLensSettings;
  assert.equal(shown,1);
  await api.save(api.defaults,"fake-key");
  assert.equal(await ctx.getSecret(),"fake-key");
  const next={endpoint:"https://example.org/chat/completions",model:"test",language:"English"};
  for(const endpoint of ["http://example.org","https://key@host","https://host/?key=x"])
    await assert.rejects(api.save({...next,endpoint},""));
  ctx.sessionKey="fake-key";
  ctx.cache.set("old",1);
  await api.save(next,"");
  assert.equal(ctx.cache.size,0);
  assert.equal(await ctx.getSecret(),"");
  assert.equal(prefs.get("extensions.scholarLens.autoTranslate"),false);
  assert.ok(!JSON.stringify([...prefs]).includes("fake-key"));
  const restart=await boot();
  assert.equal(shown,1);
  assert.deepEqual({...restart.profile},next);
  await restart.saveProfile(api.defaults,"");
  assert.equal(await restart.getSecret(),"fake-key");
});

test("reader simulation: consent, translation, cache, cleanup", async()=>{
  const nodes=[];
  const popup={style:{maxWidth:"198px"}};
  let detached, floating=0, embedded;
  function node() {
    const n={style:{},value:"",append(){},setAttribute(){},addEventListener(){},
      isConnected:true,closest:()=>popup,after(box){embedded=box;},
      appendChild(){},openPopup(){floating++;},remove(){this.isConnected=false;}};
    nodes.push(n);
    return n;
  }
  const doc={documentElement:node(),createElementNS:node,createElement:node,createXULElement:node};
  let listener, calls=0;
  const hooks = new Map();
  const win={document:doc,TextDecoder,AbortController,setTimeout,clearTimeout,
    MutationObserver:class {constructor(cb){detached=cb;}observe(){}disconnect(){}},
    async fetch(){
      calls++;
      return new Response('data: {"choices":[{"delta":{"content":"注意力"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n');
    }};
  const context=vm.createContext({Zotero:{getMainWindow:()=>win,Reader:{
    registerEventListener:(type,fn)=>{hooks.set(type,fn);if(type==="renderTextSelectionPopup") listener=fn;},
    unregisterEventListener:(type,fn)=>{assert.equal(fn,hooks.get(type));hooks.delete(type);if(fn===listener)listener=null;}
  }},Services:{scriptloader:{loadSubScript:(file,obj)=>vm.runInNewContext(fs.readFileSync(file,"utf8"),obj)}}});
  vm.runInContext(fs.readFileSync("bootstrap.js","utf8"),context);
  await context.startup({rootURI:"",id:"test"});
  assert.equal(context.mathScope.katex.version,"0.19.1");
  const select=()=>listener({doc,params:{annotation:{text:"attention"}},append:b=>b.onclick()});
  const find=t=>nodes.findLast(n=>n.textContent===t);
  select();
  assert.equal(calls,0);
  assert.equal(context.panel,embedded);
  assert.equal(floating,0);
  assert.match(popup.style.maxWidth,/464px/);
  find("收起").onclick();
  assert.equal(popup.style.maxWidth,"198px");
  assert.equal(find("SL 直译").hidden,false);
  find("SL 直译").onclick();
  nodes.findLast(n=>n.type==="password").value="test-only";
  const output=nodes.findLast(n=>n.style.cssText?.includes("font-size:16px"));
  const original=context.core.translate;
  const textNode={nodeType:3,data:"",appendData(s){this.data+=s;}};
  const selection={isCollapsed:true,anchorNode:textNode};
  doc.getSelection=()=>selection;
  output.contains=n=>n===textNode;
  let renders=0;
  Object.defineProperty(output,"textContent",{
    get:()=>textNode.data,set:v=>{renders++;textNode.data=v;}
  });
  output.firstChild=output.lastChild=textNode;
  context.core.translate=async(...args)=>{
    args[4]("注");
    selection.isCollapsed=false;
    return original(...args);
  };
  await find("发送并翻译").onclick();
  assert.equal(renders,1,"only the initial reset may replace selected text");
  selection.isCollapsed=true;
  context.core.translate=original;
  assert.ok(find("注意力"));
  select();
  assert.equal(calls,1);
  assert.ok(find("会话缓存 · 未发起请求"));
  assert.equal(floating,0);
  find("清除会话缓存").onclick();
  assert.equal(context.sessionKey,"");
  assert.equal(context.cache.size,0);
  const items=[],opened=[];
  const z=context.Zotero;
  z.Prefs={set:(key,v)=>{z.savedTerms=v;},get:()=>z.savedTerms};
  z.Libraries={get:()=>({editable:true,libraryType:"user"})};
  z.Item=class {
    setNote(html){this.html=html;}
    async saveTx(){this.id=items.push(this);}
  };
  z.BetterNotes={hooks:{onOpenNote:(id,where)=>opened.push([id,where])}};
  z.PDFTranslate={api:{translate:async(text,opts)=>{
    assert.equal(text,"attention");
    assert.equal(opts.pluginID,"scholarlens@elesm.local");
    return {result:"外部译文",status:"success"};
  }}};
  const annotation={id:"ABCD1234",text:"attention",comment:"<script>私人评论",position:{pageIndex:3}};
  hooks.get("renderSidebarAnnotationHeader")({doc,params:{annotation},
    reader:{_item:{key:"PDF00001",parentID:42,libraryID:1,isPDFAttachment:()=>true}},append:b=>b.onclick()});
  nodes.findLast(n=>n.placeholder?.startsWith("每行")).value="attention=注意力";
  find("保存术语").onclick();
  assert.equal(z.savedTerms,"attention=注意力");
  nodes.findLast(n=>n.placeholder?.startsWith("我的思考")).value="我的心得 $x^2$";
  await find("外部翻译 · Translate").onclick();
  find("收集本段引用").onclick();
  hooks.get("renderSidebarAnnotationHeader")({doc,params:{annotation:{text:"a second quote",position:{pageIndex:4}}},
    reader:{_item:{key:"PDF00001",parentID:42,libraryID:1,isPDFAttachment:()=>true}},append:b=>b.onclick()});
  const save=find("保存并打开笔记");
  await save.onclick();
  await save.onclick();
  assert.equal(items.length,1);
  assert.equal(floating,2);
  assert.equal(items[0].parentID,42);
  assert.match(items[0].html,/page=4&amp;annotation=ABCD1234/);
  assert.match(items[0].html,/page=5/);
  assert.match(items[0].html,/a second quote/);
  assert.match(items[0].html,/&lt;script&gt;私人评论/);
  assert.match(items[0].html,/外部译文/);
  assert.match(items[0].html,/我的心得/);
  assert.ok(items[0].html.includes('<span class="math">$x^2$</span>'));
  assert.equal(opened.length,0);
  assert.equal(calls,1);
  delete z.BetterNotes;
  win.ZoteroPane={selectItem:id=>opened.push(id)};
  nodes.findLast(n=>n.placeholder?.startsWith("我的思考")).value="另一个观察";
  await save.onclick();
  assert.equal(opened.at(-1),2);
  const prefs=new Map();
  prefs.set("extensions.scholarLens.terms",z.savedTerms);
  z.Prefs={get:k=>prefs.get(k),set:(k,v)=>prefs.set(k,v),clear:k=>prefs.delete(k)};
  z.OSKeyStore={encrypt:async()=>"wrapped",isEncrypted:v=>v==="wrapped",decrypt:async()=>"test-only"};
  select();
  nodes.findLast(n=>n.type==="password").value="test-only";
  await find("加密记住").onclick();
  assert.equal(prefs.get("extensions.scholarLens.encryptedKey"),"wrapped");
  context.sessionKey="";
  assert.equal(await context.getSecret(),"test-only");
  win.confirm=()=>false;
  find("开启划词自动发送").onclick();
  assert.equal(prefs.has("extensions.scholarLens.autoTranslate"),false);
  win.confirm=()=>true;
  find("开启划词自动发送").onclick();
  assert.equal(prefs.get("extensions.scholarLens.autoTranslate"),true);
  let autoOpen;
  win.setTimeout=(fn,ms)=>ms===550 ? (autoOpen=fn,1) : setTimeout(fn,ms);
  listener({doc,params:{annotation:{text:"attention"}},append:()=>{}});
  assert.equal(typeof autoOpen,"function");
  autoOpen();
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(context.panel,embedded);
  assert.equal(floating,2);
  select();
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(calls,2);
  find("忘记密钥").onclick();
  assert.equal(await context.getSecret(),"");
  assert.equal(prefs.get("extensions.scholarLens.autoTranslate"),false);
  z.OSKeyStore.encrypt=async s=>s;
  await assert.rejects(context.remember("test-only"));
  assert.equal(prefs.has("extensions.scholarLens.encryptedKey"),false);
  embedded.isConnected=false;
  detached();
  assert.equal(context.panel,null);
  assert.equal(popup.style.maxWidth,"198px");
  context.shutdown();
  assert.equal(hooks.size,0);
  assert.equal(listener,null);
});
