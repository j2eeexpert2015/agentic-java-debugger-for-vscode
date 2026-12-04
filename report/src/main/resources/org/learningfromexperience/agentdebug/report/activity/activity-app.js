// Agent Activity and the HTML report: one page drawn from one model (ActivityApp.java). Live in Eclipse, adUpdate(model)
// is called on every change; in a report the final model is embedded (AD_MODEL) and drawn at its end, or at an earlier
// moment during a replay.
var finOpen=true,tcFolded=false,p1Folded=false,rsFolded=true,promptAll=false,agFolded=true;   // 1 Dec 11:03 (Ayan): Runtime sequence and Agent details start folded
var D=null, M=null, follow=true, lastKey=null, T0=0, prevSumKey='';
var TECH='--- technical details ---';
function epochOf(s){var t=s?Date.parse(s):NaN;return isNaN(t)?0:t;}
function table(lines){var rows=[],hdr=null;
  for(var i=0;i<lines.length;i++){var l=lines[i];
    if(/^Variable\s+Type\s+Value/.test(l)){hdr=[l.indexOf('Type'),l.indexOf('Value')];if(/^[\s\-=|+]+$/.test(lines[i+1]||'')&&/[-=]/.test(lines[i+1]||''))i++;continue;}   // skip only a separator line (2 Dec, from IntelliJ)
    if(!hdr||!l.trim())continue;
    if(/^[A-Za-z_$][\w$.\[\]]*\s{2,}/.test(l))rows.push([l.slice(0,hdr[0]).trim(),l.slice(hdr[0],hdr[1]).trim(),l.slice(hdr[1]).trim()]);
    else if(rows.length)rows[rows.length-1][2]+='\n'+l;}
  rows.forEach(function(r){r[2]=r[2].replace(/\n+$/,'');});return rows;}
function frameOf(f){var m=(f||'').trim().match(/^(?:.*\.)?([\w$]+)\.([\w$<>]+):(\d+)$/);return m?{cls:m[1],method:m[2],line:+m[3]}:null;}
function build(m){
  var d={model:m,steps:[],title:'Debugging session',request:m.request||'',agent:{client:m.client||'',model:m.model||'',skill:m.skill||'',effort:m.effort||''},
    analysis:null,conclusion:m.conclusion||'',cleanup:m.cleanup||[],finish:null,outcome:m.outcome||null};
  T0=m.startedAt||0;
  try{d.analysis=m.analysis||null;}catch(x){d.analysis=null;}
  (m.steps||[]).forEach(function(s,i){
    var lines=[].concat.apply([],(s.details||[]).map(function(l){return String(l).split('\n');})),k=lines.indexOf(TECH),reader=k<0?lines:lines.slice(0,k),tech=k<0?[]:lines.slice(k+1),args={};
    tech.forEach(function(l){var x=l.match(/^(\w+): ([\s\S]*)$/);if(x)args[x[1]]=x[2];});
    var st0=s.start?s.start:(s.end?s.end-Math.max(0,s.ms||0):T0);   // no start recorded: from its end and duration
    var o={n:i+1,kind:s.kind,status:s.status,title:s.title||'',ms:s.ms||0,start:st0-T0,end:s.status==='RUNNING'||!s.end?null:s.end-T0,
      tool:args.Tool||'',args:args,reader:reader};
    if(o.end!=null&&o.end<o.start)o.end=o.start;
    if(s.kind==='STOP'&&/^Paused/.test(o.title)){
      var th=reader.filter(function(l){return l.indexOf('Thread: ')===0;})[0],fr=reader.filter(function(l){return l.indexOf('Frames: ')===0;})[0];
      o.thread=th?th.slice(8):'';o.frames=fr?fr.slice(8).split('<').map(function(x){return x.trim();}).filter(Boolean):[];
      var top=frameOf(o.frames[0]);if(top){o.cls=top.cls;o.method=top.method;o.line=top.line;}o.vars=table(reader);}
    if(s.kind==='STOP'&&/^Program ended/.test(o.title))o.ended=true;
    if(s.kind==='INSPECT')o.fields=table(reader);
    if(s.kind==='LAUNCH'&&o.end!=null){var c=o.title.lastIndexOf(': ');if(c>0)d.title=o.title.slice(c+2).trim();}
    d.steps.push(o);});
  if(m.finishedAt)d.finish=Math.max(0,m.finishedAt-T0);
  return d;}
function nowT(){if(D&&D.finish!=null)return D.finish;   // finished: the clock stops at the finish
  return M&&M.live?Math.max(0,Date.now()-T0):lastStepEnd();}
function lastStepEnd(){var t=0;(D?D.steps:[]).forEach(function(s){t=Math.max(t,s.end!=null?s.end:s.start);});return t;}
function an(){return D&&D.analysis?D.analysis:{};}
function adCall(name,a,b){if(typeof window.adAction!=='function'){adToast('Not available in the report');return false;}
  try{adToast(window.adAction(name,a===undefined?'':String(a),b===undefined?'':String(b))||'');}catch(x){adToast('Failed: '+x);}return false;}
