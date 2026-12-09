/**
 * Build a sorted hierarchical file tree from GitHub's flat recursive tree array.
 * Separates folders first and files second at every nesting level.
 */
export function buildFileTree(treeItems = []) {
  const root = {
    name: "",
    path: "",
    type: "folder",
    children: [],
  };

  const folderMap = new Map([["", root]]);
  const seenFilePaths = new Set();

  const ensureFolder = (folderPath) => {
    if (folderMap.has(folderPath)) {
      return folderMap.get(folderPath);
    }

    const parts = folderPath.split("/");
    let currentPath = "";
    let parentNode = root;

    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      let folderNode = folderMap.get(currentPath);

      if (!folderNode) {
        folderNode = {
          name: part,
          path: currentPath,
          type: "folder",
          children: [],
        };
        folderMap.set(currentPath, folderNode);
        parentNode.children.push(folderNode);
      }

      parentNode = folderNode;
    }

    return parentNode;
  };

  for (const item of treeItems) {
    if (!item || !item.path) continue;

    if (item.type === "tree") {
      ensureFolder(item.path);
      continue;
    }

    if (item.type === "blob" || item.type === "commit") {
      if (seenFilePaths.has(item.path)) continue;
      seenFilePaths.add(item.path);

      const lastSlash = item.path.lastIndexOf("/");
      const parentPath = lastSlash === -1 ? "" : item.path.slice(0, lastSlash);
      const fileName = lastSlash === -1 ? item.path : item.path.slice(lastSlash + 1);
      const parentNode = parentPath ? ensureFolder(parentPath) : root;

      parentNode.children.push({
        name: fileName,
        path: item.path,
        type: item.type === "commit" ? "submodule" : "file",
        size: typeof item.size === "number" ? item.size : null,
      });
    }
  }

  sortTreeNodes(root.children);

  return {
    nodes: root.children,
    totalFiles: seenFilePaths.size,
    totalFolders: Math.max(0, folderMap.size - 1),
  };
}

function sortTreeNodes(nodes) {
  nodes.sort((a, b) => {
    const aIsFolder = a.type === "folder";
    const bIsFolder = b.type === "folder";

    if (aIsFolder !== bIsFolder) {
      return aIsFolder ? -1 : 1;
    }

    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });

  for (const node of nodes) {
    if (node.type === "folder" && node.children.length > 0) {
      sortTreeNodes(node.children);
    }
  }
}

/**
 * Filter tree nodes by a search query matching file/folder names or full paths.
 * Returns matching hierarchy and a set of ancestor folder paths to auto-expand.
 */
export function filterFileTree(nodes, rawQuery) {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return {
      nodes,
      expandedBySearch: new Set(),
      matchCount: 0,
    };
  }

  const expandedBySearch = new Set();
  let matchCount = 0;

  const visit = (items) => {
    const result = [];

    for (const node of items) {
      const selfMatches =
        node.name.toLowerCase().includes(query) ||
        node.path.toLowerCase().includes(query);

      if (node.type === "folder") {
        const filteredChildren = visit(node.children);
        if (selfMatches || filteredChildren.length > 0) {
          if (filteredChildren.length > 0) {
            expandedBySearch.add(node.path);
          }
          if (selfMatches) {
            matchCount += 1;
          }
          result.push({
            ...node,
            children: selfMatches && filteredChildren.length === 0 ? node.children : filteredChildren,
          });
        }
      } else if (selfMatches) {
        matchCount += 1;
        result.push(node);
      }
    }

    return result;
  };

  return {
    nodes: visit(nodes),
    expandedBySearch,
    matchCount,
  };
}

/**
 * Collect all folder paths from a tree up to an optional count cap.
 */
export function collectFolderPaths(nodes, target = new Set()) {
  for (const node of nodes) {
    if (node.type === "folder") {
      target.add(node.path);
      if (node.children.length > 0) {
        collectFolderPaths(node.children, target);
      }
    }
  }
  return target;
}
