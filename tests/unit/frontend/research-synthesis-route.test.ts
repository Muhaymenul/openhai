import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/research/synthesis/route";

const { activeWorkspace, paperPages, query, postgresEnabled } = vi.hoisted(
  () => ({
    activeWorkspace: vi.fn(),
    paperPages: vi.fn(),
    query: vi.fn(),
    postgresEnabled: vi.fn(),
  }),
);

vi.mock("@/lib/research/postgres/client", () => ({
  postgresEnabled,
  withClient: (fn: (client: unknown) => Promise<unknown>) => fn({ query }),
}));

vi.mock("@/lib/research/account/session", () => ({
  withAccount: (request: Request, action: () => Promise<Response>) =>
    request.headers.has("x-mock-user")
      ? action()
      : Response.json({}, { status: 401 }),
}));
vi.mock("@/lib/research/store", () => ({
  activeWorkspace,
  paperPages,
  ResearchError: class extends Error {
    constructor(
      message: string,
      public status = 400,
    ) {
      super(message);
    }
  },
}));

function send(data: unknown, authenticated = true) {
  return POST(
    new Request("http://localhost/api/research/synthesis", {
      method: "POST",
      headers: authenticated ? { "x-mock-user": "1" } : {},
      body: JSON.stringify(data),
    }),
  );
}

describe("跨文献检索接口", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    query.mockReset();
    postgresEnabled.mockReturnValue(false);
    const paper = {
      id: "mine",
      title: "My paper",
      tags: [],
      authors: "Li",
      year: "2020",
      pageCount: 3,
      contentRevision: "v2",
      library: { slug: "private-folder" },
    };
    activeWorkspace.mockResolvedValue({
      papers: [paper, { ...paper, id: "trashed", trashedAt: "today" }],
    });
    paperPages.mockReturnValue([{ page: 2, text: "反馈显著提高学习动机。" }]);
  });
  it("会话验证先于文献读取", async () => {
    expect((await send({ query: "反馈" }, false)).status).toBe(401);
    expect(activeWorkspace).not.toHaveBeenCalled();
  });
  it("不接受客户端指定账户、目录或任意来源", async () => {
    for (const extra of [
      { account: "guest" },
      { path: "file" },
      { sources: [] },
      { paperIds: [] },
      { paperIds: ["../a"] },
    ])
      expect((await send({ query: "反馈", ...extra })).status).toBe(400);
    expect((await send({ query: "a".repeat(13000) })).status).toBe(413);
    expect(activeWorkspace).not.toHaveBeenCalled();
  });
  it("混入非当前账户或已删除文献时不读取任何全文", async () => {
    for (const id of ["other", "trashed"]) {
      expect(
        (await send({ query: "反馈", paperIds: ["mine", id] })).status,
      ).toBe(404);
    }
    expect(paperPages).not.toHaveBeenCalled();
  });
  it("只返回必要的来源信息，不缓存搜索结果", async () => {
    const res = await send({ query: "反馈", paperIds: ["mine"] });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = await res.json();
    expect(body.studies[0].hits[0].source).toMatchObject({
      paperId: "mine",
      page: 2,
      contentRevision: "v2",
    });
    expect(JSON.stringify(body)).not.toContain("private-folder");
  });
  it("服务端异常不泄漏文件路径", async () => {
    paperPages.mockImplementationOnce(() => {
      throw new Error("/private/papers/data");
    });
    const res = await send({ query: "反馈" });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("/private/");
  });

  function largeLibrary() {
    const papers = Array.from({ length: 50 }, (_, i) => ({
      id: "p" + i,
      title: "Paper " + i,
      tags: [],
      authors: "Li",
      year: "2020",
      pageCount: 501,
      contentRevision: "v2",
    }));
    activeWorkspace.mockResolvedValue({
      papers: [...papers, { ...papers[0], id: "deleted", trashedAt: "today" }],
    });
    postgresEnabled.mockReturnValue(true);
  }

  it("超过 40 篇时只用可见 ID 预选，优先读取库尾文献及索引命中页", async () => {
    largeLibrary();
    query.mockResolvedValue({ rows: [{ paper_id: "p49", page: 501 }] });
    paperPages.mockImplementation((paper: { id: string }) =>
      paper.id === "p49"
        ? Array.from({ length: 501 }, (_, i) => ({
            page: i + 1,
            text: i === 500 ? "反馈促进学习。" : "正文",
          }))
        : [],
    );
    const res = await send({ query: "反馈" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      indexed: true,
      total: 50,
      scanned: 40,
      matched: 1,
    });
    expect(body.studies[0].hits[0].source).toMatchObject({
      paperId: "p49",
      page: 501,
    });
    expect(paperPages).toHaveBeenCalledTimes(40);
    const [sql, params] = query.mock.calls[2];
    expect(sql).not.toContain("反馈");
    expect(params[0]).toHaveLength(50);
    expect(params[0]).not.toContain("deleted");
    expect(params[2]).toContain("%反馈%");
    expect(query.mock.calls[1][0]).toContain("statement_timeout");
    expect(query).toHaveBeenLastCalledWith("COMMIT");
  });

  it("数据库预选超时可回退；明确范围和无数据库模式均跳过预选", async () => {
    largeLibrary();
    query.mockImplementation(async (sql: string) => {
      if (sql.includes("research_paper_pages")) throw new Error("timeout");
    });
    const output = await (await send({ query: "反馈" })).json();
    expect(output).toMatchObject({ indexed: false, scanned: 40, total: 50 });
    expect(query).toHaveBeenLastCalledWith("ROLLBACK");
    query.mockClear();
    expect(
      (await (await send({ query: "反馈", paperIds: ["p49"] })).json()).scanned,
    ).toBe(1);
    postgresEnabled.mockReturnValue(false);
    expect((await (await send({ query: "反馈" })).json()).indexed).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });
  it("含个人联系方式时不读取文献或调用索引", async () => {
    const response = await send({ query: "请查联系信息 test@example.org" });
    expect(response.status).toBe(422);
    expect(await response.text()).not.toContain("test@example.org");
    expect(activeWorkspace).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });
});