function adToast(text){var t=document.getElementById('toast');if(!t)return false;t.textContent=text||'';clearTimeout(adToast.k);if(text)adToast.k=setTimeout(function(){t.textContent='';},4000);return false;}
function adGo(e,cls,line){if(e){e.preventDefault();e.stopPropagation();}return adCall('open',cls,line);}
function srcLink(cls,line,label){return M&&M.live?'<a href="#" class="srcl" title="Open in the editor" onclick="return adGo(event,\''+esc(cls).replace(/'/g,'')+'\','+(+line||0)+')">'+esc(label)+'</a>':esc(label);}
var clearedId=null,lastModel=null;
function clearView(){if(!M||!M.id)return false;endClose();clearedId=M.id;rplStop();RPL.on=false;RPL.i=-1;openId=null;D=null;sheet();draw(0);window.scrollTo(0,0);return false;}
function showLast(){clearedId=null;var m=lastModel;M=null;if(m)adUpdate(m);return false;}
// Host wording (added in Agent Debug Recorder for IntelliJ, 1 Dec 2026; report/ORIGIN.md there). A model recorded by
// watching IntelliJ IDEA's own debugger (mode RECORDED) names IntelliJ's parts instead of the Eclipse plugin's, says
// nothing about a cleanup the recorder never does, and offers no Stop button: the recorder never controls the debugger.
function isIJ(){return !!(M&&M.mode==='RECORDED');}
// VS Code host (Agentic Debugger for Java, added in the VS Code repository 4 Dec 2026; report/ORIGIN.md there): the
// MCP server puts the IDE's name into the model (ide), and the page names VS Code's parts instead of Eclipse's.
function isVS(){return !!(M&&M.ide&&M.ide!=='Eclipse'&&!isIJ());}
function ideName(){return isVS()?String(M.ide):'Eclipse';}
function stopLabel(){return isVS()?'Terminate':'Stop investigation &amp; clean up';}
// In IntelliJ a launch the agent asked for is a tool call; only the debugger's own event says the program started.
function agentCall(s){return !!(s&&s.tool);}
// Breakpoints in place: the active ones at start, then every added or removed one, as its own step or, when the
// agent's breakpoint call made it, as a 'Breakpoint added: ...' line inside that call ("Seen in the IntelliJ debugger").
function bpCount(L){var n=0;L.forEach(function(s){var m=/^Breakpoints at start: (\d+)/.exec(s.title);if(m){n+=+m[1];return;}
  [s.title].concat((s.reader||[]).map(function(l){return String(l).trim();})).forEach(function(t){
    if(/^Breakpoint added/.test(t))n++;else if(/^Breakpoint removed/.test(t))n=Math.max(0,n-1);});});return n;}
function realLaunch(s){return s.kind==='LAUNCH'&&s.status!=='FAILED'&&(!isIJ()||!agentCall(s));}
// The agent's name in brackets (Ayan 2 Dec 17:42, mockup agent-name-and-tabs-mockup.html): "the agent (Claude)",
// "the agent (GitHub Copilot)", from the MCP client Eclipse knows (Agent details). Same rule as AgentName.java. Unknown
// client: plain "the agent". Every text about this investigation uses these; setup texts stay generic.
function agWho(){var c=String((D&&D.agent&&D.agent.client)||'').trim(),l=c.toLowerCase();
  return /claude/.test(l)?'Claude':/copilot/.test(l)?'GitHub Copilot':c?agentName().name:'';}
function agt(){var w=agWho();return w?'the agent ('+w+')':'the agent';}
function Agt(){var w=agWho();return w?'The agent ('+w+')':'The agent';}
function AgD(){var w=agWho();return w?'Agent ('+w+')':'Agent';}
function AGT(){return AgD().toUpperCase();}
function hostText(t){if(isVS())return String(t).replace(/Agentic Debugger for Eclipse/g,'Agentic Debugger for Java')
  .replace(/Bridge &#183; JDT debugger/g,'Bridge &#183; Java debugger (DAP)').replace(/Eclipse plugin/g,'VS Code extension')
  .replace(/JDT debugger/g,'Java debugger').replace(/JDT event/g,'DAP event');
  if(!isIJ())return t;return String(t).replace(/Agentic Debugger for Eclipse/g,'IntelliJ IDEA')
  .replace(/Bridge &#183; JDT debugger/g,'IntelliJ IDEA debugger').replace(/stdio (&#183;|\u00b7) JSON-RPC/g,'built-in &#183; HTTP')
  .replace(/Eclipse plugin/g,'Debugger').replace(/JDT debugger/g,'debugger');}
function hostLinks(){var ij=isIJ(),vs=isVS();HOPN.plugin=ij?'debugger':vs?'extension':'plugin';
  LINK['mcp>plugin']=ij?'tool call':'Bridge';LINK['plugin>mcp']=ij?'result':'Bridge';LINK['plugin>vm']=ij?'debugger':vs?'Java debugger':'JDT debugger';LINK['vm>plugin']=ij?'debugger event':vs?'DAP event':'JDT event';}
function adUpdate(m){lastModel=m;noticeWatch(m);
  if(clearedId&&!m.none&&m.id===clearedId){M=m;D=null;draw(0);return;}   // cleared: wait for the next investigation
  clearedId=null;
  var newId=!M||M.id!==m.id;M=m;hostLinks();D=m.none?null:build(m);
  if(newId){avOn=true;avTab='tl';avOpen();tlKey='';endClose();finOpen=true;userScrolled=false;lastKey=null;promptAll=false;openId=null;hlKey=null;RPL.on=false;RPL.i=-1;rplStop();lastRowKey=null;seenRows=0;prevSumKey='';var a=document.getElementById('app');if(a)a.innerHTML='';}
  if(!RPL.on)draw(nowT());}

function il(s){return esc(s).replace(/`([^`]+)`/g,'<code>$1</code>');}
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function clk(ms){var s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+':'+(s%60<10?'0':'')+s%60;}
// 2 Dec (from IntelliJ): seconds are rounded before minutes are split off (it read "2 min 60 s"); an hour or more reads
// "18 h 14 min".
function dur(ms){ms=Math.round(ms);if(ms<1000)return ms+' ms';var s=ms/1000;if(s<59.5)return (s<9.95?s.toFixed(1):Math.round(s))+' s';
  s=Math.round(s);if(s<3600)return Math.floor(s/60)+' min '+s%60+' s';var m=Math.round(s/60);return Math.floor(m/60)+' h '+m%60+' min';}
function bpKey(a){return (a.typeName||'').split('.').pop()+':'+a.lineNumber;}
// OPEN-85 (30 Nov): the agent's breakpoints that Eclipse kept out of a class generated at runtime (a Spring proxy has
// no line numbers). The MCP server writes one reader line per class into the step whose reply carried it
// (ReportEvent.SKIPPED_GENERATED); shown under the breakpoints in Preparation and under the call in All tool calls.
var SKIP_PRE='Breakpoints not placed in a generated class: ';
function skipsOf(s){var out=[];(s.reader||[]).forEach(function(l){if(l.indexOf(SKIP_PRE)!==0)return;
  var m=l.slice(SKIP_PRE.length).match(/^(\S+) \(lines? ([\d, ]+);/);if(!m)return;
  out.push({gen:m[1],base:m[1].split('$')[0],lines:m[2].split(',').map(function(x){return x.trim();}).filter(Boolean)});});return out;}
function skipsSeen(st){var out=[];st.seen.forEach(function(s){if(st.done(s))out=out.concat(skipsOf(s));});return out;}
function skipNote(k,n){return '<span class="skip">&#8627; Not placed in <span class="m">'+esc(k.gen)+'</span>, a class generated at runtime (it has no line numbers). The real <span class="m">'+esc(k.base)+'</span> has '+(n===1?'the breakpoint':n===2?'both breakpoints':'all '+n+' breakpoints')+'. <span class="tag obs">OBSERVED</span></span>';}
function md(t){var h='',list=null,code=null,rows=null;
  // Markdown as agents write it (1 Dec 2026, IntelliJ): headings, lists, fenced code and tables, besides inline code and bold.
  function il(x){return esc(x).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/\*([^*]+)\*/g,'<i>$1</i>');}
  function endList(){if(list){h+='</'+list+'>';list=null;}}
  function cells(l){return l.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(function(c){return c.trim();});}
  function endTable(){if(!rows)return;var head=rows[0],body=rows.slice(1);
    h+='<div class="mdtw"><table class="mdt"><thead><tr>'+head.map(function(c){return '<th>'+il(c)+'</th>';}).join('')+'</tr></thead><tbody>'
      +body.map(function(r){return '<tr>'+r.map(function(c){return '<td>'+il(c)+'</td>';}).join('')+'</tr>';}).join('')+'</tbody></table></div>';rows=null;}
  t.split('\n').forEach(function(l){var m;
    if(code!==null){if(/^\s*```/.test(l)){h+='<pre class="mdc">'+esc(code.join('\n'))+'</pre>';code=null;}else code.push(l);return;}
    if(/^\s*```/.test(l)){endList();endTable();code=[];return;}
    if(/^\s*\|.*\|\s*$/.test(l)){endList();if(/^\s*\|?[\s:|-]+\|?\s*$/.test(l)&&/-/.test(l)){return;}(rows=rows||[]).push(cells(l));return;}
    endTable();
    if(m=l.match(/^#{1,4} (.*)/)){endList();h+='<h4>'+il(m[1])+'</h4>';}
    else if(m=l.match(/^(\d+)\. (.*)/)){if(list!=='ol'){endList();h+='<ol>';list='ol';}h+='<li>'+il(m[2])+'</li>';}
    else if(m=l.match(/^[-*] (.*)/)){if(list!=='ul'){endList();h+='<ul>';list='ul';}h+='<li>'+il(m[1])+'</li>';}
    else if(l.trim()){endList();h+='<p>'+il(l)+'</p>';}});
  if(code!==null)h+='<pre class="mdc">'+esc(code.join('\n'))+'</pre>';
  endTable();endList();return h;}
// ---------- state at time T ----------
function state(T){
  var S=D.steps, seen=S.filter(function(s){return s.start<=T;});
  var done=function(s){return s.end!=null&&s.end<=T;};
  var running=seen.filter(function(s){return !done(s);});
  var newest=seen.length?seen[seen.length-1]:null, cur=newest&&!done(newest)?newest:null; // an open call stops being "now" once a later call starts
  var program=null,where=null,pauses=[],bps={},resumes=[];
  seen.forEach(function(s){if(!done(s))return;
    if(s.kind==='BREAKPOINT'&&s.tool==='set_breakpoint')bps[bpKey(s.args)]=s.args.purpose||'';
    if(realLaunch(s))program='running';
    if(s.kind==='STOP'&&s.cls){program='paused';where=s.cls+'.'+s.method+':'+s.line;pauses.push(s);}
    if(s.kind==='STEP'){program='running';where=null;resumes.push(s);}
    if(s.kind==='CLEANUP'){program='ended';}});
  if(seen.some(function(s){return s.ended&&done(s);}))program='ended';
  var fin=D.finish!=null&&T>=D.finish, lastEnd=0;seen.forEach(function(s){if(done(s))lastEnd=Math.max(lastEnd,s.end);});
  if(M&&M.live&&!RPL.on&&M.program){program=M.program==='PAUSED'?'paused':M.program==='RUNNING'?'running':'ended';if(M.programWhere)where=M.programWhere;}
  return {T:T,seen:seen,done:done,cur:cur,program:program,where:where,pauses:pauses,bps:bps,resumes:resumes,fin:fin,idle:T-lastEnd};
}
// each status its own colour (Ayan 30 Nov 01:20); used for the badge and the border of the status row
var CHIPC={'STARTED':'#4f46e5','SETTING UP':'#0d9488','STARTING':'#0284c7','WAITING':'#d97706','PAUSED':'#dc2626','RESUMING':'#0891b2',
  'AGENT WORKING':'#db2777','WORKING':'#2563eb','FINISHING':'#65a30d','FINISHED':'#16a34a','STOPPED':'#475569','ENDED':'#c2410c','READY':'#2563eb'};
function nowLine(st){
  var bpl=Object.keys(st.bps).join(' or ')||'its breakpoints';
  if(st.fin){var oc=D.outcome;
    if(oc==='STOPPED')return {c:'done',chip:'STOPPED',what:'Stopped in '+ideName()+' and cleaned up',why:'The breakpoints of '+agt()+' were removed and its launch stopped.'};
    if(oc&&oc!=='FINISHED')return {c:'done',chip:'ENDED',what:'Ended without '+agt()+' finishing it',why:(D.cleanup[0]||(isIJ()?String(D.conclusion||''):'Cleaned up automatically.'))};
    return {c:'done',chip:'FINISHED',what:'',why:''};}   // the badge says it all; the Conclusion has the result
  var c=st.cur;
  if(c){
    if(c.kind==='STOP')return {c:'wait',chip:'WAITING',live:1,what:st.pauses.length?'Program running, waiting for the next pause':'Program running, waiting for the first pause',
      why:'It pauses when the code reaches a breakpoint ('+bpl+'). Waiting '+dur(st.T-c.start)+'.'};
    if(c.kind==='BREAKPOINT')return {c:'work',chip:'SETTING UP',live:1,what:c.title,why:c.args.purpose?'Why: '+c.args.purpose:''};
    if(c.kind==='LAUNCH')return {c:'work',chip:'STARTING',live:1,what:'Starting '+D.title+' in debug mode',why:'Starting for '+dur(st.T-c.start)+'.'};
    if(c.kind==='INSPECT')return {c:'paused',chip:'PAUSED',live:1,what:'Reading '+(c.args.path||'a variable')+' at '+st.where,why:'The program stays paused while '+agt()+' looks.'};
    if(c.kind==='STEP')return {c:'work',chip:'RESUMING',live:1,what:'Resuming the program',why:c.args.purpose?'Why: '+c.args.purpose:''};
    if(c.kind==='CLEANUP')return {c:'work',chip:'FINISHING',live:1,what:'Finishing and cleaning up',why:''};
    return {c:'work',chip:'WORKING',live:1,what:c.title,why:c.args.purpose?'Why: '+c.args.purpose:'Running for '+dur(st.T-c.start)+'.'};
  }
  if(!st.seen.length)return {c:'work',chip:'STARTED',live:1,what:Agt()+' is planning its first step',why:''};
  if(st.program==='paused')return {c:'paused',chip:'PAUSED',what:'Paused at '+st.where+'. '+Agt()+' is reading what it found',why:'No tool call for '+dur(st.idle)+'.'};
  return {c:'work',chip:'AGENT WORKING',label:AGT()+' WORKING',what:Agt()+' is working on its next step',why:'No tool call for '+dur(st.idle)+(st.program==='running'?'. Program running.':'.')};
}
// ---------- pieces ----------
var CC=[["#2563eb","#dbeafe","#1e3a8a"],["#db2777","#fce7f3","#831843"],["#d97706","#fef3c7","#78350f"],["#0d9488","#ccfbf1","#134e4a"],["#16a34a","#dcfce7","#14532d"],["#ea580c","#ffedd5","#7c2d12"],["#4f46e5","#e0e7ff","#312e81"]];
function lanesOf(P){var L=[];P.forEach(function(p){if(L.indexOf(p.cls)<0)L.push(p.cls);});return L;}
function colour(i){var c=CC[i%CC.length];return '--cc:'+c[0]+';--ct:'+c[1]+';--cd:'+c[2]+';--ck:'+c[0]+'33';}
function laneColour(st,cls){return colour(Math.max(0,lanesOf(st.pauses).indexOf(cls)));}
function rootIdx(st){if(!st.fin)return -1;var r=an().rootCause;if(!r||!r.file)return -1;
  var cls=String(r.file).split(/[\/\\]/).pop().replace(/\.java$/,''),m=String(r.lines).match(/(\d+)(?:\s*-\s*(\d+))?/),P=st.pauses,best=-1;
  if(!m)return -1;var ln=+m[1],hi=m[2]?+m[2]:ln;
  P.forEach(function(p,i){if(p.cls===cls&&p.line>=ln&&p.line<=hi)best=i;});if(best>=0)return best;   // the last pause inside the named lines
  P.forEach(function(p,i){var d=Math.abs(p.line-ln);if(p.cls===cls&&d<=15&&(best<0||d<Math.abs(P[best].line-ln)))best=i;});return best;}
function isRoot(st,p){var i=rootIdx(st);return i>=0&&st.pauses[i]===p;}
function rootLine(){var r=an().rootCause;return r&&r.lines?String(r.lines):'';}
function moveKind(a,b){ // what the second pause is, seen from the first
  if(a.cls===b.cls&&a.method===b.method)return ['step','next line, same method'];
  var inA=a.frames.slice(1).some(function(f){return f.indexOf(b.cls+'.'+b.method+':')===0;});
  if(inA)return ['ret','back in '+b.cls+'.'+b.method];
  var inB=b.frames.slice(1).some(function(f){return f.indexOf(a.cls+'.'+a.method+':')===0;});
  if(inB)return ['call','called from '+a.method+'()'];
  return ['next','next pause'];}
var pathMode='pauses';
function setMode(m){pathMode=m;draw(window.__T||0);return false;}

function callMap(st){
  var P=st.pauses;
  if(!P.length)return '<div class="map"><div class="empty">No pause yet. The call path appears with the first pause.</div></div>';
  var root={k:'',kids:[]};
  P.forEach(function(p,i){var fr=p.frames.map(function(f){return f.trim();}).filter(function(f){return /:\d+$/.test(f);}).map(frameOf).filter(Boolean).reverse();
    var node=root;fr.forEach(function(f,j){var k=f.cls+'.'+f.method+':'+f.line,c=node.kids.filter(function(x){return x.k===k;})[0];
      if(!c){c={k:k,f:f,kids:[],pause:null};node.kids.push(c);}if(j===fr.length-1)c.pause=i;node=c;});});
  var h='';
  (function walk(n,d){n.kids.forEach(function(c){
    if(c.pause!==null){var i=c.pause,p=P[i],cur=st.program==='paused'&&i===P.length-1&&!st.fin,rt=isRoot(st,p);
      h+='<div class="cp hit'+(cur?' cur':'')+(rt?' root':'')+(openId==='p'+i?' sel':'')+'" style="--d:'+d+';'+laneColour(st,p.cls)+'" data-o="p'+i+'" onclick="openD(\'p'+i+'\')"><span class="cpn">'+(i<9?'0':'')+(i+1)+'</span><span class="cpk">'+esc(c.k)+'</span>'
        +(rt?'<span class="here" style="--cc:#b91c1c">ROOT CAUSE &#183; '+esc(AGT())+'</span>':cur?'<span class="ldot" style="--d:var(--cc)"></span><span class="here">PAUSED HERE</span>':'<span class="cps">pause '+(i+1)+'</span>')+'</div>';}
    else h+='<div class="cp" style="--d:'+d+'"><span class="cpk">'+esc(c.k)+'</span><span class="cps">in the call stack, no pause here</span></div>';
    walk(c,d+1);});})(root,0);
  var more=P.map(function(p){return (p.frames.join(' ').match(/\((\d+) more\)/)||[])[1];}).filter(Boolean)[0];
  return '<div class="map cpl">'+(more?'<div class="cpmore">&#8942; '+more+' more frames above, not read</div>':'')+h+'<div class="leg"><span style="color:var(--muted)">dashed = the program passed through, no pause there &#183; solid = paused here &#183; indented = called by the line above</span></div></div>';
}
function map(st){
  var P=st.pauses,W=440;
  if(!P.length){var live=st.program==='running'&&!st.fin;
    return '<div class="map"><svg viewBox="0 0 '+W+' 70"><g class="waitg"><rect x="20" y="10" width="'+(W-40)+'" height="48" rx="10"/><text x="'+W/2+'" y="39" text-anchor="middle">'+(live?'&#8987; Waiting for the first pause':'No pause yet')+'</text></g></svg></div>';}
  var L=lanesOf(P),n=L.length,lw=Math.min(190,(W-20)/n-12),y0=50,dy=86,bw=132,bh=34;
  var x=function(c){return 10+(L.indexOf(c)+.5)*((W-20)/n);};
  var tail=st.program==='running'&&!st.fin, H=y0+P.length*dy+(tail?16:0)+(st.fin?6:0);
  var sv='<svg viewBox="0 0 '+W+' '+H+'" style="--svgw:'+W+'px">',kinds={};
  L.forEach(function(c,k){var cx=x(c),cur=st.program==='paused'&&!st.fin&&P[P.length-1].cls===c;
    sv+='<g class="lane'+(cur?' cur':'')+'" style="'+colour(k)+'"><rect x="'+(cx-lw/2)+'" y="4" width="'+lw+'" height="26" rx="7"/><text x="'+cx+'" y="22" text-anchor="middle"'+(c.length*7.4>lw-10?' textLength="'+(lw-12)+'" lengthAdjust="spacingAndGlyphs"':'')+'>'+esc(c)+'</text></g><path class="guide" d="M'+cx+' 30V'+H+'"/>';});
  P.forEach(function(p,i){var cx=x(p.cls),y=y0+i*dy,k;
    if(i===0){k=['entry','first pause'];sv+='<g class="e-entry"><path class="ln" d="M'+cx+' 32V'+(y-2)+'"/><text class="lb" x="'+(cx+6)+'" y="'+(y-6)+'">first pause</text></g>';}
    else{var a=P[i-1],ax=x(a.cls),ay=y0+(i-1)*dy;k=moveKind(a,p);var mid=ay+bh+26;
      var sy=ay+bh+(isRoot(st,a)?20:0);var d=ax===cx?'M'+cx+' '+sy+'V'+(y-2):'M'+ax+' '+sy+'V'+mid+'H'+cx+'V'+(y-2);
      var right=cx<W/2||ax>cx;var tx=ax===cx?cx+6:(right?cx+6:cx-6),anchor=(ax===cx||right)?'start':'end';
      sv+='<g class="e-'+k[0]+'"><path class="ln" d="'+d+'"/><text class="lb" x="'+tx+'" y="'+(mid+14)+'" text-anchor="'+anchor+'">'+esc(k[1])+'</text></g>';}
    kinds[k[0]]=k[1].replace(/ [A-Z]\w*\.\w+$/,' the caller');
    var cur=st.program==='paused'&&i===P.length-1&&!st.fin,root=isRoot(st,p);
    sv+='<g class="box'+(cur?' cur':'')+(root?' root':'')+(openId==='p'+i?' sel':'')+'" style="'+laneColour(st,p.cls)+'" data-o="p'+i+'" onclick="openD(\'p'+i+'\')"><rect x="'+(cx-bw/2)+'" y="'+y+'" width="'+bw+'" height="'+bh+'" rx="6"/>'
      +'<text class="n" x="'+(cx-bw/2+7)+'" y="'+(y+13)+'">'+(i<9?'0':'')+(i+1)+'</text><text class="l" x="'+(cx+bw/2-7)+'" y="'+(y+13)+'" text-anchor="end">line '+p.line+'</text>'
      +'<text class="m" x="'+(cx-bw/2+7)+'" y="'+(y+28)+'">'+esc(p.method)+'()</text></g>';
    if(root){var pt='ROOT CAUSE'+(rootLine()&&rootLine()!==String(p.line)?' \u00b7 LINE '+rootLine():' \u00b7 '+AGT()),pw=Math.max(bw,pt.length*6.6+16);
      sv+='<g class="pill"><rect x="'+(cx-pw/2)+'" y="'+(y+bh+4)+'" width="'+pw+'" height="15" rx="7"/><text x="'+cx+'" y="'+(y+bh+15)+'" text-anchor="middle">'+esc(pt)+'</text></g>';}});
  if(tail){var l=P[P.length-1],lx=x(l.cls),ly=y0+(P.length-1)*dy+bh;sv+='<path class="tail" d="M'+lx+' '+ly+'V'+(ly+28)+'"/><text class="tl" x="'+(lx+8)+'" y="'+(ly+22)+'">running…</text>';}
  var leg='',names={entry:['#e11d48','first pause'],ret:['#7c3aed','back in the caller'],call:['#0891b2','a call'],step:['#16a34a','same method'],next:['#94a3b8','next pause']};
  Object.keys(kinds).forEach(function(k){leg+='<span style="color:'+names[k][0]+'"><i></i>'+names[k][1]+'</span>';});
  if(st.fin&&P.some(function(p){return isRoot(st,p);}))leg+='<span style="color:#dc2626">&#9632; root cause (the conclusion of '+esc(agt())+')</span>';
  return '<div class="map">'+sv+'</svg><div class="leg">'+leg+'</div></div>';
}
function inspections(st,p){ // expands done while paused at p
  var i=D.steps.indexOf(p),out='';
  for(var k=i+1;k<D.steps.length;k++){var s=D.steps[k];if(s.kind!=='INSPECT')break;if(!st.done(s)||!s.fields)continue;
    var f=s.fields,all=f.length,keep=f.filter(function(r){return /^[a-z]/.test(r[0])&&['backtrace','depth','suppressedExceptions','stackTrace'].indexOf(r[0])<0;});
    out+='<h3>'+esc(s.args.path)+' <span class="tag obs">OBSERVED</span></h3><table class="v"><tr><th>Field</th><th>Type</th><th>Value</th></tr>'
      +keep.map(function(r){return '<tr><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td><td>'+esc(r[2])+'</td></tr>';}).join('')
      +'</table><div class="hidden">'+(all-keep.length)+' of '+all+' fields hidden: static constants and JVM internals.</div>';}
  // exception chain, from the messages read
  var msgs=[];for(var k2=i+1;k2<D.steps.length;k2++){var s2=D.steps[k2];if(s2.kind!=='INSPECT')break;if(!st.done(s2)||!s2.fields)continue;
    var m=s2.fields.filter(function(r){return r[0]==='detailMessage';})[0];if(m)msgs.push([s2.args.path,m[2]]);}
  var chain=msgs.length?'<h3>Exception <span class="tag obs">OBSERVED</span></h3><div class="chain">'+msgs.map(function(m,j){return (j?'<div class="c">&#8627; caused by</div>':'')+'<code>'+esc(m[0])+'</code>: '+esc(m[1]);}).join('')+'</div>':'';
  return chain+(out?'<details class="more"><summary>Fields read</summary>'+out+'</details>':'');
}
function callsAt(st,from,to){var r=[];for(var k=from;k<to&&k<D.steps.length;k++){var s=D.steps[k];if(s.start<=st.T)r.push(s);}return r;}
function callList(st,list){return '<details class="calls" data-k="c'+list[0].n+'"><summary>'+list.length+' tool call'+(list.length>1?'s':'')+'</summary>'+list.map(function(s){
  return '<div style="margin-top:6px"><span class="st '+stCls(st,s)+'">'+stTxt(st,s)+'</span> <b>'+s.n+'. '+esc(s.title)+'</b> <span class="hidden">'+esc(s.tool)+(st.done(s)?' · '+dur(s.ms):'')+'</span>'
   +(st.done(s)&&s.reader.length?'<pre>'+esc(s.reader.join('\n'))+'</pre>':'')+'</div>';}).join('')+'</details>';}
function stTxt(st,s){return st.done(s)?(s.status==='FAILED'?'FAILED':s.status==='INFO'?'INFO':'OK'):(st.fin||st.cur!==s?'NO RESULT':'RUNNING');}
function stCls(st,s){return st.done(s)?(s.status==='FAILED'?'bad':s.status==='INFO'?'nr':'ok'):(st.fin||st.cur!==s?'nr':'run');}
function card(st){
  var h='',S=D.steps,P=st.pauses,curKey='prep',det={},anchors=[],finCard='';
  var firstStop=S.indexOf(S.filter(function(x){return x.kind==='STOP';})[0]);if(firstStop<0)firstStop=S.length;   // no wait yet: everything so far is preparation
  var prep=S.filter(function(s,k){return (s.kind==='BREAKPOINT'||s.kind==='LAUNCH')&&s.start<=st.T&&k<firstStop;});
  if(prep.length){
    var busy=prep.some(function(s){return !st.done(s);}),nb=isIJ()?bpCount(prep):prep.filter(function(s){return s.kind==='BREAKPOINT';}).length,la=prep.filter(function(s){return s.kind==='LAUNCH'&&(!isIJ()||realLaunch(s));})[0],lf=isIJ()&&!la&&prep.some(function(s){return s.kind==='LAUNCH'&&s.status==='FAILED';});
    h+='<div class="blk'+(busy?' cur':'')+'" id="prep" style="--cc:#7c3aed" onclick="openD(\'prep\')"><span class="ic">&#9881;</span><span class="tt">Preparation <span class="ch">&#183; '+nb+' breakpoint'+(nb>1?'s':'')+(la?' &#183; '+(st.done(la)?'app started':'starting the app…'):lf?' &#183; launch failed':'')+'</span></span>'+GMARK('prep')+'<span class="at">'+clk(prep[0].start)+(la&&st.done(la)?' – '+clk(la.end):'')+'</span></div>'+GSLOT('prep');anchors.push({g:'prep',t:-1});
    // OPEN-85: each skipped generated class under the last of its breakpoints in this list
    var notes={};skipsSeen(st).forEach(function(k){var at=-1,n=0;prep.forEach(function(s,j){if(s.kind==='BREAKPOINT'&&k.lines.some(function(l){return bpKey(s.args)===k.base+':'+l;})){at=j;n++;}});
      if(at>=0)notes[at]=(notes[at]||'')+skipNote(k,n);});
    det.prep={t:'Preparation',h:'<ul class="list">'+prep.map(function(s,j){
      var t=s.kind==='LAUNCH'?'Started <span class="m">'+esc(D.title)+'</span> in debug mode':'Breakpoint <span class="m">'+esc(bpKey(s.args))+'</span>';
      return '<li>'+(st.done(s)?'&#10003; ':'<span class="spin"></span>')+t+(s.args.purpose?'<span class="p">'+esc(s.args.purpose)+' <span class="tag agent">'+esc(AGT())+'</span></span>':'')+(notes[j]||'')+'</li>';}).join('')+'</ul>'+callList(st,prep)};
    if(busy)curKey='prep';}
  var stops=S.filter(function(s){return s.kind==='STOP';});
  stops.forEach(function(w,i){
    if(w.start>st.T)return;
    if(!st.done(w)){h+='<div class="conn live" id="w'+i+'"><span class="spin"></span><b>Program running</b> &#183; waiting for '+(i?'the next':'the first')+' pause &#183; '+dur(st.T-w.start)+'</div>';curKey='w'+i;return;}
    // A wait that ended without a pause (the agent's timeout ran out, or the program ended): one line, no block.
    if(!w.cls){h+='<div class="conn">'+(w.ended?'&#9632; <b>Program ended</b>':'Waited <b>'+dur(w.ms)+'</b> &#183; no breakpoint reached (the program was still running)')+'</div>';
      var k2=S.indexOf(w)+1;while(k2<S.length&&S[k2].kind==='INSPECT')k2++;var r2=S[k2];
      if(r2&&r2.kind==='STEP'&&r2.start<=st.T)h+='<div class="conn">'+(st.done(r2)?(r2.status==='FAILED'?'&#9888; <b>Resume refused</b>':'&#9654; <b>Resumed</b>'):'<span class="spin"></span><b>Resuming</b>')+(r2.args.purpose?' &#183; '+esc(r2.args.purpose)+' <span class="tag agent">'+esc(AGT())+'</span>':'')+'</div>';
      return;}
    var p=w,pi=P.indexOf(p),isCur=st.program==='paused'&&pi===P.length-1&&!st.fin;
    var ranFrom=null;for(var q=S.indexOf(p)-1;q>=0;q--){var sq=S[q];if((sq.kind==='LAUNCH'||sq.kind==='STEP')&&sq.end!=null){ranFrom=sq.end;break;}if(sq.kind==='STOP'&&sq.cls)break;}
    var ran=ranFrom!=null?Math.max(0,p.end-ranFrom):p.ms;
    h+='<div class="conn">Program ran &#183; '+(i===0?'first':'next')+' pause reported <b>'+dur(ran)+'</b> after '+(ranFrom==null?'waiting began':i===0?'the launch':'resuming')+'</div>';
    var nx=S.indexOf(p)+1,end=nx;while(end<S.length&&S[end].kind==='INSPECT')end++;
    var ins=callsAt(st,nx,end),reading=ins.filter(function(s){return !st.done(s)&&st.cur===s;})[0],exc=ins.some(function(s){return st.done(s)&&s.fields&&s.fields.some(function(r){return r[0]==='detailMessage';});});
    var root=isRoot(st,p);
    h+='<div class="blk'+(isCur?' cur':'')+'" id="p'+pi+'" style="'+laneColour(st,p.cls)+'" onclick="openD(\'p'+pi+'\')"><span class="ic">&#10073;&#10073;</span><span class="tt">'+(pi+1)+'&nbsp;&#183;&nbsp;<span class="m">'+esc(p.cls+'.'+p.method+':'+p.line).replace(/\./g,'.<wbr>')+'</span>'
      +' <span class="ch">&#183; '+p.vars.length+' variables'+(exc?' &#183; exception':'')+(reading?' &#183; reading '+esc(reading.args.path||'')+'…':'')+'</span></span>'
      +(root?'<span class="here" style="--cc:#b91c1c" title="Root cause of '+esc(agt())+': line '+esc(rootLine())+'">ROOT CAUSE'+(rootLine()&&rootLine()!==String(p.line)?' &#183; LINE '+esc(rootLine()):'')+'</span>':isCur?'<span class="ldot" style="--d:var(--cc)"></span><span class="here">PAUSED HERE</span>':'')+GMARK('p'+pi)+'<span class="at">'+clk(p.start)+' – '+clk(p.end)+'</span></div>'+GSLOT('p'+pi);anchors.push({g:'p'+pi,t:p.end,own:p});
    var bpPurpose=st.bps[p.cls+':'+p.line]||'',f=st.fin&&an().findings?an().findings.filter(function(f){return f.at===p.cls+'.'+p.method+':'+p.line;})[0]:null;
    det['p'+pi]={t:'Pause '+(pi+1)+' &#183; <span style="font-family:var(--mono)">'+srcLink(p.cls,p.line,p.cls+'.'+p.method+':'+p.line)+'</span>',h:
      '<div class="sub">waited '+clk(p.start)+' – '+clk(p.end)+' &#183; called from '+esc(p.frames[1]||'')+' &#183; thread '+esc((p.thread||'').replace(/ \(index.*\)/,''))+'</div>'
      +(bpPurpose?'<h3>Why '+esc(agt())+' paused here <span class="tag agent">'+esc(AGT())+'</span></h3><div class="prose agenttext">'+il(bpPurpose)+'</div>':'')
      +(f?'<h3>What '+esc(agt())+' found here <span class="tag agent">'+esc(AGT())+'</span></h3><div class="prose agenttext">'+il(f.text)+'</div>':'')
      +'<h3>Variables <span class="tag obs">OBSERVED</span></h3><table class="v"><tr><th>Name</th><th>Type</th><th>Value</th></tr>'+p.vars.map(function(r){return '<tr><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td><td>'+esc(r[2])+'</td></tr>';}).join('')+'</table>'
      +inspections(st,p)+callList(st,[p].concat(ins))};
    if(isCur)curKey='p'+pi;
    var r=S[end];if(r&&r.kind==='STEP'&&r.start<=st.T){h+='<div class="conn">'+(st.done(r)?(r.status==='FAILED'?'&#9888; <b>Resume refused</b>':'&#9654; <b>Resumed</b>'):'<span class="spin"></span><b>Resuming</b>')+(r.args.purpose?' &#183; '+esc(r.args.purpose)+' <span class="tag agent">'+esc(AGT())+'</span>':'')+'</div>';
      if(i===stops.length-1&&st.done(r)&&!st.fin){h+='<div class="conn live" id="after"><span class="spin"></span><b>Program running</b> &#183; '+esc(agt())+' has not asked to wait for another pause &#183; '+dur(st.T-r.end)+'</div>';curKey='after';}}
  });
  if(st.fin){curKey='fin';var a=an(),oc=D.outcome,fin='';
    anchors.push({g:'end',t:endAt(st,anchors)});h+='<div class="conn gend">&#9632; '+(oc&&oc!=='FINISHED'?'Investigation ended':isIJ()?'The agent finished its turn':'Program ended &#183; cleaned up')+GMARK('end')+'</div>'+GSLOT('end');
    var tv=a.trackedValue,seenAt=[];
    if(tv&&tv.name){var key=String(tv.name).split('.').pop();st.pauses.forEach(function(p,pi){(p.vars||[]).forEach(function(v){if(v[0]===tv.name||v[0]===key)seenAt.push([pi,v[0],v[2]]);});});}
    if(oc&&oc!=='FINISHED')fin+='<div class="prose" style="font-weight:600">'+(oc==='STOPPED'?'Stopped in '+ideName():'Ended without '+agt()+' finishing it')+'</div>';
    if(a.title)fin+='<div class="prose" style="font-weight:600">'+esc(a.title)+'</div>';
    if(tv&&tv.name){var wrongSeen=seenAt.filter(function(x){return tv.actual!=null&&String(x[2])===String(tv.actual);});
      fin+='<h3>Value followed</h3><div class="vf"><span class="k">value</span><span style="font-family:var(--mono)">'+esc(tv.name)+'</span>'
       +(tv.expected!=null?'<span class="k">expected</span><span>'+esc(tv.expected)+'</span>':'')
       +'<span class="k">recorded</span><span>'+(seenAt.length?seenAt.map(function(x){return esc(x[1]+' = '+x[2])+' at pause '+(x[0]+1);}).join('; ')+' <span class="tag obs">OBSERVED</span>':'not read at any pause')+'</span>'
       +(tv.actual!=null?'<span class="k">wrong value</span><span>'+esc(tv.actual)+' &#8212; '+(wrongSeen.length?'seen at pause '+(wrongSeen[0][0]+1)+' <span class="tag obs">OBSERVED</span>':'not seen at any pause; this is the reading of '+esc(agt()))+'</span>':'')+'</div>';}
    var rc=a.rootCause;if(rc&&(rc.explanation||rc.file))fin+='<h3>Root cause <span class="tag agent">'+esc(AGT())+'</span></h3><div class="prose">'+il(rc.explanation||'')+'</div>';
    var src=a.source;if(src&&src.lines&&src.lines.length)fin+='<div class="sub" style="margin-top:4px">'+esc(String(src.path||'').split('/').pop())+' <span class="tag obs">SOURCE READ BY THE TOOL</span></div><div class="src">'+(function(){var L=src.lines.map(function(l){return String(l).replace(/\t/g,'    ');}),ind=L.filter(function(l){return l.trim();}).reduce(function(m,l){return Math.min(m,l.match(/^ */)[0].length);},99);
      return L.map(function(l,j){var n=(src.from||1)+j;return '<div class="'+(n>=src.highlightFrom&&n<=src.highlightTo?'hl':'')+'"><span class="ln">'+n+'</span>'+esc(l.slice(Math.min(ind,l.match(/^ */)[0].length)))+'</div>';}).join('');})()+'</div>';
    else if(a.sourceNote)fin+='<div class="sub">'+esc(a.sourceNote)+'</div>';
    if(a.fix)fin+='<h3>Suggested fix (not applied)</h3><div class="prose">'+il(a.fix)+'</div>';
    if(a.notObserved&&a.notObserved.length)fin+='<h3>Not observed</h3><div class="prose">'+il([].concat(a.notObserved).join(' '))+'</div>';
    if(D.cleanup.length)fin+='<h3>Cleanup</h3><ul class="list">'+D.cleanup.filter(function(c){return !/^Action:/.test(c);}).map(function(c){return '<li>&#10003; '+esc(c)+'</li>';}).join('')+'</ul>';
    if(D.conclusion)fin+=(a.title?'<details class="more" data-k="md"><summary>The full write-up of '+esc(agt())+'</summary><div class="md">'+md(D.conclusion)+'</div></details>':'<div class="md">'+md(D.conclusion)+'</div>');
    if(M&&M.live&&M.hasReport)fin+='<div style="margin-top:8px"><button class="xbtn" onclick="return adCall(\'openReport\')">Open report</button></div>';
    var ttl=oc==='STOPPED'?'Stopped':oc&&oc!=='FINISHED'?'Ended':'Conclusion';
    det.fin={t:ttl+(a.title||D.conclusion?' <span class="tag agent">'+esc(AGT())+'</span>':''),h:fin};
    finCard='<div class="card fin'+(finOpen?'':' shut')+'" id="fin"><h2 class="fh" onclick="finOpen=!finOpen;draw(window.__T);return false;" title="Click to '+(finOpen?'fold':'open')+'"><span class="fold">&#9662;</span>&#10003; '+ttl+(a.title||D.conclusion?' <span class="tag agent">'+esc(AGT())+'</span>':'')+'<span class="at">'+clk(D.finish)+'</span></h2>'+(finOpen?fin:'<div class="sub">'+esc(a.title||'')+'</div>')+'</div>';
    h+='<div class="conn"><a href="#" class="tofin" onclick="if(avOn)return avSet(null,\'cc\');var f=document.getElementById(\'fin\');if(f)f.scrollIntoView({block:\'start\',behavior:\'smooth\'});return false;">&#8599; Go to the Conclusion</a></div>';}
  st.seen.forEach(function(s){det['s'+s.n]={t:'Step '+s.n+' &#183; '+esc(s.title),h:'<div class="sub">'+esc(s.tool||'')+' &#183; '+clk(s.start)+(st.done(s)?' – '+clk(s.end)+' &#183; '+dur(s.ms):' &#183; no result')+'</div>'+(s.args.purpose?'<h3>Why <span class="tag agent">'+esc(AGT())+'</span></h3><div class="prose agenttext">'+esc(s.args.purpose)+'</div>':'')+(st.done(s)&&s.reader.length?'<h3>Result <span class="tag obs">OBSERVED</span></h3><pre>'+esc(s.reader.join('\n'))+'</pre>':'')};});
  return {h:h,key:curKey,det:det,anchors:anchors,fin:finCard};
}
function calls(st){var L=st.seen;if(!L.length)return '';
  var cur=RPL.on&&RPL.i>=0?(rplRows()[RPL.i]||{}).si:-2;
  // 30 Nov (Ayan 19:20, mockup all-tool-calls-latest-row): live only, the running call glows ("live"); with nothing
  // running the newest row stays highlighted ("last"). Finished, a report and a replay: no such highlight.
  var live=!!(M&&M.live)&&!st.fin&&!RPL.on;
  return '<table class="c">'+L.map(function(s,k){return callRow(st,s,k,L,cur,live);}).join('')+'</table>';}
function callRow(st,s,k,L,cur,live){
    return '<tr class="'+(k===cur?'cur':'')+(live&&st.cur===s?' live':'')+(live&&!st.cur&&k===L.length-1?' last':'')+'"><td class="n">'+s.n+'</td><td><span class="st '+stCls(st,s)+'">'+stTxt(st,s)+'</span></td><td>'+esc(s.title)+'<div class="hidden">'+esc(toolOf(s))+'</div>'+(st.done(s)?skipsOf(s).map(function(k){return '<div class="hidden">&#8627; breakpoints not placed in generated '+esc(k.gen)+' (no line numbers)</div>';}).join(''):'')+'</td><td class="t">'+clk(s.start)+'</td><td class="t">'+(st.done(s)?dur(s.ms):'')+'</td></tr>';}
// ---------- 1 Dec 2026 (Ayan; mockup tool-calls-in-timeline-mockup.html): the tool calls inside the Timeline ----------
// One box "Timeline": each step (Preparation, each pause, the end) holds the calls made in it; its "N calls" button shows
// or hides them. "All calls" shows the flat list of before. A call belongs to the last step that began before it; a
// pause's own wait call belongs to that pause; at the end, everything from the program's end or the clean-up on.
var tlMode='step',gFold={},tlFolded=false,lgFolded=false;   // 1 Dec (Ayan 10:54): every section folds
function GMARK(g){return '\u0001M'+g+'\u0001';}
function GSLOT(g){return '\u0001S'+g+'\u0001';}
function endAt(st,anchors){var from=anchors.length?anchors[anchors.length-1].t:-1,t=null;
  st.seen.forEach(function(s){if(t==null&&s.start>=from&&!anchors.some(function(a){return a.own===s;})&&(s.kind==='CLEANUP'||s.ended||/^Program ended/.test(s.title||'')))t=s.start;});
  return t==null?(D.finish!=null?D.finish:Infinity):t;}
function groupOf(s,A){for(var i=0;i<A.length;i++)if(A[i].own===s)return A[i].g;
  for(var j=A.length-1;j>=0;j--)if(A[j].t<=s.start)return A[j].g;
  return null;}
function timeline(st,c){var A=c.anchors,L=st.seen,G={},top=[],cur=RPL.on&&RPL.i>=0?(rplRows()[RPL.i]||{}).si:-2,live=!!(M&&M.live)&&!st.fin&&!RPL.on;
  L.forEach(function(s,k){var g=groupOf(s,A);(g?(G[g]=G[g]||[]):top).push([s,k]);});
  var tbl=function(list){return '<table class="c">'+list.map(function(x){return callRow(st,x[0],x[1],L,cur,live);}).join('')+'</table>';};
  var h=c.h.replace(/\u0001M(\w+)\u0001/g,function(m,g){var n=(G[g]||[]).length;if(!n)return '';
      return '<button class="gcnt'+(gFold[g]?' shut':'')+'" title="Show or hide the calls of this step" onclick="event.stopPropagation();gFold[\''+g+'\']=!gFold[\''+g+'\'];draw(window.__T);return false;"><span class="gf">&#9662;</span>'+n+' call'+(n>1?'s':'')+'</button>';})
    .replace(/\u0001S(\w+)\u0001/g,function(m,g){return (G[g]||[]).length&&!gFold[g]?'<div class="gcalls">'+tbl(G[g])+'</div>':'';});
  return (top.length?'<div class="gcalls">'+tbl(top)+'</div>':'')+h;}
function setTl(m){tlMode=m;draw(window.__T);return false;}
// ---------- render ----------
var LAYOUT='__LAYOUT__',rightTab='seq';
function toolOf(s){return s.tool||(s.kind==='INSPECT'?'expand_frame_variable':s.kind==='CLEANUP'?'finish_debug_investigation':'');}
function parts(st){var c=st.cur,P={};
  if(st.fin)P.agent=['Finished','',''];else if(c)P.agent=['Waiting for response','busy',dur(st.T-c.start)];
  else if(st.seen.length)P.agent=st.idle<1500?['Response received','','']:['Idle · no request','busy',dur(st.idle)];else P.agent=['Starting','',''];
  P.mcp=c&&!st.fin?['Forwarding '+toolOf(c),'busy','']:['Ready','',''];
  P.plugin=c&&!st.fin?(c.kind==='STOP'?['Waiting for a stop','busy',dur(st.T-c.start)]:['Processing '+toolOf(c),'busy',dur(st.T-c.start)]):['Ready','',''];
  var pr=st.program;P.vm=pr==='paused'?['Suspended · '+st.where,'','','sq']:pr==='running'?['Running','','','']:pr==='ended'?['Terminated','','','sq']:['Not running','','',''];
  if(c&&c.kind==='LAUNCH'&&!st.fin)P.vm=['Starting','busy','',''];return P;}
function liveParts(st,cls){return hostText(liveParts0(st,cls));}
function liveParts0(st,cls){var P=parts(st),I=[['agent','Agent',D.agent.client,'var(--agent)'],['mcp','MCP server','stdio · JSON-RPC','var(--accent)'],['plugin','Eclipse plugin','JDT debugger','var(--ok)'],['vm','Target VM',D.title,'var(--warn)']];
  var h='<div class="'+cls+'">';I.forEach(function(x,k){var p=P[x[0]];if(k&&cls==='stage')h+='<div class="ar">&#8644;</div>';
    h+='<div class="pn '+p[1]+'" style="--c:'+x[3]+'"><div class="pt">'+x[1]+'<span class="pv">'+esc(x[2])+'</span></div><div class="ps">'+(p[1]==='busy'?'<span class="ldot" style="--d:var(--c)"></span>':'<i class="'+(p[3]||'')+'"></i>')+'<span class="px">'+esc(p[0])+'</span><span class="pe">'+(p[2]||'')+'</span></div></div>';});
  return h+'</div>';}
var prevFacts={};
function facts(st){var bps=st.fin?[]:Object.keys(st.bps),v={bp:bps.length?bps.join(', '):'none',inv:st.fin?'finished':st.seen.length?'open':'starting',rep:st.fin?'written':'recording'};
  var f=function(k,l){var ch=prevFacts[k]!==undefined&&prevFacts[k]!==v[k];return '<span class="'+(ch?'chg':'')+'">'+l+': <b>'+esc(v[k])+'</b></span>';};
  var h='<div class="facts">'+f('bp','Agent breakpoints')+' &#183; '+f('inv','Investigation')+' &#183; '+f('rep','Report')+'</div>';prevFacts=v;return h;}
function rows(st){var R=[],S=D.steps,mm=D.model||{};
  if(mm.id&&!isIJ()){var ba=[];['mode','skill','model','effort'].forEach(function(x){if(mm[x])ba.push(x+': '+mm[x]);});if(mm.request)ba.push('request: '+mm.request);
    R.push({si:-1,at:-0.5,k:'req',dir:'&#8594;',kl:'Request',m:'begin_debug_investigation',route:'MCP client → MCP server → Eclipse plugin',src:'<span class="tag obs">OBSERVED</span> <span class="tag agent">FROM THE '+esc(AGT())+': request, skill, model, effort</span>',body:ba.join('\n'),d:''});
    R.push({si:-1,at:-0.25,k:'res',dir:'&#8592;',kl:'Response',m:'begin_debug_investigation',route:'Eclipse plugin → MCP server → MCP client',src:'<span class="tag obs">OBSERVED</span>',body:'investigationId: '+mm.id,d:''});}
  S.forEach(function(s,k){if(s.start>st.T)return;var tool=toolOf(s),args=s.args,a=[];
    Object.keys(args).forEach(function(x){if(x!=='Tool'&&x!=='Result')a.push(x+': '+args[x]);});
    var ag=Object.keys(args).filter(function(x){return ['purpose','title','rootCause','fix','notObserved'].indexOf(x)>=0;});
    R.push({si:k,at:s.start,k:'req',dir:'&#8594;',kl:'Request',m:tool,route:'MCP client → MCP server → Eclipse plugin',src:'<span class="tag obs">OBSERVED</span>'+(ag.length?' <span class="tag agent">FROM THE '+esc(AGT())+': '+ag.join(', ')+'</span>':''),body:a.join('\n')||'(no arguments recorded)',d:''});
    if(st.done(s)){
      if(realLaunch(s))R.push({si:k,at:s.end-1,k:'evt',dir:'&#8226;',kl:'Debugger event',m:'Target VM launched',route:'Eclipse plugin → Target VM',src:'<span class="tag obs">OBSERVED</span>',body:'launch: '+D.title+' (debug)',d:''});
      if(s.kind==='STOP'&&s.cls)R.push({si:k,at:s.end-1,k:'evt',dir:'&#8226;',kl:'Debugger event',m:'Breakpoint hit · '+s.cls+'.'+s.method+':'+s.line,route:'Target VM → Eclipse plugin',src:'<span class="tag obs">OBSERVED</span> <span class="tag meas">TIME: WHEN THE TOOL REPORTED IT</span>',body:'location: '+s.cls+'.'+s.method+':'+s.line+'\nthread: '+(s.thread||''),d:''});
      R.push({si:k,at:s.end,k:'res',dir:'&#8592;',kl:'Response',m:tool,route:'Eclipse plugin → MCP server → MCP client',src:'<span class="tag obs">OBSERVED</span>',body:(s.reader||[]).join('\n')||(args.Result||'OK'),d:dur(s.ms)});
      if(s.kind==='CLEANUP')R.push({si:k,at:s.end,k:'evt',dir:'&#8226;',kl:'Debugger event',m:'Cleanup',route:'Eclipse plugin → Target VM',src:'<span class="tag obs">OBSERVED</span>',body:D.cleanup.join('\n'),d:''});}
    else if(st.cur!==s)R.push({si:k,at:(S[k+1]?S[k+1].start:st.T)-1,k:'nr',dir:'&#215;',kl:'No response',m:tool,route:'Eclipse plugin → MCP server → MCP client',src:'<span class="tag obs">OBSERVED</span>',body:'This call never returned a result. A later call started while it was open.',d:''});
    var nx=S[k+1],gapEnd=nx?Math.min(nx.start,st.T):st.T;
    if(st.done(s)&&(!nx||nx.start>s.end)&&gapEnd-s.end>=3000&&!(st.fin&&!nx))R.push({si:k,at:s.end+1,k:'idle',dir:'&#8230;',kl:'Idle',m:'no request from '+agt(),route:'MCP client',src:'<span class="tag meas">MEASURED</span>',body:'No request for '+dur(gapEnd-s.end)+'.',d:dur(gapEnd-s.end)});});
  R.forEach(function(r){r.route=hostText(r.route);});R.sort(function(a,b){return a.at-b.at;});return R;}
var seenRows=0;
function clk10(ms){ms=Math.max(0,ms);var s=ms/1000,m=Math.floor(s/60);s-=m*60;return m+':'+(s<10?'0':'')+s.toFixed(1);}
function calllog(st,det){var R=rows(st),h='<div class="logbox"><div class="logsc" id="logsc"><ol class="lg">';
  R.forEach(function(r,i){var key='r'+r.k+Math.round(r.at);det[key]={t:r.kl+' &#183; <span style="font-family:var(--mono)">'+esc(r.m)+'</span>',h:'<div style="margin-top:6px">'+r.src+'</div><div class="sub">'+clk10(r.at)+' &#183; '+esc(r.route)+(r.d?' &#183; '+r.d:'')+'</div><pre>'+esc(r.body)+'</pre>'};
    h+='<li class="c-'+r.k+(i===R.length-1&&(!st.fin||RPL.on)?' cur':'')+(i>=seenRows&&seenRows>0?' new':'')+(openId===key?' sel':'')+'" data-o="'+key+'" onclick="openD(\''+key+'\')"><span class="t">'+clk10(r.at)+'</span><span class="dir">'+r.dir+'</span><span><span class="kd">'+(r.kl==='Debugger event'?'Event':r.kl)+'</span></span><span class="rt" title="'+esc(r.route)+'">'+esc(r.route.replace(/MCP client/g,'client').replace(/MCP server/g,'server').replace(/Eclipse plugin/g,'plugin').replace(/VS Code extension/g,'extension').replace(/Target VM/g,'VM')).replace(/ → /g,' &#8594; ')+'</span><span class="m">'+esc(r.m).replace(/_/g,'_<wbr>')+'</span><span class="d">'+r.d+'</span>'+hopLines(r)+'</li>';});
  seenRows=R.length;
  return {h:h+'</ol><div class="notrec">Not recorded, so not shown: the prompt as typed, the reasoning and other tools of '+esc(agt())+', the HTTP request that reached the breakpoint.</div></div></div>',n:R.length};}
function agentName(){var c=String(D.agent.client||'').trim(),sp=c.indexOf(' '),id=sp>0?c.slice(0,sp):c;
  return {name:id.split(/[-_]/).filter(Boolean).map(function(w){return w.charAt(0).toUpperCase()+w.slice(1);}).join(' '),ver:sp>0?c.slice(sp+1):''};}
function chip(k,label,v){return '<span class="ach '+k+'"><span class="k">'+label+'</span><span class="v">'+esc(v)+'</span></span>';}
function headHTML(){var q=String(D.request||''),long=q.length>150||q.split('\n').length>2,a=agentName();
  return '<div class="prompt'+(promptAll?' all':'')+'"><div class="lbl">Prompt'+(D.model&&D.model.requestExact===false?' <span class="pn2">as passed on by '+esc(agt())+'</span>':'')+'</div><div class="ptxt">'+esc(q)+'</div>'
    +(long?'<button class="pm" onclick="promptAll=!promptAll;draw(window.__T);return false;">'+(promptAll?'show less &#9652;':'show all &#9662;')+'</button>':'')+'</div>'
    +agentDetails(a)
    +(M.dropped>0?'<span class="tag" style="color:var(--bad);margin-left:0">'+M.dropped+' EVENTS NOT RECORDED</span>':'')+'</div>';}
// 1 Dec 11:03 (Ayan): the agent's facts (agent, model, skill, effort) in a section of their own, "Agent details", folded
// by default; folded, its header still says them in one line.
function agentDetails(a){var v=[a.name?a.name+(a.ver?' '+a.ver:''):'',D.agent.model||'',D.agent.skill||'',D.agent.effort?'effort '+D.agent.effort:''].filter(function(x){return x;});
  if(!v.length)return '';
  return '<section class="part agsec'+(agFolded?' folded':'')+'" id="ag" title="'+esc(Agt())+' reported these itself; '+(isIJ()?'the recorder':ideName())+' cannot verify them"><div class="phd" onclick="agFolded=!agFolded;draw(window.__T)"><span class="fold">&#9662;</span><b>'+esc(AgD())+' details</b><span class="secsub">as '+esc(agt())+' reported them</span>'+(agFolded?'<span class="p1sum">'+esc(v.join(' · '))+'</span>':'')+'</div>'
    +'<div class="ainfo"><div class="arow">'+(a.name?chip('an','Agent',a.name+(a.ver?' '+a.ver:'')):'')+(D.agent.model?chip('md','Model',D.agent.model):'')+(D.agent.skill?chip('sk','Skill',D.agent.skill):'')+(D.agent.effort?chip('ef','Effort',D.agent.effort):'')+'</div></div></section>';}
function setTab(t){rightTab=t;draw(window.__T||0);return false;}
var RPL={on:false,i:-1,timer:null,scope:'all',speed:1400},hlKey=null,lastRowKey=null,animOn=true;
function blockOf(k){var S=D.steps,s=S[k];if(!s)return null;
  if(s.kind==='CLEANUP')return 'fin';
  var pi=-1;for(var j=0;j<=k;j++){if(S[j].kind==='STOP'&&S[j].cls)pi++;}
  if(s.kind==='STOP')return s.cls?'p'+pi:(pi>=0?null:null);
  if(pi<0)return 'prep';return 'p'+pi;}
function rowClick(key,si){var b=si<0?null:blockOf(si);hlKey=b;openD(key);var e=b&&document.getElementById(b);if(e)e.scrollIntoView({block:'nearest',behavior:'smooth'});return false;}
function stageHTML(){return hostText(stageHTML0());}
function stageHTML0(){return '<div class="stage'+(msgDots?' dots':'')+'" id="stage"><svg class="wire" id="wire" aria-hidden="true"></svg>'
 +'<div class="lane a"><div class="lh">Agent</div><div class="nd" id="n-agent"><div class="nt">MCP client</div><div class="nv">'+esc(D.agent.client)+'</div><div class="nm">Model: '+esc(D.agent.model)+' <span class="fa">from the agent</span></div><div class="ns" id="st-agent"></div></div></div>'
 +'<div></div><div class="lane b"><div class="lh">Agentic Debugger for Eclipse</div>'
 +'<div class="nd" id="n-mcp"><div class="nt">MCP server</div><div class="nv">stdio &#183; JSON-RPC</div><div class="ns" id="st-mcp"></div></div>'
 +'<div class="nd" id="n-plugin"><div class="nt">Eclipse plugin</div><div class="nv">Bridge &#183; JDT debugger</div><div class="ns" id="st-plugin"></div></div>'
 +'<div class="nd" id="n-vm"><div class="nt">Target VM</div><div class="nv">'+esc(D.title)+'</div><div class="ns" id="st-vm"></div></div></div>'
 +'<div class="pk" id="pk"></div></div>'
 +'<div class="mstrip idle" id="mstrip">No message on the wire</div>'
 +'<div class="mflg"><span>Colour = sender:</span><span><i style="background:var(--agent)"></i>MCP client</span><span><i style="background:var(--accent)"></i>MCP server</span><span><i style="background:var(--ok)"></i>Eclipse plugin</span><span><i style="background:var(--warn)"></i>Target VM</span>'
 +'<label title="Show a dot on the wire and the message text under the diagram, so the boxes stay readable"><input type="checkbox" id="mdots"'+(msgDots?' checked':'')+' onchange="setDots(this.checked)"> Messages as dots</label></div>';}
// Messages as dots (30 Nov, off by default): a dot travels on the wire and the text is in a strip under the diagram,
// so the moving message never covers the boxes.
var msgDots=false;
function setDots(on){msgDots=!!on;var b=document.getElementById('mdots');if(b)b.checked=msgDots;mfKey=null;draw(window.__T);return false;}
function strip(h){var e=document.getElementById('mstrip');if(!e)return;
  if(!h){e.className='mstrip idle';e.style.removeProperty('--s');e.innerHTML='No message on the wire';return;}
  e.className='mstrip';e.style.setProperty('--s',SCOL[h[0]]);
  e.innerHTML='<span class="k">'+h[2]+' &#183; '+LINK[h[0]+'>'+h[1]]+'</span><span class="hf">'+HOPN[h[0]]+'</span>&#8594;<span class="ht" style="--s2:'+SCOL[h[1]]+'">'+HOPN[h[1]]+'</span><span class="m">'+esc(h[3][0])+(h[3][1]?' <i>'+esc(h[3][1])+'</i>':'')+'</span>';}
function ns(id,t,cls,el){var e=document.getElementById('st-'+id);if(e)e.innerHTML='<i class="'+(cls||'')+'"></i><span class="tx">'+esc(t).replace(/([._])/g,'$1<wbr>')+'</span><span class="el">'+(el||'')+'</span>';}
function rectOf(id,b){var r=document.getElementById('n-'+id).getBoundingClientRect();return {l:r.left-b.left,t:r.top-b.top,r:r.right-b.left,b:r.bottom-b.top,cx:(r.left+r.right)/2-b.left,cy:(r.top+r.bottom)/2-b.top};}
function edgePt(a,o){var dx=o.cx-a.cx,dy=o.cy-a.cy;if(Math.abs(dx)>Math.abs(dy)*1.2)return {x:dx>0?a.r:a.l,y:Math.max(a.t+8,Math.min(a.b-8,a.cy+dy*0.25))};return {x:Math.max(a.l+8,Math.min(a.r-8,a.cx+dx*0.25)),y:dy>0?a.b:a.t};}
// ---------- the message on the wire (30 Nov): one hop at a time, each with its own text, in the colour of the box
// that sends it. The bridge command and whether the program's JVM was used come from the step's technical lines
// ("Bridge: ...", "TargetVM: used", written by the MCP server from what it actually sent and what Eclipse said).
// Reports without those lines (before activity-app-23) show the tool name and today's guess for the VM hop.
var LINK={'agent>mcp':'JSON-RPC','mcp>agent':'JSON-RPC','mcp>plugin':'Bridge','plugin>mcp':'Bridge','plugin>vm':'JDT debugger','vm>plugin':'JDT event'};
var SCOL={agent:'var(--agent)',mcp:'var(--accent)',plugin:'var(--ok)',vm:'var(--warn)'},HOPN={agent:'client',mcp:'server',plugin:'plugin',vm:'VM'};
function isLaunchTool(t){return /^(start_debug_session|start_java_application|start_junit_test|restart_debug_session)$/.test(t);}
function usesVm(s,t){if(!s)return false;var a=s.args||{};if(a.TargetVM)return a.TargetVM==='used';if(a.Bridge)return false;
  return s.kind==='LAUNCH'||/wait_for_stop|control_debug_session|start_java_application|finish_debug|expand_frame_variable|get_frame_variables|get_stack_frames|evaluate_expression/.test(t);}
function vmAsk(t,s){var a=(s&&s.args)||{};
  if(isLaunchTool(t))return ['launch in debug mode',''];
  if(t==='wait_for_stop')return ['wait for a breakpoint',''];
  if(t==='control_debug_session'){var x=String(a.action||'').toLowerCase().replace(/_/g,' ');return [!x||x==='resume'?'resume the thread':x,a.threadIndex!=null&&a.threadIndex!==''?'thread '+a.threadIndex:''];}
  if(t==='expand_frame_variable')return ['read variable',a.path||''];
  if(t==='get_frame_variables')return ['read variables',''];
  if(t==='evaluate_expression')return ['evaluate',a.expression||''];
  if(t==='get_stack_frames')return ['read the call stack',''];
  if(t==='get_debug_threads')return ['list threads',''];
  if(t==='finish_debug_investigation')return ['end the program',''];
  return [t,''];}
function vmBack(t,s){var a=(s&&s.args)||{};
  if(t==='control_debug_session')return ['done',''];
  if(t==='expand_frame_variable')return ['values',a.path||''];
  if(t==='get_frame_variables')return ['values',''];
  if(t==='evaluate_expression')return ['value',''];
  if(t==='finish_debug_investigation')return ['ended',''];
  return ['done',''];}
function titleSplit(title){var t=String(title||''),i=t.indexOf(': ');return i>0?[t.slice(0,i),t.slice(i+2)]:[t,''];}
function hopsFor(r){var s=r.si>=0?D.steps[r.si]:null,t=r.m,H=[],a=(s&&s.args)||{},vm=usesVm(s,t);
  if(r.k==='req'){H.push(['agent','mcp','request',['tools/call '+t,'']]);H.push(['mcp','plugin','request',[a.Bridge?a.Bridge.split(',')[0].trim():t,'']]);
    if(vm)H.push(['plugin','vm','request',vmAsk(t,s)]);}
  else if(r.k==='evt'){if(/Breakpoint/.test(t))H.push(['vm','plugin','event',['breakpoint hit',s&&s.cls?s.cls+':'+s.line:'']]);
    else if(/launched/.test(t))H.push(['vm','plugin','event',['started',D.title]]);
    else if(/Cleanup/.test(t)&&D.cleanup.some(function(c){return /^JVM ended: true/.test(c);}))H.push(['plugin','vm','request',['terminate',D.title]]);}
  else if(r.k==='res'){if(vm&&t!=='wait_for_stop'&&!(s&&s.kind==='LAUNCH')&&!isLaunchTool(t))H.push(['vm','plugin','answer',vmBack(t,s)]);
    H.push(['plugin','mcp','answer',[s&&s.status==='FAILED'?'FAILED':'OK','']]);var sp=titleSplit(s?s.title:t);H.push(['mcp','agent','answer',['result: '+sp[0],sp[1]]]);}
  else if(r.k==='nr')H.push(['mcp','agent','answer',['no result','']]);
  return H;}
function hopLines(r){var H=hopsFor(r);if(!H.length)return '';
  return '<div class="hps">'+H.map(function(x){return '<div class="hp"><span class="hf" style="--s:'+SCOL[x[0]]+'">'+HOPN[x[0]]+'</span><span class="ha">&#8594;</span><span class="ht" style="--s:'+SCOL[x[1]]+'">'+HOPN[x[1]]+'</span><span class="hm" title="'+esc(x[3][0]+(x[3][1]?' ('+x[3][1]+')':''))+'">'+esc(x[3][0])+(x[3][1]?' <i>'+esc(x[3][1])+'</i>':'')+'</span></div>';}).join('')+'</div>';}
var mfKey=null,mfTimer=null;
function updStage(st,R){var stg=document.getElementById('stage');if(!stg)return;stg.classList.toggle('dots',msgDots);var _p1=document.querySelector('#ad .p1l');if(_p1)_p1.classList.toggle('dotsmode',msgDots);var vn=document.querySelector('#n-vm .nv');if(vn&&vn.textContent!==D.title)vn.textContent=D.title;var P=parts(st);
  var cls=function(id,c){var n=document.getElementById('n-'+id);n.classList.remove('busy','wait');if(c)n.classList.add(c);},done=st.fin&&!RPL.on,on=st.cur&&!done;
  cls('agent',done?null:on?'wait':st.seen.length?'busy':null);   // the agent glows while it thinks and waits while its call is out
  cls('mcp',on?'busy':null);cls('plugin',on?(st.cur.kind==='STOP'?'wait':'busy'):null);cls('vm',P.vm[1]==='busy'?'busy':null);
  if(st.program==='paused'&&!st.fin)document.getElementById('n-vm').classList.add('busy','susp');else document.getElementById('n-vm').classList.remove('susp');
  // a short status beside each title; the tool itself is on the moving message and in All tool calls
  ns('agent',done?'Finished':on?'Waiting':st.seen.length?'Thinking':'Starting','',on?dur(st.T-st.cur.start):'');
  ns('mcp',on?'Forwarding':'Ready');ns('plugin',on?(st.cur.kind==='STOP'?'Waiting':'Processing'):'Ready','',on&&st.cur.kind==='STOP'?dur(st.T-st.cur.start):'');
  var ps=document.getElementById('st-plugin');if(ps)ps.title=on&&st.cur.kind==='STOP'?'Waiting for the program to stop at a breakpoint':'';
  ns('vm',P.vm[1]==='busy'?'Starting':st.program==='paused'?'Suspended':st.program==='running'?'Running':st.program==='ended'?'Terminated':'Not running',
    st.program==='paused'?'sus':st.program==='running'?'run':st.program==='ended'?'term':'');
  var vs=document.getElementById('st-vm');if(vs)vs.title=P.vm[0];
  var r=R.length?R[R.length-1]:null,w=document.getElementById('wire'),pk=document.getElementById('pk'),b=stg.getBoundingClientRect();
  w.setAttribute('viewBox','0 0 '+b.width+' '+b.height);
  var H=r&&!done&&(r.k!=='res'||st.T-r.at<4000||RPL.on)&&!(r.k==='req'&&!st.cur&&!RPL.on)?hopsFor(r):[];
  if(!H.length){w.innerHTML='';pk.style.opacity=0;mfKey=null;clearTimeout(mfTimer);strip(null);return;}
  var key=r.k+r.at+'/'+r.si+(msgDots?'d':'p');if(key===mfKey)return;mfKey=key;clearTimeout(mfTimer);
  var dt=RPL.on?Math.max(380,Math.min(700,RPL.speed/(H.length+.4))):650,i=animOn?0:H.length-1;
  (function hop(){if(mfKey!==key)return;var h=H[i],A=rectOf(h[0],b),Z=rectOf(h[1],b),p1=edgePt(A,Z),p2=edgePt(Z,A),col=SCOL[h[0]];
    w.innerHTML='<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10Z" style="fill:'+col+'"/></marker></defs><line class="flow" x1="'+p1.x+'" y1="'+p1.y+'" x2="'+p2.x+'" y2="'+p2.y+'" style="stroke:'+col+'" stroke-width="3" marker-end="url(#ah)"/>';
    pk.innerHTML='<span class="hop">'+h[2]+' &#183; '+LINK[h[0]+'>'+h[1]]+'</span><span class="m">'+esc(h[3][0])+'</span>'+(h[3][1]?'<span class="d">('+esc(h[3][1])+')</span>':'');
    pk.style.background=col;pk.style.opacity=1;strip(h);
    var put=function(p,an){pk.style.transition=an?'transform '+(dt*0.8/1000)+'s ease-in-out':'none';pk.style.transform='translate('+(p.x-pk.offsetWidth/2)+'px,'+(p.y-pk.offsetHeight/2)+'px)';};
    if(!animOn){put(p2,false);return;}
    put(p1,false);void pk.offsetWidth;put(p2,true);
    mfTimer=setTimeout(function(){var n=document.getElementById('n-'+h[1]);if(n){n.classList.remove('hit');void n.offsetWidth;n.classList.add('hit');}i++;if(i<H.length)hop();},dt);})();
}
function rplRows(){var R=rows(state(D.finish+10));if(RPL.scope==='pauses')R=R.filter(function(r){return r.k==='evt';});return R;}
function rplShow(i){var R=rplRows();if(!R.length)return;RPL.i=Math.max(0,Math.min(R.length-1,i));RPL.on=true;var r=R[RPL.i];hlKey=blockOf(r.si);window.__T=r.at+1;draw(r.at+1);
  var e=hlKey&&document.getElementById(hlKey);if(e)e.scrollIntoView({block:'nearest',behavior:'smooth'});}
function rplStop(){if(RPL.timer){clearInterval(RPL.timer);RPL.timer=null;}}
function rplPlay(){if(RPL.timer){rplStop();draw(window.__T);return false;}if(!RPL.on||RPL.i>=rplRows().length-1)RPL.i=-1;rplShow(RPL.i+1);
  RPL.timer=setInterval(function(){if(RPL.i>=rplRows().length-1){rplStop();draw(window.__T);return;}rplShow(RPL.i+1);},RPL.speed);draw(window.__T);return false;}
function rplExit(){rplStop();RPL.on=false;RPL.i=-1;hlKey=null;lastRowKey=null;var t=nowT();window.__T=t;draw(t);return false;}
function scrubBar(st){var e=document.getElementById('scrub');if(!e)return;if(!st.fin&&!RPL.on){e.innerHTML='';return;}
  var R=rplRows(),N=R.length,i=RPL.on?RPL.i:N-1,r=R[i]||{};
  var ticks=R.map(function(x,k){return x.k==='evt'&&/Breakpoint/.test(x.m)?'<i style="left:'+(N>1?k/(N-1)*100:0)+'%" title="'+esc(x.m)+'"></i>':'';}).join('');
  var inp=e.querySelector('input');if(inp&&+inp.max===N-1){if(document.activeElement!==inp)inp.value=i;e.querySelector('.sbv').innerHTML=clk10(r.at||0)+' &#183; '+esc((r.kl==='Debugger event'?'':r.kl+' ')+(r.m||''));return;}
  e.innerHTML='<div class="sb"><span class="sbl">Drag to any moment</span><div class="sbt"><input type="range" min="0" max="'+(N-1)+'" value="'+i+'" oninput="rplStop();rplShow(+this.value)"><div class="tk">'+ticks+'</div></div><span class="sbv">'+clk10(r.at||0)+' &#183; '+esc((r.kl==='Debugger event'?'':r.kl+' ')+(r.m||''))+'</span></div>';
}
function p1Controls(st){if(!st.fin&&!RPL.on)return '<div class="ctl"><label><input type="checkbox" '+(animOn?'checked':'')+' onchange="animOn=this.checked;document.body.classList.toggle(\'still\',!animOn)"> Animation</label></div>';
  var N=rplRows().length;
  return '<div class="ctl"><button onclick="rplStop();rplShow(RPL.i-1);return false;"'+(RPL.i<=0?' disabled':'')+'>Previous</button><button class="p" onclick="return rplPlay()">'+(RPL.timer?'Pause':'Play')+'</button><button onclick="rplStop();rplShow(RPL.i+1);return false;"'+(RPL.i>=N-1?' disabled':'')+'>Next</button><button onclick="rplStop();rplShow(0);return false;">Restart</button>'
   +'<select title="Which call-log rows Previous, Play and Next step through; the call log itself always lists everything" onchange="RPL.scope=this.value;rplStop();rplShow(0)"><option value="all"'+(RPL.scope==='all'?' selected':'')+' title="Which call-log rows Previous, Play and Next step through">Replay all calls</option><option value="pauses"'+(RPL.scope==='pauses'?' selected':'')+'>Replay debugger events only</option></select>'
   +'<select onchange="RPL.speed=+this.value;if(RPL.timer){rplStop();rplPlay();}"><option value="2600"'+(RPL.speed===2600?' selected':'')+'>0.5&#215;</option><option value="1400"'+(RPL.speed===1400?' selected':'')+'>1&#215;</option><option value="700"'+(RPL.speed===700?' selected':'')+'>2&#215;</option><option value="350"'+(RPL.speed===350?' selected':'')+'>4&#215;</option><option value="175"'+(RPL.speed===175?' selected':'')+'>8&#215;</option></select>'
   +'<label><input type="checkbox" '+(animOn?'checked':'')+' onchange="animOn=this.checked;document.body.classList.toggle(\'still\',!animOn)"> Animation</label><span class="sp"></span>'
   +(RPL.on?'<button onclick="return rplExit()">Exit replay</button>':'')+'<span class="cnt2">'+(RPL.on?(RPL.i+1)+' of '+N:N+' entries')+'</span></div>';}
function draw(T){
  window.__T=T;
  if(!D){document.getElementById('top').innerHTML='<div class="nowbar now work" style="--kc:'+(clearedId?CHIPC.READY:'#64748b')+'"><span class="chip">'+(clearedId?'READY':'WAITING')+'</span><span class="what">'+(clearedId?'Ready for the next investigation':'No active investigation')+'</span><span class="tools"><span id="toast"></span>'+(clearedId?'<button onclick="return showLast()" title="Show the investigation that was cleared">Show the last one again</button>':'')+'<button onclick="return theme()">'+(document.body.classList.contains('light')?'Dark':'Light')+'</button></span></div>';var a0=document.getElementById('app');if(a0)a0.innerHTML='';return;}
  var _t=performance.now();document.documentElement.style.setProperty('--ph16',(-(_t%1600))+'ms');document.documentElement.style.setProperty('--ph30',(-(_t%3000))+'ms');
  var open={};document.querySelectorAll('details[data-k]').forEach(function(d){open[d.getAttribute('data-k')]=d.open;});
  var _ls=document.getElementById('logsc'),_lt=_ls?_ls.scrollTop:0,_lf=_ls?_ls.scrollTop+_ls.clientHeight>=_ls.scrollHeight-30:true;
  var st=state(T),n=nowLine(st);
  var tp=document.getElementById('top');if(!document.getElementById('nowh')){tp.innerHTML='<div id="nowh"></div><div id="scrub"></div>';}
  document.getElementById('nowh').innerHTML='<div class="nowbar now '+n.c+(n.what?'':' bare')+'"'+(CHIPC[n.chip]?' style="--kc:'+CHIPC[n.chip]+'"':'')+'><span class="chip'+(n.live?' live':'')+'">'+(n.c!=='done'?'<span class="ldot" style="--d:var(--onc)"></span>':'')+(RPL.on?'REPLAY &#183; ':'')+(n.label?esc(n.label):n.chip)+'</span><span class="what" title="'+esc(n.what+' '+n.why)+'">'+esc(n.what)+(n.why?' <span class="why2">&#183; '+esc(n.why)+'</span>':'')+'</span><span class="tm">'+clk(Math.max(0,T))+'</span>'
    +'<span class="tools">'+(st.fin||RPL.on||!M.live||isIJ()?'':'<button class="term" onclick="return stopInv()" title="Stops the program of '+esc(agt())+', removes its breakpoints and ends the investigation. Your own breakpoints and launches are left alone.">&#9632; '+stopLabel()+'</button>')+'<span id="toast"></span>'+p1Controls(st)+(M.live&&D.finish!=null?(M.hasReport?'<button onclick="return adCall(\'openReport\')" title="Open the HTML report of this investigation">Open report</button>':'')+'<button onclick="return clearView()" title="Empty this view until the next investigation starts; the report and the history are not affected">Clear</button>':'')+(M.live?'<label><input type="checkbox" '+(follow?'checked':'')+' onchange="follow=this.checked"> Follow</label>':'')+'<button onclick="return theme()">'+(document.body.classList.contains('light')?'Dark':'Light')+'</button></span></div>';
  var c=card(st),app=document.getElementById('app');
  if(!document.getElementById('hd')){app.innerHTML='<div class="cl2"><div class="lcol"><div id="hd"></div><section class="part" id="dbg"><div class="phd" title="Click to fold or open. Click a step for its details; its N calls button shows or hides its calls" onclick="tlFolded=!tlFolded;draw(window.__T)"><span class="fold">&#9662;</span><b>Timeline</b><span class="secsub">what '+esc(agt())+' asked and what the program did, step by step</span><span class="secsub tln" id="tln"></span><span class="tog" id="tlm"></span></div><div id="p2b"></div></section></div><div class="rcol"><div id="cc"></div><section class="part" id="rs"><div class="phd" id="rsh" onclick="rsFolded=!rsFolded;draw(window.__T)"></div><div id="seqbox"></div></section><section class="part" id="ad"><div class="phd" onclick="p1Folded=!p1Folded;draw(window.__T)"><span class="fold">&#9662;</span><b>Agent and debugger</b><span class="secsub">click to fold</span><span id="p1sum" class="p1sum"></span></div><div class="p1b"><div class="p1l">'+stageHTML()+'</div><div class="p1r"><div class="rh" title="Click to fold or open" onclick="lgFolded=!lgFolded;draw(window.__T)"><span class="fold">&#9662;</span><b>Call log</b><span id="p1n" class="n"></span><button id="lgx" class="tcx" onclick="event.stopPropagation();lgAll=!lgAll;draw(window.__T);return false;"></button></div><div id="p1log"></div></div></div></section></div></div>';}
  document.getElementById('hd').innerHTML=headHTML();
  // 1 Dec 11:07 (Ayan): left = prompt, Agent details, Timeline; right = the Conclusion on top once it is there
  document.getElementById('cc').innerHTML=c.fin||'';
  // part 1
  var lg=calllog(st,c.det),R=rows(st);
  document.getElementById('ad').classList.toggle('folded',p1Folded);
  var P=parts(st);document.getElementById('p1sum').textContent=p1Folded?('Agent: '+P.agent[0]+' · Plugin: '+P.plugin[0]+' · VM: '+P.vm[0]+(R.length?' · last: '+R[R.length-1].kl+' '+R[R.length-1].m:'')):'';
  document.getElementById('p1log').innerHTML=lg.h.replace(/onclick="openD\('(r[a-z]+\d+)'\)"/g,function(m,k){var r=R.filter(function(x){return 'r'+x.k+Math.round(x.at)===k;})[0];return 'onclick="return rowClick(\''+k+'\','+(r?r.si:-1)+')"';});
  document.getElementById('p1n').textContent=R.length+' entries';
  // part 2
  var tog='<span class="tog"><button class="'+(pathMode==='pauses'?'on':'')+'" onclick="event.stopPropagation();return setMode(\'pauses\')">Pauses</button><button class="'+(pathMode==='call'?'on':'')+'" onclick="event.stopPropagation();return setMode(\'call\')">Call path</button></span>';
  document.getElementById('rs').classList.toggle('folded',rsFolded);
  document.getElementById('rsh').innerHTML='<span class="fold">&#9662;</span><b>Runtime sequence</b><span class="secsub">'+(pathMode==='call'?'how the program got to each pause':'where the program paused, in order')+' &#183; click a box</span>'+(rsFolded?'':tog);
  document.getElementById('dbg').classList.toggle('folded',tlFolded);var _p1r=document.querySelector('#ad .p1r');if(_p1r)_p1r.classList.toggle('lgfold',lgFolded);
  document.getElementById('tln').textContent=st.seen.length?st.seen.length+' call'+(st.seen.length>1?'s':''):'';
  document.getElementById('tlm').innerHTML='<button class="'+(tlMode==='step'?'on':'')+'" onclick="event.stopPropagation();return setTl(\'step\')" title="The calls inside the step they were made in">By step</button><button class="'+(tlMode==='all'?'on':'')+'" onclick="event.stopPropagation();return setTl(\'all\')" title="All calls in one list, in order">All calls</button>';
  document.getElementById('p2b').innerHTML='<div class="flowcol" id="tcb">'+(tlMode==='all'?calls(st):timeline(st,c))+'</div>';scrubBar(st);
  document.getElementById('seqbox').innerHTML='<div class="mapcol">'+(pathMode==='call'?callMap(st):map(st))+'</div>';
  document.querySelectorAll('details[data-k]').forEach(function(d){var k=d.getAttribute('data-k');if(open[k])d.open=true;});
  var _nl=document.getElementById('logsc');if(_nl){if(RPL.on){var cr=_nl.querySelector('li.cur');if(cr)_nl.scrollTop=cr.offsetTop-_nl.clientHeight/2;}else _nl.scrollTop=(follow&&_lf)?_nl.scrollHeight:_lt;}
  if(hlKey){var hb=document.getElementById(hlKey);if(hb)hb.classList.add('hl');}
  document.documentElement.style.setProperty('--toph',(document.getElementById('top').offsetHeight+6)+'px');
  window.__det=c.det;sheet();
  document.querySelectorAll('.blk').forEach(function(b){b.classList.toggle('open',b.id===openId);});
  var _pl=document.querySelector('#ad .p1l');if(_pl)document.documentElement.style.setProperty('--diagh',Math.max(220,_pl.offsetHeight)+'px');
  updStage(st,R);
  if(M.live&&follow&&!RPL.on&&c.key!==lastKey&&window.innerWidth>=760){
    if(c.key==='fin'&&lastKey===null)window.scrollTo(0,0);   // opened on a finished investigation: start at the top
    else{var fe=document.getElementById(c.key);if(fe)fe.scrollIntoView({block:c.key==='fin'?'start':'nearest',behavior:'smooth'});}}
  lastKey=c.key;
  tlFollow(c);
  bstamp();
  tcFit();lgFit();avBar();
}
// OPEN-100 (Ayan 2 Dec 21:23, taken up again 3 Dec 18:45): in Tabs, on the Timeline tab, the live view follows the
// Timeline: each time it grows (a new step, or the current step changes) it scrolls to the Timeline's end, at any window
// width (the One page follow above needs 760 px). Only while Follow is ticked; a scroll up by the user stays until the
// next step. tlLog keeps the last decisions, so a UI test can read in Eclipse's own browser what happened (in Chrome it
// followed, in Eclipse it did not, 2 Dec).
var tlKey='',tlLog=[];
function tlFollow(c){var k=(M&&M.steps?M.steps.length:0)+'|'+c.key;if(k===tlKey)return;tlKey=k;
  var why=!M||!M.live?'not live':!follow?'Follow off':RPL.on?'replay':!avOn?'One page':avTab!=='tl'?'tab '+avTab:'';
  var b=document.getElementById('p2b'),last=b&&b.lastElementChild,y0=window.pageYOffset,r=last?last.getBoundingClientRect():null;
  if(!why&&!r)why='no Timeline';
  if(!why&&(r.bottom>window.innerHeight-8||r.bottom<0))window.scrollTo(0,Math.max(0,y0+r.bottom-window.innerHeight+16));
  tlLog.push(k+' '+(why||'bottom='+Math.round(r.bottom)+' h='+window.innerHeight+' y='+Math.round(y0)+'>'+Math.round(window.pageYOffset)));
  if(tlLog.length>12)tlLog.shift();}
// OPEN-95 (Ayan 2 Dec): one quiet line under the page naming the plugin and MCP server builds. Eclipse's own fact, so
// not in Agent details (what the agent reported about itself). No line when the model has none (older pages).
function bstamp(){var app=document.getElementById('app'),b=document.getElementById('bst');
  if(!M||!M.builds){if(b)b.parentNode.removeChild(b);return;}
  if(!b){b=document.createElement('div');b.id='bst';app.parentNode.insertBefore(b,app.nextSibling);}
  if(b.textContent!==M.builds)b.textContent=M.builds;}
// 1 Dec 10:58 (Ayan: no small scroll bars): the diagram is no longer sized to the window; it takes the height it needs.
function fitAd(){var e=document.getElementById('ad');if(!e)return;if(true){e.style.maxHeight='';e.style.height='';return;}
  var top=Math.max(e.getBoundingClientRect().top,document.getElementById('top').getBoundingClientRect().bottom+4);var h=Math.max(260,window.innerHeight-top-8);e.style.height=h+'px';e.style.maxHeight=h+'px';}
window.addEventListener('scroll',fitAd);
window.addEventListener('resize',function(){lastRowKey=null;if(window.__T!==undefined)draw(window.__T);
  if(D&&D.finish!=null&&!userScrolled&&lastKey==='fin')window.scrollTo(0,0);});
var userScrolled=false;['wheel','keydown','touchmove','mousedown'].forEach(function(ev){window.addEventListener(ev,function(e){if(ev!=='mousedown'||e.clientX>=document.documentElement.clientWidth)userScrolled=true;},{passive:true});});
var openId=null;
function openD(id){openId=openId===id?null:id;sheet();if(window.__T!==undefined)draw(window.__T);document.querySelectorAll('.blk').forEach(function(b){b.classList.toggle('open',b.id===openId);});return false;}
var popArea='flow';
document.addEventListener('click',function(e){var a=e.target.closest('[onclick*="openD("],[onclick*="rowClick("]');if(a)popArea=a.closest('.mapcol')?'map':'flow';},true);
document.addEventListener('click',function(e){if(!openId)return;if(e.target.closest('#pop')||e.target.closest('[onclick*="openD("],[onclick*="rowClick("]')||e.target.closest('.rpbar'))return;openD(null);});
function anchorEl(){if(!openId)return null;
  if(popArea==='map'){var m=document.querySelector('.mapcol [data-o="'+openId+'"],#p1log [data-o="'+openId+'"]');if(m)return m;}
  return document.getElementById(openId)||document.querySelector('[data-o="'+openId+'"]');}
function sheet(){var e=document.getElementById('pop'),d=openId&&window.__det&&window.__det[openId];
  if(!d){e.classList.remove('on');e.innerHTML='';return;}
  var o={};e.querySelectorAll('details[data-k]').forEach(function(x){o[x.getAttribute('data-k')]=x.open;});var sc=e.querySelector('.pb')?e.querySelector('.pb').scrollTop:0;
  e.innerHTML='<div class="ph" title="Drag to move · double-click to put it back next to the item"><span class="grip">&#10303;</span><b>'+d.t+'</b>'+(PU.x!==null||PU.w?'<button class="x" onclick="popReset();return false;" title="Put it back next to the item, at its normal size">&#8634;</button>':'')+'<button class="x" onclick="openD(null)" title="Close (Esc)">&#10005;</button></div><div class="pb">'+d.h+'</div><div class="rz" title="Drag to resize"></div>';e.classList.add('on');
  e.querySelectorAll('details[data-k]').forEach(function(x){if(o[x.getAttribute('data-k')])x.open=true;});e.querySelector('.pb').scrollTop=sc;
  place();}
var PU={x:null,y:null,w:null,h:null};
function place(){var e=document.getElementById('pop');if(!e.classList.contains('on'))return;
  var vw=window.innerWidth,vh=window.innerHeight,top0=document.getElementById('top').getBoundingClientRect().bottom+8;
  var w=PU.w||Math.min(600,vw-24);e.style.width=Math.min(w,vw-16)+'px';
  if(PU.h){e.style.height=Math.min(PU.h,vh-16)+'px';e.style.maxHeight='none';}else{e.style.height='';e.style.maxHeight='';}
  if(PU.x!==null){e.dataset.side='none';var ww=e.offsetWidth,hh=e.offsetHeight;e.style.left=Math.max(4,Math.min(PU.x,vw-ww-4))+'px';e.style.top=Math.max(4,Math.min(PU.y,vh-hh-4))+'px';return;}
  var h=e.offsetHeight,a=anchorEl(),x,y;
  if(a){var r=a.getBoundingClientRect();
    if(r.right+14+w<=vw-8){x=r.right+14;e.dataset.side='left';}
    else if(r.left-14-w>=8){x=r.left-14-w;e.dataset.side='right';}
    else{x=Math.max(8,Math.min(vw-w-8,r.left));e.dataset.side='top';}
    y=e.dataset.side==='top'?r.bottom+8:r.top-16;
    if(e.dataset.side==='top'&&y+h>vh-8)y=Math.max(top0,r.top-h-8);
    y=Math.max(top0,Math.min(y,vh-h-8));
    var ay=Math.max(14,Math.min(h-14,r.top+r.height/2-y));e.style.setProperty('--ay',ay+'px');
    var ax=Math.max(14,Math.min(w-14,r.left+20-x));e.style.setProperty('--ax',ax+'px');}
  else{x=vw-w-12;y=top0;e.dataset.side='none';}
  e.style.left=x+'px';e.style.top=y+'px';}
function popReset(){PU={x:null,y:null,w:null,h:null};sheet();}
(function(){var drag=null,size=null,lastDown=0;
  document.addEventListener('mousedown',function(ev){var e=document.getElementById('pop');if(!e.classList.contains('on'))return;
    if(ev.target.closest('#pop .rz')){var r=e.getBoundingClientRect();size={x:ev.clientX,y:ev.clientY,w:r.width,h:r.height};if(PU.x===null){PU.x=r.left;PU.y=r.top;}ev.preventDefault();return;}
    var ph=ev.target.closest('#pop .ph');if(!ph||ev.target.closest('button'))return;
    var now=Date.now();if(now-lastDown<400){lastDown=0;popReset();ev.preventDefault();return;}lastDown=now;
    var r2=e.getBoundingClientRect();drag={dx:ev.clientX-r2.left,dy:ev.clientY-r2.top,moved:false};ev.preventDefault();});
  document.addEventListener('mousemove',function(ev){var e=document.getElementById('pop');
    if(size){PU.w=Math.max(300,Math.round(size.w+ev.clientX-size.x));PU.h=Math.max(140,Math.round(size.h+ev.clientY-size.y));
      e.style.width=PU.w+'px';e.style.height=PU.h+'px';e.style.maxHeight='none';return;}
    if(!drag)return;drag.moved=true;e.classList.add('dragging');PU.x=ev.clientX-drag.dx;PU.y=ev.clientY-drag.dy;e.dataset.side='none';e.style.left=PU.x+'px';e.style.top=PU.y+'px';});
  document.addEventListener('mouseup',function(){var e=document.getElementById('pop');
    if(size){size=null;sheet();return;}
    if(!drag)return;var m=drag.moved;drag=null;e.classList.remove('dragging');if(m)sheet();});
})();
window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
document.addEventListener('keydown',function(ev){if(ev.key==='Escape'&&openId)openD(null);});
var RP={timer:null,scope:'pauses',speed:2500,key:null};
function rpKeys(){var d=window.__det||{};if(RP.scope==='pauses')return Object.keys(d).filter(function(k){return k==='prep'||/^p\d+$/.test(k)||k==='fin';});
  return Object.keys(d).filter(function(k){return /^s\d+$/.test(k);}).sort(function(a,b){return a.slice(1)-b.slice(1);});}
function rpGo(dlt){var k=rpKeys(),i=k.indexOf(openId);i=i<0?(dlt>0?0:k.length-1):Math.max(0,Math.min(k.length-1,i+dlt));RP.key=k[i];openId=k[i];draw(window.__T||0);
  var el=document.getElementById(k[i]);if(el)el.scrollIntoView({block:'nearest',behavior:'smooth'});return false;}
function rpStop(){if(RP.timer){clearInterval(RP.timer);RP.timer=null;}RP.key=null;}
function rpPlay(){if(RP.timer){rpStop();draw(window.__T||0);return false;}openId=null;rpGo(1);RP.timer=setInterval(function(){var k=rpKeys();if(k.indexOf(openId)>=k.length-1){rpStop();draw(window.__T||0);return;}rpGo(1);},RP.speed);draw(window.__T||0);return false;}
function replayBar(){var k=rpKeys(),i=k.indexOf(openId);
  return '<div class="rpbar"><button onclick="rpStop();return rpGo(-1)">&#8592; Previous</button><button onclick="rpStop();return rpGo(1)">Next &#8594;</button><button class="p" onclick="return rpPlay()">'+(RP.timer?'&#10073;&#10073; Pause':'&#8635; Replay')+'</button>'
   +'<select onchange="rpStop();RP.scope=this.value;openId=null;draw(window.__T||0)"><option value="pauses"'+(RP.scope==='pauses'?' selected':'')+'>Pauses</option><option value="all"'+(RP.scope==='all'?' selected':'')+'>All steps</option></select>'
   +'<select onchange="RP.speed=+this.value;if(RP.timer){rpStop();rpPlay();}"><option value="4000"'+(RP.speed===4000?' selected':'')+'>Slow</option><option value="2500"'+(RP.speed===2500?' selected':'')+'>Normal</option><option value="1200"'+(RP.speed===1200?' selected':'')+'>Fast</option></select>'
   +'<span class="rpn">'+(i<0?k.length+' '+(RP.scope==='pauses'?'stages':'steps'):(i+1)+' of '+k.length)+'</span><span class="hidden">replay of the finished investigation</span></div>';}

// ---------- call log (1 Dec 01:14, Ayan; mockup call-log-height-mockup.html): at most 440 px with its own scroll bar
// (the CSS, end of activity-app.css); draw() keeps it at the newest entry while the reader is at the bottom, where the
// reader scrolled to otherwise, and the current entry in view in a replay. "Show all" opens it to full length.
// (30 Nov 16:00 it was 220 px without a scroll bar: with the hop lines only 2 or 3 entries fitted.)
var lgAll=false;
function lgFit(){var box=document.querySelector('#ad .p1r'),sc=document.getElementById('logsc'),x=document.getElementById('lgx');if(!box||!sc)return;
  box.classList.toggle('lgall',lgAll);sc.style.removeProperty('max-height');
  var n=sc.querySelectorAll('li').length,need=lgAll||sc.scrollHeight>sc.clientHeight+4;
  if(x){x.style.display=need?'':'none';x.innerHTML=lgAll?'Show less &#9652;':'Show all '+n+' &#9662;';}}
// ---------- end notice (30 Nov): when the investigation ends while Agent Activity is open, the page blurs and a card
// says how it ended. Shown once per investigation; never for a report or for a run that had already ended.
// OK closes only the card (not the window).
var noticeSeenOpen={},noticeShown={};
function noticeWatch(m){if(!m||m.none||!m.id||!m.live)return;
  if(!m.finishedAt){noticeSeenOpen[m.id]=1;return;}
  if(noticeSeenOpen[m.id]&&!noticeShown[m.id]){noticeShown[m.id]=1;setTimeout(endNotice,350);}}
function cleanupText(){var out=[],ended=D.cleanup.some(function(c){return /^JVM ended: true/.test(c);}),launch='';
  D.cleanup.forEach(function(c){var m=c.match(/^Own launch: (.*)$/);if(m)launch=m[1];
    if(!/^(Action|Own launch|JVM ended|Termination|Finished by the MCP server|Ended by Eclipse)\b/.test(c))out.push(c);});
  if(ended)out.push((launch||D.title)+' ended');return out;}
function endNotice(){if(!D||D.finish==null||!M||!M.live)return;var old=document.getElementById('endn');if(old)old.remove();
  var oc=D.outcome,a=an(),rc=a.rootCause||{},at=new Date(M.finishedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),
    pauses=D.steps.filter(function(s){return s.kind==='STOP'&&s.cls;}).length,cl=cleanupText(),why=D.cleanup[0]||(isIJ()?String(D.conclusion||''):''),c,ic,title,sub,body,main;
  var ncalls=isIJ()?D.steps.filter(agentCall).length:D.steps.length;
  var stats='<div class="stats"><div><b>'+dur(D.finish)+'</b><span>took</span></div><div><b>'+ncalls+'</b><span>tool call'+(ncalls===1?'':'s')+'</span></div><div><b>'+pauses+'</b><span>pause'+(pauses===1?'':'s')+'</span></div></div>';
  var clean=cl.length?'<div class="cl"><div class="lbl">Cleaned up <span class="tag obs">OBSERVED</span></div><ul>'+cl.map(function(x){return '<li>'+esc(x.replace(/^Removed own breakpoint /,'breakpoint '))+'</li>';}).join('')+'</ul></div>':'';
  var rp=M.reportPath?String(M.reportPath):'',rn=rp.split(/[\/\\]/).pop();
  var rep=M.hasReport&&rp?'<div class="rep"><div class="f" title="'+esc(rp)+'">'+esc(rn)+'<small>HTML report of this investigation</small></div><button onclick="endClose();return adCall(\'openReport\')">Open</button><button onclick="return adCall(\'copyReportPath\')">Copy path</button></div>':'';
  if(!oc||oc==='FINISHED'){c='ok';ic='&#10003;';title='Investigation completed';sub=esc(D.title)+' &#183; '+esc(agt())+' finished at '+at;
    if(rc.file){var cls=String(rc.file).split(/[\/\\]/).pop().replace(/\.java$/,''),ln=+(String(rc.lines||'').match(/\d+/)||[0])[0];
      body='<div class="rc"><div class="lbl">Root cause <span class="tag agent">FROM THE '+esc(AGT())+'</span></div><a href="#" title="Open in the editor" onclick="return adGo(event,\''+esc(cls).replace(/'/g,'')+'\','+ln+')">'+esc(rc.file)+(rc.lines?' &#183; line'+(/-/.test(rc.lines)?'s ':' ')+esc(String(rc.lines).replace('-','\u2013')):'')+'</a>'+(a.title?'<div class="t">'+esc(a.title)+'</div>':'')+'</div>';}
    else body='<div class="why">'+esc(a.title||String(D.conclusion||'').split('\n').filter(function(l){return l.trim()&&!/^#/.test(l);})[0]||Agt()+' finished without naming a root cause.')+'</div>';
    main=['View conclusion','fin'];}
  else if(oc==='STOPPED'){c='stop';ic='&#9632;';title='Investigation stopped';sub='You stopped it at '+at;
    body='<div class="why">Stopped with <b>'+stopLabel()+'</b>. '+esc(Agt())+' may still reply in its terminal, but nothing more happens in '+esc(ideName())+'.</div>';main=['View what was done',null];}
  else{c='end';ic='&#8856;';title='Investigation ended';var closed=/closed the MCP connection/.test(why),down=/shutting down/.test(why),idle=oc==='EXPIRED';
    sub=(closed?Agt()+' closed the connection':down?'The MCP server shut down':idle?'No call from '+agt()+' for a while':'Ended without '+agt()+' finishing it')+' &#183; '+at;
    body='<div class="why"><div class="lbl">Why</div>'+(closed?'The session of '+esc(agt())+' ended before it finished (terminal closed, Ctrl+C or a new session).':down?'The MCP server of '+esc(agt())+' stopped before it finished.':idle?esc(Agt())+' stopped calling, so '+esc(ideName())+' ended the investigation and cleaned up.':esc(why))+(isIJ()?'':' No conclusion.')+'</div>';
    main=['View what was done',null];}
  var e=document.createElement('div');e.id='endn';e.setAttribute('role','dialog');e.setAttribute('aria-modal','true');
  e.innerHTML='<div class="card '+c+'"><button class="x" title="Close this message" onclick="return endClose()">&#215;</button><div class="top"><div class="ic">'+ic+'</div><div><h2>'+title+'</h2><div class="sub">'+sub+'</div></div></div>'
    +'<div class="in">'+stats+body+clean+rep+'</div><div class="btns"><button class="okb" onclick="return endClose()">OK</button>'
    +'<button class="pri" onclick="return endClose('+(main[1]?'\''+main[1]+'\'':'null')+')">'+main[0]+'</button></div></div>';
  e.addEventListener('click',function(ev){if(ev.target===e)endClose();});document.body.appendChild(e);var p=e.querySelector('.pri');if(p)p.focus();}
function endClose(to){var e=document.getElementById('endn');if(e)e.remove();
  if(to==='fin'&&avOn)return avSet(null,'cc');
  if(to==='fin'){finOpen=true;draw(window.__T);var t=document.getElementById('fin');if(t)t.scrollIntoView({block:'start',behavior:'smooth'});}return false;}
document.addEventListener('keydown',function(ev){if(ev.key==='Escape')endClose();});
// ---------- All tool calls height (30 Nov): grows until its bottom reaches the bottom of the agent diagram (wide window;
// Debugging keeps at least 40 % of the left column) or half the window (small), then scrolls inside; "Show all" lifts the limit.
var tcAll=false,tcUser=false;
function tcFit(){var b=document.getElementById('tcb'),x=document.getElementById('tcx');if(!b||!x)return;   // 1 Dec: no own box any more
  var rows=b.querySelectorAll('tr').length,cap;
  if(window.innerWidth>=760){var s=document.querySelector('.rcol #ad .stage'),rc=document.querySelector('.rcol'),lc=document.querySelector('.lcol');
    var r=s&&s.offsetParent?s.getBoundingClientRect():null,top=b.getBoundingClientRect().top;
    cap=r?Math.round(r.bottom+(rc?rc.scrollTop:0)-top):360;if(lc)cap=Math.min(cap,Math.round((lc.getBoundingClientRect().bottom-top)*0.6));cap=Math.max(cap,160);}
  else cap=Math.max(200,Math.round(window.innerHeight*0.5));
  b.style.maxHeight='';var need=b.scrollHeight>cap+4;
  if(need&&!tcAll){b.style.maxHeight=cap+'px';b.style.overflowY='auto';}else{b.style.overflowY='';}
  if(x){x.style.display=need?'':'none';x.innerHTML=tcAll?'Show less &#9652;':'Show all '+rows+' &#9662;';}
  if(need&&!tcAll){var cur=b.querySelector('tr.cur');
    if(cur){var ct=cur.offsetTop,ch=cur.offsetHeight;if(ct<b.scrollTop||ct+ch>b.scrollTop+b.clientHeight)b.scrollTop=ct-b.clientHeight/2+ch/2;}
    else if(follow&&!tcUser)b.scrollTop=b.scrollHeight;}}
document.addEventListener('scroll',function(e){var b=document.getElementById('tcb');if(b&&e.target===b)tcUser=b.scrollTop+b.clientHeight<b.scrollHeight-8;},true);
window.addEventListener('resize',function(){tcFit();});
function theme(){var l=!document.body.classList.contains('light');document.body.classList.toggle('light',l);
  if(M&&M.live&&typeof window.adAction==='function'){try{window.adAction('theme',l?'light':'dark','');}catch(x){}}draw(RPL.on?window.__T:nowT());return false;}
// 1 Dec 2026: Eclipse's look changed (or the choice in its Preferences): the page follows, without loading again
function adLook(dark){document.body.classList.toggle('light',!dark);try{draw(RPL.on?window.__T:nowT());}catch(x){}}
function stopInv(){return adCall('stop');}
// live: the clock and the timers move every second until the investigation ends
setInterval(function(){if(M&&M.live&&D&&D.finish==null&&!RPL.on&&!document.hidden)draw(nowT());},1000);

// ---------- Agent View tabs (1 Dec 2026, Ayan 16:30; mockup agent-view-tabs.html, first tried in Agent Debug Recorder
// for IntelliJ). "Tabs": one part of the page at a time, full width, like IntelliJ's Profiler; "One page": the page as
// before. Nothing is drawn twice: the tabs only choose which of the page's parts is shown (CSS classes on the body),
// and open that part if it was folded. The choice is not stored in the browser: on GitHub's Windows runner the
// browser storage read at page load made Eclipse's Edge time out (1 Dec 2026, UI-06). Since 2 Dec (Ayan 17:42, as in
// IntelliJ) every page opens in Tabs on the Timeline, and a new investigation goes back there; inside one investigation
// the choice stays.
var AV_TABS=[['tl','Timeline'],['ad','Communication and call log'],['rs','Runtime sequence'],['pr','Prompt'],
  ['cc','Conclusion'],['ag','Agent details']];
var avOn=true,avTab='tl';   // Tabs on Timeline is the default (2 Dec); One page is the second view
function avOpen(){if(!avOn)return;
  if(avTab==='rs')rsFolded=false;if(avTab==='ad'){p1Folded=false;lgFolded=false;}if(avTab==='ag')agFolded=false;
  if(avTab==='pr')promptAll=true;if(avTab==='cc')finOpen=true;if(avTab==='tl')tlFolded=false;}
function avSet(view,tab){if(view)avOn=view==='tabs';if(tab)avTab=tab;
  // a message still flying was placed for the old layout: stop it, the next one is placed for the new layout
  document.querySelectorAll('.stage .pk').forEach(function(p){try{p.getAnimations().forEach(function(x){x.cancel();});}catch(x){}
    p.style.opacity='0';});
  avOpen();draw(window.__T);window.scrollTo(0,0);return false;}
function avBar(){var top=document.getElementById('top');if(!top)return;var b=document.getElementById('avbar');
  if(!b){b=document.createElement('nav');b.id='avbar';top.parentNode.insertBefore(b,top.nextSibling);}
  document.documentElement.style.setProperty('--avtop',top.offsetHeight+'px');
  var n={tl:D?D.steps.length:0};
  b.innerHTML='<div class="avtabs">'+(avOn?AV_TABS.map(function(t){return '<button class="avt'+(t[0]===avTab?' on':'')
      +'" onclick="return avSet(null,\''+t[0]+'\')">'+(t[0]==='ag'?esc(AgD())+' details':t[1])+(n[t[0]]?'<span class="avn">'+n[t[0]]+'</span>':'')+'</button>';}).join('')
      :'<span class="avlbl">One page</span>')+'</div>'
    +'<div class="avsw" title="How the investigation is shown"><button class="'+(avOn?'':'on')+'" onclick="return avSet(\'page\')">One page</button>'
    +'<button class="'+(avOn?'on':'')+'" onclick="return avSet(\'tabs\')">Tabs</button></div>';
  document.body.classList.toggle('av',avOn);
  AV_TABS.forEach(function(t){document.body.classList.toggle('av-'+t[0],avOn&&avTab===t[0]);});}
avOpen();
// start: after the tab code above, so draw() finds AV_TABS
(function(){if(window.AD_MODEL)adUpdate(window.AD_MODEL);else draw(0);})();
