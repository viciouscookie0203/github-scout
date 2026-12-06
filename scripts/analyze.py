import json
import os
import re
from collections import defaultdict

STANDARD_CATEGORIES = [
    "AI Agent",
    "开发效率优化工具",
    "自动化工作流",
    "前端与UI",
    "数据与爬虫",
    "模型与推理",
]

FORBIDDEN_TERMS = ("一句话人话", "人话总结", "大白话翻译")

REPO_ANALYSIS_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {
            "type": "string",
            "description": "面向普通开发者的通俗功能说明（35-60字，说明它是什么、能直接帮你干什么，少用生僻术语）",
        },
        "pain_point": {
            "type": "string",
            "description": "解决的实际麻烦（1-2句话，用日常开发场景说清楚以前哪里麻烦、现在怎么变轻松）",
        },
        "core_features": {
            "type": "array",
            "items": {"type": "string"},
            "description": "3-4条核心能力，尽量用直观好懂的表达",
        },
        "usage_examples": {
            "type": "array",
            "items": {"type": "string"},
            "description": "2-3个具体的日常使用例子，说明拿到手后常见会拿来做什么（如：当你……时，可以用它……）",
        },
        "applicable_scenarios": {
            "type": "string",
            "description": "适合谁用、什么时候用最合适，以及不适合什么情况",
        },
        "platform_dependencies": {
            "type": "array",
            "items": {"type": "string"},
            "description": "运行环境、平台或外部资源依赖列表",
        },
        "category": {
            "type": "string",
            "enum": STANDARD_CATEGORIES,
            "description": "标准技术分类",
        },
        "generated_mermaid": {
            "type": "string",
            "description": "当 has_existing_mermaid 为 false 时的 Mermaid 流程图代码，否则为空字符串",
        },
    },
    "required": [
        "summary",
        "pain_point",
        "core_features",
        "usage_examples",
        "applicable_scenarios",
        "platform_dependencies",
        "category",
        "generated_mermaid",
    ],
}

SINGLE_REPO_PROMPT = """你是一位擅长把硬核开源项目讲清楚的技术编辑。请根据以下 GitHub 新仓库的信息与 README 内容，输出结构化的中文技术拆解 JSON。

【硬性要求】
1. 严禁出现“一句话人话”、“人话总结”、“大白话翻译”等任何营销号词汇或标题。
2. 表达要尽量面向刚入门的新手开发者：先说清“它是干嘛的、能帮你省什么事”，遇到专业名词时顺带用括号或半句话解释一下（例如把“确定性回放”解释成“把 AI 调工具的过程录下来反复重播排错”）。
3. 必须补充 2-3 个具体的【常用使用例子】（usage_examples），用“比如你想……时，可以用它……”的方式写出真实可感的画面。
4. 必须从 README 中提炼出该项目的【适用场景】以及【所需的环境/平台/外部资源依赖】（如 Python/Node 版本、是否需要特定 API Key、是否依赖 Docker、浏览器登录态、特定操作系统等）。
5. category 必须严格从以下 6 项中单选：
   ["AI Agent", "开发效率优化工具", "自动化工作流", "前端与UI", "数据与爬虫", "模型与推理"]
6. 如果 has_existing_mermaid 为 false 且项目具备清晰的工作流/架构，请在 generated_mermaid 中输出一段简洁合法的 Mermaid `flowchart LR` 代码（节点名用英文或简短中文双引号包裹，避免特殊字符语法错误）；如果 has_existing_mermaid 为 true，generated_mermaid 返回空字符串 ""。

仓库名称: {full_name}
官方简介: {description}
主要语言: {language}
Star 数: {stars}
Topics: {topics}
has_existing_mermaid: {has_mermaid}
README 节选:
{readme_excerpt}

请严格按 JSON Schema 返回结果：
{{
  "summary": "通俗易懂的功能定位说明（35-60字，不堆砌黑话）",
  "pain_point": "解决的具体麻烦（1-2句话，说明以前哪里痛、现在怎么解决）",
  "core_features": ["亮点1", "亮点2", "亮点3"],
  "usage_examples": ["比如你想……时，用它可以……", "比如团队在……时，用它能……"],
  "applicable_scenarios": "适合谁用、什么场景用最合适",
  "platform_dependencies": ["依赖1（如 Python 3.12+）", "依赖2（如 Gemini/OpenAI API Key）", "依赖3（如 Docker / macOS）"],
  "category": "上述6个分类之一",
  "generated_mermaid": ""
}}
"""


def _resolve_gemini_model() -> str:
    raw = os.getenv("LLM_MODEL", "").strip()
    if not raw or raw.startswith(("gemini-2.5", "gemini-2.0", "gemini-1.5")):
        if raw:
            print(f"[INFO] 检测到已弃用模型 {raw}，自动切换为 gemini-3.8-flash")
        return "gemini-3.8-flash"
    return raw


def _sanitize_text(text: str) -> str:
    cleaned = text or ""
    for term in FORBIDDEN_TERMS:
        cleaned = cleaned.replace(term, "")
    return re.sub(r"\s{2,}", " ", cleaned).strip()


