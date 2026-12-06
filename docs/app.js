const STANDARD_CATEGORIES = [
  "AI Agent",
  "开发效率优化工具",
  "自动化工作流",
  "前端与UI",
  "数据与爬虫",
  "模型与推理",
];

const CATEGORY_ICONS = {
  "AI Agent": "🤖",
  "开发效率优化工具": "⚡",
  "自动化工作流": "🔄",
  "前端与UI": "🎨",
  "数据与爬虫": "🕸️",
  "模型与推理": "🧠",
};

const STORAGE_KEYS = {
  LOCAL_DELETED: "gfr_local_deleted_repos_v1",
  LOCAL_RESTORED: "gfr_local_restored_repos_v1",
  GH_TOKEN: "gfr_github_pat_v1",
  GH_REPO: "gfr_github_repo_v1",
  GH_BRANCH: "gfr_github_branch_v1",
};

const state = {
  latestData: null,
  archiveRepos: [],
  remoteDeletedSet: new Set(),
  localAddedDeletedSet: new Set(),
  localRestoredSet: new Set(),
  scope: "latest", // "latest" | "archive"
  selectedCategory: "全部",
  searchQuery: "",
  cardTheme: "paper",
  activeXhsRepo: null,
  xhsCardBlobUrl: null,
  lastDeletedKey: null,
  toastTimer: null,
  mermaidReady: false,
  mermaidApi: null,
};

const dom = {
  periodLabel: document.getElementById("period-label"),
  lastSynced: document.getElementById("last-synced"),
  retainedCount: document.getElementById("retained-count"),
  deletedCount: document.getElementById("deleted-count"),
  weeklyCount: document.getElementById("weekly-count"),
  pendingSyncCount: document.getElementById("pending-sync-count"),
  syncBadge: document.getElementById("sync-badge"),
  trashBtnCount: document.getElementById("trash-btn-count"),
  categoryFilters: document.getElementById("category-filters"),
  searchInput: document.getElementById("search-input"),
  scopeLatest: document.getElementById("scope-latest"),
  scopeArchive: document.getElementById("scope-archive"),
  loadingState: document.getElementById("loading-state"),
  emptyState: document.getElementById("empty-state"),
  cardsGrid: document.getElementById("cards-grid"),

  // Dialogs & buttons
  btnGenerateDigest: document.getElementById("btn-generate-digest"),
  btnOpenSync: document.getElementById("btn-open-sync"),
  btnOpenTrash: document.getElementById("btn-open-trash"),

  digestDialog: document.getElementById("digest-dialog"),
  digestDialogSubtitle: document.getElementById("digest-dialog-subtitle"),
  digestCategoryPills: document.getElementById("digest-category-pills"),
  digestTextarea: document.getElementById("digest-textarea"),
  digestCharCount: document.getElementById("digest-char-count"),
  btnRegenerateDigest: document.getElementById("btn-regenerate-digest"),
  btnCopyDigest: document.getElementById("btn-copy-digest"),

  syncDialog: document.getElementById("sync-dialog"),
  syncSummaryText: document.getElementById("sync-summary-text"),
  ghRepoInput: document.getElementById("gh-repo-input"),
  ghBranchInput: document.getElementById("gh-branch-input"),
  ghTokenInput: document.getElementById("gh-token-input"),
  btnClearToken: document.getElementById("btn-clear-token"),
  btnSyncGithub: document.getElementById("btn-sync-github"),
  syncStatusMsg: document.getElementById("sync-status-msg"),
  btnDownloadArchive: document.getElementById("btn-download-archive"),
  btnDownloadDeleted: document.getElementById("btn-download-deleted"),
  btnDownloadLatest: document.getElementById("btn-download-latest"),

  trashDialog: document.getElementById("trash-dialog"),
  trashList: document.getElementById("trash-list"),

  xhsCardDialog: document.getElementById("xhs-card-dialog"),
  xhsCardMount: document.getElementById("xhs-card-mount"),
  xhsCardPreview: document.getElementById("xhs-card-preview"),
  xhsCardLoading: document.getElementById("xhs-card-loading"),
  xhsCardHint: document.getElementById("xhs-card-hint"),
  btnDownloadXhs: document.getElementById("btn-download-xhs"),

  mermaidDialog: document.getElementById("mermaid-dialog"),
  mermaidDialogRepo: document.getElementById("mermaid-dialog-repo"),
  mermaidLightboxSvg: document.getElementById("mermaid-lightbox-svg"),
  mermaidLightboxCode: document.getElementById("mermaid-lightbox-code"),

  undoToast: document.getElementById("undo-toast"),
  undoToastText: document.getElementById("undo-toast-text"),
  btnUndoToast: document.getElementById("btn-undo-toast"),
};

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function loadLocalSets() {
  try {
    const added = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_DELETED) || "[]");
    const restored = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOCAL_RESTORED) || "[]");
    state.localAddedDeletedSet = new Set(added.map((s) => String(s).toLowerCase()));
    state.localRestoredSet = new Set(restored.map((s) => String(s).toLowerCase()));
  } catch {
    state.localAddedDeletedSet = new Set();
    state.localRestoredSet = new Set();
  }
}

