import { parse } from "@babel/parser";

const SKIP_AST_KEYS = new Set([
  "loc",
  "start",
  "end",
  "extra",
  "comments",
  "tokens",
  "leadingComments",
  "trailingComments",
  "innerComments",
]);

function getPluginsForFile(filePath = "") {
  const lower = filePath.toLowerCase();

  if (lower.endsWith(".tsx")) {
    return ["typescript", "jsx", "decorators-legacy", "importAttributes"];
  }
  if (
    lower.endsWith(".ts") ||
    lower.endsWith(".mts") ||
    lower.endsWith(".cts")
  ) {
    return ["typescript", "decorators-legacy", "importAttributes"];
  }

  return ["jsx", "decorators-legacy", "importAttributes"];
}

function getStringValue(node) {
  if (!node) return null;
  if (node.type === "StringLiteral") {
    return node.value;
  }
  if (
    node.type === "TemplateLiteral" &&
    Array.isArray(node.expressions) &&
    node.expressions.length === 0 &&
    Array.isArray(node.quasis) &&
    node.quasis.length === 1
  ) {
    return node.quasis[0].value?.cooked ?? node.quasis[0].value?.raw ?? null;
  }
  return null;
}

function walkAst(node, visit) {
  if (!node || typeof node !== "object") return;

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      walkAst(node[i], visit);
    }
    return;
  }

  if (typeof node.type === "string") {
    visit(node);
  }

  const keys = Object.keys(node);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (SKIP_AST_KEYS.has(key)) continue;
    const child = node[key];
    if (child && typeof child === "object") {
      walkAst(child, visit);
    }
  }
}

function extractImportSpecifiers(specifiers = []) {
  return specifiers
    .map((spec) => {
      if (spec.type === "ImportDefaultSpecifier") {
        return spec.local?.name ? `default (${spec.local.name})` : "default";
      }
      if (spec.type === "ImportNamespaceSpecifier") {
        return spec.local?.name ? `* as ${spec.local.name}` : "*";
      }
      if (spec.type === "ImportSpecifier") {
        const importedName = spec.imported?.name ?? spec.imported?.value ?? "";
        const localName = spec.local?.name ?? "";
        if (localName && importedName && localName !== importedName) {
          return `${importedName} as ${localName}`;
        }
        return importedName || localName;
      }
      if (spec.type === "ExportSpecifier") {
        const localName = spec.local?.name ?? spec.local?.value ?? "";
        const exportedName = spec.exported?.name ?? spec.exported?.value ?? "";
        if (exportedName && localName && exportedName !== localName) {
          return `${localName} as ${exportedName}`;
        }
        return exportedName || localName;
      }
      if (spec.type === "ExportNamespaceSpecifier") {
        return spec.exported?.name ? `* as ${spec.exported.name}` : "*";
      }
      return "";
    })
    .filter(Boolean);
}

/**
 * Parse JavaScript, JSX, TypeScript, or TSX source code using @babel/parser
 * and extract imports, re-exports, dynamic imports, functions, classes, and exports.
 */
