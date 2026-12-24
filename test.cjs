const {test} = require("node:test");
const assert = require("node:assert/strict");
const katex=require("./vendor/dist/katex.min.js");
const {mathParts}=require("./core");
test("paper chunks preserve source and fit the translation limit",()=>{
  const {splitPaper}=require("./research");
  const text="甲".repeat(4499)+"🚀"+"乙".repeat(4800);
  const chunks=splitPaper(text);
  assert.equal(chunks.join(""),text);
  assert.ok(chunks.every(chunk=>chunk.length<=4500));
  assert.ok(chunks[1].startsWith("🚀"));
});
test("real KaTeX inline, block, fraction, root and matrix",()=>{
  const s="参数 $x^2$，\\(\\sqrt{d_k}\\)\n$$\\frac{QK^T}{\\sqrt{d_k}}$$\\[\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}\\]";
  const parts=mathParts(s,katex);
  assert.equal(parts.map(p=>p.raw).join(""),s);
  const rendered=parts.filter(p=>p.xml);
  assert.deepEqual(rendered.map(p=>p.block),[false,false,true,true]);
  for (const [i,tag] of ["msup","msqrt","mfrac","mtable"].entries())
    assert.ok(rendered[i].xml.includes("<"+tag));
});
test("math fallback retains incomplete and disallowed input as plain text",()=>{
  for(const raw of ["$\\frac{1}$","$\\href{https://example.com}{x}$","$x","<script>x</script>"]){
    assert.deepEqual(mathParts(raw,katex).map(p=>p.xml),[undefined]);
  }
});
const {prepare, translate, glossary, noteHTML} = require("./core");
test("native Zotero math nodes in every note section; independent display blocks",()=>{
  const html=noteHTML({link:"zotero://open-pdf/library/items/ABC",location:"p.1",
    text:"原文 $a<b$", comment:"\\(x^2\\)", terms:["$z$"],
    results:{翻译:"前\n$$\\frac{1}{2}$$\n后",公式解释:"\\[\\begin{matrix}a&b\\\\c&d\\end{matrix}\\]"},
    personal:"$$x+y$$正文 $\\sqrt{x}$"},katex);
  assert.equal(html.match(/<span class="math">/g).length,4);
  assert.equal(html.match(/<pre class="math">/g).length,3);
  assert.ok(html.includes('<p>前</p><pre class="math">$$\\frac{1}{2}$$</pre><p>后</p>'));
  assert.ok(html.includes('a&amp;b'));
  assert.ok(html.includes('$a&lt;b$'));
  assert.doesNotMatch(html,/<p><pre|<math |<br\/>/);
});
test("invalid note math stays readable and HTML is escaped",()=>{
  const html=noteHTML({link:"zotero://open-pdf/library/items/ABC",location:"p.1",
    text:"$\\frac{1}$ <script>",results:{},terms:[]},katex);
  assert.ok(html.includes("$\\frac{1}$ &lt;script&gt;"));
  assert.doesNotMatch(html,/class="math"/);
});
test("glossary validates and sends only matched terms",()=>{
  assert.deepEqual(glossary("Attention=注意力\nCPU=处理器","ATTENTION"),["Attention=注意力"]);
  assert.throws(()=>glossary("x=a\nX=b","x"),/重复/);
  assert.throws(()=>glossary("oops","x"),/每行/);
});
test("note links restricted to Zotero PDFs",()=>{
  assert.throws(()=>noteHTML({link:"https://example.com"}),/来源/);
  const html=noteHTML({link:"zotero://open-pdf/groups/52/items/ABCDEFGH?page=2",
    location:"页 2",text:"<img>",results:{公式解释:"x < y"},terms:[]});
  assert.match(html,/x &lt; y/);
  assert.doesNotMatch(html,/<img>/);
});
for (const mode of ["公式解释","论文分析"]) {
  test(mode+" sees original math and custom terms",async()=>{
    const win={TextDecoder,async fetch(url,options){
      const [system,user]=JSON.parse(options.body).messages;
      assert.equal(user.content,sample);
      assert.match(system.content,mode==="公式解释"?/逐步推导/:/可证伪/);
      assert.match(system.content,/See=见/);
      return new Response(frame("输出","stop")+"data: [DONE]");
    }};
    assert.equal(await translate(sample,"fake",win,null,()=>{},mode,["See=见"]),"输出");
  });
}
const sample = "See $QK^T$ and [12].";
test("preserves math, citations and URLs",()=>{
  const s = "\\(x\\) $a$ $$b$$ [1, 2] https://example.org";
  const p = prepare(s);
  assert.equal(p.restore(p.input,true),s);
  assert.equal(prepare(sample).input,"See [[SL1]] and [[SL2]].");
});
test("rejects damaged markup and oversized inputs",()=>{
  for(const t of ["","x".repeat(6001),"[[SL1]]"]) assert.throws(()=>prepare(t));
  for(const s of ["[[SL1]]","[[SL2]][[SL1]]","[[SL1]][[SL1]]"])
    assert.throws(()=>prepare(sample).restore(s,true));
});
function mock(data) {
  return {TextDecoder,fetch:async(url,opts)=>{
    assert.equal(url,"https://api.deepseek.com/v1/chat/completions");
    assert.equal(opts.redirect,"error");
    const body=JSON.parse(opts.body);
    assert.equal(body.stream,true);
    assert.equal(body.messages[1].content,prepare(sample).input);
    return new Response(new ReadableStream({start(controller){
      for (const b of Buffer.from(data)) controller.enqueue(Uint8Array.of(b));
      controller.close();
    }}));
  }};
}
const frame = (content,finish_reason=null)=>"data: "+JSON.stringify({choices:[{delta:{content},finish_reason}]})+"\r\n\r\n";
const stream=frame("参见 [[SL")+frame("1]] 和 [[SL2]]。","stop");
test("SSE split at every byte, marker split across deltas", async()=>{
  const output=[];
  const t=await translate(sample,"fake",mock(stream+"data: [DONE]"),null,p=>output.push(p));
  assert.equal(t,"参见 $QK^T$ 和 [12]。");
  assert.equal(output.length,2);
});
test("rejects interrupted or truncated output",async()=>{
  await assert.rejects(translate(sample,"fake",mock(stream),null,()=>{}),/中断/);
  await assert.rejects(translate(sample,"fake",mock(frame("partial","length")+"data: [DONE]"),null,()=>{}),/完整/);
});
test("reports authentication and quota errors",async()=>{
  for (const [status,re] of [[401,/密钥/],[402,/余额/],[429,/稍后/]])
    await assert.rejects(translate(sample,"fake",{fetch:async()=>({status})},null,()=>{}),re);
});
test("propagates cancellation signal",async()=>{
  const c=new AbortController();
  c.abort();
  await assert.rejects(translate(sample,"fake",{fetch:async(u,o)=>o.signal.throwIfAborted()},c.signal,()=>{}),{name:"AbortError"});
});
test("custom provider receives the selected model and language",async()=>{
  const cfg={endpoint:"https://example.org/v1/chat/completions",language:"English",model:"demo"};
  for(const mode of ["翻译","公式解释","论文分析"]){
    const win={fetch:async(url,options)=>{
      assert.equal(url,cfg.endpoint);
      const body=JSON.parse(options.body);
      assert.equal(body.model,cfg.model);
      assert.ok(!("thinking" in body));
      assert.match(body.messages[0].content,/English/);
      assert.doesNotMatch(body.messages[0].content,/简体中文|自注意力/);
      return {ok:false,status:401};
    }};
    await assert.rejects(translate("sample","fake",win,null,()=>{},mode,[],cfg),/密钥/);
  }
});
