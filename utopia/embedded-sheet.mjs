export function connectSheetHost(kind, identifiers) {
  const prefix = "utopia:" + kind + "-";
  function post(type, payload = {}) {
    if (window.parent !== window) window.parent.postMessage({ type: prefix + type, ...identifiers, ...payload }, location.origin);
  }
  return { post };
}