function saveLocalSets() {
  localStorage.setItem(
    STORAGE_KEYS.LOCAL_DELETED,
    JSON.stringify([...state.localAddedDeletedSet])
  );
  localStorage.setItem(
    STORAGE_KEYS.LOCAL_RESTORED,
    JSON.stringify([...state.localRestoredSet])
  );
}

function getEffectiveDeletedSet() {
  const effective = new Set(state.remoteDeletedSet);
  for (const k of state.localAddedDeletedSet) {
    effective.add(k);
  }
  for (const k of state.localRestoredSet) {
    effective.delete(k);
  }
  return effective;
}

function getPendingSyncCount() {
  let count = 0;
  for (const k of state.localAddedDeletedSet) {
    if (!state.remoteDeletedSet.has(k)) count += 1;
  }
  for (const k of state.localRestoredSet) {
    if (state.remoteDeletedSet.has(k)) count += 1;
  }
  return count;
}

function isRepoDeleted(repo) {
  const key = String(repo.full_name || "").toLowerCase();
  return getEffectiveDeletedSet().has(key);
}

function getScopeRepos() {
  const rawList =
    state.scope === "latest"
      ? state.latestData?.repos || []
      : state.archiveRepos || [];
  return rawList.filter((r) => !isRepoDeleted(r));
}

