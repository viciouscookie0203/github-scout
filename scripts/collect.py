import os
import re
import time
from datetime import datetime, timedelta, timezone
import requests

GITHUB_API = "https://api.github.com"
HN_API = "https://hn.algolia.com/api/v1/search_by_date"


def get_github_headers() -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "GitHub-Frontier-Radar",
    }
    token = os.getenv("GITHUB_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def extract_mermaid_and_clean_readme(raw_md: str) -> tuple[str, str]:
    if not raw_md:
        return "", ""
    mermaid_match = re.search(r"```mermaid\s*([\s\S]*?)```", raw_md, re.IGNORECASE)
    mermaid_code = mermaid_match.group(1).strip() if mermaid_match else ""

    # 移除 badge 图片和 HTML 标签，保留纯文本与代码块结构
    cleaned = re.sub(r"!\[[^\]]*\]\([^\)]+\)", "", raw_md)
    cleaned = re.sub(r"<img[^>]*>", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    return mermaid_code, cleaned[:4500]


def fetch_readme(full_name: str, headers: dict[str, str]) -> tuple[str, str]:
    url = f"{GITHUB_API}/repos/{full_name}/readme"
    raw_headers = {**headers, "Accept": "application/vnd.github.raw+json"}
    try:
        resp = requests.get(url, headers=raw_headers, timeout=15)
        if resp.status_code == 200:
            return extract_mermaid_and_clean_readme(resp.text)
    except Exception as e:
        print(f"[WARN] Failed to fetch README for {full_name}: {e}")
    return "", ""


def fetch_hn_signals(seven_days_ago_ts: int) -> dict[str, dict]:
    hn_map: dict[str, dict] = {}
    try:
        params = {
            "tags": "show_hn",
            "numericFilters": f"created_at_i>{seven_days_ago_ts},points>30",
            "hitsPerPage": 20,
        }
        resp = requests.get(HN_API, params=params, timeout=15)
        if resp.status_code == 200:
            for hit in resp.json().get("hits", []):
                url = hit.get("url") or ""
                m = re.search(r"github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", url)
                if m:
                    repo_name = m.group(1).rstrip("/").removesuffix(".git")
                    hn_map[repo_name.lower()] = {
                        "hn_points": hit.get("points", 0),
                        "hn_url": f"https://news.ycombinator.com/item?id={hit.get('objectID')}",
                    }
    except Exception as e:
        print(f"[WARN] HN fetch failed: {e}")
    return hn_map


def collect_weekly_repos(deleted_set: set[str], existing_map: dict[str, dict]) -> list[dict]:
    headers = get_github_headers()
    now_utc = datetime.now(timezone.utc)
    seven_days_ago = now_utc - timedelta(days=7)
    date_str = seven_days_ago.strftime("%Y-%m-%d")
    ts_7d = int(seven_days_ago.timestamp())

    hn_signals = fetch_hn_signals(ts_7d)
    candidates: list[dict] = []

    for min_stars in (80, 30):
        query = f"created:>{date_str} stars:>{min_stars}"
        params = {"q": query, "sort": "stars", "order": "desc", "per_page": 15}
        resp = requests.get(
            f"{GITHUB_API}/search/repositories",
            headers=headers,
            params=params,
            timeout=20,
        )
        resp.raise_for_status()
        items = resp.json().get("items", [])
        if len(items) >= 10 or min_stars == 30:
            candidates = items
            break

    normalized_existing = {k.lower(): v for k, v in existing_map.items()}
    results: list[dict] = []

    for item in candidates:
        if len(results) >= 12:
            break

        full_name = item["full_name"]
        key = full_name.lower()
        if key in deleted_set:
            print(f"[SKIP] Blacklisted repo: {full_name}")
            continue

        hn_info = hn_signals.get(key, {})
        if key in normalized_existing:
            # 历史已存在项目：仅更新 Star、Fork 与 HN 信号，跳过重复 AI 解析
            updated = dict(normalized_existing[key])
            updated["stars"] = item["stargazers_count"]
            updated["forks"] = item["forks_count"]
            if hn_info:
                updated.update(hn_info)
            results.append(updated)
            continue

        mermaid_code, readme_excerpt = fetch_readme(full_name, headers)
        results.append(
            {
                "full_name": full_name,
                "name": item["name"],
                "owner": item["owner"]["login"],
                "html_url": item["html_url"],
                "description": item.get("description") or "",
                "language": item.get("language") or "Multi-language",
                "topics": item.get("topics") or [],
                "stars": item["stargazers_count"],
                "forks": item["forks_count"],
                "created_at": item["created_at"],
                "discovered_date": now_utc.strftime("%Y-%m-%d"),
                "hn_points": hn_info.get("hn_points", 0),
                "hn_url": hn_info.get("hn_url", ""),
                "mermaid_diagram": mermaid_code,
                "readme_excerpt": readme_excerpt,
                "needs_ai": True,
            }
        )
        time.sleep(0.5)

    return results
