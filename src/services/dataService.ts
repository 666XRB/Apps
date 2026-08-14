/** 数据目录 / 备份 API */
import { invokeCommand } from "./api";

export interface BackupInfo {
  name: string;
  path: string;
  size: number;
  modified: string;
}

/** 获取应用数据目录 */
export async function getDataDir(): Promise<string> {
  return invokeCommand<string>("get_data_dir");
}

/** 在资源管理器中打开数据目录 */
export async function openDataDir(): Promise<void> {
  return invokeCommand<void>("open_data_dir");
}

/** 在系统文件管理器中打开任意路径 */
export async function openPath(path: string): Promise<void> {
  return invokeCommand<void>("open_path", { args: { path } });
}

/** 递归计算目录/文件占用的字节数（不存在返回 0） */
export async function getDirSize(path: string): Promise<number> {
  return invokeCommand<number>("get_dir_size", { args: { path } });
}

/** 立即备份数据库 */
export async function backupNow(): Promise<string> {
  return invokeCommand<string>("backup_now");
}

/** 列出所有备份 */
export async function listBackups(): Promise<BackupInfo[]> {
  return invokeCommand<BackupInfo[]>("list_backups");
}

/** 删除指定备份 */
export async function deleteBackup(backupPath: string): Promise<void> {
  return invokeCommand<void>("delete_backup", {
    args: { backupPath },
  });
}

/** 从指定备份恢复数据库 */
export async function restoreBackup(backupPath: string): Promise<void> {
  return invokeCommand<void>("restore_backup", {
    args: { backupPath },
  });
}

/** 修改备份目录 */
export async function setBackupDir(newDir: string): Promise<string> {
  return invokeCommand<string>("set_backup_dir", {
    args: { newDir },
  });
}

/** 获取当前备份目录 */
export async function getBackupDir(): Promise<string> {
  return invokeCommand<string>("get_backup_dir");
}

/** 迁移整个数据目录到新位置（需重启生效） */
export async function migrateDataDir(newDir: string): Promise<string> {
  return invokeCommand<string>("migrate_data_dir", {
    args: { newDir },
  });
}