export function parseSourceCode(code, filePath) {
  const plugins = getPluginsForFile(filePath);
  let ast = null;
  let parseError = null;

  try {
    ast = parse(code, {
      sourceType: "module",
      plugins,
      allowReturnOutsideFunction: true,
    });
  } catch (moduleError) {
    try {
      ast = parse(code, {
        sourceType: "unambiguous",
        plugins,
        allowReturnOutsideFunction: true,
      });
    } catch (fallbackError) {
      parseError = fallbackError?.message || moduleError?.message || "Failed to parse file";
    }
  }

  if (!ast) {
    return {
      ok: false,
      parseError,
      imports: [],
      functions: [],
      classes: [],
      exportedFunctions: [],
      exportedClasses: [],
    };
  }

  const imports = [];
  const functionSet = new Set();
  const classSet = new Set();
  const exportedFunctionSet = new Set();
  const exportedClassSet = new Set();
  const exportedIdentifiers = new Set();

  try {
    walkAst(ast.program, (node) => {
    switch (node.type) {
      case "ImportDeclaration": {
        const specifier = node.source?.value;
        if (typeof specifier === "string" && specifier.length > 0) {
          imports.push({
            specifier,
            type: "import",
            importKind: node.importKind === "type" ? "type" : "value",
            specifiers: extractImportSpecifiers(node.specifiers),
            line: node.loc?.start?.line ?? null,
          });
        }
        break;
      }

      case "ExportNamedDeclaration": {
        if (node.source && typeof node.source.value === "string") {
          imports.push({
            specifier: node.source.value,
            type: "re-export",
            importKind: node.exportKind === "type" ? "type" : "value",
            specifiers: extractImportSpecifiers(node.specifiers),
            line: node.loc?.start?.line ?? null,
          });
        } else if (node.declaration) {
          const decl = node.declaration;
          if (decl.type === "FunctionDeclaration" && decl.id?.name) {
            exportedFunctionSet.add(decl.id.name);
          } else if (decl.type === "ClassDeclaration" && decl.id?.name) {
            exportedClassSet.add(decl.id.name);
          } else if (decl.type === "VariableDeclaration") {
            for (const declarator of decl.declarations || []) {
              const idName = declarator.id?.name;
              const initType = declarator.init?.type;
              if (!idName) continue;
              if (
                initType === "ArrowFunctionExpression" ||
                initType === "FunctionExpression"
              ) {
                functionSet.add(idName);
                exportedFunctionSet.add(idName);
              } else if (initType === "ClassExpression") {
                classSet.add(idName);
                exportedClassSet.add(idName);
              }
            }
          }
        } else if (Array.isArray(node.specifiers)) {
          for (const spec of node.specifiers) {
            if (spec.local?.name) {
              exportedIdentifiers.add(spec.local.name);
            }
          }
        }
        break;
      }

      case "ExportAllDeclaration": {
        if (node.source && typeof node.source.value === "string") {
          imports.push({
            specifier: node.source.value,
            type: "re-export",
            importKind: node.exportKind === "type" ? "type" : "value",
            specifiers: ["*"],
            line: node.loc?.start?.line ?? null,
          });
        }
        break;
      }

      case "ExportDefaultDeclaration": {
        const decl = node.declaration;
        if (!decl) break;
        if (decl.type === "FunctionDeclaration") {
          const name = decl.id?.name || "default";
          exportedFunctionSet.add(name);
        } else if (decl.type === "ClassDeclaration") {
          const name = decl.id?.name || "default";
          exportedClassSet.add(name);
        } else if (
          decl.type === "ArrowFunctionExpression" ||
          decl.type === "FunctionExpression"
        ) {
          functionSet.add("default");
          exportedFunctionSet.add("default");
        } else if (decl.type === "ClassExpression") {
          classSet.add("default");
          exportedClassSet.add("default");
        } else if (decl.type === "Identifier" && decl.name) {
          exportedIdentifiers.add(decl.name);
        }
        break;
      }

      case "ImportExpression": {
        const specifier = getStringValue(node.source);
        if (specifier) {
          imports.push({
            specifier,
            type: "dynamic-import",
            importKind: "value",
            specifiers: [],
            line: node.loc?.start?.line ?? null,
          });
        }
        break;
      }

      case "CallExpression": {
        if (node.callee?.type === "Import" && node.arguments?.length > 0) {
          const specifier = getStringValue(node.arguments[0]);
          if (specifier) {
            imports.push({
              specifier,
              type: "dynamic-import",
              importKind: "value",
              specifiers: [],
              line: node.loc?.start?.line ?? null,
            });
          }
        } else if (
          node.callee?.type === "Identifier" &&
          node.callee.name === "require" &&
          node.arguments?.length === 1
        ) {
          const specifier = getStringValue(node.arguments[0]);
          if (specifier) {
            imports.push({
              specifier,
              type: "require",
              importKind: "value",
              specifiers: [],
              line: node.loc?.start?.line ?? null,
            });
          }
        }
        break;
      }

      case "TSImportEqualsDeclaration": {
        const ref = node.moduleReference;
        if (
          ref?.type === "TSExternalModuleReference" &&
          typeof ref.expression?.value === "string"
        ) {
          imports.push({
            specifier: ref.expression.value,
            type: "import",
            importKind: node.importKind === "type" ? "type" : "value",
            specifiers: node.id?.name ? [node.id.name] : [],
            line: node.loc?.start?.line ?? null,
          });
        }
        break;
      }

      case "TSImportType": {
        const specifier = node.source?.value ?? node.argument?.value;
        if (typeof specifier === "string" && specifier.length > 0) {
          imports.push({
            specifier,
            type: "import",
            importKind: "type",
            specifiers: [],
            line: node.loc?.start?.line ?? null,
          });
        }
        break;
      }

      case "FunctionDeclaration": {
        if (node.id?.name) {
          functionSet.add(node.id.name);
        }
        break;
      }

      case "ClassDeclaration": {
        if (node.id?.name) {
          classSet.add(node.id.name);
        }
        break;
      }

      default:
        break;
    }
    });
  } catch (walkError) {
    return {
      ok: false,
      parseError: walkError?.message || "Failed while walking AST",
      imports: [],
      functions: [],
      classes: [],
      exportedFunctions: [],
      exportedClasses: [],
    };
  }

  // Cross-reference `function foo() {} export { foo };` and `export default foo;`
  for (const name of exportedIdentifiers) {
    if (functionSet.has(name)) {
      exportedFunctionSet.add(name);
    }
    if (classSet.has(name)) {
      exportedClassSet.add(name);
    }
  }

  return {
    ok: true,
    parseError: null,
    imports,
    functions: Array.from(functionSet),
    classes: Array.from(classSet),
    exportedFunctions: Array.from(exportedFunctionSet),
    exportedClasses: Array.from(exportedClassSet),
  };
}
