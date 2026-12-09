import {
  File,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Image,
  Palette,
  Settings,
  Terminal,
} from "lucide-react";

const CODE_EXTENSIONS = new Set([
  "js",
  "jsx",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "py",
  "go",
  "rs",
  "java",
  "c",
  "cpp",
  "h",
  "hpp",
  "cs",
  "rb",
  "php",
  "swift",
  "kt",
  "kts",
  "vue",
  "svelte",
  "astro",
  "sql",
  "graphql",
  "gql",
]);

const STYLE_EXTENSIONS = new Set([
  "css",
  "scss",
  "sass",
  "less",
  "styl",
  "html",
  "htm",
  "svg",
]);

const DATA_EXTENSIONS = new Set(["json", "jsonc", "json5", "geojson"]);

const CONFIG_EXTENSIONS = new Set([
  "yml",
  "yaml",
  "toml",
  "ini",
  "conf",
  "config",
  "lock",
  "env",
  "editorconfig",
  "gitignore",
  "gitattributes",
  "npmrc",
  "nvmrc",
]);

const DOC_EXTENSIONS = new Set(["md", "mdx", "txt", "rst", "adoc", "csv"]);

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "bmp",
  "avif",
]);

const SCRIPT_EXTENSIONS = new Set(["sh", "bash", "zsh", "fish", "ps1", "bat", "cmd"]);

function getExtension(fileName = "") {
  const lower = fileName.toLowerCase();
  if (lower.startsWith(".") && lower.indexOf(".", 1) === -1) {
    return lower.slice(1);
  }
  const idx = lower.lastIndexOf(".");
  return idx === -1 ? "" : lower.slice(idx + 1);
}

export function FileIcon({ name, type, isOpen = false, size = 16 }) {
  if (type === "folder") {
    const FolderComponent = isOpen ? FolderOpen : Folder;
    return <FolderComponent size={size} className="tree-icon tree-icon-folder" />;
  }

  const lower = (name || "").toLowerCase();
  const ext = getExtension(name);

  if (
    lower === "package.json" ||
    lower === "tsconfig.json" ||
    DATA_EXTENSIONS.has(ext)
  ) {
    return <FileJson size={size} className="tree-icon tree-icon-json" />;
  }

  if (
    lower === "dockerfile" ||
    lower.startsWith(".env") ||
    lower.endsWith("config.js") ||
    lower.endsWith("config.ts") ||
    lower.endsWith("config.mjs") ||
    CONFIG_EXTENSIONS.has(ext)
  ) {
    return <Settings size={size} className="tree-icon tree-icon-config" />;
  }

  if (STYLE_EXTENSIONS.has(ext)) {
    return <Palette size={size} className="tree-icon tree-icon-style" />;
  }

  if (CODE_EXTENSIONS.has(ext)) {
    return <FileCode2 size={size} className="tree-icon tree-icon-code" />;
  }

  if (IMAGE_EXTENSIONS.has(ext)) {
    return <Image size={size} className="tree-icon tree-icon-image" />;
  }

  if (SCRIPT_EXTENSIONS.has(ext)) {
    return <Terminal size={size} className="tree-icon tree-icon-script" />;
  }

  if (
    lower === "readme" ||
    lower === "license" ||
    lower === "changelog" ||
    DOC_EXTENSIONS.has(ext)
  ) {
    return <FileText size={size} className="tree-icon tree-icon-doc" />;
  }

  return <File size={size} className="tree-icon tree-icon-default" />;
}
