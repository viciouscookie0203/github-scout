# GitHub Frontier Radar

每周前沿编码项目自动采集、深度拆解与小红书周刊工作台。

- **零外部云数据库**：全部情报、归档与删库黑名单均以 JSON 存储在仓库内（`docs/data/`）。
- **纯静态前端托管**：`docs/` 目录基于 HTML5 + Tailwind CSS CDN + Mermaid.js CDN + 原生 ES6 模块，无需构建步骤，直接通过 GitHub Pages 托管。
- **每周自动运行**：GitHub Actions 每周一自动采集近 7 天 GitHub 高增速新仓库与 Hacker News `Show HN` 信号，调用 Gemini / OpenAI 进行结构化拆解并提交更新。

---

## 目录结构

```text
.
├── .github/workflows/radar.yml   # GitHub Actions 每周定时任务
├── scripts/
│   ├── collect.py                # GitHub Search + HN Algolia + README/Mermaid 提取
│   ├── analyze.py                # 单项目深度拆解 + 每周分类小红书周刊生成
│   └── pipeline.py               # 主控流水线（黑名单过滤 -> 增量去重 -> 写入 JSON）
├── docs/                         # GitHub Pages 静态站点根目录
│   ├── index.html                # 主工作台页面
│   ├── style.css                 # Editorial Tech 极客手账风样式与 3:4 卡片样式
│   ├── app.js                    # 前端筛选、Mermaid 渲染、GitHub API 直写删库、周刊生成
│   └── data/
│       ├── archive.json          # 历史全量保留项目归档
│       ├── latest.json           # 最新一期周期精选与周刊草稿
│       └── deleted_repos.json    # 已剔除项目 full_name 黑名单
├── .env.example                  # 本地环境变量模板
├── requirements.txt              # Python 依赖（requests, google-genai, openai）
└── README.md
```

---

## 1. GitHub Pages 部署步骤

1. 将本项目推送至 GitHub 仓库（默认分支 `main`）。
2. 打开仓库页面 **Settings -> Pages**。
3. 在 **Build and deployment -> Source** 中选择 **Deploy from a branch**。
4. Branch 选择 **`main`**，目录选择 **`/docs`**，点击 **Save**。
5. 等待 1~2 分钟后，即可通过 `https://<你的用户名>.github.io/<仓库名>/` 访问工作台。

---

## 2. Gemini / OpenAI API Key 配置（GitHub Actions 自动采集）

打开仓库页面 **Settings -> Secrets and variables -> Actions**，点击 **New repository secret** 添加以下密钥：

| Secret 名称 | 是否必填 | 说明 |
| --- | --- | --- |
| `GEMINI_API_KEY` | 可选 | Google AI Studio 申请的 Gemini API Key（默认使用 `gemini-3.8-flash`）；**只要填写就会优先走 Gemini** |
| `DEEPSEEK_API_KEY` | 可选 | DeepSeek API Key（脚本自动切到 `https://api.deepseek.com` + `deepseek-chat`）；想用 DeepSeek 时请让 `GEMINI_API_KEY` 留空 |
| `OPENAI_API_KEY` | 可选备用 | 未配置以上两者时回退至 OpenAI 兼容接口 |
| `OPENAI_BASE_URL` | 可选 | OpenAI 兼容接口地址，默认 `https://api.openai.com/v1` |
| `LLM_MODEL` | 可选 | 自定义模型名称；留空则按服务商自动选择（Gemini `gemini-3.8-flash` / DeepSeek `deepseek-chat` / OpenAI `gpt-4o-mini`） |

> 说明：`GITHUB_TOKEN` 由 GitHub Actions 自动注入，无需手动创建 Secret；工作流已配置 `permissions: contents: write` 以自动提交更新后的 `docs/data/*.json`。

配置完成后，可在仓库 **Actions -> Weekly GitHub Frontier Radar -> Run workflow** 手动触发一次验证。

---

## 3. 网页端 `GITHUB_TOKEN` 数据库删库同步说明

在网页工作台点击卡片右上角的 **`✓ 已保留（点击删除）`** 后，该项目会立即从当前保留池移入回收区。为避免下周定时任务重新抓取同一项目，请点击顶部 **`🗑️ 同步删除至仓库数据库`** 进行持久化：

### 方式一：GitHub API 一键直写仓库（推荐）

1. 前往 GitHub **Settings -> Developer settings -> Personal access tokens** 创建一个 Token：
   - **Fine-grained token**：仅授权当前仓库，勾选 **Repository permissions -> Contents: Read and write**；或
   - **Classic token**：勾选 **`repo`** 权限。
2. 在工作台的「同步删除至仓库数据库」弹窗中填写：
   - **GitHub 仓库名**：例如 `username/github-radar`
   - **目标分支**：默认 `main`
   - **GitHub Personal Access Token**：粘贴刚生成的 Token（仅存储在你本地浏览器的 `localStorage`，不会上传至任何第三方服务器）
3. 点击 **`🚀 立即更新仓库 JSON 数据库`**，前端会通过 GitHub Contents API 自动更新 `docs/data/deleted_repos.json`、`docs/data/archive.json` 与 `docs/data/latest.json`。

### 方式二：免 Token 本地导出覆盖

如果不希望在浏览器保存 Token，可在弹窗中点击导出按钮下载过滤后的 `archive.json`、`deleted_repos.json` 与 `latest.json`，直接覆盖仓库 `docs/data/` 目录下的同名文件并推送即可。

---

## 4. 本地调试与演示模式

```bash
# 1. 无 API Key 情况下生成 4 条演示数据与周刊草稿
python3 scripts/pipeline.py --mock

# 2. 启动静态服务器预览前端工作台
python3 -m http.server 8080 --directory docs
# 浏览器打开 http://localhost:8080

# 3. 真实采集调试（pipeline.py 会自动读取根目录的 .env）
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# 在 .env 中填入 GEMINI_API_KEY（或 OPENAI_API_KEY）与 GITHUB_TOKEN 后运行：
python3 scripts/pipeline.py
```
