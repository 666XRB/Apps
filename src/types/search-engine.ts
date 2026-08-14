/**
 * 搜索引擎类型（与 Rust 端 SearchEngine 对应）
 */
export interface SearchEngine {
  /** 触发关键字（短码，如 "g" / "b"） */
  key: string;
  /** 显示名（可作为关键字触发） */
  name: string;
  /** 描述 */
  description: string;
  /** URL 模板，{q} 会被替换为 URL 编码后的搜索词 */
  urlTemplate: string;
  /** 是否内置（内置不能删除） */
  isBuiltIn: boolean;
}