def _call_llm_json(prompt: str) -> dict:
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    deepseek_key = (
        os.getenv("DEEPSEEK_KEY", "").strip()
        or os.getenv("DEEPSEEK_API_KEY", "").strip()
    )
    openai_key = os.getenv("OPENAI_API_KEY", "").strip() or deepseek_key

    if gemini_key:
        from google import genai

        client = genai.Client(api_key=gemini_key)
        model_name = _resolve_gemini_model()
        interaction = client.interactions.create(
            model=model_name,
            input=prompt,
            generation_config={"temperature": 0.3},
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": REPO_ANALYSIS_SCHEMA,
            },
        )
        return json.loads(interaction.output_text or "{}")

    if openai_key:
        from openai import OpenAI

        env_base = os.getenv("OPENAI_BASE_URL", "").strip()
        # 只要提供了 DeepSeek Key，或 base_url 指向 DeepSeek，就按 DeepSeek 处理，
        # 避免请求打到 DeepSeek 却带着 gpt-4o-mini 这类模型名导致 400 Model Not Exist。
        is_deepseek = bool(deepseek_key) or "deepseek" in env_base.lower()
        if is_deepseek:
            base_url = (
                env_base
                if env_base and "api.openai.com" not in env_base
                else "https://api.deepseek.com"
            )
            default_model = "deepseek-chat"
        else:
            base_url = env_base or "https://api.openai.com/v1"
            default_model = "gpt-4o-mini"

        client = OpenAI(api_key=openai_key, base_url=base_url)
        model_name = os.getenv("LLM_MODEL", "").strip() or default_model
        if model_name.startswith("gemini-"):
            model_name = default_model
        resp = client.chat.completions.create(
            model=model_name,
            messages=[{"role": "user", "content": prompt}],
            response_format={"type": "json_object"},
            temperature=0.3,
        )
        return json.loads(resp.choices[0].message.content or "{}")

    raise RuntimeError("未检测到 GEMINI_API_KEY 或 OPENAI_API_KEY")


def analyze_single_repo(repo: dict) -> dict:
    has_mermaid = bool(repo.get("mermaid_diagram", "").strip())
    prompt = SINGLE_REPO_PROMPT.format(
        full_name=repo["full_name"],
        description=repo.get("description", ""),
        language=repo.get("language", ""),
        stars=repo.get("stars", 0),
        topics=", ".join(repo.get("topics", [])),
        has_mermaid=str(has_mermaid).lower(),
        readme_excerpt=repo.get("readme_excerpt", ""),
    )
    parsed = _call_llm_json(prompt)

    category = parsed.get("category", "开发效率优化工具")
    if category not in STANDARD_CATEGORIES:
        category = "开发效率优化工具"

    repo["summary"] = _sanitize_text(parsed.get("summary") or repo.get("description", ""))
    repo["pain_point"] = _sanitize_text(parsed.get("pain_point", ""))
    repo["core_features"] = [
        _sanitize_text(str(item))
        for item in (parsed.get("core_features") or [])[:4]
        if str(item).strip()
    ]
    repo["usage_examples"] = [
        _sanitize_text(str(item))
        for item in (parsed.get("usage_examples") or [])[:3]
        if str(item).strip()
    ]
    repo["applicable_scenarios"] = _sanitize_text(parsed.get("applicable_scenarios", ""))
    repo["platform_dependencies"] = [
        _sanitize_text(str(item))
        for item in (parsed.get("platform_dependencies") or [])
        if str(item).strip()
    ]
    repo["category"] = category

    if not has_mermaid and parsed.get("generated_mermaid"):
        repo["mermaid_diagram"] = str(parsed["generated_mermaid"]).strip()

    repo.pop("readme_excerpt", None)
    repo.pop("needs_ai", None)
    return repo


def build_weekly_xhs_digest(repos: list[dict], period_label: str) -> str:
    """按技术分类聚合本周所有保留项目，生成单篇小红书周刊合集文案"""
    if not repos:
        return "当前周期暂无保留项目。"

    grouped: dict[str, list[dict]] = defaultdict(list)
    for r in repos:
        cat = r.get("category", "开发效率优化工具")
        if cat not in STANDARD_CATEGORIES:
            cat = "开发效率优化工具"
        grouped[cat].append(r)

    category_icons = {
        "AI Agent": "🤖",
        "开发效率优化工具": "⚡",
        "自动化工作流": "🔄",
        "前端与UI": "🎨",
        "数据与爬虫": "🕸️",
        "模型与推理": "🧠",
    }

    lines = [
        f"🔥 GitHub 每周前沿开源精选（{period_label}）｜这 {len(repos)} 个新项目值得关注！",
        "",
        f"整理了最近 7 天 GitHub 上增速最快的 {len(repos)} 个硬核新项目，按应用场景分好类了，建议先马住再看 👇",
        "",
    ]

    ordered_categories = [c for c in STANDARD_CATEGORIES if c in grouped]
    for cat in ordered_categories:
        items = grouped[cat]
        icon = category_icons.get(cat, "📌")
        lines.append(f"━━━ {icon} {cat} ━━━")
        for idx, item in enumerate(items, 1):
            deps = " / ".join(item.get("platform_dependencies", [])[:3]) or item.get(
                "language", "开源"
            )
            examples = item.get("usage_examples") or []
            lines.append(f"{idx}. 【{item['name']}】⭐ {item['stars']}")
            lines.append(f"   ▸ 定位：{item.get('summary', '')}")
            if examples:
                lines.append(f"   ▸ 常用例子：{examples[0]}")
            lines.append(f"   ▸ 适用：{item.get('applicable_scenarios', '')}")
            lines.append(f"   ▸ 依赖/环境：{deps}")
            lines.append(f"   ▸ 仓库：{item['full_name']}")
            lines.append("")

    lines.extend(
        [
            "💡 你们这周最想先折腾哪一个？评论区告诉我，下期继续帮大家扒前沿开源工具！",
            "",
            "#GitHub #开源项目 #AIAgent #开发效率 #程序员工具 #效率神器 #自动化工作流",
        ]
    )
    return "\n".join(lines)