function getFilteredRepos() {
  const retained = getScopeRepos();
  const q = state.searchQuery.trim().toLowerCase();
  return retained.filter((r) => {
    if (state.selectedCategory !== "全部" && r.category !== state.selectedCategory) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      r.full_name,
      r.name,
      r.summary,
      r.pain_point,
      r.applicable_scenarios,
      r.language,
      ...(r.core_features || []),
      ...(r.usage_examples || []),
      ...(r.platform_dependencies || []),
      ...(r.topics || []),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

function formatSyncTime(isoStr) {
  if (!isoStr) return "--";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function buildWeeklyXhsDigest(repos, periodLabel) {
  if (!repos.length) {
    return "当前保留池暂无项目，请恢复项目后再生成周刊文案。";
  }

  const grouped = new Map();
  for (const cat of STANDARD_CATEGORIES) {
    grouped.set(cat, []);
  }
  for (const repo of repos) {
    const cat = STANDARD_CATEGORIES.includes(repo.category)
      ? repo.category
      : "开发效率优化工具";
    grouped.get(cat).push(repo);
  }

  const lines = [
    `🔥 GitHub 每周前沿开源精选（${periodLabel}）｜这 ${repos.length} 个新项目值得关注！`,
    "",
    `整理了最近 7 天 GitHub 上增速最快的 ${repos.length} 个硬核新项目，按应用场景分好类了，建议先马住再看 👇`,
    "",
  ];

  for (const [cat, items] of grouped.entries()) {
    if (!items.length) continue;
    const icon = CATEGORY_ICONS[cat] || "📌";
    lines.push(`━━━ ${icon} ${cat} ━━━`);
    items.forEach((item, idx) => {
      lines.push(`${idx + 1}. 【${item.name}】⭐ ${item.stars} — ${item.summary || ""}`);
    });
  }

  lines.push(
    "💡 你们这周最想先折腾哪一个？评论区告诉我，下期继续帮大家扒前沿开源工具！",
    "",
    "#GitHub #开源项目 #AIAgent #开发效率 #程序员工具 #效率神器 #自动化工作流"
  );
  return lines.join("\n");
}

async function initMermaid() {
  try {
    const mod = await import(
      "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs"
    );
    const mermaid = mod.default || mod;
    mermaid.initialize({
      startOnLoad: false,
      theme: "neutral",
      securityLevel: "strict",
      fontFamily: "Inter, Noto Sans SC, system-ui, sans-serif",
    });
    state.mermaidApi = mermaid;
    state.mermaidReady = true;
  } catch (err) {
    console.warn("Mermaid CDN unavailable, using code fallback:", err);
    state.mermaidReady = false;
  }
}

async function renderMermaidInto(container, code, renderId) {
  if (!code || !container) return;
  if (!state.mermaidReady || !state.mermaidApi) {
    container.innerHTML = `<pre class="font-mono-tech overflow-x-auto text-xs text-zinc-700">${escapeHtml(
      code
    )}</pre>`;
    return;
  }
  try {
    const { svg } = await state.mermaidApi.render(renderId, code);
    container.innerHTML = svg;
  } catch (err) {
    console.warn("Mermaid render error for", renderId, err);
    container.innerHTML = `<pre class="font-mono-tech overflow-x-auto text-xs text-zinc-700">${escapeHtml(
      code
    )}</pre>`;
  }
}

function updateTopMetrics() {
  const scopeRetained = getScopeRepos();
  const weeklyRetained = (state.latestData?.repos || []).filter((r) => !isRepoDeleted(r));
  const effectiveDeleted = getEffectiveDeletedSet();
  const pending = getPendingSyncCount();

  dom.periodLabel.textContent = state.latestData?.period_label || "未生成周期";
  dom.lastSynced.textContent = `最近同步：${formatSyncTime(state.latestData?.generated_at)}`;
  dom.retainedCount.textContent = String(scopeRetained.length);
  dom.deletedCount.textContent = String(effectiveDeleted.size);
  dom.weeklyCount.textContent = String(weeklyRetained.length);
  dom.pendingSyncCount.textContent = String(pending);
  dom.trashBtnCount.textContent = `(${effectiveDeleted.size})`;

  if (pending > 0) {
    dom.syncBadge.hidden = false;
    dom.syncBadge.textContent = String(pending);
  } else {
    dom.syncBadge.hidden = true;
  }
}

function renderCategoryFilters() {
  const retained = getScopeRepos();
  const counts = new Map();
  for (const cat of STANDARD_CATEGORIES) counts.set(cat, 0);
  for (const repo of retained) {
    const cat = STANDARD_CATEGORIES.includes(repo.category)
      ? repo.category
      : "开发效率优化工具";
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }

  const allCategories = ["全部", ...STANDARD_CATEGORIES];
  dom.categoryFilters.innerHTML = allCategories
    .map((cat) => {
      const count = cat === "全部" ? retained.length : counts.get(cat) || 0;
      const pressed = state.selectedCategory === cat ? "true" : "false";
      const icon = cat === "全部" ? "✦" : CATEGORY_ICONS[cat] || "";
      return `
        <button
          type="button"
          class="filter-pill"
          data-category="${escapeHtml(cat)}"
          aria-pressed="${pressed}"
        >
          <span>${icon} ${escapeHtml(cat)}</span>
          <span class="font-mono-tech text-[11px] opacity-75">${count}</span>
        </button>
      `;
    })
    .join("");
}

function createCardHtml(repo, idx) {
  const key = repo.full_name;
  const cat = repo.category || "开发效率优化工具";
  const catIcon = CATEGORY_ICONS[cat] || "📌";
  const featuresHtml = (repo.core_features || [])
    .map((f) => `<li class="text-sm text-zinc-700">${escapeHtml(f)}</li>`)
    .join("");
  const examplesHtml = (repo.usage_examples || [])
    .slice(0, 1)
    .map((ex) => `<li class="text-xs leading-relaxed text-zinc-700">${escapeHtml(ex)}</li>`)
    .join("");

  const hnBadge =
    repo.hn_points > 0 && repo.hn_url
      ? `<a href="${escapeHtml(
          repo.hn_url
        )}" target="_blank" rel="noopener noreferrer" class="font-mono-tech inline-flex items-center gap-1 border border-orange-300 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-800 hover:border-orange-500">
          HN ▲ ${Number(repo.hn_points)}
        </a>`
      : "";

  const mermaidSection = repo.mermaid_diagram
    ? `
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            架构 / 工作流图谱 (README Mermaid)
          </span>
          <button
            type="button"
            data-action="zoom-mermaid"
            data-full-name="${escapeHtml(key)}"
            class="font-mono-tech border border-zinc-300 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700 hover:border-zinc-900 hover:text-zinc-900 cursor-pointer"
          >
            🔍 放大查看
          </button>
        </div>
        <div class="mermaid-box">
          <div id="mermaid-slot-${idx}" class="mermaid-render-target text-xs text-zinc-400">
            渲染流程图中...
          </div>
        </div>
      </div>
    `
    : "";

  return `
    <article class="radar-card" data-repo="${escapeHtml(key)}">
      <header class="radar-card-header">
        <div class="radar-card-top-row">
          <div class="min-w-0 space-y-1">
            <a
              href="${escapeHtml(repo.html_url)}"
              target="_blank"
              rel="noopener noreferrer"
              class="repo-title-link"
            >
              <span>${escapeHtml(repo.full_name)}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                <polyline points="15 3 21 3 21 9" />
                <line x1="10" y1="14" x2="21" y2="3" />
              </svg>
            </a>
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-mono-tech inline-flex items-center border border-zinc-300 bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-zinc-800">
                ${catIcon} ${escapeHtml(cat)}
              </span>
              <span class="font-mono-tech inline-flex items-center border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                ⭐ ${Number(repo.stars || 0).toLocaleString()}
              </span>
              ${hnBadge}
              <span class="font-mono-tech text-[11px] text-zinc-500">
                ${escapeHtml(repo.language || "Multi")} · ${escapeHtml(repo.discovered_date || "")}
              </span>
            </div>
          </div>

          <button
            type="button"
            data-action="toggle-delete"
            data-full-name="${escapeHtml(key)}"
            class="btn-keep-toggle"
            title="点击将该仓库移出保留列表并加入黑名单"
          >
            <span class="label-default">✓ 已保留（点击删除）</span>
            <span class="label-hover">✕ 移出保留并删库</span>
          </button>
        </div>
      </header>

      <div class="space-y-3">
        <p class="text-sm font-semibold leading-relaxed text-zinc-900">
          ${escapeHtml(repo.summary || repo.description || "")}
        </p>

        <div class="border-l-2 border-zinc-900 bg-stone-50 px-3 py-2 space-y-1.5">
          <div class="text-xs leading-relaxed text-zinc-800">
            <span class="font-semibold">🎯 适用场景：</span>${escapeHtml(repo.applicable_scenarios || "通用开发场景")}
          </div>
          <p class="text-xs leading-relaxed text-zinc-600">
            <span class="font-semibold text-zinc-800">🔥 解决痛点：</span>${escapeHtml(repo.pain_point || "")}
          </p>
        </div>

        ${
          featuresHtml
            ? `<div class="space-y-1">
                <div class="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-zinc-500">核心能力</div>
                <ul class="list-disc space-y-1 pl-4">${featuresHtml}</ul>
              </div>`
            : ""
        }

        ${
          examplesHtml
            ? `<div class="border-l-2 border-zinc-900 bg-stone-50 px-3 py-2 space-y-1">
                <div class="text-xs font-semibold text-zinc-900">💡 常用例子</div>
                <ul class="list-disc space-y-1 pl-4">${examplesHtml}</ul>
              </div>`
            : ""
        }

        ${mermaidSection}
      </div>

      <footer class="mt-auto flex items-center justify-between gap-2 border-t border-zinc-200 pt-3">
        <span class="font-mono-tech text-[11px] text-zinc-500">
          Forks ${Number(repo.forks || 0)}
        </span>
        <button
          type="button"
          data-action="preview-xhs-card"
          data-full-name="${escapeHtml(key)}"
          class="inline-flex items-center gap-1.5 border border-zinc-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-zinc-800 transition hover:border-zinc-900 hover:bg-white cursor-pointer"
        >
          <span>🎨 3:4 小红书卡片截图预览</span>
        </button>
      </footer>
    </article>
  `;
}

async function renderCards() {
  const filtered = getFilteredRepos();
  dom.loadingState.hidden = true;

  if (!filtered.length) {
    dom.emptyState.hidden = false;
    dom.cardsGrid.innerHTML = "";
    return;
  }

  dom.emptyState.hidden = true;
  dom.cardsGrid.innerHTML = filtered.map((repo, i) => createCardHtml(repo, i)).join("");

  // 逐一渲染 Mermaid 流程图
  const jobs = filtered.map((repo, i) => {
    if (!repo.mermaid_diagram) return Promise.resolve();
    const slot = document.getElementById(`mermaid-slot-${i}`);
    const safeId = `mmd_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
    return renderMermaidInto(slot, repo.mermaid_diagram, safeId);
  });
  await Promise.all(jobs);
}

async function refreshUI() {
  updateTopMetrics();
  renderCategoryFilters();
  await renderCards();
}

function findRepoByFullName(fullName) {
  const key = String(fullName || "").toLowerCase();
  const inLatest = (state.latestData?.repos || []).find(
    (r) => String(r.full_name || "").toLowerCase() === key
  );
  if (inLatest) return inLatest;
  return (state.archiveRepos || []).find(
    (r) => String(r.full_name || "").toLowerCase() === key
  );
}

function deleteRepo(fullName) {
  const key = String(fullName || "").toLowerCase();
  if (!key) return;
  state.localRestoredSet.delete(key);
  state.localAddedDeletedSet.add(key);
  saveLocalSets();
  refreshUI();
  showUndoToast(fullName);
}

function restoreRepo(fullName) {
  const key = String(fullName || "").toLowerCase();
  if (!key) return;
  state.localAddedDeletedSet.delete(key);
  if (state.remoteDeletedSet.has(key)) {
    state.localRestoredSet.add(key);
  }
  saveLocalSets();
  refreshUI();
  if (dom.trashDialog.open) {
    renderTrashList();
  }
}

function showUndoToast(fullName) {
  state.lastDeletedKey = fullName;
  dom.undoToastText.textContent = `已删除 ${fullName}（待同步至仓库数据库）`;
  dom.undoToast.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    dom.undoToast.hidden = true;
  }, 5500);
}

function openDigestModal() {
  const retained = getScopeRepos();
  const periodLabel = state.latestData?.period_label || "本期精选";
  const digest = buildWeeklyXhsDigest(retained, periodLabel);

  const catCounts = new Map();
  for (const r of retained) {
    const cat = STANDARD_CATEGORIES.includes(r.category)
      ? r.category
      : "开发效率优化工具";
    catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
  }

  dom.digestDialogSubtitle.textContent = `基于当前${
    state.scope === "latest" ? "本周精选" : "全量归档"
  }保留池（共 ${retained.length} 项）按技术分类自动聚合生成`;
  dom.digestCategoryPills.innerHTML = [...catCounts.entries()]
    .map(
      ([cat, count]) =>
        `<span class="dep-pill">${CATEGORY_ICONS[cat] || "📌"} ${escapeHtml(
          cat
        )} · ${count}</span>`
    )
    .join("");

  dom.digestTextarea.value = digest;
  dom.digestCharCount.textContent = `${digest.length} 字`;
  dom.btnCopyDigest.textContent = "📋 一键复制周刊文案";
  dom.digestDialog.showModal();
}

function openTrashModal() {
  renderTrashList();
  dom.trashDialog.showModal();
}

function renderTrashList() {
  const effectiveDeleted = [...getEffectiveDeletedSet()].sort();
  if (!effectiveDeleted.length) {
    dom.trashList.innerHTML =
      '<div class="border border-dashed border-zinc-300 bg-white p-6 text-center text-xs text-zinc-500">当前回收区为空。</div>';
    return;
  }

  dom.trashList.innerHTML = effectiveDeleted
    .map((key) => {
      const repoObj = findRepoByFullName(key);
      const isPending = !state.remoteDeletedSet.has(key);
      const badge = isPending
        ? '<span class="font-mono-tech bg-amber-50 border border-amber-300 px-1.5 py-0.5 text-[10px] text-amber-800">待同步删库</span>'
        : '<span class="font-mono-tech bg-zinc-100 border border-zinc-300 px-1.5 py-0.5 text-[10px] text-zinc-600">已在黑名单</span>';
      return `
        <div class="flex items-center justify-between gap-3 border border-zinc-200 bg-white px-3 py-2.5">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="font-mono-tech truncate text-xs font-semibold text-zinc-900">${escapeHtml(
                repoObj?.full_name || key
              )}</span>
              ${badge}
            </div>
            ${
              repoObj?.summary
                ? `<p class="mt-0.5 truncate text-[11px] text-zinc-500">${escapeHtml(
                    repoObj.summary
                  )}</p>`
                : ""
            }
          </div>
          <button
            type="button"
            data-action="restore-repo"
            data-full-name="${escapeHtml(key)}"
            class="shrink-0 border border-zinc-300 bg-stone-50 px-2.5 py-1 text-xs font-semibold text-zinc-800 hover:border-zinc-900 cursor-pointer"
          >
            ↩ 恢复保留
          </button>
        </div>
      `;
    })
    .join("");
}

async function openXhsCardModal(repo) {
  state.activeXhsRepo = repo;
  dom.xhsCardPreview.hidden = true;
  dom.xhsCardHint.hidden = true;
  dom.xhsCardLoading.hidden = false;
  dom.xhsCardLoading.textContent = "正在生成卡片图片…";
  dom.btnDownloadXhs.disabled = true;
  dom.btnDownloadXhs.dataset.href = "";
  // 必须先 showModal，否则 dialog 内部 display:none，html2canvas 无法渲染
  dom.xhsCardDialog.showModal();
  await renderXhsCardPreview();
}

async function renderXhsCardPreview() {
  const repo = state.activeXhsRepo;
  if (!repo) return;

  const isDark = state.cardTheme === "dark";
  const mutedText = isDark ? "text-zinc-300" : "text-zinc-600";
  const boxStyle = isDark
    ? "border-zinc-700 bg-zinc-900/70"
    : "border-zinc-300 bg-white/85";
  const pillStyle = isDark
    ? "border-zinc-700 bg-zinc-800 text-zinc-200"
    : "border-zinc-300 bg-white text-zinc-800";

  const features = (repo.core_features || []).slice(0, 3);
  const firstExample = (repo.usage_examples || [])[0] || "";

  dom.xhsCardMount.innerHTML = `
    <div class="xhs-card-frame" data-theme="${escapeHtml(state.cardTheme)}">
      <div class="flex-1 flex flex-col justify-between gap-5">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono-tech border px-3 py-1 text-sm font-bold uppercase tracking-wider ${pillStyle}">
            ${CATEGORY_ICONS[repo.category] || "📌"} ${escapeHtml(repo.category || "开源精选")}
          </span>
          <span class="font-mono-tech text-2xl font-bold">⭐ ${Number(repo.stars || 0).toLocaleString()}</span>
        </div>

        <div>
          <div class="font-mono-tech text-base ${mutedText}">${escapeHtml(repo.owner || "")} /</div>
          <h2 class="text-5xl font-extrabold leading-tight tracking-tight">${escapeHtml(repo.name)}</h2>
        </div>

        <p class="text-xl font-semibold leading-relaxed">
          ${escapeHtml(repo.summary || "")}
        </p>

        <div class="border-2 p-5 space-y-2 ${boxStyle}">
          <div class="text-lg leading-relaxed">
            <span class="font-bold">🎯 适用：</span>${escapeHtml(repo.applicable_scenarios || "")}
          </div>
          ${
            repo.pain_point
              ? `<p class="text-lg leading-relaxed ${mutedText}"><span class="font-bold">🔥 解决痛点：</span>${escapeHtml(
                  repo.pain_point
                )}</p>`
              : ""
          }
        </div>

        <div class="border-2 p-5 space-y-2 ${boxStyle}">
          <div class="text-lg font-bold">✨ 核心亮点</div>
          <ul class="list-disc pl-6 space-y-1.5 text-lg leading-relaxed ${mutedText}">
            ${features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}
          </ul>
        </div>

        ${
          firstExample
            ? `<div class="border-2 p-5 ${boxStyle}">
                <div class="text-lg font-bold">💡 常用例子</div>
                <p class="mt-1.5 text-lg leading-relaxed ${mutedText}">${escapeHtml(
                  firstExample
                )}</p>
              </div>`
            : ""
        }
      </div>

      <div class="flex items-center justify-between border-t pt-3 font-mono-tech text-sm ${mutedText}" style="border-color: currentColor; opacity: 0.78;">
        <span>github.com/${escapeHtml(repo.full_name)}</span>
        <span>${escapeHtml(state.latestData?.period_label || "")}</span>
      </div>
    </div>
  `;

  // 等待 DOM 布局完成，再用 html2canvas 渲染成图片
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const frame = dom.xhsCardMount.querySelector(".xhs-card-frame");
  if (!frame) return;

  try {
    const canvas = await html2canvas(frame, {
      backgroundColor: null,
      scale: 2,
      useCORS: true,
      logging: false,
    });
    // 用 blob URL 而非 data URL：移动端（尤其 iOS）不认 data URL 下载，
    // blob URL 才能被识别为可下载/可长按保存的资源。
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("canvas.toBlob 返回空");
    if (state.xhsCardBlobUrl) URL.revokeObjectURL(state.xhsCardBlobUrl);
    const url = URL.createObjectURL(blob);
    state.xhsCardBlobUrl = url;
    dom.xhsCardPreview.src = url;
    dom.xhsCardPreview.hidden = false;
    dom.xhsCardLoading.hidden = true;
    dom.xhsCardHint.hidden = false;
    dom.btnDownloadXhs.disabled = false;
    dom.btnDownloadXhs.dataset.href = url;
  } catch (err) {
    console.warn("小红书卡片渲染失败：", err);
    dom.xhsCardLoading.hidden = false;
    dom.xhsCardLoading.textContent = "卡片图片生成失败，请重试";
  }
}

async function openMermaidModal(repo) {
  dom.mermaidDialogRepo.textContent = repo.full_name;
  dom.mermaidLightboxCode.textContent = repo.mermaid_diagram || "";
  dom.mermaidLightboxSvg.innerHTML = '<div class="text-xs text-zinc-500">正在渲染大图...</div>';
  dom.mermaidDialog.showModal();
  const safeId = `mmd_zoom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await renderMermaidInto(dom.mermaidLightboxSvg, repo.mermaid_diagram, safeId);
}

function buildExportPayloads() {
  const effectiveDeleted = getEffectiveDeletedSet();
  const deletedList = [...effectiveDeleted].sort();

  const filteredArchive = (state.archiveRepos || []).filter(
    (r) => !effectiveDeleted.has(String(r.full_name || "").toLowerCase())
  );

  const filteredLatestRepos = (state.latestData?.repos || []).filter(
    (r) => !effectiveDeleted.has(String(r.full_name || "").toLowerCase())
  );

  const periodLabel = state.latestData?.period_label || "";
  const updatedLatest = {
    ...(state.latestData || {}),
    total_count: filteredLatestRepos.length,
    repos: filteredLatestRepos,
    weekly_xhs_digest: buildWeeklyXhsDigest(filteredLatestRepos, periodLabel),
  };

  return { deletedList, filteredArchive, updatedLatest };
}

function downloadJsonFile(filename, dataObj) {
  const blob = new Blob([JSON.stringify(dataObj, null, 2) + "\n"], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function guessRepoFromLocation() {
  const host = window.location.hostname;
  const parts = window.location.pathname.split("/").filter(Boolean);
  if (host.endsWith(".github.io") && parts.length >= 1) {
    const owner = host.replace(".github.io", "");
    return `${owner}/${parts[0]}`;
  }
  return "";
}

function openSyncModal() {
  const effectiveDeleted = getEffectiveDeletedSet();
  const pending = getPendingSyncCount();
  const { filteredArchive } = buildExportPayloads();

  dom.syncSummaryText.textContent = `当前待同步变更 ${pending} 项 · 同步后 archive.json 将保留 ${filteredArchive.length} 个项目，deleted_repos.json 黑名单共 ${effectiveDeleted.size} 个仓库。`;
  dom.syncStatusMsg.textContent = "";

  const savedRepo = localStorage.getItem(STORAGE_KEYS.GH_REPO) || guessRepoFromLocation();
  const savedBranch = localStorage.getItem(STORAGE_KEYS.GH_BRANCH) || "main";
  const savedToken = localStorage.getItem(STORAGE_KEYS.GH_TOKEN) || "";

  dom.ghRepoInput.value = savedRepo;
  dom.ghBranchInput.value = savedBranch;
  dom.ghTokenInput.value = savedToken;

  dom.syncDialog.showModal();
}

async function putGitHubFile({ repo, branch, token, path, contentObj, message }) {
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${path}`;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };

  let sha = undefined;
  const getResp = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, {
    headers,
  });
  if (getResp.ok) {
    const meta = await getResp.json();
    sha = meta.sha;
  } else if (getResp.status !== 404) {
    const errText = await getResp.text();
    throw new Error(`读取 ${path} SHA 失败 (${getResp.status}): ${errText}`);
  }

  const body = {
    message,
    content: utf8ToBase64(JSON.stringify(contentObj, null, 2) + "\n"),
    branch,
  };
  if (sha) body.sha = sha;

  const putResp = await fetch(apiUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify(body),
  });
  if (!putResp.ok) {
    const errText = await putResp.text();
    throw new Error(`写入 ${path} 失败 (${putResp.status}): ${errText}`);
  }
  return putResp.json();
}

async function syncToGitHub() {
  const repo = dom.ghRepoInput.value.trim();
  const branch = dom.ghBranchInput.value.trim() || "main";
  const token = dom.ghTokenInput.value.trim();

  if (!repo || !repo.includes("/")) {
    dom.syncStatusMsg.textContent = "请填写正确的仓库名，格式如 owner/repo";
    return;
  }
  if (!token) {
    dom.syncStatusMsg.textContent = "请输入具备 repo 权限的 GitHub Token";
    return;
  }

  localStorage.setItem(STORAGE_KEYS.GH_REPO, repo);
  localStorage.setItem(STORAGE_KEYS.GH_BRANCH, branch);
  localStorage.setItem(STORAGE_KEYS.GH_TOKEN, token);

  dom.btnSyncGithub.disabled = true;
  dom.syncStatusMsg.textContent = "正在同步至 GitHub 仓库...";

  try {
    const { deletedList, filteredArchive, updatedLatest } = buildExportPayloads();

    await putGitHubFile({
      repo,
      branch,
      token,
      path: "docs/data/deleted_repos.json",
      contentObj: deletedList,
      message: "chore(radar): sync deleted_repos blacklist from workbench",
    });

    await putGitHubFile({
      repo,
      branch,
      token,
      path: "docs/data/archive.json",
      contentObj: filteredArchive,
      message: "chore(radar): prune deleted repos from archive.json",
    });

    await putGitHubFile({
      repo,
      branch,
      token,
      path: "docs/data/latest.json",
      contentObj: updatedLatest,
      message: "chore(radar): update latest.json after workbench curation",
    });

    // 更新本地状态基准
    state.remoteDeletedSet = new Set(deletedList.map((s) => s.toLowerCase()));
    state.localAddedDeletedSet.clear();
    state.localRestoredSet.clear();
    state.archiveRepos = filteredArchive;
    state.latestData = updatedLatest;
    saveLocalSets();
    await refreshUI();

    dom.syncStatusMsg.textContent = "✓ 已成功写入 GitHub 仓库并刷新本地视图！";
    dom.syncSummaryText.textContent = `同步完成！archive.json 当前保留 ${filteredArchive.length} 个项目，deleted_repos.json 共 ${deletedList.length} 个黑名单仓库。`;
  } catch (err) {
    console.error(err);
    dom.syncStatusMsg.textContent = `同步失败：${err.message}`;
  } finally {
    dom.btnSyncGithub.disabled = false;
  }
}

function setupLightDismissFallback() {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && outside(e, dialog)) {
        dialog.close();
      }
    });
  }
}

function bindEvents() {
  setupLightDismissFallback();

  dom.scopeLatest.addEventListener("click", () => {
    state.scope = "latest";
    state.selectedCategory = "全部";
    dom.scopeLatest.setAttribute("aria-pressed", "true");
    dom.scopeLatest.className =
      "scope-btn px-3 py-1.5 text-xs font-semibold bg-zinc-900 text-stone-50 cursor-pointer";
    dom.scopeArchive.setAttribute("aria-pressed", "false");
    dom.scopeArchive.className =
      "scope-btn px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:text-zinc-900 cursor-pointer";
    refreshUI();
  });

  dom.scopeArchive.addEventListener("click", () => {
    state.scope = "archive";
    state.selectedCategory = "全部";
    dom.scopeArchive.setAttribute("aria-pressed", "true");
    dom.scopeArchive.className =
      "scope-btn px-3 py-1.5 text-xs font-semibold bg-zinc-900 text-stone-50 cursor-pointer";
    dom.scopeLatest.setAttribute("aria-pressed", "false");
    dom.scopeLatest.className =
      "scope-btn px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:text-zinc-900 cursor-pointer";
    refreshUI();
  });

  dom.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderCards();
  });

  dom.categoryFilters.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-category]");
    if (!btn) return;
    state.selectedCategory = btn.dataset.category;
    renderCategoryFilters();
    renderCards();
  });

  dom.cardsGrid.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const fullName = btn.dataset.fullName;
    const repo = findRepoByFullName(fullName);

    if (action === "toggle-delete") {
      deleteRepo(fullName);
    } else if (action === "preview-xhs-card" && repo) {
      openXhsCardModal(repo);
    } else if (action === "zoom-mermaid" && repo) {
      openMermaidModal(repo);
    }
  });

  dom.btnGenerateDigest.addEventListener("click", openDigestModal);
  dom.btnRegenerateDigest.addEventListener("click", openDigestModal);

  dom.digestTextarea.addEventListener("input", () => {
    dom.digestCharCount.textContent = `${dom.digestTextarea.value.length} 字`;
  });

  dom.btnCopyDigest.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(dom.digestTextarea.value);
      dom.btnCopyDigest.textContent = "✓ 已复制到剪贴板";
      setTimeout(() => {
        dom.btnCopyDigest.textContent = "📋 一键复制周刊文案";
      }, 2000);
    } catch {
      dom.digestTextarea.select();
      document.execCommand("copy");
      dom.btnCopyDigest.textContent = "✓ 已复制";
    }
  });

  dom.btnOpenSync.addEventListener("click", openSyncModal);
  dom.btnSyncGithub.addEventListener("click", syncToGitHub);
  dom.btnClearToken.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEYS.GH_TOKEN);
    dom.ghTokenInput.value = "";
    dom.syncStatusMsg.textContent = "已清除浏览器缓存的 Token。";
  });

  dom.btnDownloadArchive.addEventListener("click", () => {
    const { filteredArchive } = buildExportPayloads();
    downloadJsonFile("archive.json", filteredArchive);
  });
  dom.btnDownloadDeleted.addEventListener("click", () => {
    const { deletedList } = buildExportPayloads();
    downloadJsonFile("deleted_repos.json", deletedList);
  });
  dom.btnDownloadLatest.addEventListener("click", () => {
    const { updatedLatest } = buildExportPayloads();
    downloadJsonFile("latest.json", updatedLatest);
  });

  dom.btnOpenTrash.addEventListener("click", openTrashModal);
  dom.trashList.addEventListener("click", (e) => {
    const btn = e.target.closest('button[data-action="restore-repo"]');
    if (!btn) return;
    restoreRepo(btn.dataset.fullName);
  });

  dom.btnUndoToast.addEventListener("click", () => {
    if (state.lastDeletedKey) {
      restoreRepo(state.lastDeletedKey);
    }
    dom.undoToast.hidden = true;
  });

  document.querySelectorAll(".card-theme-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.cardTheme = btn.dataset.cardTheme;
      document.querySelectorAll(".card-theme-btn").forEach((b) => {
        b.setAttribute("aria-pressed", b === btn ? "true" : "false");
      });
      dom.xhsCardPreview.hidden = true;
      dom.xhsCardHint.hidden = true;
      dom.xhsCardLoading.hidden = false;
      dom.xhsCardLoading.textContent = "正在生成卡片图片…";
      dom.btnDownloadXhs.disabled = true;
      await renderXhsCardPreview();
    });
  });

  dom.btnDownloadXhs.addEventListener("click", () => {
    const href = dom.btnDownloadXhs.dataset.href;
    if (!href) return;
    const a = document.createElement("a");
    a.href = href;
    a.download = `${state.activeXhsRepo?.name || "xhs-card"}-3x4.png`;
    // 新标签打开：iOS 忽略 download 属性时会跳到图片查看器，用户可长按保存，不会丢失当前页面
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
}

async function fetchJsonSafe(path, fallback) {
  try {
    const resp = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) return fallback;
    return await resp.json();
  } catch {
    return fallback;
  }
}

async function bootstrap() {
  loadLocalSets();
  bindEvents();

  const [, latest, archive, deleted] = await Promise.all([
    initMermaid(),
    fetchJsonSafe("./data/latest.json", {
      generated_at: "",
      period_label: "暂无数据",
      total_count: 0,
      repos: [],
      weekly_xhs_digest: "",
    }),
    fetchJsonSafe("./data/archive.json", []),
    fetchJsonSafe("./data/deleted_repos.json", []),
  ]);

  state.latestData = latest;
  state.archiveRepos = Array.isArray(archive) ? archive : [];
  state.remoteDeletedSet = new Set(
    (Array.isArray(deleted) ? deleted : []).map((s) => String(s).toLowerCase())
  );

  await refreshUI();
}

bootstrap();
