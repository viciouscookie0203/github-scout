import argparse
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

from analyze import build_weekly_xhs_digest

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "docs" / "data"
ARCHIVE_PATH = DATA_DIR / "archive.json"
LATEST_PATH = DATA_DIR / "latest.json"
DELETED_PATH = DATA_DIR / "deleted_repos.json"
ENV_PATH = ROOT_DIR / ".env"


def _load_dotenv(path: Path) -> None:
    """无第三方依赖读取本地 .env 文件到环境变量（不覆盖已有环境变量）"""
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def _load_json(path: Path, default):
    if not path.exists():
        return default
    try:
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        print(f"[WARN] Failed to read {path}: {e}")
        return default


def _save_json(path: Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")


def _build_mock_repos(now_utc: datetime) -> list[dict]:
    today = now_utc.strftime("%Y-%m-%d")
    d1 = (now_utc - timedelta(days=1)).strftime("%Y-%m-%dT10:15:00Z")
    d2 = (now_utc - timedelta(days=2)).strftime("%Y-%m-%dT16:40:00Z")
    d3 = (now_utc - timedelta(days=3)).strftime("%Y-%m-%dT08:30:00Z")
    d4 = (now_utc - timedelta(days=5)).strftime("%Y-%m-%dT14:20:00Z")

    return [
        {
            "full_name": "tracecraft-dev/agent-replay-sandbox",
            "name": "agent-replay-sandbox",
            "owner": "tracecraft-dev",
            "html_url": "https://github.com/tracecraft-dev/agent-replay-sandbox",
            "description": "Deterministic record-and-replay sandbox for debugging multi-step LLM agents and tool calls.",
            "language": "Python",
            "topics": ["ai-agent", "debugging", "replay", "evals"],
            "stars": 1420,
            "forks": 118,
            "created_at": d1,
            "discovered_date": today,
            "hn_points": 214,
            "hn_url": "https://news.ycombinator.com/item?id=43001001",
            "category": "AI Agent",
            "summary": "把 AI 助手调用各种工具的过程像录像机一样存下来，出错时不用重新花 API 钱就能一步步重播排查。",
            "pain_point": "做 AI 助手时，每次出错都要重新联网调大模型和外部接口，既烧钱又不一定能复现刚才那个 Bug。",
            "core_features": [
                "自动把 AI 调网页、查数据库、跑脚本的每一步输入和结果存成快照",
                "可以从卡住的那一步手动改写返回值，直接接着往下试跑",
                "自动统计每一步花了多少 Token 和多少秒，一眼看出哪里慢、哪里贵",
            ],
            "usage_examples": [
                "比如你写了一个自动查机票再发邮件的 AI 助手，到第 4 步老报错：用它把前 3 步录下来，直接只重跑第 4 步调试，不用每次都重头问一遍大模型。",
                "比如上线前想测 50 个用户问题会不会翻车：用录制好的离线快照跑一遍回归测试，零接口费用就能验证改代码有没有改坏。",
            ],
            "applicable_scenarios": "适合正在自己写 AI Agent 或工作流助手的开发者用来找 Bug、省测试费；如果你做的是实时语音通话类应用就不太适用。",
            "platform_dependencies": [
                "Python 3.11+",
                "支持 Gemini / OpenAI SDK 拦截",
                "SQLite 本地存储",
                "macOS / Linux",
            ],
            "mermaid_diagram": (
                "flowchart LR\n"
                '    A["Agent Runtime"] --> B["Tool Interceptor"]\n'
                '    B --> C{"Replay Mode?"}\n'
                '    C -->|"Record"| D["Live API / MCP"]\n'
                '    D --> E["Snapshot Store"]\n'
                '    C -->|"Replay"| E\n'
                '    E --> F["Diff & Flamegraph"]'
            ),
        },
        {
            "full_name": "bytegrid-io/ast-patch-cli",
            "name": "ast-patch-cli",
            "owner": "bytegrid-io",
            "html_url": "https://github.com/bytegrid-io/ast-patch-cli",
            "description": "Tree-sitter powered structural code search and batch refactoring CLI for monorepos.",
            "language": "Rust",
            "topics": ["cli", "tree-sitter", "refactoring", "monorepo"],
            "stars": 985,
            "forks": 64,
            "created_at": d2,
            "discovered_date": today,
            "hn_points": 146,
            "hn_url": "https://news.ycombinator.com/item?id=43001002",
            "category": "开发效率优化工具",
            "summary": "能看懂代码语法结构的批量改代码命令行工具，比普通“全局查找替换”安全得多，不会误改注释和字符串。",
            "pain_point": "几十个文件里同时要换掉一个旧函数写法时，直接用编辑器查找替换很容易把注释或同名变量改错，一个一个改又太累。",
            "core_features": [
                "直接写一段像普通代码一样的模板就能匹配目标写法，不用学复杂的语法树规则",
                "几万行 TypeScript / Python / Go 代码几秒钟就能扫完",
                "改之前先展示清楚的前后对比（Diff），确认没问题再写入文件",
            ],
            "usage_examples": [
                "比如框架升级后要把全项目 200 处 `oldFetch(url, opt)` 改成 `newFetch({ url, ...opt })`：一条命令精准改完所有函数调用，注释里的文字完全不会动。",
                "比如清理遗留调试代码：一键找遍所有文件里残留的 `console.log(...)` 并安全删掉。",
            ],
            "applicable_scenarios": "适合升级框架、批量改接口名或统一团队代码风格时使用；目前不适合修改高度动态的宏代码。",
            "platform_dependencies": [
                "单文件二进制 (macOS / Linux / Windows)",
                "Git 仓库环境",
                "零外部 LLM API 依赖",
            ],
            "mermaid_diagram": (
                "flowchart LR\n"
                '    A["Source Files"] --> B["Tree-sitter Parser"]\n'
                '    P["Pattern Rule"] --> B\n'
                '    B --> C["AST Match Engine"]\n'
                '    C --> D["Rewrite Transform"]\n'
                '    D --> E["Interactive Diff"]'
            ),
        },
        {
            "full_name": "flowpipe-labs/cronflow-local",
            "name": "cronflow-local",
            "owner": "flowpipe-labs",
            "html_url": "https://github.com/flowpipe-labs/cronflow-local",
            "description": "Lightweight single-binary DAG workflow runner driven by Markdown & YAML task specs.",
            "language": "Go",
            "topics": ["workflow", "automation", "cron", "dag"],
            "stars": 760,
            "forks": 52,
            "created_at": d3,
            "discovered_date": today,
            "hn_points": 88,
            "hn_url": "https://news.ycombinator.com/item?id=43001003",
            "category": "自动化工作流",
            "summary": "只需写一个简单配置文件就能在本地或小服务器上跑定时任务流水线，自带网页状态面板和失败重试提醒。",
            "pain_point": "个人开发者想定时跑几个脚本（先抓数据、再整理、最后发消息），用大型调度平台太重太难装，只用系统定时任务出问题又没通知。",
            "core_features": [
                "下载一个程序就能直接跑，自带网页看任务成功还是失败、查看每次日志",
                "支持把多个 Shell / Python 脚本串成“先 A 后 B 再 C”的顺序，失败自动重试",
                "任务挂掉时自动发飞书 / Slack / Telegram 提醒你",
            ],
            "usage_examples": [
                "比如每天早上 8 点自动抓一次行业热榜 → 调 AI 总结成早报 → 发到你的飞书群，中途断网还会自动重试 3 次。",
                "比如每晚凌晨自动备份服务器数据库并把压缩包传到网盘，备份失败立刻发消息告警。",
            ],
            "applicable_scenarios": "适合个人折腾日常自动脚本、定时爬虫、早报推送和小团队内部自动化；不适合上千台机器的大数据集群。",
            "platform_dependencies": [
                "Go 1.23+ 或预编译二进制",
                "Linux / macOS / Docker",
                "可选 Webhook 通知密钥",
            ],
            "mermaid_diagram": (
                "flowchart LR\n"
                '    A["Cron / Webhook Trigger"] --> B["DAG Scheduler"]\n'
                '    B --> C["Step 1: Fetch"]\n'
                '    C --> D["Step 2: Transform"]\n'
                '    D --> E{"Exit 0?"}\n'
                '    E -->|"Yes"| F["Archive Log"]\n'
                '    E -->|"No"| G["Retry & Alert"]'
            ),
        },
        {
            "full_name": "inkframe-ui/editorial-charts",
            "name": "editorial-charts",
            "owner": "inkframe-ui",
            "html_url": "https://github.com/inkframe-ui/editorial-charts",
            "description": "Zero-dependency SVG micro-chart library styled for print-grade editorial dashboards.",
            "language": "TypeScript",
            "topics": ["svg", "dataviz", "editorial", "zero-dependency"],
            "stars": 640,
            "forks": 41,
            "created_at": d4,
            "discovered_date": today,
            "hn_points": 0,
            "hn_url": "",
            "category": "前端与UI",
            "summary": "只有几 KB 大小的轻量图表库，不用装复杂前端打包工具，直接放进静态网页就能画出杂志风高清统计图。",
            "pain_point": "很多网页只想放一两个干净的小折线图或柱状图，但引入传统图表库既让网页变慢，画风又和极简页面不搭。",
            "core_features": [
                "体积不到 6KB，直接在 HTML 里一行引入就能画折线图、趋势小图和比例条",
                "自带纸感高对比度配色，放大多少倍都清晰（纯矢量 SVG）",
                "一键导出高清图片，很适合直接拿来做周报或小红书配图",
            ],
            "usage_examples": [
                "比如你在 GitHub Pages 搭了一个个人记账或开源项目 Star 趋势页，引入它就能直接画出好看的周趋势折线图。",
                "比如写技术周报或发社媒帖子时，把每周数据填进去生成一张高颜值小图直接导出 PNG 配图。",
            ],
            "applicable_scenarios": "适合静态个人主页、轻量数据看板、以及需要截高清图的报表页面；不适合几十万个数据点的超大型图表。",
            "platform_dependencies": [
                "现代浏览器 ES6+",
                "无需打包构建工具即可 CDN 引入",
                "支持 SVG / Canvas 截图导出",
            ],
            "mermaid_diagram": (
                "flowchart LR\n"
                '    A["JSON Dataset"] --> B["Scale Normalizer"]\n'
                '    B --> C["SVG Path Builder"]\n'
                '    C --> D["Editorial Theme CSS"]\n'
                '    D --> E["Interactive DOM / PNG Export"]'
            ),
        },
    ]


def run_pipeline(mock: bool = False) -> None:
    _load_dotenv(ENV_PATH)
    now_utc = datetime.now(timezone.utc)
    seven_days_ago = now_utc - timedelta(days=7)
    period_label = f"{seven_days_ago.strftime('%Y-%m-%d')} ~ {now_utc.strftime('%Y-%m-%d')}"

    deleted_list = _load_json(DELETED_PATH, [])
    if not isinstance(deleted_list, list):
        deleted_list = []
    deleted_set = {str(x).strip().lower() for x in deleted_list if str(x).strip()}

    archive_list = _load_json(ARCHIVE_PATH, [])
    if not isinstance(archive_list, list):
        archive_list = []

    # 先清理归档中已在黑名单中的项目
    cleaned_archive = [
        item
        for item in archive_list
        if isinstance(item, dict)
        and str(item.get("full_name", "")).strip().lower() not in deleted_set
    ]
    existing_map = {item["full_name"]: item for item in cleaned_archive if item.get("full_name")}

    if mock:
        print("[MODE] Running in --mock mode (no external API calls)")
        weekly_repos = [
            repo
            for repo in _build_mock_repos(now_utc)
            if repo["full_name"].lower() not in deleted_set
        ]
    else:
        from analyze import analyze_single_repo
        from collect import collect_weekly_repos

        print("[MODE] Collecting weekly repos from GitHub & Hacker News...")
        raw_repos = collect_weekly_repos(deleted_set, existing_map)
        weekly_repos = []
        for repo in raw_repos:
            if repo.get("needs_ai"):
                try:
                    analyzed = analyze_single_repo(repo)
                    weekly_repos.append(analyzed)
                except Exception as e:
                    print(f"[WARN] AI analysis failed for {repo['full_name']}: {e}")
                    repo.pop("readme_excerpt", None)
                    repo.pop("needs_ai", None)
                    repo.setdefault("summary", repo.get("description") or repo["full_name"])
                    repo.setdefault("pain_point", "解决研发或自动化流程中的重复效率问题。")
                    repo.setdefault("core_features", ["开源可自托管", "结构清晰易于二次集成"])
                    repo.setdefault("usage_examples", [])
                    repo.setdefault("applicable_scenarios", "适合相关技术栈开发者参考与评估使用。")
                    repo.setdefault(
                        "platform_dependencies",
                        [repo.get("language") or "Multi-language"],
                    )
                    repo.setdefault("category", "开发效率优化工具")
                    weekly_repos.append(repo)
            else:
                weekly_repos.append(repo)

    # 合并更新 archive.json
    merged_by_key = {item["full_name"].lower(): item for item in cleaned_archive}
    for repo in weekly_repos:
        merged_by_key[repo["full_name"].lower()] = repo

    merged_archive = sorted(
        merged_by_key.values(),
        key=lambda r: (r.get("discovered_date", ""), r.get("stars", 0)),
        reverse=True,
    )

    weekly_repos_sorted = sorted(
        weekly_repos,
        key=lambda r: (r.get("stars", 0), r.get("hn_points", 0)),
        reverse=True,
    )
    digest_text = build_weekly_xhs_digest(weekly_repos_sorted, period_label)

    latest_payload = {
        "generated_at": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "period_label": period_label,
        "total_count": len(weekly_repos_sorted),
        "repos": weekly_repos_sorted,
        "weekly_xhs_digest": digest_text,
    }

    _save_json(DELETED_PATH, sorted(deleted_set))
    _save_json(ARCHIVE_PATH, merged_archive)
    _save_json(LATEST_PATH, latest_payload)

    print(
        f"[DONE] Saved {len(weekly_repos_sorted)} weekly repos to {LATEST_PATH} "
        f"and {len(merged_archive)} total repos to {ARCHIVE_PATH}."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="GitHub Frontier Radar Pipeline")
    parser.add_argument(
        "--mock",
        action="store_true",
        help="Generate mock demo data without calling GitHub or LLM APIs",
    )
    args = parser.parse_args()
    run_pipeline(mock=args.mock)


if __name__ == "__main__":
    main()
