/**
 * SearchSettings - 搜索设置
 *
 * 包含：
 * 1. 默认命令行工具（cmd / PowerShell）
 * 2. 网络搜索模式（冒号 / 关键字）
 * 3. 默认搜索引擎
 * 4. 搜索引擎管理（增删改查）
 * 5. 使用提示
 */
import { useEffect, useState } from "react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import type { ShellKind, SearchMode } from "../../types/settings";
import { listSearchEngines, saveSearchEngines } from "../../services/sysService";
import type { SearchEngine } from "../../types/search-engine";
import { toMessage } from "../../utils/error";

export function SearchSettings() {
  const { settings, update } = useSettingsStore();
  const [draft, setDraft] = useState<SearchEngine | null>(null);
  const [saving, setSaving] = useState(false);

  // 初次挂载时同步（用 store 里的数据），避免延迟
  useEffect(() => {
    if (settings.searchEngines.length === 0) {
      listSearchEngines()
        .then((engines) => update({ searchEngines: engines }))
        .catch((e) => {
          console.warn("同步搜索引擎失败：", toMessage(e));
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const SHELL_OPTIONS: { value: ShellKind; label: string }[] = [
    { value: "cmd", label: "命令提示符" },
    { value: "powershell", label: "PowerShell" },
  ];

  const SEARCH_MODE_OPTIONS: {
    value: SearchMode;
    label: string;
    hint: string;
  }[] = [
    {
      value: "colonkeyword",
      label: "冒号 + 关键字 + 空格",
      hint: '输入 "关键字 + 空格" 使用引擎搜索，例如使用谷歌搜索，输入 "g" 或 "g "，然后按下空格键，进入网络搜索模式。',
    },
    {
      value: "keywordonly",
      label: "关键字 + 空格",
      hint: '可输入引擎的 key 或 name 触发搜索（如 "g"、"google"、"baidu" 都可触发）。',
    },
  ];

  // 搜索设置被修改时立即持久化
  const handleSetSearch = async <K extends keyof typeof settings.general>(
    key: K,
    value: (typeof settings.general)[K],
  ) => {
    try {
      await update({
        general: { ...settings.general, [key]: value },
      });
    } catch (e) {
      window.alert(`更新失败：${toMessage(e)}`);
    }
  };

  const persistEngines = async (next: SearchEngine[]) => {
    setSaving(true);
    try {
      await update({ searchEngines: next });
      await saveSearchEngines(next);
    } catch (e) {
      window.alert(`保存失败：${toMessage(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleAddEngine = () => {
    setDraft({
      key: "",
      name: "",
      description: "",
      urlTemplate: "https://example.com/search?q={q}",
      isBuiltIn: false,
    });
  };

  const handleEditEngine = (engine: SearchEngine) => {
    setDraft({ ...engine });
  };

  const handleDeleteEngine = async (key: string) => {
    const engine = settings.searchEngines.find((e) => e.key === key);
    if (!engine) return;
    if (engine.isBuiltIn) {
      window.alert("内置引擎不能删除");
      return;
    }
    if (!confirm(`确认删除「${engine.name}」搜索引擎？`)) return;
    const next = settings.searchEngines.filter((e) => e.key !== key);
    await persistEngines(next);
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    const key = draft.key.trim().toLowerCase();
    const name = draft.name.trim();
    const url = draft.urlTemplate.trim();

    if (!key) {
      window.alert("触发关键字（key）不能为空");
      return;
    }
    if (!name) {
      window.alert("显示名（name）不能为空");
      return;
    }
    if (!url.includes("{q}")) {
      window.alert("URL 模板必须包含 {q} 占位符");
      return;
    }

    const conflict = settings.searchEngines.find(
      (e) => e.key === key && e.key !== draft.key,
    );
    if (conflict) {
      window.alert(`关键字 "${key}" 已被占用`);
      return;
    }

    const edited: SearchEngine = {
      ...draft,
      key,
      name,
      description: draft.description.trim(),
      urlTemplate: url,
    };

    const existingIdx = settings.searchEngines.findIndex(
      (e) => e.key === draft.key,
    );
    let next: SearchEngine[];
    if (existingIdx >= 0) {
      next = [...settings.searchEngines];
      next[existingIdx] = edited;
    } else {
      next = [...settings.searchEngines, edited];
    }
    await persistEngines(next);
    setDraft(null);
  };

  return (
    <div className="space-y-8">
      {/* 搜索行为 */}
      <Section title="搜索行为">
        <SelectField
          label="默认命令行工具"
          hint='在搜索框输入 "> + 命令" 时使用的 Shell'
          value={settings.general.defaultShell}
          options={SHELL_OPTIONS}
          onChange={(v) =>
            handleSetSearch("defaultShell", v as ShellKind)
          }
        />
        <SelectField
          label="网络搜索模式"
          hint={
            SEARCH_MODE_OPTIONS.find(
              (o) => o.value === settings.general.searchMode,
            )?.hint
          }
          value={settings.general.searchMode}
          options={SEARCH_MODE_OPTIONS}
          onChange={(v) =>
            handleSetSearch("searchMode", v as SearchMode)
          }
        />
        <SelectField
          label="默认搜索引擎"
          hint="无匹配结果时按 Enter 调用的引擎"
          value={settings.general.defaultSearchEngineKey}
          options={settings.searchEngines.map((e) => ({
            value: e.key,
            label: `${e.name} (${e.key})`,
          }))}
          onChange={(v) =>
            handleSetSearch("defaultSearchEngineKey", v as string)
          }
        />

        <div
          className="mt-3 rounded-md p-3 text-xs"
          style={{
            backgroundColor: "var(--surface-secondary, rgba(0,0,0,0.03))",
            color: "var(--text-secondary)",
            lineHeight: 1.7,
          }}
        >
          <div className="mb-1 font-medium">💡 搜索提示</div>
          <div>
            <b>命令行模式</b>：在「快速搜索」或「搜索」中使用
            <code
              className="mx-1 rounded px-1.5 py-0.5"
              style={{ backgroundColor: "rgba(0,0,0,0.08)" }}
            >
              &gt; + 空格
            </code>
            进入命令行模式。
          </div>
          <div className="mt-1">
            <b>网络搜索</b>：输入
            <code
              className="mx-1 rounded px-1.5 py-0.5"
              style={{ backgroundColor: "rgba(0,0,0,0.08)" }}
            >
              g hello
            </code>
            直接用 Google 搜索 hello。
          </div>
        </div>
      </Section>

      {/* 搜索源管理 */}
      <Section title="搜索源">
        <div className="mb-3 flex items-center justify-between">
          <p
            className="text-xs"
            style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
          >
            管理可用的搜索引擎，key 是在搜索框中触发的短码
          </p>
          <button
            type="button"
            onClick={handleAddEngine}
            className="rounded px-3 py-1 text-xs transition-hover"
            style={{
              backgroundColor: "var(--accent, #007AFF)",
              color: "white",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.opacity = "0.85";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.opacity = "1";
            }}
          >
            新增
          </button>
        </div>

        <div
          className="overflow-hidden rounded-md"
          style={{
            border: "1px solid var(--border, rgba(0,0,0,0.1))",
          }}
        >
          <table className="w-full text-sm">
            <thead>
              <tr
                style={{
                  backgroundColor: "var(--hover, rgba(0,0,0,0.03))",
                  color: "var(--text-secondary)",
                }}
              >
                <th className="px-3 py-2 text-left text-xs font-medium">
                  关键字
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium">
                  名称
                </th>
                <th className="px-3 py-2 text-left text-xs font-medium">
                  描述
                </th>
                <th className="w-20 px-3 py-2 text-right text-xs font-medium">
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {settings.searchEngines.map((e) => (
                <tr
                  key={e.key}
                  className="border-t"
                  style={{ borderColor: "var(--border, rgba(0,0,0,0.06))" }}
                >
                  <td
                    className="px-3 py-2 font-mono"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {e.key}
                    {e.isBuiltIn && (
                      <span
                        className="ml-2 rounded px-1.5 py-0.5 text-2xs"
                        style={{
                          backgroundColor: "rgba(0,122,255,0.15)",
                          color: "var(--accent, #007AFF)",
                        }}
                      >
                        内置
                      </span>
                    )}
                  </td>
                  <td style={{ color: "var(--text-primary)" }}>{e.name}</td>
                  <td
                    className="text-xs"
                    style={{
                      color: "var(--text-tertiary, rgba(0,0,0,0.5))",
                    }}
                  >
                    {e.description}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => handleEditEngine(e)}
                      className="mr-1 text-xs transition-hover hover:opacity-70"
                      style={{ color: "var(--accent, #007AFF)" }}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEngine(e.key)}
                      disabled={e.isBuiltIn}
                      className="text-xs transition-hover hover:opacity-70 disabled:opacity-30"
                      style={{ color: "#FF3B30" }}
                    >
                      删除
                    </button>
                  </td>
                </tr>
              ))}
              {settings.searchEngines.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-6 text-center text-xs"
                    style={{
                      color: "var(--text-tertiary, rgba(0,0,0,0.45))",
                    }}
                  >
                    还没有搜索引擎，点「新增」添加一个
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Section>

      {/* 编辑弹窗 */}
      {draft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
          onClick={() => setDraft(null)}
        >
          <div
            className="w-[480px] max-w-[92vw] rounded-lg p-5 shadow-2xl"
            style={{
              backgroundColor: "var(--surface, white)",
              color: "var(--text-primary)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="mb-4 text-base font-medium">
              {settings.searchEngines.find((e) => e.key === draft.key)
                ? "编辑搜索引擎"
                : "新增搜索引擎"}
            </h3>
            <div className="space-y-3">
              <Field
                label="触发关键字（key）"
                hint="用户输入 `<key> 搜索词` 触发（例: g / b / bing）"
              >
                <input
                  type="text"
                  value={draft.key}
                  onChange={(e) =>
                    setDraft({ ...draft, key: e.target.value })
                  }
                  disabled={draft.isBuiltIn}
                  className="w-full rounded border px-3 py-1.5 text-sm font-mono"
                  style={{
                    borderColor: "var(--border, rgba(0,0,0,0.12))",
                    backgroundColor: "var(--surface, white)",
                    color: "var(--text-primary)",
                  }}
                />
              </Field>
              <Field
                label="名称（name）"
                hint="可作为关键字触发（如 google / baidu）"
              >
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) =>
                    setDraft({ ...draft, name: e.target.value })
                  }
                  className="w-full rounded border px-3 py-1.5 text-sm"
                  style={{
                    borderColor: "var(--border, rgba(0,0,0,0.12))",
                    backgroundColor: "var(--surface, white)",
                    color: "var(--text-primary)",
                  }}
                />
              </Field>
              <Field label="描述">
                <input
                  type="text"
                  value={draft.description}
                  onChange={(e) =>
                    setDraft({ ...draft, description: e.target.value })
                  }
                  className="w-full rounded border px-3 py-1.5 text-sm"
                  style={{
                    borderColor: "var(--border, rgba(0,0,0,0.12))",
                    backgroundColor: "var(--surface, white)",
                    color: "var(--text-primary)",
                  }}
                />
              </Field>
              <Field
                label="URL 模板"
                hint='必须含 {q} 占位符，会被替换为 URL 编码后的搜索词'
              >
                <input
                  type="text"
                  value={draft.urlTemplate}
                  onChange={(e) =>
                    setDraft({ ...draft, urlTemplate: e.target.value })
                  }
                  className="w-full rounded border px-3 py-1.5 font-mono text-xs"
                  style={{
                    borderColor: "var(--border, rgba(0,0,0,0.12))",
                    backgroundColor: "var(--surface, white)",
                    color: "var(--text-primary)",
                  }}
                />
              </Field>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="rounded px-3 py-1.5 text-sm transition-hover"
                style={{
                  backgroundColor: "var(--hover, rgba(0,0,0,0.06))",
                  color: "var(--text-primary)",
                }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={saving}
                className="rounded px-3 py-1.5 text-sm transition-hover disabled:opacity-50"
                style={{
                  backgroundColor: "var(--accent, #007AFF)",
                  color: "white",
                }}
              >
                {saving ? "保存中…" : "保存"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =============================================================
// 内部小组件
// =============================================================

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3
        className="mb-3 text-sm font-medium"
        style={{ color: "var(--text-secondary)" }}
      >
        {title}
      </h3>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        className="mb-1 block text-xs"
        style={{ color: "var(--text-secondary)" }}
      >
        {label}
      </label>
      {children}
      {hint && (
        <p
          className="mt-1 text-2xs"
          style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
        >
          {hint}
        </p>
      )}
    </div>
  );
}

function SelectField<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <div
      className="rounded-md px-3 py-2.5"
      style={{ backgroundColor: "var(--hover, rgba(0,0,0,0.03))" }}
    >
      <div className="mb-1.5">
        <div className="text-sm" style={{ color: "var(--text-primary)" }}>
          {label}
        </div>
        {hint && (
          <div
            className="mt-0.5 text-xs"
            style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
          >
            {hint}
          </div>
        )}
      </div>
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded border px-3 py-1.5 text-sm"
          style={{
            backgroundColor: "var(--surface, white)",
            borderColor: "var(--border, rgba(0,0,0,0.12))",
            color: "var(--text-primary)",
          }}
        >
          <span>{current?.label ?? value}</span>
          <span style={{ color: "var(--text-tertiary)" }}>▾</span>
        </button>
        {open && (
          <>
            <div
              className="fixed inset-0 z-10"
              onClick={() => setOpen(false)}
            />
            <div
              className="absolute z-20 mt-1 w-full overflow-hidden rounded shadow-lg"
              style={{
                backgroundColor: "var(--surface, white)",
                border: "1px solid var(--border, rgba(0,0,0,0.12))",
              }}
            >
              {options.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-hover"
                  style={{
                    color: "var(--text-primary)",
                    backgroundColor:
                      o.value === value
                        ? "var(--accent, #007AFF)"
                        : "transparent",
                  }}
                  onMouseEnter={(e) => {
                    if (o.value !== value) {
                      e.currentTarget.style.backgroundColor =
                        "var(--hover, rgba(0,0,0,0.06))";
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (o.value !== value) {
                      e.currentTarget.style.backgroundColor = "transparent";
                    }
                  }}
                >
                  {o.value === value && (
                    <span style={{ color: "white" }}>✓</span>
                  )}
                  <span
                    style={{ color: o.value === value ? "white" : undefined }}
                  >
                    {o.label}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
