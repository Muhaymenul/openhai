// Run with Node 24+ from the repository root. No network or model credentials.
import assert from "node:assert/strict";
import { runProgressResponse } from "../../code/frontend/src/lib/research/run-progress.ts";

const run = { id:"test", mode:"ask", status:"running", paperId:"sample",
  question:"作者是如何说明教学反馈的？", answer:"",
  createdAt:"2026-12-16T00:00:00Z", updatedAt:"" };
let tag=null, previous="", fullBytes=0, progressBytes=0;
const counts={ full:0, delta:0, unchanged:0 };
for(let i=0;i<45;i++){
  if(i<30) run.answer += "样本文献说明了形成性评价的适用场景，教师需要根据学生的学习过程作出反馈。[第2页] ".repeat(2);
  run.updatedAt=new Date(Date.UTC(2026,11,16,0,0,i)).toISOString();
  if(i===44) run.status="completed";
  fullBytes+=Buffer.byteLength(JSON.stringify({run}));
  const response=runProgressResponse(run,tag);
  const body=await response.text();
  progressBytes+=Buffer.byteLength(body);
  if(response.status===304){
    counts.unchanged++;
    assert.equal(body, "");
  } else {
    const content=JSON.parse(body);
    if(content.run){previous=content.run.answer; counts.full++;}
    else {assert.equal(content.base,tag); previous+=content.append; counts.delta++;}
  }
  tag=response.headers.get("etag");
  assert.equal(previous,run.answer);
}
assert.deepEqual(counts,{full:2,delta:29,unchanged:14});
console.log(JSON.stringify({responses:45,counts,fullBytes,progressBytes,reconstructed:true},null,2));
