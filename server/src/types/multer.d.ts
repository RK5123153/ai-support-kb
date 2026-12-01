// multer 的类型定义通过 `declare global` 增强 Express 命名空间，
// 提供 `Express.Multer.File`。在 module: node16 解析模式下，
// TypeScript 不会自动应用这层全局增强，需要显式引用该类型包。
// 详见：server/src/kb/kb.controller.ts 与 kb.service.ts 中的 Express.Multer.File 用法。
/// <reference types="multer" />
