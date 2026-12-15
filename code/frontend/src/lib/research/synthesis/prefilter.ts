import { postgresEnabled, withClient } from "../postgres/client";
import type { ResearchPaper } from "../types";
import { expandTerms, MAX_STUDIES } from "./search";

// Only IDs and a promising page leave the account-scoped index. The read of the
// original page is still authoritative for every quote, page and revision.
export async function preselect(question: string, papers: ResearchPaper[]) {
  const visible = papers.filter((p) => !p.trashedAt).map((p) => p.id);
  if (visible.length <= MAX_STUDIES || !postgresEnabled()) return;
  const terms = expandTerms(question).flat();
  const query = terms
    .map((word) => '"' + word.replaceAll('"', " ") + '"')
    .join(" OR ");
  // The simple dictionary leaves entire Han clauses intact; include literal
  // substring matches separately while allowing indexed lexical lookup.
  const literals = terms
    .filter((word) => /\p{Script=Han}/u.test(word))
    .map((word) => "%" + word.replace(/[\\%_]/g, "\\$&") + "%");
  try {
    return await withClient(async (client) => {
      await client.query("BEGIN READ ONLY");
      try {
        await client.query("SET LOCAL statement_timeout = '1800ms'");
        const result = await client.query<{ paper_id: string; page: number }>(
          `WITH q AS (SELECT websearch_to_tsquery('simple',$2) AS terms),
           hits AS (
             SELECT p.paper_id, p.page, ts_rank_cd(p.document,q.terms) AS score
             FROM research_paper_pages p CROSS JOIN q
             WHERE p.paper_id = ANY($1::text[]) AND p.document @@ q.terms
             UNION ALL
             SELECT paper_id, page, 0.01::real AS score FROM research_paper_pages
             WHERE paper_id = ANY($1::text[]) AND text LIKE ANY($3::text[])
           ), pages AS (
             SELECT paper_id, page, max(score) AS score FROM hits GROUP BY paper_id, page
           ), best AS (
             SELECT DISTINCT ON (paper_id) paper_id, page, score,
               count(*) OVER (PARTITION BY paper_id) AS frequency
             FROM pages ORDER BY paper_id, score DESC, page
           )
           SELECT paper_id, page FROM best ORDER BY score DESC, frequency DESC, paper_id LIMIT $4`,
          [visible, query, literals, MAX_STUDIES],
        );
        await client.query("COMMIT");
        return new Map(result.rows.map((row) => [row.paper_id, row.page]));
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
  } catch {
    // Timeout or unavailable index: retain the bounded in-workspace scan.
    return;
  }
}
