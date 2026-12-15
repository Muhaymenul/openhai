import { NextResponse } from "next/server";
import { buildManifest } from "thesidedoor/pwa";

/** PWA manifest so papernook installs to the iPad/phone home screen. */

export const dynamic = "force-static";

export function GET(): NextResponse {
  return NextResponse.json(
    buildManifest({
      name: "教研阅记",
      shortName: "教研阅记",
      description: "共享文献、原文批注、研究笔记与知识图谱。",
      themeColor: "#3f4fb0",
      backgroundColor: "#f5f4f0",
      icons: [
        {
          src: "/logo.png?v=papernook-1",
          sizes: "512x512",
          type: "image/png",
        },
      ],
    }),
    { headers: { "content-type": "application/manifest+json" } },
  );
}
