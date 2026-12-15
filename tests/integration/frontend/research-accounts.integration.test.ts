import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAs } from "@/lib/research/account/scope";
import { query, databasePool, closePostgres } from "@/lib/research/postgres/client";
import { ensureSchema } from "@/lib/research/postgres/schema";
import { preselect } from "@/lib/research/synthesis/prefilter";
import { synthesize } from "@/lib/research/synthesis/search";
import type { ResearchPaper } from "@/lib/research/types";

const ids = [randomUUID(),randomUUID()].map(id => id.replaceAll("-",""));
const papers = Array.from({length:50},(_,i) => ({
  id:"doc"+(i+1), title:"Study "+(i+1), tags:[], topic:"", year:"2024",
  authors:"", pageCount:501, contentRevision:"one",
})) as ResearchPaper[];
const text = "Classroom feedback improved motivation in the second grade.";

describe.skipIf(process.env.RESEARCH_POSTGRES_TEST !== "1")("two isolated readers in the same SQL pool",()=>{
  beforeAll(async()=>{
    await Promise.all(ids.map((id,index)=>runAs({id,model:null},async()=>{
      await ensureSchema();
      await query(`INSERT INTO research_papers(id,position,payload,title)
        SELECT 'doc'||n,n,'{}'::jsonb,'Study' FROM generate_series(1,50) AS n`);
      await query("INSERT INTO research_paper_pages(paper_id,page,text) VALUES('doc50',501,$1)",[index ? "这是一次与认知负荷有关的研究。" : text]);
    })));
  });
  afterAll(async()=>{
    for(const id of ids){
      if(!/^[0-9a-f]{32}$/.test(id)) throw Error("bad fixture");
      await databasePool().query('DROP SCHEMA IF EXISTS "reader_'+id+'" CASCADE');
    }
    await closePostgres();
  });
  it("returns a later paper and page 501 when expanding a Chinese concept",()=>runAs({id:ids[0],model:null},async()=>{
    const selected=await preselect("反馈", papers);
    expect(selected?.get("doc50")).toBe(501);
    const result=synthesize("反馈",papers,p=>Array.from({length:501},(_,i)=>({
      page:i+1,text:p.id==="doc50" && i===500 ? text:"Other."})),selected);
    expect(result.scanned).toBe(40);
    expect(result.studies[0].hits[0].source).toMatchObject({paperId:"doc50", page:501, quote:text});
  }));
  it("keeps an identical document id local under concurrent loads",async()=>{
    await Promise.all(Array.from({length:14},(_,n)=>runAs({id:ids[n%2],model:null},async()=>{
      const rows=await preselect("认知负荷",papers);
      expect(rows?.size).toBe(n%2);
    })));
  });
  it("excludes hidden papers in the initial selection",()=>runAs({id:ids[0],model:null},async()=>{
    const rows=await preselect("反馈",papers.slice(0,49));
    expect(rows?.size).toBe(0);
  }));
});
