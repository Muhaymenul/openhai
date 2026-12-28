# 教研阅记 · openhai — 答辩幻灯片

Slidev 幻灯片（课程第 15–16 周答辩材料：幻灯片、演示路线、答辩问题）。

- 线上地址：<https://muhaymenul.github.io/openhai/slides/>（由 GitHub Actions 部署，首次使用需仓库管理员在 Settings → Pages 把 Source 选为 GitHub Actions）
- 已导出 PDF：[slides.pdf](slides.pdf)（随仓库提交，内容与 `slides.md` 同步）
- 线上体验：<https://openhai.top/workspace>
- 源码：<https://github.com/Muhaymenul/openhai>

## 本地预览

```sh
cd docs/slides
npm install
npm run dev        # 打开 http://localhost:3030
```

按 `p` 打开演讲者模式可看到每页的讲稿备注和计时建议；主内容 16 页约 8 分钟，附录两页（演示路线、答辩问题）不占正式时间。

## 构建与导出

```sh
npm run build      # 产物在 dist/，base 为 /openhai/slides/
npx slidev export --output slides.pdf   # 导出 PDF（需要 Playwright/Chromium）
```

推送到 `main` 且改动位于 `docs/slides/**` 时，`.github/workflows/deploy-slides.yml` 会自动构建并部署到 GitHub Pages（首次使用需仓库管理员在 Settings → Pages 中选择 GitHub Actions）。

## 文件

| 文件 | 说明 |
| --- | --- |
| `slides.md` | 幻灯片正文与逐页讲稿备注（主内容 + 附录 A 演示路线 + 附录 B 答辩问题） |
| `style.css` | 与产品同源的视觉样式（暖纸底、墨绿、衬线标题） |
| `public/images/` | 产品截图（来自 `tests/reports/` 与线上实例）与封面画作 |
