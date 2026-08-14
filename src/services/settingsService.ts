/** 设置服务 */
import { invokeCommand } from "./api";
import type { Settings } from "../types/settings";

export const settingsService = {
  get: () => invokeCommand<Settings>("get_settings"),
  update: (settings: Settings) =>
    invokeCommand<Settings>("update_settings", { settings }),
};
