/**
 * DataSettings - 数据设置
 *
 * - 备份目录配置（可修改）
 * - 自动备份开关 + 间隔
 * - 立即备份 / 打开数据目录
 * - 备份历史 + 恢复 + 删除
 * - 迁移整个数据目录到新位置
 */
import { useEffect, useState } from "react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import {
  getDataDir,
  openDataDir,
  openPath,
  getDirSize,
  backupNow,
  listBackups,
  deleteBackup,
  restoreBackup,
  setBackupDir,
  getBackupDir,
  migrateDataDir,
  type BackupInfo,
} from "../../services/dataService";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Section, Row, Toggle, NumberInput, Button, Note } from "./ui";
import { toMessage } from "../../utils/error";

type BusyKind = "backup" | "open" | "restore" | "delete" | "setDir" | "migrate" | null;

export function DataSettings() {
  const { settings, update, isLoading, error: settingsError } = useSettingsStore();
  const d = settings.data;
  const [busy, setBusy] = useState<BusyKind>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resolvedDataDir, setResolvedDataDir] = useState<string>("");
  const [resolvedBackupDir, setResolvedBackupDir] = useState<string>("");
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [restoringPath, setRestoringPath] = useState<string | null>(null);
  // 实时占用空间（字节；null = 还没算出来）
  const [dataDirSize, setDataDirSize] = useState<number | null>(null);
  const [backupDirSize, setBackupDirSize] = useState<number | null>(null);
  const [sizeComputing, setSizeComputing] = useState(false);
  // 保存状态指示（参考 AppearanceSettings，给用户清晰反馈）
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveMsg, setSaveMsg] = useState<string>("");

  /** 带保存状态反馈的 update */
  const updateWithStatus = async (
    partial: Parameters<typeof update>[0],
    successMsg = "已保存 ✓（重启后保持）",
  ) => {
    setSaveState("saving");
    setSaveMsg("正在保存…");
    try {
      await update(partial);
      setSaveState("saved");
      setSaveMsg(successMsg);
      setTimeout(() => {
        setSaveState((s) => (s === "saved" ? "idle" : s));
        setSaveMsg("");
      }, 1800);
    } catch (e) {
      setSaveState("error");
      setSaveMsg("保存失败：" + (e instanceof Error ? e.message : String(e)));
    }
  };

  const refresh = () => {
    getDataDir().then(setResolvedDataDir).catch(() => {});
    getBackupDir().then(setResolvedBackupDir).catch(() => {});
    listBackups().then(setBackups).catch(() => {});
  };

  /** 计算两个目录的实时占用空间（递归扫描所有文件） */
  const refreshSizes = async () => {
    setSizeComputing(true);
    try {
      const tasks: Array<Promise<void>> = [];
      if (resolvedDataDir) {
        tasks.push(
          getDirSize(resolvedDataDir)
            .then((n) => setDataDirSize(n))
            .catch((e) => {
              console.warn("getDataDirSize 失败：", e);
              // 保持旧值，不清空
            }),
        );
      }
      if (resolvedBackupDir) {
        tasks.push(
          getDirSize(resolvedBackupDir)
            .then((n) => setBackupDirSize(n))
            .catch((e) => {
              console.warn("getBackupDirSize 失败：", e);
            }),
        );
      }
      await Promise.all(tasks);
    } finally {
      setSizeComputing(false);
    }
  };

  useEffect(refresh, []);

  // 当路径解析出来后立刻算一次
  useEffect(() => {
    if (resolvedDataDir || resolvedBackupDir) {
      refreshSizes();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedDataDir, resolvedBackupDir]);

  // 每 30 秒自动刷新一次（不打扰用户；备份/恢复后也会跟着更新）
  useEffect(() => {
    const timer = setInterval(() => {
      if (resolvedDataDir || resolvedBackupDir) refreshSizes();
    }, 30_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedDataDir, resolvedBackupDir]);

  const handleBackup = async () => {
    setBusy("backup");
    setError(null);
    setInfo(null);
    try {
      const result = await backupNow();
      setInfo(`备份成功：${result}`);
      await updateWithStatus(
        { data: { ...d, lastBackupTime: new Date().toISOString() } },
        "已记录备份时间 ✓",
      );
      refresh();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const handleOpenDataDir = async () => {
    setBusy("open");
    setError(null);
    try {
      await openDataDir();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const handleOpenBackupDir = async () => {
    if (!resolvedBackupDir) return;
    setError(null);
    try {
      // 走 dataService.openPath（已正确包装 args={path}）
      await openPath(resolvedBackupDir);
    } catch (e) {
      setError("打开失败：" + toMessage(e));
    }
  };

  const handleChooseBackupDir = async () => {
    setError(null);
    setInfo(null);
    try {
      const picked = await openDialog({ directory: true, multiple: false });
      if (typeof picked === "string" && picked.length > 0) {
        setBusy("setDir");
        await setBackupDir(picked);
        setInfo(`已更新备份目录：${picked}`);
        refresh();
      }
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async (path: string) => {
    if (
      !window.confirm(
        "确定从该备份恢复？\n\n恢复会覆盖当前数据库，恢复前会自动创建安全快照。\n新数据会立即生效。",
      )
    )
      return;
    setBusy("restore");
    setRestoringPath(path);
    setError(null);
    setInfo(null);
    try {
      await restoreBackup(path);
      setInfo("恢复成功！新数据已立即生效。");
      // Rust 端会 emit "data-restored"，DataSettings 监听后会重读 store
      refreshSizes();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(null);
      setRestoringPath(null);
    }
  };

  const handleDeleteBackup = async (path: string) => {
    if (!window.confirm("确定删除此备份？此操作不可撤销。")) return;
    setBusy("delete");
    setError(null);
    try {
      await deleteBackup(path);
      refresh();
      refreshSizes();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const handleMigrate = async () => {
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked !== "string" || picked.length === 0) return;
    if (
      !window.confirm(
        `确定把整个数据目录迁移到：\n${picked}\n\n迁移包含：\n• 数据库（apps.db）\n• 所有备份\n• 所有数据\n\n原目录的所有文件会被移动到新位置。迁移后立即生效，无需重启。`,
      )
    )
      return;
    setBusy("migrate");
    setError(null);
    setInfo(null);
    try {
      const result = await migrateDataDir(picked);
      setInfo(`迁移成功！所有数据已移动到：${result}\n应用会立即使用新位置，无需重启。`);
      // 立即刷新：让"位置"显示新的目录
      // Rust 端会 emit "data-restored" + "settings:changed" 事件，
      // App.tsx 监听后会重读 useAppStore + useSettingsStore
      refresh();
      refreshSizes();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const formatSize = (bytes: number | null) => {
    if (bytes === null) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };

  return (
    <div className="flex flex-col gap-6">
      {/* 保存状态条（参考 AppearanceSettings，给用户清晰反馈） */}
      <div
        className="flex items-center rounded-md px-3 py-1.5 text-xs"
        style={{
          backgroundColor:
            saveState === "error"
              ? "var(--destructive, rgba(255, 0, 0, 0.1))"
              : saveState === "saved"
                ? "var(--success, rgba(0, 200, 100, 0.1))"
                : "var(--bg-tertiary)",
          color:
            saveState === "error"
              ? "var(--destructive, #d70015)"
              : saveState === "saved"
                ? "var(--success, #34c759)"
                : "var(--text-tertiary)",
        }}
      >
        <span>
          {saveState === "saving" && "⏳ 正在保存到数据库…"}
          {saveState === "saved" && `✓ ${saveMsg}`}
          {saveState === "error" && `✗ ${saveMsg}`}
          {saveState === "idle" &&
            (isLoading
              ? "正在加载设置…"
              : settingsError
                ? `加载失败：${settingsError}`
                : "所有改动实时保存，重启后保持")}
        </span>
      </div>

      <Section title="自动备份">
        <Row label="启用自动备份" description="按指定间隔自动备份数据库">
          <Toggle
            checked={d.autoBackup}
            onChange={(v) => updateWithStatus({ data: { ...d, autoBackup: v } })}
          />
        </Row>
        {d.autoBackup && (
          <Row label="备份间隔（天）" description="距离上次备份多久后再次备份">
            <NumberInput
              value={d.backupInterval}
              min={1}
              max={90}
              step={1}
              onChange={(v) => updateWithStatus({ data: { ...d, backupInterval: v } })}
            />
          </Row>
        )}
        <Row label="上次备份">
          <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>
            {d.lastBackupTime
              ? new Date(d.lastBackupTime).toLocaleString()
              : "尚未备份"}
          </span>
        </Row>
        <Row label="立即备份">
          <Button
            variant="primary"
            onClick={handleBackup}
            disabled={busy !== null}
          >
            {busy === "backup" ? "备份中…" : "立即备份"}
          </Button>
        </Row>
      </Section>

      <Section title="备份目录">
        <Row label="位置" description="备份文件的存储位置，默认为应用数据目录下的 backups 子目录">
          <div className="flex max-w-md items-center gap-2">
            <span
              className="truncate font-mono text-xs"
              title={resolvedBackupDir}
              style={{ color: "var(--text-tertiary)" }}
            >
              {resolvedBackupDir || "加载中…"}
            </span>
          </div>
        </Row>
        <Row
          label="占用空间"
          description="该目录下所有备份文件的总大小，每 30 秒自动刷新，备份/恢复/删除后立即刷新"
        >
          <div className="flex items-center gap-2">
            <span
              className="font-mono text-xs"
              style={{
                color: "var(--text-primary)",
                minWidth: "72px",
                textAlign: "right",
              }}
            >
              {sizeComputing && backupDirSize === null
                ? "计算中…"
                : formatSize(backupDirSize)}
            </span>
            <button
              type="button"
              onClick={refreshSizes}
              disabled={sizeComputing || !resolvedBackupDir}
              className="rounded px-2 py-0.5 text-2xs"
              style={{
                backgroundColor: "var(--bg-tertiary)",
                color: "var(--text-primary)",
                border: "1px solid var(--border-subtle)",
                opacity: sizeComputing || !resolvedBackupDir ? 0.5 : 1,
              }}
              title="重新计算占用空间"
            >
              {sizeComputing ? "计算中…" : "刷新"}
            </button>
          </div>
        </Row>
        <Row label="修改备份目录">
          <div className="flex gap-2">
            <Button
              onClick={handleChooseBackupDir}
              disabled={busy !== null}
            >
              更改…
            </Button>
            <Button
              onClick={handleOpenBackupDir}
              disabled={!resolvedBackupDir}
            >
              打开目录
            </Button>
          </div>
        </Row>
      </Section>

      <Section title={`备份历史（${backups.length}）`}>
        {backups.length === 0 ? (
          <Row label="">
            <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>
              暂无备份
            </span>
          </Row>
        ) : (
          backups.slice(0, 10).map((b) => (
            <Row key={b.path} label={b.name}>
              <div className="flex items-center gap-3">
                <span
                  className="text-xs"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  {formatSize(b.size)} ·{" "}
                  {new Date(b.modified).toLocaleString()}
                </span>
                <Button
                  variant="primary"
                  onClick={() => handleRestore(b.path)}
                  disabled={busy !== null}
                >
                  {busy === "restore" && restoringPath === b.path
                    ? "恢复中…"
                    : "恢复"}
                </Button>
                <Button
                  onClick={() => handleDeleteBackup(b.path)}
                  disabled={busy !== null}
                >
                  删除
                </Button>
              </div>
            </Row>
          ))
        )}
      </Section>

      <Section title="数据目录">
        <Row label="位置" description="数据库与缓存的存储位置">
          <span
            className="max-w-md truncate font-mono text-xs"
            title={resolvedDataDir}
            style={{ color: "var(--text-tertiary)" }}
          >
            {resolvedDataDir || "加载中…"}
          </span>
        </Row>
        <Row
          label="占用空间"
          description="数据目录下所有文件（含 apps.db、backups、pre_restore、app_config.json）的总大小"
        >
          <div className="flex items-center gap-2">
            <span
              className="font-mono text-xs"
              style={{
                color: "var(--text-primary)",
                minWidth: "72px",
                textAlign: "right",
              }}
            >
              {sizeComputing && dataDirSize === null
                ? "计算中…"
                : formatSize(dataDirSize)}
            </span>
            <button
              type="button"
              onClick={refreshSizes}
              disabled={sizeComputing || !resolvedDataDir}
              className="rounded px-2 py-0.5 text-2xs"
              style={{
                backgroundColor: "var(--bg-tertiary)",
                color: "var(--text-primary)",
                border: "1px solid var(--border-subtle)",
                opacity: sizeComputing || !resolvedDataDir ? 0.5 : 1,
              }}
              title="重新计算占用空间"
            >
              {sizeComputing ? "计算中…" : "刷新"}
            </button>
          </div>
        </Row>
        <Row label="在资源管理器中打开">
          <Button onClick={handleOpenDataDir} disabled={busy !== null}>
            打开
          </Button>
        </Row>
        <Row label="迁移数据目录" description="把数据库、缓存、设置等所有文件移动到新位置">
          <Button
            onClick={handleMigrate}
            disabled={busy !== null}
          >
            {busy === "migrate" ? "迁移中…" : "迁移到…"}
          </Button>
        </Row>
      </Section>

      {error && <Note type="error">{error}</Note>}
      {info && <Note type="info">{info}</Note>}
    </div>
  );
}
